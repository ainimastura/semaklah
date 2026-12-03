import { NextResponse } from "next/server";

const ILMU_MODEL = process.env.ILMU_MODEL ?? "ilmu-glm-5.3";

const SYSTEM_PROMPT = `You are a helpful assistant for a Malaysian school teacher. The teacher will paste unstructured text containing student names and their quiz or exam marks.

Your job is to extract each student's name and mark, and return ONLY strict JSON with exactly this shape:

{ "marks": [{ "name": "string", "score": number }] }

Rules:
1. "marks" is an array. Each entry has "name" and "score".
2. PRESERVE full Malaysian names exactly and intact, including connectors such as "bin", "binti", "a/l", "a/p" (e.g. "Muhammad Adam bin Ismail", "Lakshmi a/p Raman"). Never truncate or drop name parts.
3. STRIP numbering prefixes from names, such as "1.", "2)", "12.", "-", "*". For example "1. Ahmad 85" becomes name "Ahmad" with score 85.
4. The score is the number associated with the name in the text. Accept formats like "Ahmad 85", "Ahmad: 85", "Ahmad - 85", "85 Ahmad", tables, or lists.
5. If a name appears with no number, skip it entirely.
6. If a name appears more than once, keep the LAST score given for that name.
7. Ignore greetings, signatures, remarks, totals, averages, and any text that is not a student name with a mark.
8. Respond with JSON only. No markdown, no code fences, no explanations.`;

export async function POST(request: Request) {
  const ILMU_API_BASE_URL = process.env.ILMU_API_BASE_URL;
  const ILMU_API_KEY = process.env.ILMU_API_KEY;

  if (!ILMU_API_BASE_URL || !ILMU_API_KEY) {
    return NextResponse.json(
      { error: "AI is not configured on the server." },
      { status: 500 },
    );
  }

  let rawText: string | undefined;
  try {
    const body = await request.json();
    rawText = body?.rawText;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 },
    );
  }

  if (typeof rawText !== "string" || rawText.trim().length === 0) {
    return NextResponse.json(
      { error: "rawText is required and must be a non-empty string." },
      { status: 400 },
    );
  }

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
            { role: "user", content: rawText },
          ],
          temperature: 0.1,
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
    if (!parsed || !isValidStructure(parsed)) {
      return NextResponse.json(
        { error: "AI returned malformed JSON that could not be parsed." },
        { status: 502 },
      );
    }

    return NextResponse.json(parsed);
  } catch (err) {
    console.error("ai-marks error:", err);
    return NextResponse.json(
      { error: "Unexpected server error while processing the AI request." },
      { status: 500 },
    );
  }
}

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

interface ExtractedMarks {
  marks: { name: string; score: number }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isValidStructure(value: unknown): value is ExtractedMarks {
  if (!isRecord(value) || !Array.isArray(value.marks)) return false;
  return value.marks.every(
    (entry) =>
      isRecord(entry) &&
      typeof entry.name === "string" &&
      entry.name.trim().length > 0 &&
      typeof entry.score === "number" &&
      Number.isFinite(entry.score),
  );
}
