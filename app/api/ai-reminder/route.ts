import { NextResponse } from "next/server";

const ILMU_MODEL = process.env.ILMU_MODEL ?? "ilmu-glm-5.3";

const SYSTEM_PROMPT = `You are a helpful assistant for a Malaysian school teacher. The teacher will send details about a homework assignment and the students who have not submitted it yet.

Your job is to draft a polite, ready-to-send WhatsApp reminder message for parents/guardians, and return ONLY strict JSON with exactly this shape:

{ "message": "string" }

Rules:
1. Use a warm, polite, professional tone suitable for a WhatsApp message addressed to parents/guardians (ibu bapa / penjaga).
2. Mention the subject, class name, assignment title, and due date naturally.
3. Gently remind that the homework has not been submitted yet. You may mention the NUMBER of students still pending, but DO NOT list individual student names in the message — that is private information.
4. Keep it concise: 4-6 short sentences. Start with an appropriate greeting (e.g. "Assalamualaikum dan salam sejahtera" when writing in Malay) and end with a signature placeholder "– Cikgu".
5. Use simple line breaks for WhatsApp readability. No markdown formatting, no code fences, no explanations.
6. Write in Bahasa Melayu by default. If the request includes "language": "en", write the same style of message in English.`;

interface ReminderRequest {
  subject: string;
  className: string;
  title: string;
  dueDate: string | null;
  notSubmitted: string[];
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
    !Array.isArray(body.notSubmitted) ||
    !body.notSubmitted.every(isNonEmptyString)
  ) {
    return NextResponse.json(
      {
        error:
          "notSubmitted is required and must be an array of non-empty strings.",
      },
      { status: 400 },
    );
  }

  const payload: ReminderRequest = {
    subject: isNonEmptyString(body.subject) ? body.subject : "",
    className: isNonEmptyString(body.className) ? body.className : "",
    title: body.title,
    dueDate: isNonEmptyString(body.dueDate) ? body.dueDate : null,
    notSubmitted: body.notSubmitted,
    language: isLanguage(body.language) ? body.language : "bm",
  };

  const userMessage = [
    `Subject: ${payload.subject || "(not stated)"}`,
    `Class: ${payload.className || "(not stated)"}`,
    `Assignment title: ${payload.title}`,
    `Due date: ${payload.dueDate ?? "(no due date)"}`,
    `Students who have not submitted (${payload.notSubmitted.length} total): ${payload.notSubmitted.join(", ")}`,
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
