import { NextResponse } from "next/server";

const ILMU_MODEL = process.env.ILMU_MODEL ?? "ilmu-glm-5.3";

const SYSTEM_PROMPT = `You are a helpful assistant for a Malaysian school teacher using the PBD (Pentaksiran Bilik Darjah) assessment system.

The teacher will send one student's performance summary. Your job is to write a personalized "Ulasan Guru" (teacher's comment) for the student's PBD report, and return ONLY strict JSON with exactly this shape:

{ "ulasan": "string" }

Rules:
1. Write EXACTLY 2 sentences. No more, no less.
2. Write in natural, formal-but-warm Bahasa Melayu as used by Malaysian teachers in PBD report cards. If the request includes "language": "en", write in clear simple English instead.
3. Address the student by name in the first sentence.
4. Reference the student's actual performance: attendance, homework consistency, quiz/exam performance, and their current TP level (TP1 = very low, TP3 = developing/meets basic standard, TP6 = excellent). Choose praise and encouragement appropriate to the level — celebrate strengths, then gently note one area to improve (for TP1-TP3) or a challenge to sustain excellence (for TP5-TP6).
5. Do not invent facts that contradict the data (e.g. do not praise attendance if the rate is low).
6. No markdown, no code fences, no explanations. Only the JSON.`;

interface UlasanRequest {
  studentName: string;
  subject: string;
  className: string;
  attendanceRate: number | null;
  homeworkPoints: number | null;
  quizAverage: number | null;
  tpLevel: number | null;
  language: "bm" | "en";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isFiniteNumberOrNull(value: unknown): value is number | null {
  return (
    value === null || (typeof value === "number" && Number.isFinite(value))
  );
}

function isLanguage(value: unknown): value is "bm" | "en" {
  return value === "bm" || value === "en";
}

function describe(value: number | null, suffix = ""): string {
  return value === null ? "(not available)" : `${value}${suffix}`;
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

  if (!isRecord(body) || !isNonEmptyString(body.studentName)) {
    return NextResponse.json(
      {
        error: "studentName is required and must be a non-empty string.",
      },
      { status: 400 },
    );
  }
  if (
    !isFiniteNumberOrNull(body.attendanceRate) ||
    !isFiniteNumberOrNull(body.homeworkPoints) ||
    !isFiniteNumberOrNull(body.quizAverage) ||
    !isFiniteNumberOrNull(body.tpLevel)
  ) {
    return NextResponse.json(
      {
        error:
          "attendanceRate, homeworkPoints, quizAverage, and tpLevel must be numbers or null.",
      },
      { status: 400 },
    );
  }

  const payload: UlasanRequest = {
    studentName: body.studentName,
    subject: isNonEmptyString(body.subject) ? body.subject : "",
    className: isNonEmptyString(body.className) ? body.className : "",
    attendanceRate: body.attendanceRate,
    homeworkPoints: body.homeworkPoints,
    quizAverage: body.quizAverage,
    tpLevel: body.tpLevel,
    language: isLanguage(body.language) ? body.language : "bm",
  };

  if (
    payload.tpLevel !== null &&
    (payload.tpLevel < 1 || payload.tpLevel > 6 || !Number.isInteger(payload.tpLevel))
  ) {
    return NextResponse.json(
      { error: "tpLevel must be an integer between 1 and 6, or null." },
      { status: 400 },
    );
  }

  const userMessage = [
    `Student name: ${payload.studentName}`,
    `Subject: ${payload.subject || "(not stated)"}`,
    `Class: ${payload.className || "(not stated)"}`,
    `Attendance rate: ${describe(payload.attendanceRate, "%")}`,
    `Homework points (total): ${describe(payload.homeworkPoints)}`,
    `Quiz/exam average: ${describe(payload.quizAverage, "%")}`,
    `Latest TP level: ${payload.tpLevel === null ? "(not set)" : `TP${payload.tpLevel}`}`,
    `Language: ${payload.language === "en" ? "English" : "Bahasa Melayu"}`,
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
          temperature: 0.5,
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
    if (!parsed || !isRecord(parsed) || !isNonEmptyString(parsed.ulasan)) {
      return NextResponse.json(
        { error: "AI returned malformed JSON that could not be parsed." },
        { status: 502 },
      );
    }

    return NextResponse.json({ ulasan: parsed.ulasan });
  } catch (err) {
    console.error("ai-ulasan error:", err);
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
