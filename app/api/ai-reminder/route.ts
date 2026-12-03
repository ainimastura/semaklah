import { NextResponse } from "next/server";

const ILMU_MODEL = process.env.ILMU_MODEL ?? "ilmu-glm-5.3";

const SYSTEM_PROMPT = `You are a helpful assistant for a Malaysian school teacher. The teacher will send details about a homework assignment and a list of students who have not submitted it yet. Some students may be marked absent on the due date.

Your job is to draft a polite, ready-to-send WhatsApp reminder message for parents/guardians, and return ONLY strict JSON with exactly this shape:

{ "message": "string" }

Rules:
1. Use a warm, polite, professional tone suitable for a WhatsApp message addressed to parents/guardians (ibu bapa / penjaga).
2. Mention the subject, class name, assignment title, and due date naturally.
3. Gently remind that the homework has not been submitted yet.
4. START with an appropriate greeting (e.g. "Assalamualaikum dan salam sejahtera" when writing in Malay) and END with a polite closing reminder to submit the homework promptly, followed by the signature "– Cikgu".
5. Keep it concise: the greeting (1-2 sentences), the list (see rule 6), and the closing (1-2 sentences). No other prose.
6. WHEN the request sets "includeNames": true AND provides the student list, include a clean NUMBERED list of EVERY single student who has not submitted, formatted exactly as:
1. Full Student Name
2. Full Student Name
...continuing for the COMPLETE list, one per line.
   - You MUST include every single student from the provided list. NEVER truncate, summarise, group, or skip any name. If there are 25 students, list all 25.
   - PRESERVE full Malaysian names exactly and intact, including connectors such as "bin", "binti", "a/l", "a/p". Never truncate or drop name parts.
   - If a student is marked absent ("(Tidak hadir)" / "(Absent)" in the input), append "(Tidak hadir)" (Bahasa Melayu) or "(Absent)" (English) after their name on the same line, e.g. "3. Ahmad Zulkifli (Tidak hadir)".
   - Do not renumber or reorder the list; keep the input order.
7. WHEN "includeNames": false or no student names are provided, do NOT list any names — just mention the NUMBER of students still pending.
8. Use simple line breaks for WhatsApp readability. No markdown formatting, no code fences, no explanations.
9. Write in Bahasa Melayu by default. If the request includes "language": "en", write the same style of message in English.`;

interface PendingStudent {
  name: string;
  absent: boolean;
}

interface ReminderRequest {
  subject: string;
  className: string;
  title: string;
  dueDate: string | null;
  pending: PendingStudent[];
  includeNames: boolean;
  language: "bm" | "en";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isLanguage(value: unknown): value is "bm" | "en" {
  return value === "bm" || value === "en";
}

function isPendingStudent(value: unknown): value is PendingStudent {
  return (
    isRecord(value) &&
    isNonEmptyString(value.name) &&
    typeof value.absent === "boolean"
  );
}

export async function POST(request: Request) {
  const ILMU_API_BASE_URL = process.env.ILMU_API_BASE_URL;
  const ILMU_API_KEY = process.env.ILMU_API_KEY;

  if (!ILMU_API_BASE_URL || !ILMU_API_KEY) {
    return NextResponse.json(
      { error: "AI is not configured on the server." },
      { status: 500 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 },
    );
  }

  if (!isRecord(body) || !isNonEmptyString(body.title)) {
    return NextResponse.json(
      { error: "title is required and must be a non-empty string." },
      { status: 400 },
    );
  }
  if (
    !Array.isArray(body.pending) ||
    !body.pending.every(isPendingStudent)
  ) {
    return NextResponse.json(
      {
        error:
          "pending is required and must be an array of { name: string, absent: boolean }.",
      },
      { status: 400 },
    );
  }

  const payload: ReminderRequest = {
    subject: isNonEmptyString(body.subject) ? body.subject : "",
    className: isNonEmptyString(body.className) ? body.className : "",
    title: body.title,
    dueDate: isNonEmptyString(body.dueDate) ? body.dueDate : null,
    pending: body.pending,
    includeNames: body.includeNames === true,
    language: isLanguage(body.language) ? body.language : "bm",
  };

  const absentLabel =
    payload.language === "en" ? "(Absent)" : "(Tidak hadir)";
  const studentLines = payload.pending
    .map(
      (student, index) =>
        `${index + 1}. ${student.name}${student.absent ? ` ${absentLabel}` : ""}`,
    )
    .join("\n");

  const userMessage = [
    `Subject: ${payload.subject || "(not stated)"}`,
    `Class: ${payload.className || "(not stated)"}`,
    `Assignment title: ${payload.title}`,
    `Due date: ${payload.dueDate ?? "(no due date)"}`,
    `Students who have not submitted (${payload.pending.length} total, in order):`,
    studentLines,
    `List student names in the message: ${
      payload.includeNames && payload.pending.length > 0 ? "YES" : "NO"
    }`,
    `Message language: ${payload.language === "en" ? "English" : "Bahasa Melayu"}`,
  ].join("\n");

  try {
    const apiResponse = await fetch(
      `${ILMU_API_BASE_URL.replace(/\/+$/, "")}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ILMU_API_KEY}`,
        },
        body: JSON.stringify({
          model: ILMU_MODEL,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: userMessage },
          ],
          temperature: 0.4,
        }),
      },
    );

    if (!apiResponse.ok) {
      const errorBody = await apiResponse.text().catch(() => "");
      return NextResponse.json(
        {
          error: `AI request failed with status ${apiResponse.status}.`,
          details: errorBody,
        },
        { status: 502 },
      );
    }

    const completion = await apiResponse.json();
    const content: string | undefined =
      completion?.choices?.[0]?.message?.content;

    if (!content) {
      return NextResponse.json(
        { error: "AI returned an empty response." },
        { status: 502 },
      );
    }

    const parsed = parseJsonLoose(content);
    if (!parsed || !isRecord(parsed) || !isNonEmptyString(parsed.message)) {
      return NextResponse.json(
        { error: "AI returned malformed JSON that could not be parsed." },
        { status: 502 },
      );
    }

    return NextResponse.json({ message: parsed.message });
  } catch (err) {
    console.error("ai-reminder error:", err);
    return NextResponse.json(
      { error: "Unexpected server error while processing the AI request." },
      { status: 500 },
    );
  }
}

/** Strips markdown code fences and surrounding prose, then parses safely. */
function parseJsonLoose(content: string): unknown {
  let text = content.trim();

  text = text.replace(/```[a-zA-Z]*\s*([\s\S]*?)\s*```/g, "$1").trim();

  if (!text.startsWith("{")) {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start !== -1 && end > start) {
      text = text.slice(start, end + 1);
    }
  }

  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
