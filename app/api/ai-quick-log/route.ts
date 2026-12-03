import { NextResponse } from "next/server";

const ILMU_MODEL = process.env.ILMU_MODEL ?? "ilmu-glm-5.3";

const SYSTEM_PROMPT = `You are a helpful assistant for a Malaysian school teacher. The teacher will send ONE natural-language sentence (Bahasa Melayu, English, or Manglish) describing something they want to log, along with their list of subjects, classes, and student rosters (with IDs).

Your job is to extract structured actions from the sentence and return ONLY strict JSON with exactly this shape:

{
  "attendance": { "class_id": "string", "subject_id": "string", "date": "YYYY-MM-DD", "absent_student_ids": ["string"] } | null,
  "homework": { "class_id": "string", "subject_id": "string", "title": "string", "due_date": "YYYY-MM-DD" | null } | null
}

Rules:
1. "attendance" and "homework" are both OPTIONAL. Set a field to null when the sentence does not ask for it. A single sentence may ask for one or both.
2. Only use "class_id", "subject_id", and "student_id" values copied EXACTLY from the provided rosters. Never invent IDs.
3. Match classes by name flexibly: "1 Bestari" or "class Bestari" or "kelas 1 bestari" all match the roster class "1 Bestari". Match subjects similarly ("Sains"/"Science" → "Sains").
4. "date": default to the value given as "today" in the input when the sentence says "today"/"hari ini"/"sekarang" or states no date. Resolve relative phrases ("semalam"/"yesterday", "esok"/"tomorrow", weekday names) against that today value into YYYY-MM-DD.
5. "absent_student_ids": the IDs of students the sentence marks as ABSENT ("tak datang", "absent", "tidak hadir", "mc", on leave). Everyone else is present. Match names flexibly (partial first names, "Ali" → "Muhammad Ali bin Ismail") but PRESERVE exact full names in your reasoning. If no students are absent, return an empty array.
6. "title" for homework: the assignment title the teacher names (e.g. "Latihan 3.2", "Bab 2 exercise"). If none is clearly stated, derive a short sensible title from the sentence.
7. "due_date" for homework: resolve like rule 4. If no due date is stated or implied, use null.
8. Respond with JSON only. No markdown, no code fences, no explanations.`;

interface ClassContext {
  class_id: string;
  class_name: string;
  subject_id: string;
  subject_name: string;
  students: { id: string; name: string }[];
}

interface AttendanceAction {
  class_id: string;
  subject_id: string;
  date: string;
  absent_student_ids: string[];
}

interface HomeworkAction {
  class_id: string;
  subject_id: string;
  title: string;
  due_date: string | null;
}

interface QuickLogResult {
  attendance: AttendanceAction | null;
  homework: HomeworkAction | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isClassContext(value: unknown): value is ClassContext {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.class_id) &&
    isNonEmptyString(value.class_name) &&
    isNonEmptyString(value.subject_id) &&
    isNonEmptyString(value.subject_name) &&
    Array.isArray(value.students) &&
    value.students.every(
      (student: unknown) =>
        isRecord(student) &&
        isNonEmptyString(student.id) &&
        isNonEmptyString(student.name),
    )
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

  if (!isRecord(body) || !isNonEmptyString(body.prompt)) {
    return NextResponse.json(
      { error: "prompt is required and must be a non-empty string." },
      { status: 400 },
    );
  }
  if (!Array.isArray(body.classes) || !body.classes.every(isClassContext)) {
    return NextResponse.json(
      {
        error:
          "classes is required and must be an array of { class_id, class_name, subject_id, subject_name, students: [{ id, name }] }.",
      },
      { status: 400 },
    );
  }

  const prompt = body.prompt as string;
  const classes = body.classes as ClassContext[];
  const today = isValidDate(body.today) ? (body.today as string) : "";

  if (classes.length === 0) {
    return NextResponse.json(
      { error: "classes must contain at least one class." },
      { status: 400 },
    );
  }

  const rosterText = classes
    .map((cls) => {
      const roster = cls.students
        .map((student) => `    - ${student.name} (id: ${student.id})`)
        .join("\n");
      return `- Class "${cls.class_name}" (class_id: ${cls.class_id}), Subject "${cls.subject_name}" (subject_id: ${cls.subject_id}):\n${roster || "    (no students)"}`;
    })
    .join("\n");

  const userMessage = [
    `Today's date: ${today || "(unknown)"}`,
    "",
    "Teacher's sentence:",
    prompt,
    "",
    "Teacher's classes and rosters:",
    rosterText,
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

    const normalised = normaliseResult(parsed, classes, today);
    if (!normalised.attendance && !normalised.homework) {
      return NextResponse.json(
        {
          error:
            "We couldn’t find a matching class or action in that sentence. Try naming the class, e.g. “Kelas 1 Bestari semua hadir, Ali tak datang”.",
        },
        { status: 422 },
      );
    }

    return NextResponse.json(normalised);
  } catch (err) {
    console.error("ai-quick-log error:", err);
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

function isValidStructure(value: unknown): value is QuickLogResult {
  if (!isRecord(value)) return false;
  if (
    value.attendance !== null &&
    value.attendance !== undefined &&
    !isRecord(value.attendance)
  ) {
    return false;
  }
  if (
    value.homework !== null &&
    value.homework !== undefined &&
    !isRecord(value.homework)
  ) {
    return false;
  }
  return true;
}

/**
 * Normalises the AI output: fills defaults, validates IDs against the actual
 * roster, and returns a strictly-typed result.
 */
function normaliseResult(
  value: QuickLogResult,
  classes: ClassContext[],
  today: string,
): QuickLogResult {
  const classIds = new Set(classes.map((cls) => cls.class_id));
  const validStudentIds = new Set(
    classes.flatMap((cls) => cls.students.map((student) => student.id)),
  );

  let attendance: AttendanceAction | null = null;
  if (
    value.attendance &&
    isNonEmptyString(value.attendance.class_id) &&
    classIds.has(value.attendance.class_id)
  ) {
    attendance = {
      class_id: value.attendance.class_id,
      subject_id: value.attendance.subject_id ?? "",
      date: isValidDate(value.attendance.date)
        ? value.attendance.date
        : today,
      absent_student_ids: Array.isArray(value.attendance.absent_student_ids)
        ? value.attendance.absent_student_ids.filter((id) =>
            validStudentIds.has(id),
          )
        : [],
    };
  }

  let homework: HomeworkAction | null = null;
  if (
    value.homework &&
    isNonEmptyString(value.homework.class_id) &&
    classIds.has(value.homework.class_id) &&
    isNonEmptyString(value.homework.title)
  ) {
    homework = {
      class_id: value.homework.class_id,
      subject_id: value.homework.subject_id ?? "",
      title: value.homework.title,
      due_date: isValidDate(value.homework.due_date)
        ? value.homework.due_date
        : null,
    };
  }

  return { attendance, homework };
}
