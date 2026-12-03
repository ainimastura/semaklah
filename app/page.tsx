"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  BookMarked,
  CalendarCheck2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  ClipboardList,
  Copy,
  LoaderCircle,
  MessageCircle,
  Plus,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase";
import PlannerCard from "@/components/ui/PlannerCard";
import SlideOverDrawer from "@/components/ui/SlideOverDrawer";
import Student360Drawer from "@/components/Student360Drawer";

interface ClassDraft {
  name: string;
  students: string[];
}

interface FormDraft {
  name: string;
  classes: ClassDraft[];
}

interface SubjectDraft {
  name: string;
  forms: FormDraft[];
}

interface ClassRow {
  id: string;
  name: string;
  students: { id: string; full_name: string }[];
}

interface FormRow {
  id: string;
  name: string;
  classes: ClassRow[];
}

interface SubjectRow {
  id: string;
  name: string;
  forms: FormRow[];
}

interface AttentionEntry {
  studentId: string;
  studentName: string;
  className: string;
  subjectName: string;
  reasons: string[];
}

interface QuickLogAttendance {
  class_id: string;
  subject_id: string;
  date: string;
  absent_student_ids: string[];
}

interface QuickLogHomework {
  class_id: string;
  subject_id: string;
  title: string;
  due_date: string | null;
}

interface QuickLogResult {
  attendance: QuickLogAttendance | null;
  homework: QuickLogHomework | null;
}

const SAMPLE_QUICK_LOG =
  "Semua murid 1 Bestari hadir hari ini kecuali Aina Sofea dan Lim Wei Jie tak datang, dan tolong buat homework Bab 3 Latihan Pengukuhan due esok";

function getErrorMessage(body: unknown, fallback: string) {
  if (
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "string"
  ) {
    return body.error;
  }
  return fallback;
}

const SAMPLE_WHATSAPP_LIST = `Salam cikgu, ni senarai murid Science tahun ni 👇

Sains Tingkatan 1:
1 Bestari
1. Aina Sofea binti Rahman
2. Nur Aisyah binti Osman
3. Daniel Aiman bin Ahmad Fauzi
4. Muhammad Harith bin Rosli
5. Kavitha a/p Selvam
6. Amani binti Zulkifli

2 Cekap
1) Lim Wei Jie
2) Tan Mei Ling
3) Muhammad Aqil bin Bakar
4. Sarala a/p Muthu
5) Khoo Zi Yang

Matematik KSSM — Tingkatan 2
2 Amanah
1. Ahmad Zharif bin Azlan
2. Puteri Nur Alia binti Kamarudin
3. Viknesh a/l Anbarasan
4. Wong Hui Ying
5. Farid Irfan bin Che Hassan
6. Nur Danial bin Sulaiman

2 Bakti
3. Thivya a/p Raj
4. Muhammad Irfan Danish bin Yusof
1. Alya Maisara binti Hamid
2. Raman a/l Chander

Bahasa Melayu 3 Dinamik
1. Siti Nurhaliza binti Salleh
2. Praveen a/l Kumaran
3. Amir Hakim bin Shahadan
4. Chong Xin Yi
5. Nur Ain Sofiya binti Abdullah
6. Gobind Raj s/o Param

sains tingkatan 3 - 3 Harapan
1. Ilhan Afiq bin Daud
2. Thanusha a/p Muniandy
3. Muhammad Asyraf bin Ismail
4. Lee Jia Xuan
5. Nur Syafinaz binti Rahim

3 Iltizam
1) Arvind a/l Selvaraj
2) Muhammad Zulhilmi bin Zaini
3. Tan Hui Min
4. Balqis binti Nasir`;

const QUICK_ACTIONS = [
  { href: "/homework", label: "Homework", icon: ClipboardList },
  { href: "/attendance", label: "Attendance", icon: CalendarCheck2 },
  { href: "/assessments", label: "Quiz & Exam", icon: ClipboardCheck },
  { href: "/materials", label: "Materials", icon: BookMarked },
  { href: "/ranking", label: "Rank & TP", icon: Trophy },
];

export default function Home() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [teacherId, setTeacherId] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [expandedClassIds, setExpandedClassIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [studentInputs, setStudentInputs] = useState<Record<string, string>>({});
  const [studentErrors, setStudentErrors] = useState<Record<string, string>>({});
  const [savingClassId, setSavingClassId] = useState<string | null>(null);
  const [deletingStudentId, setDeletingStudentId] = useState<string | null>(null);
  const [deletingClassId, setDeletingClassId] = useState<string | null>(null);
  const [deletingSubjectId, setDeletingSubjectId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rawText, setRawText] = useState("");
  const [draft, setDraft] = useState<SubjectDraft[] | null>(null);
  const [setupError, setSetupError] = useState("");
  const [setupStep, setSetupStep] = useState<"paste" | "preview">("paste");
  const [processing, setProcessing] = useState(false);

  // Student 360° + Needs Attention
  const [attention, setAttention] = useState<AttentionEntry[]>([]);
  const [attentionLoading, setAttentionLoading] = useState(false);
  const [student360, setStudent360] = useState<{
    studentId: string;
    studentName: string;
    className: string;
    subjectId: string;
  } | null>(null);

  // AI Quick Log
  const [quickLogText, setQuickLogText] = useState("");
  const [quickLogParsing, setQuickLogParsing] = useState(false);
  const [quickLogError, setQuickLogError] = useState("");
  const [quickLogResult, setQuickLogResult] = useState<QuickLogResult | null>(
    null,
  );
  const [quickLogSaving, setQuickLogSaving] = useState(false);
  const [quickLogNotice, setQuickLogNotice] = useState("");

  // AI Guru Ganti & Pelan Intervensi drawer
  const [briefDrawerOpen, setBriefDrawerOpen] = useState(false);
  const [briefClassId, setBriefClassId] = useState("");
  const [briefMode, setBriefMode] = useState<"guru_ganti" | "intervensi">(
    "guru_ganti",
  );
  const [briefLang, setBriefLang] = useState<"bm" | "en">("bm");
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState("");
  const [briefText, setBriefText] = useState<string | null>(null);
  const [briefCopied, setBriefCopied] = useState(false);

  const loadSubjects = useCallback(async (id: string) => {
    setFetchError("");
    const { data, error } = await supabase
      .from("subjects")
      .select(
        "id, name, forms(id, name, classes(id, name, students(id, full_name)))",
      )
      .eq("teacher_id", id)
      .order("name");

    if (error) {
      setFetchError("We couldn’t load your classes just now. Please try again.");
      setSubjects([]);
      return;
    }

    setSubjects((data ?? []) as SubjectRow[]);
  }, [supabase]);

  /**
   * Scans existing records (zero new tables) and flags students who:
   *   - have attendance below 80% (with at least 1 recorded session)
   *   - have 2+ unsubmitted homeworks
   *   - have a latest TP of TP1 or TP2
   */
  const loadAttention = useCallback(async (subjectsList: SubjectRow[]) => {
    const classEntries = subjectsList.flatMap((subject) =>
      subject.forms.flatMap((form) =>
        form.classes.map((cls) => ({
          classId: cls.id,
          className: cls.name,
          subjectId: subject.id,
          subjectName: subject.name,
          studentIds: cls.students.map((student) => student.id),
          students: cls.students,
        })),
      ),
    );
    if (classEntries.length === 0) {
      setAttention([]);
      return;
    }

    setAttentionLoading(true);
    try {
      const allClassIds = classEntries.map((entry) => entry.classId);
      const [hwRes, attSessRes, tpSessRes] = await Promise.all([
        supabase
          .from("homeworks")
          .select("id, class_id")
          .in("class_id", allClassIds),
        supabase
          .from("attendance_sessions")
          .select("id, class_id")
          .in("class_id", allClassIds),
        supabase
          .from("tp_sessions")
          .select("id, class_id, log_date")
          .in("class_id", allClassIds)
          .order("log_date", { ascending: false }),
      ]);

      const hwIds = ((hwRes.data ?? []) as { id: string; class_id: string }[]).map((r) => r.id);
      const attSessIds = ((attSessRes.data ?? []) as { id: string }[]).map((r) => r.id);
      const tpSessIds = ((tpSessRes.data ?? []) as { id: string; class_id: string; log_date: string }[]).map((r) => r.id);

      // Homework submissions for the class homework ids.
      const hwSubPromise = hwIds.length
        ? supabase
            .from("homework_submissions")
            .select("student_id, homework_id, marks_awarded, is_completed")
            .in("homework_id", hwIds)
        : Promise.resolve({ data: [] as { student_id: string; homework_id: string; marks_awarded: number | null; is_completed: boolean | null }[], error: null });
      const attRecPromise = attSessIds.length
        ? supabase
            .from("attendance_records")
            .select("student_id, session_id, is_present")
            .in("session_id", attSessIds)
        : Promise.resolve({ data: [] as { student_id: string; session_id: string; is_present: boolean | null }[], error: null });
      const tpRecPromise = tpSessIds.length
        ? supabase
            .from("tp_student_records")
            .select("student_id, tp_session_id, tp_value")
            .in("tp_session_id", tpSessIds)
        : Promise.resolve({ data: [] as { student_id: string; tp_session_id: string; tp_value: number }[], error: null });

      const [hwSubRes, attRecRes, tpRecRes] = await Promise.all([
        hwSubPromise,
        attRecPromise,
        tpRecPromise,
      ]);

      if (hwSubRes.error || attRecRes.error || tpRecRes.error) {
        setAttention([]);
        setAttentionLoading(false);
        return;
      }

      // Index per class.
      const hwIdsByClass = new Map<string, Set<string>>();
      for (const row of (hwRes.data ?? []) as { id: string; class_id: string }[]) {
        const set = hwIdsByClass.get(row.class_id) ?? new Set<string>();
        set.add(row.id);
        hwIdsByClass.set(row.class_id, set);
      }
      const attSessIdsByClass = new Map<string, Set<string>>();
      for (const row of (attSessRes.data ?? []) as { id: string; class_id: string }[]) {
        const set = attSessIdsByClass.get(row.class_id) ?? new Set<string>();
        set.add(row.id);
        attSessIdsByClass.set(row.class_id, set);
      }
      const tpSessionOrder = new Map<string, number>();
      (tpSessRes.data ?? []).forEach(
        (row: { id: string; class_id: string; log_date: string }, index: number) => {
          tpSessionOrder.set(row.id, index);
        },
      );
      const tpSessClass = new Map<string, string>();
      for (const row of (tpSessRes.data ?? []) as { id: string; class_id: string }[]) {
        tpSessClass.set(row.id, row.class_id);
      }

      // Per student aggregates keyed by studentId.
      const submittedHwByStudent = new Map<string, Set<string>>();
      for (const row of hwSubRes.data ?? []) {
        if ((row.marks_awarded ?? 0) >= 1 || row.is_completed) {
          const set = submittedHwByStudent.get(row.student_id) ?? new Set<string>();
          set.add(row.homework_id);
          submittedHwByStudent.set(row.student_id, set);
        }
      }
      const attByStudent = new Map<string, { present: number; total: number }>();
      for (const row of attRecRes.data ?? []) {
        const tally = attByStudent.get(row.student_id) ?? { present: 0, total: 0 };
        tally.total += 1;
        if (row.is_present === true) tally.present += 1;
        attByStudent.set(row.student_id, tally);
      }
      const latestTpByStudent = new Map<string, number>();
      for (const row of [...(tpRecRes.data ?? [])].sort(
        (a, b) =>
          (tpSessionOrder.get(a.tp_session_id) ?? 0) -
          (tpSessionOrder.get(b.tp_session_id) ?? 0),
      )) {
        latestTpByStudent.set(row.student_id, row.tp_value);
      }

      const flagged: AttentionEntry[] = [];
      for (const classEntry of classEntries) {
        for (const student of classEntry.students) {
          const reasons: string[] = [];

          const tally = attByStudent.get(student.id);
          if (tally && tally.total > 0) {
            const rate = Math.round((tally.present / tally.total) * 100);
            if (rate < 80) reasons.push(`${rate}% attendance`);
          }

          const classHwIds = hwIdsByClass.get(classEntry.classId);
          if (classHwIds && classHwIds.size > 0) {
            const submitted = submittedHwByStudent.get(student.id);
            const missing = [...classHwIds].filter(
              (hwId) => !submitted?.has(hwId),
            ).length;
            if (missing >= 2) reasons.push(`${missing} missing HW`);
          }

          const latestTp = latestTpByStudent.get(student.id);
          if (latestTp === 1 || latestTp === 2) {
            reasons.push(`TP${latestTp}`);
          }

          if (reasons.length > 0) {
            flagged.push({
              studentId: student.id,
              studentName: student.full_name,
              className: classEntry.className,
              subjectName: classEntry.subjectName,
              reasons,
            });
          }
        }
      }

      flagged.sort((a, b) => b.reasons.length - a.reasons.length ||
        a.studentName.localeCompare(b.studentName));
      setAttention(flagged);
    } finally {
      setAttentionLoading(false);
    }
  }, [supabase]);

  /** Flattens the subject tree into the roster context for ai-quick-log. */
  const buildQuickLogContext = useCallback(() => {
    return subjects.flatMap((subject) =>
      subject.forms.flatMap((form) =>
        form.classes.map((cls) => ({
          class_id: cls.id,
          class_name: cls.name,
          subject_id: subject.id,
          subject_name: subject.name,
          students: cls.students.map((student) => ({
            id: student.id,
            name: student.full_name,
          })),
        })),
      ),
    );
  }, [subjects]);

  async function handleQuickLogParse() {
    if (!quickLogText.trim()) {
      setQuickLogError("Type or paste a sentence first.");
      return;
    }
    const classes = buildQuickLogContext();
    if (classes.length === 0) {
      setQuickLogError("Add your classes and students first.");
      return;
    }

    setQuickLogParsing(true);
    setQuickLogError("");
    setQuickLogResult(null);
    setQuickLogNotice("");
    try {
      const response = await fetch("/api/ai-quick-log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: quickLogText,
          classes,
          today: new Date().toISOString().slice(0, 10),
        }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body?.error ?? "AI request failed.");
      }
      setQuickLogResult(body as QuickLogResult);
    } catch (error) {
      setQuickLogError(
        error instanceof Error
          ? error.message
          : "We couldn’t read that sentence. Please try again.",
      );
    } finally {
      setQuickLogParsing(false);
    }
  }

  /** Resolves display info for a matched class/subject in a quick-log action. */
  function quickLogClassInfo(classId: string, subjectId: string) {
    for (const subject of subjects) {
      for (const form of subject.forms) {
        for (const cls of form.classes) {
          if (cls.id === classId) {
            const subjectMatch =
              subjectId === subject.id || subjectId === ""
                ? subject
                : undefined;
            return {
              className: cls.name,
              subjectName: subjectMatch?.name ?? subject.name,
              students: cls.students,
            };
          }
        }
      }
    }
    return null;
  }

  async function handleQuickLogConfirm() {
    if (!quickLogResult || !teacherId) return;
    setQuickLogSaving(true);
    setQuickLogError("");
    setQuickLogNotice("");
    try {
      const done: string[] = [];

      const attendance = quickLogResult.attendance;
      if (attendance) {
        const info = quickLogClassInfo(
          attendance.class_id,
          attendance.subject_id,
        );
        if (!info) throw new Error("The matched class no longer exists.");

        const time = `${String(new Date().getHours()).padStart(2, "0")}:${String(
          new Date().getMinutes(),
        ).padStart(2, "0")}`;

        const { data: session, error: sessionError } = await supabase
          .from("attendance_sessions")
          .insert({
            class_id: attendance.class_id,
            session_date: attendance.date,
            session_time: time,
          })
          .select("id")
          .single();
        if (sessionError) throw sessionError;

        const absentIds = new Set(attendance.absent_student_ids);
        const roster = info.students.map((student) => ({
          session_id: session.id,
          student_id: student.id,
          is_present: !absentIds.has(student.id),
        }));
        if (roster.length > 0) {
          const { error: recordsError } = await supabase
            .from("attendance_records")
            .upsert(roster, { onConflict: "session_id,student_id" });
          if (recordsError) throw recordsError;
        }

        done.push(
          `attendance for ${info.className} (${attendance.date}) logged — ${roster.length - absentIds.size} present, ${absentIds.size} absent`,
        );
      }

      const homework = quickLogResult.homework;
      if (homework) {
        const info = quickLogClassInfo(
          homework.class_id,
          homework.subject_id,
        );
        if (!info) throw new Error("The matched class no longer exists.");

        const { error: hwError } = await supabase.from("homeworks").insert({
          class_id: homework.class_id,
          title: homework.title,
          due_date: homework.due_date ?? null,
          pdf_url: null,
        });
        if (hwError) throw hwError;

        done.push(
          `homework “${homework.title}” for ${info.className}${homework.due_date ? ` (due ${homework.due_date})` : ""} created`,
        );
      }

      setQuickLogResult(null);
      setQuickLogText("");
      setQuickLogNotice(`Logged ${done.join(" and ")}.`);
      await loadSubjects(teacherId);
    } catch (error) {
      setQuickLogError(
        error instanceof Error
          ? `We couldn’t save that: ${error.message}`
          : "We couldn’t save that log. Please try again.",
      );
    } finally {
      setQuickLogSaving(false);
    }
  }

  /** Flat list of {classId, className, subjectId, subjectName, studentIds} for the brief drawer. */
  const briefClasses = useMemo(
    () =>
      subjects.flatMap((subject) =>
        subject.forms.flatMap((form) =>
          form.classes.map((cls) => ({
            classId: cls.id,
            className: cls.name,
            subjectId: subject.id,
            subjectName: subject.name,
            students: cls.students,
          })),
        ),
      ),
    [subjects],
  );

  interface BriefClassSnapshot {
    className: string;
    subjectName: string;
    totalStudents: number;
    attendanceRate: number | null;
    activeHomeworks: {
      title: string;
      dueDate: string | null;
      pendingCount: number;
    }[];
    quizAverage: number | null;
    flaggedStudents: {
      name: string;
      attendanceRate: number | null;
      missingHomeworks: number | null;
      quizAverage: number | null;
      latestTp: number | null;
    }[];
  }

  /**
   * Fetches the full class snapshot for the brief generator from existing
   * tables (homeworks, homework_submissions, assessments, assessment_marks,
   * attendance_sessions, attendance_records, tp_sessions, tp_student_records).
   */
  async function fetchBriefSnapshot(
    classEntry: (typeof briefClasses)[number],
  ): Promise<BriefClassSnapshot> {
    const [hwRes, asmtRes, attSessRes, tpSessRes] = await Promise.all([
      supabase
        .from("homeworks")
        .select("id, title, due_date")
        .eq("class_id", classEntry.classId),
      supabase
        .from("assessments")
        .select("id, max_score")
        .eq("class_id", classEntry.classId),
      supabase
        .from("attendance_sessions")
        .select("id")
        .eq("class_id", classEntry.classId),
      supabase
        .from("tp_sessions")
        .select("id, log_date")
        .eq("class_id", classEntry.classId)
        .order("log_date", { ascending: false }),
    ]);
    if (hwRes.error || asmtRes.error || attSessRes.error || tpSessRes.error) {
      throw new Error("We couldn’t load this class’s records. Please try again.");
    }

    const homeworks = (hwRes.data ?? []) as {
      id: string;
      title: string;
      due_date: string | null;
    }[];
    const assessments = (asmtRes.data ?? []) as {
      id: string;
      max_score: number;
    }[];
    const attSessionIds = ((attSessRes.data ?? []) as { id: string }[]).map(
      (s) => s.id,
    );
    const tpSessions = (tpSessRes.data ?? []) as { id: string; log_date: string }[];

    const studentIds = classEntry.students.map((s) => s.id);
    const empty = { data: [] as never[], error: null };
    const [hwSubRes, asmtMarkRes, attRecRes, tpRecRes] = await Promise.all([
      homeworks.length
        ? supabase
            .from("homework_submissions")
            .select("student_id, homework_id, is_completed, marks_awarded")
            .in("homework_id", homeworks.map((hw) => hw.id))
        : Promise.resolve(empty),
      assessments.length
        ? supabase
            .from("assessment_marks")
            .select("student_id, assessment_id, score")
            .in("assessment_id", assessments.map((a) => a.id))
        : Promise.resolve(empty),
      attSessionIds.length
        ? supabase
            .from("attendance_records")
            .select("student_id, session_id, is_present")
            .in("session_id", attSessionIds)
        : Promise.resolve(empty),
      tpSessions.length
        ? supabase
            .from("tp_student_records")
            .select("student_id, tp_session_id, tp_value")
            .in("tp_session_id", tpSessions.map((s) => s.id))
        : Promise.resolve(empty),
    ]);
    if (
      hwSubRes.error ||
      asmtMarkRes.error ||
      attRecRes.error ||
      tpRecRes.error
    ) {
      throw new Error("We couldn’t load this class’s records. Please try again.");
    }

    const hwSubs = (hwSubRes.data ?? []) as {
      student_id: string;
      homework_id: string;
      is_completed: boolean | null;
      marks_awarded: number | null;
    }[];
    const asmtMarks = (asmtMarkRes.data ?? []) as {
      student_id: string;
      assessment_id: string;
      score: number | null;
    }[];
    const attRecords = (attRecRes.data ?? []) as {
      student_id: string;
      session_id: string;
      is_present: boolean | null;
    }[];
    const tpRecords = (tpRecRes.data ?? []) as {
      student_id: string;
      tp_session_id: string;
      tp_value: number;
    }[];

    const studentNameById = new Map(
      classEntry.students.map((s) => [s.id, s.full_name] as const),
    );

    // Class attendance rate.
    const present = attRecords.filter((r) => r.is_present === true).length;
    const recorded = attRecords.length;
    const attendanceRate =
      recorded > 0 ? Math.round((present / recorded) * 100) : null;

    // Active homework (recent first) with pending counts.
    const activeHomeworks = homeworks
      .map((hw) => {
        const submitted = new Set(
          hwSubs
            .filter(
              (sub) =>
                sub.homework_id === hw.id &&
                ((sub.marks_awarded ?? 0) >= 1 || sub.is_completed),
            )
            .map((sub) => sub.student_id),
        );
        const pendingCount = studentIds.filter(
          (id) => !submitted.has(id),
        ).length;
        return {
          title: hw.title,
          dueDate: hw.due_date,
          pendingCount,
        };
      })
      .filter((hw) => hw.pendingCount > 0)
      .slice(0, 6);

    // Class quiz average (per-assessment percentages averaged).
    const maxById = new Map(
      assessments.map((a) => [a.id, a.max_score] as const),
    );
    let pctSum = 0;
    let pctCount = 0;
    for (const mark of asmtMarks) {
      if (mark.score === null) continue;
      const max = maxById.get(mark.assessment_id);
      if (!max || max <= 0) continue;
      pctSum += (mark.score / max) * 100;
      pctCount += 1;
    }
    const quizAverage = pctCount > 0 ? Math.round(pctSum / pctCount) : null;

    // Latest TP per student (sessions ordered desc, first record wins).
    const sessionRank = new Map(
      tpSessions.map((session, index) => [session.id, index] as const),
    );
    const latestTp = new Map<string, number>();
    for (const record of [...tpRecords].sort(
      (a, b) =>
        (sessionRank.get(a.tp_session_id) ?? 0) -
        (sessionRank.get(b.tp_session_id) ?? 0),
    )) {
      if (!latestTp.has(record.student_id)) {
        latestTp.set(record.student_id, record.tp_value);
      }
    }

    // Flagged students per the Needs Attention criteria.
    const attTally = new Map<string, { present: number; total: number }>();
    for (const row of attRecords) {
      const tally = attTally.get(row.student_id) ?? { present: 0, total: 0 };
      tally.total += 1;
      if (row.is_present === true) tally.present += 1;
      attTally.set(row.student_id, tally);
    }
    const submittedCountByStudent = new Map<string, number>();
    for (const sub of hwSubs) {
      if ((sub.marks_awarded ?? 0) >= 1 || sub.is_completed) {
        submittedCountByStudent.set(
          sub.student_id,
          (submittedCountByStudent.get(sub.student_id) ?? 0) + 1,
        );
      }
    }
    const totalHw = homeworks.length;
    const quizPctByStudent = new Map<string, number>();
    {
      const sums = new Map<string, { sum: number; count: number }>();
      for (const mark of asmtMarks) {
        if (mark.score === null) continue;
        const max = maxById.get(mark.assessment_id);
        if (!max || max <= 0) continue;
        const agg = sums.get(mark.student_id) ?? { sum: 0, count: 0 };
        agg.sum += (mark.score / max) * 100;
        agg.count += 1;
        sums.set(mark.student_id, agg);
      }
      for (const [id, agg] of sums) {
        if (agg.count > 0) quizPctByStudent.set(id, Math.round(agg.sum / agg.count));
      }
    }

    const flaggedStudents: BriefClassSnapshot["flaggedStudents"] = [];
    for (const student of classEntry.students) {
      const tally = attTally.get(student.id);
      const rate = tally && tally.total > 0
        ? Math.round((tally.present / tally.total) * 100)
        : null;
      const missingHw =
        totalHw - (submittedCountByStudent.get(student.id) ?? 0);
      const studentQuiz = quizPctByStudent.get(student.id) ?? null;
      const tp = latestTp.get(student.id) ?? null;

      const lowAttendance = rate !== null && rate < 80;
      const manyMissingHw = missingHw >= 2;
      const lowMastery =
        (studentQuiz !== null && studentQuiz < 50) || tp === 1 || tp === 2;
      if (lowAttendance || manyMissingHw || lowMastery) {
        flaggedStudents.push({
          name: studentNameById.get(student.id) ?? "",
          attendanceRate: rate,
          missingHomeworks: missingHw,
          quizAverage: studentQuiz,
          latestTp: tp,
        });
      }
    }

    return {
      className: classEntry.className,
      subjectName: classEntry.subjectName,
      totalStudents: studentIds.length,
      attendanceRate,
      activeHomeworks,
      quizAverage,
      flaggedStudents,
    };
  }

  async function generateBrief(
    classEntry: (typeof briefClasses)[number],
    mode: "guru_ganti" | "intervensi",
    language: "bm" | "en",
  ) {
    setBriefLoading(true);
    setBriefError("");
    setBriefText(null);
    setBriefCopied(false);
    try {
      const snapshot = await fetchBriefSnapshot(classEntry);
      if (snapshot.totalStudents === 0) {
        throw new Error("This class has no students yet.");
      }
      const response = await fetch("/api/ai-teacher-brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          language,
          className: snapshot.className,
          subjectName: snapshot.subjectName,
          totalStudents: snapshot.totalStudents,
          attendanceRate: snapshot.attendanceRate,
          activeHomeworks: snapshot.activeHomeworks,
          quizAverage: snapshot.quizAverage,
          flaggedStudents: snapshot.flaggedStudents,
        }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body?.error ?? "AI request failed.");
      }
      setBriefText(body.brief ?? "");
    } catch (error) {
      setBriefError(
        error instanceof Error
          ? error.message
          : "We couldn’t generate that brief. Please try again.",
      );
    } finally {
      setBriefLoading(false);
    }
  }

  function openBriefDrawer(classIdForBrief: string) {
    setBriefClassId(classIdForBrief);
    setBriefText(null);
    setBriefError("");
    setBriefCopied(false);
    setBriefDrawerOpen(true);
    const entry = briefClasses.find((item) => item.classId === classIdForBrief);
    if (entry) void generateBrief(entry, briefMode, briefLang);
  }

  function handleBriefClassChange(classIdForBrief: string) {
    if (classIdForBrief === briefClassId) return;
    const entry = briefClasses.find((item) => item.classId === classIdForBrief);
    if (!entry) return;
    setBriefClassId(classIdForBrief);
    setBriefText(null);
    setBriefError("");
    setBriefCopied(false);
    void generateBrief(entry, briefMode, briefLang);
  }

  function handleBriefModeChange(mode: "guru_ganti" | "intervensi") {
    if (mode === briefMode) return;
    const entry = briefClasses.find((item) => item.classId === briefClassId);
    if (!entry) return;
    setBriefMode(mode);
    setBriefText(null);
    setBriefError("");
    setBriefCopied(false);
    void generateBrief(entry, mode, briefLang);
  }

  function handleBriefLangChange(language: "bm" | "en") {
    if (language === briefLang) return;
    const entry = briefClasses.find((item) => item.classId === briefClassId);
    if (!entry) return;
    setBriefLang(language);
    setBriefText(null);
    setBriefError("");
    setBriefCopied(false);
    void generateBrief(entry, briefMode, language);
  }

  async function handleCopyBrief() {
    if (!briefText) return;
    try {
      await navigator.clipboard.writeText(briefText);
      setBriefCopied(true);
      window.setTimeout(() => setBriefCopied(false), 2000);
    } catch {
      setBriefError("Couldn’t copy — please select and copy manually.");
    }
  }

  function toggleClass(classId: string) {
    setExpandedClassIds((current) => {
      const next = new Set(current);
      if (next.has(classId)) next.delete(classId);
      else next.add(classId);
      return next;
    });
  }

  async function deleteClass(cls: ClassRow, subjectName: string) {
    const studentCount = cls.students.length;
    const message =
      studentCount > 0
        ? `Delete class ${cls.name} from ${subjectName}? This will also delete its ${studentCount} student${studentCount > 1 ? "s" : ""} and all their records. This can’t be undone.`
        : `Delete class ${cls.name} from ${subjectName}? This can’t be undone.`;
    if (!window.confirm(message)) return;

    setDeletingClassId(cls.id);
    setFetchError("");
    try {
      const { data, error } = await supabase
        .from("classes")
        .delete()
        .eq("id", cls.id)
        .select("id")
        .maybeSingle();

      if (error || !data) {
        setFetchError(
          error
            ? `We couldn’t delete this class: ${error.message}`
            : "This class wasn’t deleted. Please refresh and try again.",
        );
        return;
      }

      setExpandedClassIds((current) => {
        if (!current.has(cls.id)) return current;
        const next = new Set(current);
        next.delete(cls.id);
        return next;
      });
      setSubjects((current) =>
        current.map((subject) => ({
          ...subject,
          forms: subject.forms
            .map((form) => ({
              ...form,
              classes: form.classes.filter((item) => item.id !== cls.id),
            }))
            .filter((form) => form.classes.length > 0),
        })),
      );
    } catch (error) {
      setFetchError(
        error instanceof Error
          ? `We couldn’t delete this class: ${error.message}`
          : "We couldn’t delete this class. Please try again.",
      );
    } finally {
      setDeletingClassId(null);
    }
  }

  async function deleteSubject(subject: SubjectRow) {
    const classCount = subject.forms.reduce(
      (total, form) => total + form.classes.length,
      0,
    );
    const message =
      classCount > 0
        ? `Delete subject ${subject.name} and its ${classCount} class${classCount > 1 ? "es" : ""}? All students and their records under this subject will be deleted. This can’t be undone.`
        : `Delete subject ${subject.name}? This can’t be undone.`;
    if (!window.confirm(message)) return;

    setDeletingSubjectId(subject.id);
    setFetchError("");
    try {
      const { data, error } = await supabase
        .from("subjects")
        .delete()
        .eq("id", subject.id)
        .select("id")
        .maybeSingle();

      if (error || !data) {
        setFetchError(
          error
            ? `We couldn’t delete this subject: ${error.message}`
            : "This subject wasn’t deleted. Please refresh and try again.",
        );
        return;
      }

      setSubjects((current) =>
        current.filter((item) => item.id !== subject.id),
      );
    } catch (error) {
      setFetchError(
        error instanceof Error
          ? `We couldn’t delete this subject: ${error.message}`
          : "We couldn’t delete this subject. Please try again.",
      );
    } finally {
      setDeletingSubjectId(null);
    }
  }

  async function addStudent(classId: string) {
    const fullName = studentInputs[classId]?.trim() ?? "";
    if (!fullName) {
      setStudentErrors((current) => ({
        ...current,
        [classId]: "Please enter the student’s name.",
      }));
      return;
    }

    setSavingClassId(classId);
    setStudentErrors((current) => ({ ...current, [classId]: "" }));
    try {
      const { data, error } = await supabase
        .from("students")
        .insert({ class_id: classId, full_name: fullName })
        .select("id, full_name")
        .single();

      if (error) {
        setStudentErrors((current) => ({
          ...current,
          [classId]: `We couldn’t add this student: ${error.message}`,
        }));
        return;
      }

      setSubjects((current) =>
        current.map((subject) => ({
          ...subject,
          forms: subject.forms.map((form) => ({
            ...form,
            classes: form.classes.map((cls) =>
              cls.id === classId
                ? { ...cls, students: [...cls.students, data] }
                : cls,
            ),
          })),
        })),
      );
      setStudentInputs((current) => ({ ...current, [classId]: "" }));
    } catch (error) {
      setStudentErrors((current) => ({
        ...current,
        [classId]:
          error instanceof Error
            ? `We couldn’t add this student: ${error.message}`
            : "We couldn’t add this student. Please try again.",
      }));
    } finally {
      setSavingClassId(null);
    }
  }

  async function deleteStudent(
    classId: string,
    student: ClassRow["students"][number],
    className: string,
  ) {
    const confirmed = window.confirm(
      `Remove ${student.full_name} from ${className}? This will delete the student record.`,
    );
    if (!confirmed) return;

    setDeletingStudentId(student.id);
    setStudentErrors((current) => ({ ...current, [classId]: "" }));
    try {
      const { data, error } = await supabase
        .from("students")
        .delete()
        .eq("id", student.id)
        .eq("class_id", classId)
        .select("id")
        .maybeSingle();

      if (error) {
        setStudentErrors((current) => ({
          ...current,
          [classId]: `We couldn’t remove this student: ${error.message}`,
        }));
        return;
      }
      if (!data) {
        setStudentErrors((current) => ({
          ...current,
          [classId]: "This student wasn’t removed. Please refresh and try again.",
        }));
        return;
      }

      setSubjects((current) =>
        current.map((subject) => ({
          ...subject,
          forms: subject.forms.map((form) => ({
            ...form,
            classes: form.classes.map((cls) =>
              cls.id === classId
                ? {
                    ...cls,
                    students: cls.students.filter(
                      (item) => item.id !== student.id,
                    ),
                  }
                : cls,
            ),
          })),
        })),
      );
    } catch (error) {
      setStudentErrors((current) => ({
        ...current,
        [classId]:
          error instanceof Error
            ? `We couldn’t remove this student: ${error.message}`
            : "We couldn’t remove this student. Please try again.",
      }));
    } finally {
      setDeletingStudentId(null);
    }
  }

  useEffect(() => {
    let active = true;

    async function checkTeacher() {
      const { data } = await supabase.auth.getUser();
      if (!active) return;

      if (!data.user) {
        router.replace("/login");
        return;
      }

      setTeacherId(data.user.id);
      await loadSubjects(data.user.id);
      if (active) setLoading(false);
    }

    void checkTeacher();

    return () => {
      active = false;
    };
  }, [loadSubjects, router, supabase]);

  // Re-scan attention flags whenever the subject tree changes.
  useEffect(() => {
    if (subjects.length === 0) {
      setAttention([]);
      return;
    }
    void loadAttention(subjects);
  }, [subjects, loadAttention]);

  // Default the brief class selector to the first class once loaded.
  useEffect(() => {
    if (!briefClassId && briefClasses.length > 0) {
      setBriefClassId(briefClasses[0].classId);
    }
  }, [briefClasses, briefClassId]);

  function updateSubject(
    subjectIndex: number,
    update: (subject: SubjectDraft) => SubjectDraft,
  ) {
    setDraft((current) =>
      current?.map((subject, index) =>
        index === subjectIndex ? update(subject) : subject,
      ) ?? null,
    );
  }

  async function parseStudentList() {
    setProcessing(true);
    setSetupError("");
    try {
      const response = await fetch("/api/ai-setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        throw new Error(getErrorMessage(result, "We couldn’t read that list."));
      }

      if (
        typeof result !== "object" ||
        result === null ||
        !("subjects" in result) ||
        !Array.isArray(result.subjects)
      ) {
        throw new Error("The student list couldn’t be organized. Please try again.");
      }

      setDraft(result.subjects as SubjectDraft[]);
      setSetupStep("preview");
    } catch (error) {
      setSetupError(
        error instanceof Error
          ? error.message
          : "Something went wrong while reading your list. Please try again.",
      );
    } finally {
      setProcessing(false);
    }
  }

  async function saveSetup() {
    if (!teacherId) return;
    setProcessing(true);
    setSetupError("");
    try {
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = data.session?.access_token;
      if (!accessToken) {
        router.replace("/login");
        return;
      }

      const response = await fetch("/api/ai-setup/confirm", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          teacherId,
          subjects: draft?.map((subject) => ({
            ...subject,
            name: subject.name.trim(),
            forms: subject.forms.map((form) => ({
              ...form,
              name: form.name.trim(),
              classes: form.classes.map((cls) => ({
                ...cls,
                name: cls.name.trim(),
                students: cls.students
                  .map((student) => student.trim())
                  .filter(Boolean),
              })),
            })),
          })),
        }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        throw new Error(getErrorMessage(result, "We couldn’t save your classes."));
      }

      setDrawerOpen(false);
      setRawText("");
      setDraft(null);
      setSetupStep("paste");
      await loadSubjects(teacherId);
    } catch (error) {
      setSetupError(
        error instanceof Error
          ? error.message
          : "Something went wrong while saving. Please try again.",
      );
    } finally {
      setProcessing(false);
    }
  }

  function closeDrawer() {
    if (processing) return;
    setDrawerOpen(false);
    setSetupError("");
  }

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center px-4 py-16 text-stone-600">
        <LoaderCircle
          className="mr-2 h-5 w-5 animate-spin text-teal-700"
          aria-hidden="true"
        />
        Checking your planner…
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl pb-28 lg:pb-10">
      <div className="mb-8 rounded-3xl bg-teal-700 p-5 text-white shadow-sm sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-7">
        <div className="mb-4 sm:mb-0">
          <p className="mb-1 text-sm font-medium text-teal-100">
            A little less admin, a little more teaching
          </p>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
            Your classroom, all in one place.
          </h1>
        </div>
        <button
          type="button"
          onClick={() => {
            setDrawerOpen(true);
            setSetupStep("paste");
          }}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-teal-800 shadow-sm transition hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:w-auto"
        >
          <Sparkles className="h-4 w-4 text-emerald-500" aria-hidden="true" />
          ✨ AI Quick Setup — Paste Student List
        </button>
      </div>

      {subjects.length > 0 && (
        <section aria-labelledby="quick-log-heading" className="mb-8">
          <PlannerCard className="p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles
                  className="h-4 w-4 text-teal-700"
                  aria-hidden="true"
                />
                <h2
                  id="quick-log-heading"
                  className="text-sm font-bold text-stone-900"
                >
                  Quick Log with AI
                </h2>
              </div>
              <button
                type="button"
                disabled={quickLogParsing || quickLogSaving}
                onClick={() => setQuickLogText(SAMPLE_QUICK_LOG)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-semibold text-stone-500 transition hover:border-teal-300 hover:bg-teal-50/60 hover:text-teal-800 disabled:opacity-50"
              >
                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Fill Sample Command
              </button>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={quickLogText}
                onChange={(event) => {
                  setQuickLogText(event.target.value);
                  setQuickLogResult(null);
                  setQuickLogError("");
                  setQuickLogNotice("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void handleQuickLogParse();
                  }
                }}
                placeholder="e.g. Semua murid 1 Bestari hadir hari ini kecuali Ali, dan set homework Bab 3 esok"
                aria-label="Quick log sentence"
                className="min-h-12 min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-3.5 text-sm text-stone-800 outline-none placeholder:text-stone-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              />
              <button
                type="button"
                onClick={() => void handleQuickLogParse()}
                disabled={quickLogParsing || !quickLogText.trim()}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {quickLogParsing ? (
                  <LoaderCircle
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                )}
                {quickLogParsing ? "Reading…" : "Log it"}
              </button>
            </div>

            {quickLogError && (
              <p
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                {quickLogError}
              </p>
            )}

            {quickLogNotice && (
              <p className="mt-3 flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2.5 text-sm font-medium text-teal-800">
                <CheckCircle2
                  className="h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                {quickLogNotice}
              </p>
            )}

            {quickLogResult && (
              <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50/50 p-4">
                <p className="mb-3 text-sm font-bold text-stone-900">
                  Confirm before saving
                </p>
                <div className="space-y-3">
                  {quickLogResult.attendance && (
                    <div className="rounded-lg border border-stone-200 bg-white p-3">
                      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-teal-700">
                        <CalendarClock
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        Attendance
                      </p>
                      {(() => {
                        const info = quickLogClassInfo(
                          quickLogResult.attendance.class_id,
                          quickLogResult.attendance.subject_id,
                        );
                        const absentIds = new Set(
                          quickLogResult.attendance.absent_student_ids,
                        );
                        const absentees = (info?.students ?? []).filter(
                          (student) => absentIds.has(student.id),
                        );
                        return (
                          <div className="mt-1.5 text-sm text-stone-700">
                            <p>
                              <span className="font-semibold">
                                {info?.className ?? "Unknown class"}
                              </span>{" "}
                              ({info?.subjectName ?? "–"}) ·{" "}
                              {quickLogResult.attendance.date}
                            </p>
                            <p className="mt-1 text-xs">
                              {info && info.students.length > 0
                                ? absentees.length === 0
                                  ? "All students present"
                                  : `Absent (${absentees.length}): ${absentees
                                      .map((s) => s.full_name)
                                      .join(", ")}`
                                : "No students in this class"}
                            </p>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {quickLogResult.homework && (
                    <div className="rounded-lg border border-stone-200 bg-white p-3">
                      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-teal-700">
                        <ClipboardList
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        Homework
                      </p>
                      {(() => {
                        const info = quickLogClassInfo(
                          quickLogResult.homework.class_id,
                          quickLogResult.homework.subject_id,
                        );
                        return (
                          <div className="mt-1.5 text-sm text-stone-700">
                            <p className="font-semibold">
                              {quickLogResult.homework.title}
                            </p>
                            <p className="mt-1 text-xs">
                              {info?.className ?? "Unknown class"} (
                              {info?.subjectName ?? "–"})
                              {quickLogResult.homework.due_date
                                ? ` · due ${quickLogResult.homework.due_date}`
                                : " · no due date"}
                            </p>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      disabled={quickLogSaving}
                      onClick={() => {
                        setQuickLogResult(null);
                        setQuickLogError("");
                      }}
                      className="inline-flex min-h-10 items-center rounded-xl border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-600 transition hover:bg-stone-50 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={quickLogSaving}
                      onClick={() => void handleQuickLogConfirm()}
                      className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:cursor-wait disabled:opacity-50"
                    >
                      {quickLogSaving ? (
                        <LoaderCircle
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <CheckCircle2
                          className="h-4 w-4"
                          aria-hidden="true"
                        />
                      )}
                      {quickLogSaving ? "Saving…" : "Confirm & Save"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </PlannerCard>
        </section>
      )}

      <section aria-labelledby="quick-actions-heading" className="mb-8">
        <h2
          id="quick-actions-heading"
          className="mb-3 text-sm font-semibold text-stone-500"
        >
          Quick actions
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {QUICK_ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <Link
                key={action.href}
                href={action.href}
                className="flex min-h-20 flex-col justify-center gap-1.5 rounded-2xl border border-stone-200 bg-white p-3 text-stone-900 shadow-sm transition hover:border-teal-300 hover:bg-teal-50/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 sm:min-h-24"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                  <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                </span>
                <span className="text-sm font-semibold">{action.label}</span>
              </Link>
            );
          })}
        </div>
      </section>

      {subjects.length > 0 && (
        <section aria-labelledby="needs-attention-heading" className="mb-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2
              id="needs-attention-heading"
              className="text-sm font-semibold text-stone-500"
            >
              Needs attention
            </h2>
            <div className="flex items-center gap-2">
              {briefClasses.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={briefClassId}
                    onChange={(event) =>
                      briefDrawerOpen
                        ? handleBriefClassChange(event.target.value)
                        : setBriefClassId(event.target.value)
                    }
                    aria-label="Class for AI brief"
                    className="min-h-9 rounded-lg border border-stone-300 bg-white px-2 text-xs font-semibold text-stone-700 shadow-sm focus:border-teal-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30"
                  >
                    {briefClasses.map((item) => (
                      <option key={item.classId} value={item.classId}>
                        {item.className} · {item.subjectName}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => openBriefDrawer(briefClassId || briefClasses[0].classId)}
                    disabled={briefLoading}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-teal-700 px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    Guru Ganti &amp; Intervensi
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => void loadAttention(subjects)}
                disabled={attentionLoading}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-semibold text-stone-500 transition hover:border-teal-300 hover:bg-teal-50/60 hover:text-teal-800 disabled:opacity-50"
              >
                {attentionLoading ? (
                  <LoaderCircle
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {attentionLoading ? "Checking…" : "Refresh"}
              </button>
            </div>
          </div>
          <PlannerCard className="p-4 sm:p-5">
            {attentionLoading && attention.length === 0 ? (
              <p className="flex items-center gap-2 py-2 text-sm text-stone-500">
                <LoaderCircle
                  className="h-4 w-4 animate-spin text-teal-700"
                  aria-hidden="true"
                />
                Scanning your classes…
              </p>
            ) : attention.length === 0 ? (
              <div className="flex items-center gap-3 py-2">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                  <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-bold text-stone-900">
                    All students on track
                  </p>
                  <p className="text-xs text-stone-500">
                    No attendance, homework, or TP concerns detected.
                  </p>
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-stone-100">
                {attention.map((entry) => (
                  <li key={`${entry.studentId}-${entry.className}`}>
                    <button
                      type="button"
                      onClick={() =>
                        setStudent360({
                          studentId: entry.studentId,
                          studentName: entry.studentName,
                          className: entry.className,
                          subjectId: "",
                        })
                      }
                      className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl px-2 py-2.5 text-left transition hover:bg-teal-50/50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-700 sm:px-3"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-stone-900">
                          {entry.studentName}
                        </span>
                        <span className="text-xs text-stone-500">
                          {entry.className} · {entry.subjectName}
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        {entry.reasons.map((reason) => (
                          <span
                            key={reason}
                            className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                              reason.startsWith("TP")
                                ? "bg-amber-100 text-amber-800"
                                : reason.endsWith("attendance")
                                  ? "bg-rose-100 text-rose-700"
                                  : "bg-orange-100 text-orange-800"
                            }`}
                          >
                            {reason}
                          </span>
                        ))}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </PlannerCard>
        </section>
      )}

      <section aria-labelledby="classes-heading">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-stone-500">Your planner</p>
            <h2
              id="classes-heading"
              className="mt-1 text-2xl font-bold tracking-tight text-stone-900"
            >
              My Classes
            </h2>
          </div>
          {subjects.length > 0 && (
            <span className="rounded-full bg-teal-50 px-3 py-1 text-sm font-semibold text-teal-800">
              {subjects.reduce(
                (total, subject) =>
                  total +
                  subject.forms.reduce(
                    (formTotal, form) => formTotal + form.classes.length,
                    0,
                  ),
                0,
              )}{" "}
              classes
            </span>
          )}
        </div>

        {loading ? (
          <div className="flex min-h-48 items-center justify-center text-stone-500">
            <LoaderCircle
              className="mr-2 h-5 w-5 animate-spin text-teal-700"
              aria-hidden="true"
            />
            Loading your classes…
          </div>
        ) : fetchError ? (
          <PlannerCard className="p-5">
            <div className="flex items-start gap-3 text-rose-700">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">{fetchError}</p>
                <button
                  type="button"
                  onClick={() => teacherId && void loadSubjects(teacherId)}
                  className="mt-2 min-h-10 font-semibold text-teal-800 underline underline-offset-2"
                >
                  Try again
                </button>
              </div>
            </div>
          </PlannerCard>
        ) : subjects.length === 0 ? (
          <PlannerCard className="flex flex-col items-center px-6 py-12 text-center sm:py-16">
            <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
              <Users className="h-7 w-7" aria-hidden="true" />
            </span>
            <h3 className="text-lg font-bold text-stone-900">
              Your classes will feel right at home here
            </h3>
            <p className="mt-2 max-w-md text-sm leading-6 text-stone-600">
              Paste your class list and let AI organize the subjects, forms,
              classes, and students for you.
            </p>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="mt-5 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-bold text-white transition hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Try AI Quick Setup
            </button>
          </PlannerCard>
        ) : (
          <div className="space-y-5">
            {subjects.map((subject) => (
              <PlannerCard key={subject.id} className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4 sm:px-6">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                      Subject
                    </p>
                    <h3 className="mt-1 text-lg font-bold text-stone-900">
                      {subject.name}
                    </h3>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete subject ${subject.name}`}
                    title={`Delete subject ${subject.name}`}
                    disabled={deletingSubjectId === subject.id}
                    onClick={() => void deleteSubject(subject)}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-stone-500 transition hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-wait disabled:opacity-50"
                  >
                    {deletingSubjectId === subject.id ? (
                      <LoaderCircle
                        className="h-5 w-5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Trash2 className="h-5 w-5" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <div className="space-y-5 p-4 sm:p-6">
                  {subject.forms.map((form) => (
                    <section key={form.id} aria-label={form.name}>
                      <h4 className="mb-3 text-sm font-semibold text-stone-600">
                        {form.name}
                      </h4>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {form.classes.map((cls) => {
                          const isExpanded = expandedClassIds.has(cls.id);
                          const isSaving = savingClassId === cls.id;
                          const isDeletingClass = deletingClassId === cls.id;

                          return (
                            <PlannerCard
                              key={cls.id}
                              className="overflow-hidden"
                            >
                              <div className="flex items-stretch">
                                <button
                                  type="button"
                                  aria-expanded={isExpanded}
                                  aria-controls={`roster-${cls.id}`}
                                  onClick={() => toggleClass(cls.id)}
                                  className="flex min-h-16 min-w-0 flex-1 items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-teal-50/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-700"
                                >
                                  <span className="min-w-0">
                                    <span className="block truncate font-semibold text-stone-900">
                                      {cls.name}
                                    </span>
                                    <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-stone-600">
                                      <Users
                                        className="h-3.5 w-3.5 text-emerald-600"
                                        aria-hidden="true"
                                      />
                                      {cls.students.length} students
                                    </span>
                                  </span>
                                  {isExpanded ? (
                                    <ChevronUp
                                      className="h-5 w-5 shrink-0 text-teal-700"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <ChevronDown
                                      className="h-5 w-5 shrink-0 text-stone-500"
                                      aria-hidden="true"
                                    />
                                  )}
                                </button>
                                <div className="flex shrink-0 items-center pr-1.5">
                                  <button
                                    type="button"
                                    aria-label={`Delete class ${cls.name}`}
                                    title={`Delete class ${cls.name}`}
                                    disabled={isDeletingClass}
                                    onClick={() =>
                                      void deleteClass(cls, subject.name)
                                    }
                                    className="flex h-11 w-11 items-center justify-center rounded-lg text-stone-500 transition hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-700 disabled:cursor-wait disabled:opacity-50"
                                  >
                                    {isDeletingClass ? (
                                      <LoaderCircle
                                        className="h-4 w-4 animate-spin"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <Trash2
                                        className="h-4 w-4"
                                        aria-hidden="true"
                                      />
                                    )}
                                  </button>
                                </div>
                              </div>

                              {isExpanded && (
                                <div
                                  id={`roster-${cls.id}`}
                                  className="border-t border-stone-100 bg-[#FAF9F6] px-4 py-4"
                                >
                                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">
                                    Student roster
                                  </p>
                                  {cls.students.length > 0 ? (
                                    <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
                                      {cls.students.map((student) => (
                                        <li
                                          key={student.id}
                                          className="flex min-h-12 items-center justify-between gap-3 px-3 py-1.5"
                                        >
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setStudent360({
                                                studentId: student.id,
                                                studentName: student.full_name,
                                                className: cls.name,
                                                subjectId: subject.id,
                                              })
                                            }
                                            className="min-w-0 flex-1 truncate text-left text-sm font-medium text-stone-800 underline-offset-2 transition hover:text-teal-800 hover:underline focus-visible:outline-2 focus-visible:outline-teal-700"
                                            title={`Open 360° view for ${student.full_name}`}
                                          >
                                            {student.full_name}
                                          </button>
                                          <button
                                            type="button"
                                            aria-label={`Remove ${student.full_name}`}
                                            title={`Remove ${student.full_name}`}
                                            disabled={
                                              deletingStudentId === student.id
                                            }
                                            onClick={() =>
                                              void deleteStudent(
                                                cls.id,
                                                student,
                                                cls.name,
                                              )
                                            }
                                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-stone-500 transition hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-wait disabled:opacity-50"
                                          >
                                            {deletingStudentId === student.id ? (
                                              <LoaderCircle
                                                className="h-4 w-4 animate-spin"
                                                aria-hidden="true"
                                              />
                                            ) : (
                                              <Trash2
                                                className="h-4 w-4"
                                                aria-hidden="true"
                                              />
                                            )}
                                          </button>
                                        </li>
                                      ))}
                                    </ul>
                                  ) : (
                                    <p className="rounded-xl border border-dashed border-stone-300 bg-white px-3 py-4 text-sm text-stone-500">
                                      No students yet. Add the first student below.
                                    </p>
                                  )}

                                  <form
                                    className="mt-3 flex flex-col gap-2 sm:flex-row"
                                    onSubmit={(event) => {
                                      event.preventDefault();
                                      void addStudent(cls.id);
                                    }}
                                  >
                                    <input
                                      type="text"
                                      value={studentInputs[cls.id] ?? ""}
                                      onChange={(event) => {
                                        setStudentInputs((current) => ({
                                          ...current,
                                          [cls.id]: event.target.value,
                                        }));
                                        setStudentErrors((current) => ({
                                          ...current,
                                          [cls.id]: "",
                                        }));
                                      }}
                                      aria-label={`New student name for ${cls.name}`}
                                      placeholder="Student’s full name"
                                      maxLength={200}
                                      className="min-h-12 min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-800 outline-none placeholder:text-stone-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                                    />
                                    <button
                                      type="submit"
                                      disabled={isSaving}
                                      className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-wait disabled:opacity-60"
                                    >
                                      {isSaving ? (
                                        <LoaderCircle
                                          className="h-4 w-4 animate-spin"
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <Plus
                                          className="h-4 w-4"
                                          aria-hidden="true"
                                        />
                                      )}
                                      Add Student
                                    </button>
                                  </form>
                                  {studentErrors[cls.id] && (
                                    <p
                                      role="alert"
                                      className="mt-2 text-sm text-rose-700"
                                    >
                                      {studentErrors[cls.id]}
                                    </p>
                                  )}
                                </div>
                              )}
                            </PlannerCard>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              </PlannerCard>
            ))}
          </div>
        )}
      </section>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label="Close AI Quick Setup"
            onClick={closeDrawer}
            className="absolute inset-0 bg-stone-900/40 backdrop-blur-sm"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="setup-title"
            className="relative flex h-full w-full max-w-2xl flex-col bg-[#FAF9F6] shadow-2xl"
          >
            <header className="flex items-center justify-between border-b border-stone-200 bg-white px-5 py-4 sm:px-7">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                  Semaklah · Quick Setup
                </p>
                <h2 id="setup-title" className="mt-1 text-lg font-bold text-stone-900">
                  {setupStep === "paste" ? "Add your student list" : "Check your class list"}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Close drawer"
                className="flex h-11 w-11 items-center justify-center rounded-full text-stone-500 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-teal-700"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto p-5 sm:p-7">
              {setupStep === "paste" ? (
                <div>
                  <p className="mb-4 text-sm leading-6 text-stone-600">
                    Paste a class list, a message, or your notes. We’ll sort
                    students into subjects, forms, and classes for you.
                  </p>
                  <label
                    htmlFor="student-list"
                    className="mb-2 block text-sm font-semibold text-stone-800"
                  >
                    Student list
                  </label>
                  <div className="mb-2 flex justify-end">
                    <button
                      type="button"
                      disabled={processing}
                      onClick={() => setRawText(SAMPLE_WHATSAPP_LIST)}
                      className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-600 transition hover:border-teal-300 hover:bg-teal-50/60 hover:text-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden="true" />
                      Fill Sample WhatsApp List
                    </button>
                  </div>
                  <textarea
                    id="student-list"
                    value={rawText}
                    onChange={(event) => setRawText(event.target.value)}
                    placeholder={"Example:\nScience — Form 1, 1 Bestari\n1. Aina binti Rahman\n2. Daniel bin Ahmad"}
                    rows={12}
                    className="w-full resize-y rounded-xl border border-stone-300 bg-white p-4 text-sm leading-6 text-stone-800 outline-none placeholder:text-stone-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                  />
                </div>
              ) : (
                <div className="space-y-4">
                  <p className="text-sm leading-6 text-stone-600">
                    Review and edit the details before saving them to your planner.
                  </p>
                  {draft?.map((subject, subjectIndex) => (
                    <PlannerCard
                      key={`subject-${subjectIndex}`}
                      className="space-y-4 p-4 sm:p-5"
                    >
                      <div className="flex items-end gap-3">
                        <label className="min-w-0 flex-1">
                          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-stone-500">
                            Subject
                          </span>
                          <input
                            value={subject.name}
                            onChange={(event) =>
                              updateSubject(subjectIndex, (current) => ({
                                ...current,
                                name: event.target.value,
                              }))
                            }
                            className="min-h-11 w-full rounded-lg border border-stone-300 px-3 text-sm font-semibold text-stone-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                          />
                        </label>
                        <button
                          type="button"
                          aria-label={`Remove ${subject.name}`}
                          onClick={() =>
                            setDraft((current) =>
                              current?.filter((_, index) => index !== subjectIndex) ?? null,
                            )
                          }
                          className="mb-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-stone-500 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                      {subject.forms.map((form, formIndex) => (
                        <div
                          key={`form-${subjectIndex}-${formIndex}`}
                          className="space-y-3 rounded-xl bg-stone-50 p-3 sm:p-4"
                        >
                          <label className="block">
                            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-stone-500">
                              Form
                            </span>
                            <input
                              value={form.name}
                              onChange={(event) =>
                                updateSubject(subjectIndex, (current) => ({
                                  ...current,
                                  forms: current.forms.map((item, index) =>
                                    index === formIndex
                                      ? { ...item, name: event.target.value }
                                      : item,
                                  ),
                                }))
                              }
                              className="min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm font-medium text-stone-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                            />
                          </label>
                          {form.classes.map((cls, classIndex) => (
                            <div
                              key={`class-${subjectIndex}-${formIndex}-${classIndex}`}
                              className="rounded-xl border border-stone-200 bg-white p-3"
                            >
                              <label className="mb-3 block">
                                <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-stone-500">
                                  Class
                                </span>
                                <input
                                  value={cls.name}
                                  onChange={(event) =>
                                    updateSubject(subjectIndex, (current) => ({
                                      ...current,
                                      forms: current.forms.map((item, fIndex) =>
                                        fIndex !== formIndex
                                          ? item
                                          : {
                                              ...item,
                                              classes: item.classes.map(
                                                (classItem, cIndex) =>
                                                  cIndex === classIndex
                                                    ? {
                                                        ...classItem,
                                                        name: event.target.value,
                                                      }
                                                    : classItem,
                                              ),
                                            },
                                      ),
                                    }))
                                  }
                                  className="min-h-11 w-full rounded-lg border border-stone-300 px-3 text-sm font-medium text-stone-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                                />
                              </label>
                              <label className="block">
                                <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-stone-500">
                                  Students · one name per line
                                </span>
                                <textarea
                                  value={cls.students.join("\n")}
                                  onChange={(event) =>
                                    updateSubject(subjectIndex, (current) => ({
                                      ...current,
                                      forms: current.forms.map((item, fIndex) =>
                                        fIndex !== formIndex
                                          ? item
                                          : {
                                              ...item,
                                              classes: item.classes.map(
                                                (classItem, cIndex) =>
                                                  cIndex === classIndex
                                                    ? {
                                                        ...classItem,
                                                        students:
                                                          event.target.value.split("\n"),
                                                      }
                                                    : classItem,
                                              ),
                                            },
                                      ),
                                    }))
                                  }
                                  rows={Math.min(Math.max(cls.students.length, 2), 8)}
                                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm leading-6 text-stone-800 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                                />
                              </label>
                            </div>
                          ))}
                        </div>
                      ))}
                    </PlannerCard>
                  ))}
                  {draft?.length === 0 && (
                    <PlannerCard className="p-5 text-center text-sm text-stone-600">
                      No subjects to save. Go back and paste a student list.
                    </PlannerCard>
                  )}
                </div>
              )}

              {setupError && (
                <p
                  role="alert"
                  className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  {setupError}
                </p>
              )}
            </div>

            <footer className="flex flex-col-reverse gap-3 border-t border-stone-200 bg-white p-5 sm:flex-row sm:justify-between sm:px-7">
              {setupStep === "preview" ? (
                <>
                  <button
                    type="button"
                    disabled={processing}
                    onClick={() => {
                      setSetupStep("paste");
                      setSetupError("");
                    }}
                    className="min-h-12 rounded-xl border border-stone-300 px-4 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                  >
                    Back to list
                  </button>
                  <button
                    type="button"
                    disabled={processing || !draft?.length}
                    onClick={() => void saveSetup()}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {processing && (
                      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                    )}
                    Save to My Classes
                  </button>
                </>
              ) : (
                <div className="flex w-full justify-end">
                  <button
                    type="button"
                    disabled={processing || !rawText.trim()}
                    onClick={() => void parseStudentList()}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                  >
                    {processing ? (
                      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    )}
                    Organize with AI
                  </button>
                </div>
              )}
            </footer>
          </section>
        </div>
      )}

      <Student360Drawer
        studentId={student360?.studentId ?? null}
        studentName={student360?.studentName ?? ""}
        className={student360?.className ?? ""}
        subjectId={student360?.subjectId || undefined}
        onClose={() => setStudent360(null)}
      />

      {/* AI Guru Ganti & Pelan Intervensi Drawer */}
      <SlideOverDrawer
        open={briefDrawerOpen}
        onClose={() => setBriefDrawerOpen(false)}
        title="Guru Ganti & Pelan Intervensi"
      >
        <div className="flex h-full flex-col gap-4 p-5">
          {/* Class & subject selector pills */}
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">
              Class
            </p>
            <div className="flex flex-wrap gap-1.5">
              {briefClasses.map((item) => {
                const isActive = item.classId === briefClassId;
                return (
                  <button
                    key={item.classId}
                    type="button"
                    onClick={() => handleBriefClassChange(item.classId)}
                    aria-pressed={isActive}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
                      isActive
                        ? "bg-teal-700 text-white shadow-sm"
                        : "border border-stone-200 bg-white text-stone-600 hover:bg-teal-50 hover:text-teal-800"
                    }`}
                  >
                    {item.className} · {item.subjectName}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mode segmented toggle */}
          <div
            role="group"
            aria-label="Brief mode"
            className="flex items-center gap-1 rounded-xl border border-stone-200 bg-white p-1 shadow-sm"
          >
            <button
              type="button"
              onClick={() => handleBriefModeChange("guru_ganti")}
              aria-pressed={briefMode === "guru_ganti"}
              className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
                briefMode === "guru_ganti"
                  ? "bg-teal-700 text-white shadow-sm"
                  : "text-stone-600 hover:bg-stone-100"
              }`}
            >
              Nota Guru Ganti
            </button>
            <button
              type="button"
              onClick={() => handleBriefModeChange("intervensi")}
              aria-pressed={briefMode === "intervensi"}
              className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
                briefMode === "intervensi"
                  ? "bg-teal-700 text-white shadow-sm"
                  : "text-stone-600 hover:bg-stone-100"
              }`}
            >
              Pelan Intervensi PBD
            </button>
          </div>

          {/* Language toggle */}
          <div
            role="group"
            aria-label="Brief language"
            className="flex items-center gap-1 rounded-xl border border-stone-200 bg-white p-1 shadow-sm"
          >
            <button
              type="button"
              onClick={() => handleBriefLangChange("bm")}
              aria-pressed={briefLang === "bm"}
              className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
                briefLang === "bm"
                  ? "bg-teal-700 text-white shadow-sm"
                  : "text-stone-600 hover:bg-stone-100"
              }`}
            >
              Bahasa Melayu
            </button>
            <button
              type="button"
              onClick={() => handleBriefLangChange("en")}
              aria-pressed={briefLang === "en"}
              className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
                briefLang === "en"
                  ? "bg-teal-700 text-white shadow-sm"
                  : "text-stone-600 hover:bg-stone-100"
              }`}
            >
              English
            </button>
          </div>

          {briefLoading && (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white py-12 text-sm text-stone-500">
              <LoaderCircle
                className="h-4 w-4 animate-spin text-teal-700"
                aria-hidden="true"
              />
              {briefMode === "guru_ganti"
                ? "Menyediakan nota guru ganti…"
                : "Menyediakan pelan intervensi…"}
            </div>
          )}

          {!briefLoading && briefError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {briefError}
            </div>
          )}

          {!briefLoading && !briefError && briefText && (
            <PlannerCard className="flex-1 overflow-auto p-4">
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-stone-800">
                {briefText}
              </p>
            </PlannerCard>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            {!briefLoading && briefText && (
              <button
                type="button"
                onClick={() => handleCopyBrief()}
                className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
                  briefCopied
                    ? "bg-teal-100 text-teal-800"
                    : "bg-teal-700 text-white hover:bg-teal-800"
                }`}
              >
                {briefCopied ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    Copy Brief
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </SlideOverDrawer>
    </div>
  );
}
