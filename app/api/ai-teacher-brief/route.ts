import { NextResponse } from "next/server";

const ILMU_MODEL = process.env.ILMU_MODEL ?? "ilmu-glm-5.3";

const GURU_GANTI_PROMPT = `You are a helpful assistant for a Malaysian school teacher. The teacher will send a snapshot of one class (headcount, attendance rate, active homework with pending counts, quiz average, and flagged students who need closer supervision).

Your job is to write a concise, practical, WhatsApp-ready handover note for a RELIEF TEACHER (Guru Ganti) covering this class, and return ONLY strict JSON with exactly this shape:

{ "brief": "string" }

Rules:
1. The note is for a relief teacher stepping in for ONE lesson, so it must be scannable and practical — plain text with simple line breaks, ready to paste into WhatsApp. No markdown.
2. Structure it as short labelled sections, in this order:
   a. A one-line opening identifying the class and subject.
   b. Class headcount and general behaviour/attendance snapshot (use the attendance rate: mention that attendance is low if below 80%).
   c. Active homework: for each assignment, its title, due date, and how many students still have NOT submitted — instruct the relief teacher to collect or remind students about them.
   d. "Students to watch" (Murid perlu perhatian): list EVERY flagged student with a very short reason each (e.g. attendance risk, homework not submitted, weak quiz marks / TP level). Keep one line per student.
   e. A closing one-liner thanking the relief teacher.
3. You MUST include every single flagged student from the provided list. NEVER truncate, summarise, or skip any name. PRESERVE full Malaysian names exactly and intact, including connectors such as "bin", "binti", "a/l", "a/p".
4. Keep the whole note under 250 words. Be direct and warm — practical classroom language, not formal essays.
5. Write in Bahasa Melayu by default. If the request includes "language": "en", write the same style of note in English.
6. No code fences, no explanations, no extra fields. Only the JSON.`;

const INTERVENSI_PROMPT = `You are a helpful assistant for a Malaysian school teacher using the PBD (Pentaksiran Bilik Darjah) system. The teacher will send a snapshot of one class (attendance rate, active homework, quiz average, and flagged students with attendance %, missing homework count, quiz average %, and latest TP level).

Your job is to write a structured PBD remedial intervention plan (Pelan Intervensi PBD) for the flagged students, and return ONLY strict JSON with exactly this shape:

{ "brief": "string" }

Rules:
1. Group the flagged students by ROOT CAUSE, using these three groups (include a group only when at least one student belongs to it):
   a. "Kehadiran" / Absenteeism — students whose attendance % is the main concern (below 80%).
   b. "Kerja Rumah" / Incomplete homework — students with 2 or more missing homeworks.
   c. "Penguasaan / TP" / Low mastery — students with quiz average below 50% or latest TP of TP1-TP2.
   A student may appear in more than one group when multiple causes apply.
2. For EACH group include: a short heading, the list of student names (PRESERVE full Malaysian names exactly, including "bin", "binti", "a/l", "a/p"; NEVER truncate or skip any flagged student), each name with their key numbers (attendance %, missing HW, quiz avg, TP), and 2-3 CONCRETE next-step actions the teacher can take (e.g. call parents, seat in front, peer tutor pair, re-test one skill, shortened homework).
3. Then add a short "Tindakan Susulan" / Follow-up section: a simple week-by-week suggestion (week 1, week 2, week 4) to review progress, and how to re-record TP after intervention.
4. Plain text with simple line breaks and clear section headings — no markdown symbols. Keep it practical and scannable.
5. Write in Bahasa Melayu by default. If the request includes "language": "en", write the same plan in English (keep "PBD" and TP terms).
6. No code fences, no explanations, no extra fields. Only the JSON.`;

interface ActiveHomework {
  title: string;
  dueDate: string | null;
  pendingCount: number;
}

interface FlaggedStudent {
  name: string;
  attendanceRate: number | null;
  missingHomeworks: number | null;
  quizAverage: number | null;
  latestTp: number | null;
}

interface BriefRequest {
  mode: "guru_ganti" | "intervensi";
  language: "bm" | "en";
  className: string;
  subjectName: string;
  totalStudents: number;
  attendanceRate: number | null;
  activeHomeworks: ActiveHomework[];
  quizAverage: number | null;
  flaggedStudents: FlaggedStudent[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isMode(value: unknown): value is "guru_ganti" | "intervensi" {
  return value === "guru_ganti" || value === "intervensi";
}

function isLanguage(value: unknown): value is "bm" | "en" {
  return value === "bm" || value === "en";
}

function isFiniteNumberOrNull(value: unknown): value is number | null {
  return (
    value === null || (typeof value === "number" && Number.isFinite(value))
  );
}

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const match = value.match(/-?\d+(\.\d+)?/);
    if (match) {
      const parsed = Number(match[0]);
      return Number.isFinite(parsed) ? parsed : null;
    }
  }
  return null;
}

function isActiveHomework(value: unknown): value is ActiveHomework {
  return (
    isRecord(value) &&
    isNonEmptyString(value.title) &&
    (value.dueDate === null || isNonEmptyString(value.dueDate)) &&
    typeof value.pendingCount === "number" &&
    Number.isFinite(value.pendingCount)
  );
}

function isFlaggedStudent(value: unknown): value is FlaggedStudent {
  return isRecord(value) && isNonEmptyString(value.name);
}

function describe(value: number | null, suffix = ""): string {
  return value === null ? "(n/a)" : `${value}${suffix}`;
}

function buildUserMessage(payload: BriefRequest): string {
  const homeworkLines =
    payload.activeHomeworks.length > 0
      ? payload.activeHomeworks
          .map(
            (hw) =>
              `- "${hw.title}"${hw.dueDate ? ` (due ${hw.dueDate})` : " (no due date)"} — ${hw.pendingCount} student${hw.pendingCount === 1 ? "" : "s"} still pending`,
          )
          .join("\n")
      : "(none active)";

  const flaggedLines =
    payload.flaggedStudents.length > 0
      ? payload.flaggedStudents
          .map(
            (student) =>
              `- ${student.name}: attendance ${describe(student.attendanceRate, "%")}, missing homework ${describe(student.missingHomeworks)}, quiz average ${describe(student.quizAverage, "%")}, latest TP ${student.latestTp === null ? "(n/a)" : `TP${student.latestTp}`}`,
          )
          .join("\n")
      : "(no flagged students)";

  const modeLabel =
    payload.mode === "guru_ganti"
      ? "RELIEF TEACHER (Guru Ganti) HANDOVER NOTE"
      : "PBD REMEDIAL INTERVENTION PLAN (Pelan Intervensi PBD)";

  return [
    `Requested document: ${modeLabel}`,
    `Language: ${payload.language === "en" ? "English" : "Bahasa Melayu"}`,
    "",
    `Class: ${payload.className}`,
    `Subject: ${payload.subjectName}`,
    `Total students: ${payload.totalStudents}`,
    `Class attendance rate: ${describe(payload.attendanceRate, "%")}`,
    `Class quiz/exam average: ${describe(payload.quizAverage, "%")}`,
    "",
    "Active homework:",
    homeworkLines,
    "",
    `Flagged students who need closer supervision (${payload.flaggedStudents.length} total):`,
    flaggedLines,
  ].join("\n");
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

  if (!isRecord(body) || !isMode(body.mode)) {
    return NextResponse.json(
      { error: 'mode must be "guru_ganti" or "intervensi".' },
      { status: 400 },
    );
  }
  if (!isNonEmptyString(body.className)) {
    return NextResponse.json(
      { error: "className is required and must be a non-empty string." },
      { status: 400 },
    );
  }
  if (
    !Array.isArray(body.activeHomeworks) ||
    !body.activeHomeworks.every(isActiveHomework)
  ) {
    return NextResponse.json(
      {
        error:
          "activeHomeworks is required and must be an array of { title, dueDate, pendingCount }.",
      },
      { status: 400 },
    );
  }
  if (!Array.isArray(body.flaggedStudents)) {
    return NextResponse.json(
      { error: "flaggedStudents must be an array." },
      { status: 400 },
    );
  }
  if (
    !isFiniteNumberOrNull(body.attendanceRate) ||
    !isFiniteNumberOrNull(body.quizAverage)
  ) {
    return NextResponse.json(
      {
        error:
          "attendanceRate and quizAverage must be numbers or null; totalStudents must be a number.",
      },
      { status: 400 },
    );
  }

  const normalizedFlaggedStudents: FlaggedStudent[] = body.flaggedStudents
    .filter(isFlaggedStudent)
    .map((s) => ({
      name: s.name.trim(),
      attendanceRate: toNumberOrNull(s.attendanceRate),
      missingHomeworks: toNumberOrNull(s.missingHomeworks),
      quizAverage: toNumberOrNull(s.quizAverage),
      latestTp: toNumberOrNull(s.latestTp),
    }));

  const payload: BriefRequest = {
    mode: body.mode,
    language: isLanguage(body.language) ? body.language : "bm",
    className: body.className,
    subjectName: isNonEmptyString(body.subjectName) ? body.subjectName : "",
    totalStudents:
      typeof body.totalStudents === "number" && Number.isFinite(body.totalStudents)
        ? body.totalStudents
        : 0,
    attendanceRate: body.attendanceRate,
    activeHomeworks: body.activeHomeworks,
    quizAverage: body.quizAverage,
    flaggedStudents: normalizedFlaggedStudents,
  };

  if (payload.mode === "intervensi" && payload.flaggedStudents.length === 0) {
    return NextResponse.json(
      {
        error:
          "No flagged students for an intervention plan. Use guru_ganti mode or flag students first.",
      },
      { status: 422 },
    );
  }

  const systemPrompt =
    payload.mode === "guru_ganti" ? GURU_GANTI_PROMPT : INTERVENSI_PROMPT;
  const userMessage = buildUserMessage(payload);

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
            { role: "system", content: systemPrompt },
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
    if (!parsed || !isRecord(parsed) || !isNonEmptyString(parsed.brief)) {
      return NextResponse.json(
        { error: "AI returned malformed JSON that could not be parsed." },
        { status: 502 },
      );
    }

    return NextResponse.json({ brief: parsed.brief });
  } catch (err) {
    console.error("ai-teacher-brief error:", err);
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