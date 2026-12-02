import { NextResponse } from "next/server";

const ILMU_MODEL = process.env.ILMU_MODEL ?? "ilmu-glm-5.3";

const SYSTEM_PROMPT = `You are a helpful assistant for a Malaysian school teacher. The teacher will paste unstructured text such as class lists, WhatsApp messages, or notes.

Your job is to extract the subjects, forms, classes, and students, and return ONLY strict JSON with exactly this shape:

{ "subjects": [{ "name": "string", "forms": [{ "name": "string", "classes": [{ "name": "string", "students": ["string"] }] }] }] }

Rules:
1. "subjects" is the top level. Each subject has "name" and "forms".
2. Each form has "name" and "classes". Examples of form names: "Form 1", "Tingkatan 1".
3. Each class has "name" and "students". Examples of class names: "1 Bestari", "5 Amanah".
4. "students" is an array of full student name strings.
5. PRESERVE full Malaysian names exactly and intact, including connectors such as "bin", "binti", "a/l", "a/p" (e.g. "Muhammad Adam bin Ismail", "Lakshmi a/p Raman"). Never truncate or drop name parts.
6. STRIP numbering prefixes from names, such as "1.", "2)", "12.", "-", "*". For example "1. Ahmad Zulkifli" becomes "Ahmad Zulkifli".
7. Ignore greetings, signatures, teacher remarks, phone numbers, and any non-student text.
8. If the text implies a single subject with no subject stated, use "Umum" (General) as the subject name.
9. If no form is stated, use "Unknown Form" as the form name.
10. Respond with JSON only. No markdown, no code fences, no explanations.`;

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
    const content: string | undefined = completion?.choices?.[0]?.message?.content;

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
    console.error("ai-setup error:", err);
    return NextResponse.json(
      { error: "Unexpected server error while processing the AI request." },
      { status: 500 },
    );
  }
}

/**
 * Strips markdown code fences and any leading/trailing prose, then parses
 * the JSON safely. Returns null when parsing fails.
 */
function parseJsonLoose(content: string): unknown {
  let text = content.trim();

  // Remove markdown code fences like ```json ... ``` or ``` ... ```
  text = text.replace(/```[a-zA-Z]*\s*([\s\S]*?)\s*```/g, "$1").trim();

  // Fall back to the first {...} block if the model added prose around it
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

interface ExtractedStudentList {
  name: string;
  forms: {
    name: string;
    classes: { name: string; students: string[] }[];
  }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidStructure(value: unknown): value is {
  subjects: ExtractedStudentList[];
} {
  if (!isRecord(value) || !Array.isArray(value.subjects)) return false;

  return value.subjects.every((subject: unknown) => {
    if (!isRecord(subject) || !isNonEmptyString(subject.name)) return false;
    if (!Array.isArray(subject.forms)) return false;

    return subject.forms.every((form: unknown) => {
      if (!isRecord(form) || !isNonEmptyString(form.name)) return false;
      if (!Array.isArray(form.classes)) return false;

      return form.classes.every((cls: unknown) => {
        if (!isRecord(cls) || !isNonEmptyString(cls.name)) return false;
        if (!Array.isArray(cls.students)) return false;

        return cls.students.every(
          (student: unknown) => isNonEmptyString(student),
        );
      });
    });
  });
}
