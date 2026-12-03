"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  LoaderCircle,
  Lock,
  MessageSquareText,
  Trash2,
  Trophy,
  Wand2,
} from "lucide-react";
import PlannerCard from "@/components/ui/PlannerCard";
import SlideOverDrawer from "@/components/ui/SlideOverDrawer";
import Student360Drawer from "@/components/Student360Drawer";
import { createClient } from "@/lib/supabase";
import { fetchDailyAttendance } from "@/lib/attendance";

interface SubjectRow {
  id: string;
  name: string;
  forms: { id: string; name: string; classes: { id: string; name: string }[] }[];
}

interface StudentRow {
  id: string;
  full_name: string;
}

interface RankEntry {
  student: StudentRow;
  classId: string;
  homeworkTotal: number;
  assessmentTotal: number;
  combined: number;
}

interface TpSessionRow {
  id: string;
  class_id: string;
  log_date: string;
  tp_criteria: string;
}

interface TpRecordRow {
  id: string;
  tp_session_id: string;
  student_id: string;
  tp_value: number;
}

interface TpRange {
  tp: number;
  min: number;
  max: number;
}

interface SnapshotRow {
  rank: number;
  full_name: string;
  homework: number;
  assessment: number;
  total: number;
  tp: number | null;
}

interface FinalReportRow {
  id: string;
  class_id: string;
  class_name: string;
  subject_name: string | null;
  form_name: string | null;
  snapshot_date: string;
  snapshot_at: string;
  rows: SnapshotRow[];
}

const TP_VALUES = [1, 2, 3, 4, 5, 6];

const DEFAULT_TP_RANGES: TpRange[] = [
  { tp: 1, min: 0, max: 19 },
  { tp: 2, min: 20, max: 39 },
  { tp: 3, min: 40, max: 59 },
  { tp: 4, min: 60, max: 74 },
  { tp: 5, min: 75, max: 89 },
  { tp: 6, min: 90, max: 100 },
];

function Select({
  label,
  value,
  onChange,
  disabled,
  placeholder,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder: string;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
        {label}
      </span>
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm font-medium text-stone-800 shadow-sm transition-colors focus:border-teal-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30 disabled:bg-stone-100 disabled:text-stone-400"
      >
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Badge({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "homework" | "assessment" | "combined";
}) {
  const tones = {
    homework: "bg-amber-50 text-amber-800",
    assessment: "bg-sky-50 text-sky-800",
    combined: "bg-teal-50 text-teal-800",
  } as const;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${tones[tone]}`}
    >
      {label}
      <span className="font-bold">{value}</span>
    </span>
  );
}

export default function RankingClient() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const [loading, setLoading] = useState(true);
  const [teacherId, setTeacherId] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [fetchError, setFetchError] = useState("");

  const [subjectId, setSubjectId] = useState("");
  const [formId, setFormId] = useState("");
  const [classId, setClassId] = useState("");

  const [rankEntries, setRankEntries] = useState<RankEntry[]>([]);
  const [rankingLoading, setRankingLoading] = useState(false);
  const [rankError, setRankError] = useState("");

  // Completed-homework count per student (CSV export + KPI).
  const [homeworkCompletedByStudent, setHomeworkCompletedByStudent] = useState<
    Record<string, number>
  >({});

  const [tpValues, setTpValues] = useState<Record<string, number>>({});
  const [tpSavingStudentId, setTpSavingStudentId] = useState<string | null>(
    null,
  );

  const [rangesOpen, setRangesOpen] = useState(false);
  const [tpRanges, setTpRanges] = useState<TpRange[]>(DEFAULT_TP_RANGES);
  const [applyingRanges, setApplyingRanges] = useState(false);
  const [tpNotice, setTpNotice] = useState("");
  const [tpError, setTpError] = useState("");

  const [confirmingFinalize, setConfirmingFinalize] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [deletingReportId, setDeletingReportId] = useState<string | null>(null);
  const [reports, setReports] = useState<FinalReportRow[]>([]);
  const [openReportId, setOpenReportId] = useState("");
  const [reportSort, setReportSort] = useState<"name" | "rank">("name");
  const [reportError, setReportError] = useState("");

  // AI Ulasan Guru state
  const [ulasanDrawerOpen, setUlasanDrawerOpen] = useState(false);
  const [ulasanLoading, setUlasanLoading] = useState(false);
  const [ulasanError, setUlasanError] = useState("");
  const [ulasanText, setUlasanText] = useState<string | null>(null);
  const [ulasanStudent, setUlasanStudent] = useState<RankEntry | null>(null);
  const [ulasanLang, setUlasanLang] = useState<"bm" | "en">("bm");
  const [ulasanCopied, setUlasanCopied] = useState(false);

  // Attendance rate per student (percentage) for the AI Ulasan Guru.
  const [attendanceRates, setAttendanceRates] = useState<
    Record<string, number>
  >({});

  // Student 360° drawer
  const [student360, setStudent360] = useState<{
    studentId: string;
    studentName: string;
    className: string;
    subjectId: string;
  } | null>(null);

  useEffect(() => {
    let active = true;

    void supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      if (!data.user) {
        router.replace("/login");
        return;
      }
      setTeacherId(data.user.id);
    });

    return () => {
      active = false;
    };
  }, [router, supabase]);

  useEffect(() => {
    if (!teacherId) return;

    async function load() {
      setFetchError("");
      const { data, error } = await supabase
        .from("subjects")
        .select("id, name, forms(id, name, classes(id, name))")
        .eq("teacher_id", teacherId)
        .order("name");

      if (error) {
        setFetchError("We couldn’t load your subjects just now. Please try again.");
        setSubjects([]);
        return;
      }

      setSubjects((data ?? []) as SubjectRow[]);
    }

    void load().finally(() => setLoading(false));
  }, [teacherId, supabase]);

  const selectedSubject = subjects.find((subject) => subject.id === subjectId);
  const selectedForm = selectedSubject?.forms.find((form) => form.id === formId);

  const allClasses = useMemo(
    () =>
      subjects.flatMap((subject) =>
        subject.forms.flatMap((form) =>
          form.classes.map((item) => ({
            ...item,
            subjectId: subject.id,
            formId: form.id,
          })),
        ),
      ),
    [subjects],
  );

  const scopedClasses = useMemo(() => {
    if (classId) {
      const scope = allClasses.find((item) => item.id === classId);
      return scope ? [scope] : [];
    }
    if (formId) return selectedForm?.classes ?? [];
    if (subjectId)
      return (selectedSubject?.forms ?? []).flatMap((form) => form.classes);
    return allClasses;
  }, [classId, formId, subjectId, selectedSubject, selectedForm, allClasses]);

  const scopedClassIds = useMemo(
    () => scopedClasses.map((item) => item.id),
    [scopedClasses],
  );

  const selectedClassName = classId
    ? (allClasses.find((item) => item.id === classId)?.name ?? "")
    : "";

  const loadRanking = useCallback(async () => {
    if (scopedClassIds.length === 0) {
      setRankEntries([]);
      return;
    }

    setRankingLoading(true);
    setRankError("");
    setTpNotice("");

    const [studentsResult, homeworksResult, assessmentsResult] =
      await Promise.all([
        supabase
          .from("students")
          .select("id, full_name, class_id")
          .in("class_id", scopedClassIds)
          .order("full_name"),
        supabase
          .from("homeworks")
          .select("id, class_id")
          .in("class_id", scopedClassIds),
        supabase
          .from("assessments")
          .select("id, class_id")
          .in("class_id", scopedClassIds),
      ]);

    if (studentsResult.error || homeworksResult.error || assessmentsResult.error) {
      setRankError("We couldn’t load the rankings just now. Please try again.");
      setRankingLoading(false);
      return;
    }

    const allStudents = (studentsResult.data ?? []) as (StudentRow & {
      class_id: string;
    })[];
    const homeworkIds = ((homeworksResult.data ?? []) as { id: string }[]).map(
      (item) => item.id,
    );
    const assessmentIds = ((assessmentsResult.data ?? []) as { id: string }[]).map(
      (item) => item.id,
    );

    const [homeworkMarksResult, assessmentMarksResult] = await Promise.all([
      homeworkIds.length
        ? supabase
            .from("homework_submissions")
            .select("student_id, marks_awarded, is_completed")
            .in("homework_id", homeworkIds)
        : Promise.resolve({ data: [], error: null } as const),
      assessmentIds.length
        ? supabase
            .from("assessment_marks")
            .select("student_id, score")
            .in("assessment_id", assessmentIds)
        : Promise.resolve({ data: [], error: null } as const),
    ]);

    if (homeworkMarksResult.error || assessmentMarksResult.error) {
      setRankError("We couldn’t load the rankings just now. Please try again.");
      setRankingLoading(false);
      return;
    }

    const homeworkTotals = new Map<string, number>();
    const homeworkCompleted = new Map<string, number>();
    for (const row of (homeworkMarksResult.data ?? []) as {
      student_id: string;
      marks_awarded: number | null;
      is_completed: boolean | null;
    }[]) {
      if (row.marks_awarded !== null) {
        homeworkTotals.set(
          row.student_id,
          (homeworkTotals.get(row.student_id) ?? 0) + row.marks_awarded,
        );
      }
      if (row.is_completed === true) {
        homeworkCompleted.set(
          row.student_id,
          (homeworkCompleted.get(row.student_id) ?? 0) + 1,
        );
      }
    }

    const assessmentTotals = new Map<string, number>();
    for (const row of (assessmentMarksResult.data ?? []) as {
      student_id: string;
      score: number | null;
    }[]) {
      if (row.score === null) continue;
      assessmentTotals.set(
        row.student_id,
        (assessmentTotals.get(row.student_id) ?? 0) + row.score,
      );
    }

    const entries: RankEntry[] = allStudents.map((student) => {
      const homeworkTotal = homeworkTotals.get(student.id) ?? 0;
      const assessmentTotal = assessmentTotals.get(student.id) ?? 0;
      return {
        student: { id: student.id, full_name: student.full_name },
        classId: student.class_id,
        homeworkTotal,
        assessmentTotal,
        combined: homeworkTotal + assessmentTotal,
      };
    });

    entries.sort(
      (a, b) =>
        b.combined - a.combined ||
        a.student.full_name.localeCompare(b.student.full_name),
    );

    setRankEntries(entries);
    setHomeworkCompletedByStudent(
      Object.fromEntries(homeworkCompleted.entries()),
    );
    setRankingLoading(false);
  }, [supabase, scopedClassIds]);

  const loadTpValues = useCallback(async () => {
    if (scopedClassIds.length === 0) {
      setTpValues({});
      return;
    }

    const { data: sessionsData, error: sessionsError } = await supabase
      .from("tp_sessions")
      .select("id, class_id, log_date, tp_criteria")
      .in("class_id", scopedClassIds)
      .order("log_date", { ascending: true });

    if (sessionsError) {
      setTpError("We couldn’t load TP records just now. Please try again.");
      return;
    }

    const sessions = (sessionsData ?? []) as TpSessionRow[];
    if (sessions.length === 0) {
      setTpValues({});
      return;
    }

    const sessionIds = sessions.map((session) => session.id);
    const { data: recordsData, error: recordsError } = await supabase
      .from("tp_student_records")
      .select("id, tp_session_id, student_id, tp_value")
      .in("tp_session_id", sessionIds);

    if (recordsError) {
      setTpError("We couldn’t load TP records just now. Please try again.");
      return;
    }

    // Latest record per student wins: sessions were ordered ascending by
    // date, so later rows overwrite earlier ones.
    const sessionOrder = new Map(
      sessions.map((session, index) => [session.id, index]),
    );
    const values: Record<string, number> = {};
    const records = [...((recordsData ?? []) as TpRecordRow[])].sort(
      (a, b) =>
        (sessionOrder.get(a.tp_session_id) ?? 0) -
        (sessionOrder.get(b.tp_session_id) ?? 0),
    );
    for (const record of records) {
      values[record.student_id] = record.tp_value;
    }
    setTpValues(values);
  }, [supabase, scopedClassIds]);

  // Attendance rate per student across all recorded sessions in the scoped
  // classes: present sessions / total sessions the student had a record in.
  const loadAttendanceRates = useCallback(async () => {
    if (scopedClassIds.length === 0) {
      setAttendanceRates({});
      return;
    }
    const { data: sessionsData, error: sessionsError } = await supabase
      .from("attendance_sessions")
      .select("id, class_id")
      .in("class_id", scopedClassIds);

    if (sessionsError) return;
    const sessionIds = ((sessionsData ?? []) as { id: string }[]).map(
      (s) => s.id,
    );
    if (sessionIds.length === 0) {
      setAttendanceRates({});
      return;
    }
    const { data: recordsData, error: recordsError } = await supabase
      .from("attendance_records")
      .select("student_id, is_present")
      .in("session_id", sessionIds);

    if (recordsError) return;

    const totals = new Map<string, { present: number; total: number }>();
    for (const row of (recordsData ?? []) as {
      student_id: string;
      is_present: boolean | null;
    }[]) {
      const tally = totals.get(row.student_id) ?? { present: 0, total: 0 };
      tally.total += 1;
      if (row.is_present === true) tally.present += 1;
      totals.set(row.student_id, tally);
    }

    const rates: Record<string, number> = {};
    for (const [studentId, tally] of totals) {
      if (tally.total > 0) {
        rates[studentId] = Math.round((tally.present / tally.total) * 100);
      }
    }
    setAttendanceRates(rates);
  }, [supabase, scopedClassIds]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      void loadAttendanceRates();
    });
  }, [loadAttendanceRates]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      void loadRanking();
    });
  }, [loadRanking]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      void loadTpValues();
    });
  }, [loadTpValues]);

  /** Returns today's tp_session for the class, creating it when missing. */
  async function ensureTodaySession(classIdForSession: string): Promise<string> {
    const today = new Date().toISOString().slice(0, 10);
    const { data: existing, error } = await supabase
      .from("tp_sessions")
      .select("id, class_id, log_date")
      .eq("class_id", classIdForSession)
      .eq("log_date", today)
      .limit(1);

    if (error) throw error;
    if (existing && existing.length > 0) return existing[0].id as string;

    const { data: created, error: insertError } = await supabase
      .from("tp_sessions")
      .insert({
        class_id: classIdForSession,
        log_date: today,
        tp_criteria: "TP1 - TP6",
      })
      .select("id")
      .single();

    if (insertError) throw insertError;
    return created.id;
  }

  async function saveTpValue(entry: RankEntry, tpValue: number) {
    setTpSavingStudentId(entry.student.id);
    setTpError("");
    setTpNotice("");

    const previous = tpValues[entry.student.id];
    setTpValues((current) => ({ ...current, [entry.student.id]: tpValue }));

    try {
      const sessionId = await ensureTodaySession(entry.classId);
      const { error } = await supabase.from("tp_student_records").upsert(
        {
          tp_session_id: sessionId,
          student_id: entry.student.id,
          tp_value: tpValue,
        },
        { onConflict: "tp_session_id,student_id" },
      );
      if (error) throw error;
      setTpNotice(`${entry.student.full_name} → TP${tpValue} saved.`);
    } catch {
      setTpError("We couldn’t save that TP value. Please try again.");
      setTpValues((current) => {
        const next = { ...current };
        if (previous === undefined) delete next[entry.student.id];
        else next[entry.student.id] = previous;
        return next;
      });
    } finally {
      setTpSavingStudentId(entry.student.id);
    }
  }

  function tpForScore(score: number): number | null {
    for (const range of tpRanges) {
      if (score >= range.min && score <= range.max) return range.tp;
    }
    return null;
  }

  /** Quiz/exam average (%) for Ulasan Guru: each student's assessment total
   * relative to the top scorer in the current filter (the ranking page only
   * aggregates totals, not per-assessment max scores). */
  const quizAveragesByStudent = useMemo(() => {
    const averages: Record<string, number | null> = {};
    if (rankEntries.length === 0) return averages;
    const topAssessment = Math.max(
      1,
      ...rankEntries.map((entry) => entry.assessmentTotal),
    );
    for (const entry of rankEntries) {
      averages[entry.student.id] =
        entry.assessmentTotal > 0
          ? Math.round((entry.assessmentTotal / topAssessment) * 100)
          : entry.assessmentTotal === 0
            ? 0
            : null;
    }
    return averages;
  }, [rankEntries]);

  async function handleDraftUlasan(
    entry: RankEntry,
    language: "bm" | "en",
  ) {
    setUlasanLoading(true);
    setUlasanError("");
    setUlasanText(null);
    setUlasanCopied(false);
    try {
      const className =
        scopedClasses.find((item) => item.id === entry.classId)?.name ?? "";
      const response = await fetch("/api/ai-ulasan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentName: entry.student.full_name,
          subject: selectedSubject?.name ?? "",
          className,
          attendanceRate: attendanceRates[entry.student.id] ?? null,
          homeworkPoints: entry.homeworkTotal,
          quizAverage: quizAveragesByStudent[entry.student.id] ?? null,
          tpLevel: tpValues[entry.student.id] ?? null,
          language,
        }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body?.error ?? "AI request failed.");
      }
      setUlasanText(body.ulasan ?? "");
    } catch (err) {
      setUlasanError(
        err instanceof Error
          ? err.message
          : "We couldn’t draft that ulasan. Please try again.",
      );
    } finally {
      setUlasanLoading(false);
    }
  }

  function openUlasanDrawer(entry: RankEntry) {
    setUlasanStudent(entry);
    setUlasanDrawerOpen(true);
    void handleDraftUlasan(entry, ulasanLang);
  }

  function handleUlasanLangToggle(language: "bm" | "en") {
    if (language === ulasanLang || !ulasanStudent) return;
    setUlasanLang(language);
    setUlasanCopied(false);
    void handleDraftUlasan(ulasanStudent, language);
  }

  async function handleCopyUlasan() {
    if (!ulasanText) return;
    try {
      await navigator.clipboard.writeText(ulasanText);
      setUlasanCopied(true);
      window.setTimeout(() => setUlasanCopied(false), 2000);
    } catch {
      setUlasanError("Couldn’t copy — please select and copy manually.");
    }
  }

  async function applyTpRanges() {
    if (rankEntries.length === 0) {
      setTpError("No students in the current filter to assign TP to.");
      return;
    }

    setApplyingRanges(true);
    setTpError("");
    setTpNotice("");

    try {
      const sessionIdsByClass = new Map<string, string>();
      for (const classIdForSession of new Set(
        rankEntries.map((entry) => entry.classId),
      )) {
        sessionIdsByClass.set(
          classIdForSession,
          await ensureTodaySession(classIdForSession),
        );
      }

      const rows: {
        tp_session_id: string;
        student_id: string;
        tp_value: number;
      }[] = [];
      const nextValues: Record<string, number> = { ...tpValues };
      let unmatched = 0;

      for (const entry of rankEntries) {
        const tp = tpForScore(entry.combined);
        if (tp === null) {
          unmatched += 1;
          continue;
        }
        rows.push({
          tp_session_id: sessionIdsByClass.get(entry.classId)!,
          student_id: entry.student.id,
          tp_value: tp,
        });
        nextValues[entry.student.id] = tp;
      }

      if (rows.length > 0) {
        const { error } = await supabase
          .from("tp_student_records")
          .upsert(rows, { onConflict: "tp_session_id,student_id" });
        if (error) throw error;
      }

      setTpValues(nextValues);
      setTpNotice(
        `TP assigned by score range for ${rows.length} student${
          rows.length === 1 ? "" : "s"
        }${unmatched > 0 ? ` (${unmatched} outside all ranges)` : ""}.`,
      );
    } catch {
      setTpError("We couldn’t apply the TP ranges. Please try again.");
    } finally {
      setApplyingRanges(false);
    }
  }

  const loadReports = useCallback(() => {
    if (!classId || !teacherId) {
      setReports([]);
      setOpenReportId("");
      return;
    }

    setReportError("");
    try {
      const key = `semaklah-final-reports:${teacherId}:${classId}`;
      const raw = window.localStorage.getItem(key);
      const parsed = raw ? (JSON.parse(raw) as FinalReportRow[]) : [];
      setReports(
        parsed.sort((a, b) =>
          b.snapshot_at.localeCompare(a.snapshot_at),
        ),
      );
    } catch {
      setReportError(
        "We couldn’t read the saved final spreads on this device. Please try again.",
      );
      setReports([]);
    }
  }, [classId, teacherId]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      loadReports();
    });
  }, [loadReports]);

  const openReport = reports.find((report) => report.id === openReportId) ?? null;

  const sortedReportRows = useMemo(() => {
    if (!openReport) return [];
    const rows = [...openReport.rows];
    if (reportSort === "name") {
      rows.sort((a, b) => a.full_name.localeCompare(b.full_name));
    } else {
      rows.sort((a, b) => a.rank - b.rank || a.full_name.localeCompare(b.full_name));
    }
    return rows;
  }, [openReport, reportSort]);

  async function handleFinalize() {
    if (!classId || rankEntries.length === 0 || !teacherId) return;

    setFinalizing(true);
    setTpError("");
    setReportError("");
    try {
      const snapshotRows: SnapshotRow[] = rankEntries.map((entry, index) => ({
        rank: index + 1,
        full_name: entry.student.full_name,
        homework: entry.homeworkTotal,
        assessment: entry.assessmentTotal,
        total: entry.combined,
        tp: tpValues[entry.student.id] ?? null,
      }));

      const report: FinalReportRow = {
        id: (crypto.randomUUID?.() ?? `${Date.now()}`).toString(),
        class_id: classId,
        class_name: selectedClassName,
        subject_name: selectedSubject?.name ?? null,
        form_name: selectedForm?.name ?? null,
        snapshot_date: new Date().toISOString().slice(0, 10),
        snapshot_at: new Date().toISOString(),
        rows: snapshotRows,
      };

      const key = `semaklah-final-reports:${teacherId}:${classId}`;
      const raw = window.localStorage.getItem(key);
      const existing: FinalReportRow[] = raw ? JSON.parse(raw) : [];
      window.localStorage.setItem(
        key,
        JSON.stringify([report, ...existing]),
      );

      setConfirmingFinalize(false);
      setTpNotice(
        `Official spread locked and saved on this device for Class ${selectedClassName}.`,
      );
      setOpenReportId(report.id);
      loadReports();
    } catch {
      setReportError(
        "We couldn’t save the finalized spread on this device. Please try again.",
      );
    } finally {
      setFinalizing(false);
    }
  }

  async function handleDeleteReport(report: FinalReportRow) {
    if (
      !window.confirm(
        "Remove this saved final spread snapshot? Cancel / Confirm (OK)",
      )
    ) {
      return;
    }

    setDeletingReportId(report.id);
    setReportError("");
    try {
      const key = `semaklah-final-reports:${teacherId}:${classId}`;
      const raw = window.localStorage.getItem(key);
      const existing: FinalReportRow[] = raw ? JSON.parse(raw) : [];
      const remaining = existing.filter((item) => item.id !== report.id);
      window.localStorage.setItem(key, JSON.stringify(remaining));

      const sorted = remaining.sort((a, b) =>
        b.snapshot_at.localeCompare(a.snapshot_at),
      );
      setReports(sorted);
      if (openReportId === report.id) {
        setOpenReportId(sorted[0]?.id ?? "");
      }
    } catch {
      setReportError(
        "We couldn’t remove that snapshot from this device. Please try again.",
      );
    } finally {
      setDeletingReportId(null);
    }
  }

  function downloadReportCsv(report: FinalReportRow) {
    const rows =
      reportSort === "name"
        ? [...report.rows].sort((a, b) =>
            a.full_name.localeCompare(b.full_name),
          )
        : [...report.rows].sort(
            (a, b) =>
              a.rank - b.rank || a.full_name.localeCompare(b.full_name),
          );
    const header = "Rank,Student Name,Homework,Quiz/Exam,Total,TP";
    const lines = rows.map((row) =>
      [
        row.rank,
        `"${row.full_name.replace(/"/g, '""')}"`,
        row.homework,
        row.assessment,
        row.total,
        row.tp === null ? "" : `TP${row.tp}`,
      ].join(","),
    );
    const csv = [header, ...lines].join("\n");
    const blob = new Blob([`\uFEFF${csv}`], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${report.class_name}-final-spread-${report.snapshot_date}${
      reportSort === "name" ? "-by-name" : "-by-rank"
    }.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const rankBoard = useMemo(() => {
    const board: { rank: number; entries: RankEntry[] }[] = [];
    let previousScore: number | null = null;
    for (const entry of rankEntries) {
      if (entry.combined !== previousScore) {
        const rank =
          board.reduce((sum, group) => sum + group.entries.length, 0) + 1;
        board.push({ rank, entries: [entry] });
        previousScore = entry.combined;
      } else {
        board[board.length - 1].entries.push(entry);
      }
    }
    return board;
  }, [rankEntries]);

  /** 1-click PBD/Excel CSV export of the currently filtered ranking. */
  function handleExportCsv() {
    if (rankEntries.length === 0) return;

    const header =
      "Rank,Student Name,Class,Attendance (%),Homework Completed,Homework Points,Quiz/Exam Score,Total Points,Latest TP Level";
    const lines: string[] = [];

    for (const group of rankBoard) {
      for (const entry of group.entries) {
        const className =
          scopedClasses.find((item) => item.id === entry.classId)?.name ?? "";
        const attendance = attendanceRates[entry.student.id];
        const homeworkDone = homeworkCompletedByStudent[entry.student.id] ?? 0;
        const tp = tpValues[entry.student.id];
        lines.push(
          [
            group.rank,
            `"${entry.student.full_name.replace(/"/g, '""')}"`,
            `"${className.replace(/"/g, '""')}"`,
            attendance ?? "",
            homeworkDone,
            entry.homeworkTotal,
            entry.assessmentTotal,
            entry.combined,
            tp === undefined ? "" : `TP${tp}`,
          ].join(","),
        );
      }
    }

    const csv = [header, ...lines].join("\n");
    const blob = new Blob([`\uFEFF${csv}`], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `semaklah-ranking-${classId ? selectedClassName : "all-classes"}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-[1440px] items-center justify-center px-4">
        <LoaderCircle className="h-6 w-6 animate-spin text-teal-700" />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pb-10">
      <div className="mb-6 flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-sm">
          <Trophy className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900">
            Rank &amp; TP
          </h1>
          <p className="text-sm text-stone-500">
            Combined student rankings with inline TP logging.
          </p>
        </div>
      </div>

      {fetchError && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {fetchError}
        </div>
      )}

      <PlannerCard className="mb-6 p-4 sm:p-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Select
            label="Subject"
            value={subjectId}
            onChange={(value) => {
              setSubjectId(value);
              setFormId("");
              setClassId("");
            }}
            placeholder="All subjects"
            options={subjects.map((subject) => ({
              value: subject.id,
              label: subject.name,
            }))}
          />
          <Select
            label="Form"
            value={formId}
            onChange={(value) => {
              setFormId(value);
              setClassId("");
            }}
            disabled={!subjectId}
            placeholder="All forms"
            options={(selectedSubject?.forms ?? []).map((form) => ({
              value: form.id,
              label: form.name,
            }))}
          />
          <Select
            label="Class"
            value={classId}
            onChange={(value) => {
              setClassId(value);
              if (value) {
                const picked = allClasses.find((item) => item.id === value);
                if (picked) {
                  if (picked.subjectId !== subjectId) setSubjectId(picked.subjectId);
                  setFormId(picked.formId);
                }
              }
            }}
            placeholder="All My Classes"
            options={allClasses.map((item) => ({
              value: item.id,
              label: item.name,
            }))}
          />
        </div>
        <p className="mt-3 text-xs font-medium text-stone-500">
          Scope:{" "}
          {classId
            ? `Class ${selectedClassName} only`
            : scopedClasses.length === 0
              ? "no classes match this filter"
              : scopedClasses.length === 1
                ? `${scopedClasses[0].name} (${scopedClasses.length} class)`
                : `All My Classes (${scopedClasses.length} classes)`}
        </p>
      </PlannerCard>

      <section aria-label="Student rank list">
        {rankError && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {rankError}
          </div>
        )}

        <PlannerCard className="mb-6">
          <button
            type="button"
            onClick={() => setRangesOpen((current) => !current)}
            aria-expanded={rangesOpen}
            className="flex w-full items-center justify-between gap-3 rounded-t-2xl px-4 py-3.5 text-left transition-colors hover:bg-stone-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 sm:px-5"
          >
            <span className="inline-flex items-center gap-2 text-sm font-bold text-stone-900">
              <Wand2 className="h-4 w-4 text-teal-700" aria-hidden="true" />
              Auto-Assign TP by Score Range
            </span>
            {rangesOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-stone-500" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-stone-500" aria-hidden="true" />
            )}
          </button>

          {rangesOpen && (
            <div className="border-t border-stone-200 px-4 pb-4 pt-4 sm:px-5">
              <p className="mb-3 text-xs font-medium text-stone-500">
                Edit the min/max thresholds, then apply to assign each
                displayed student a TP based on their combined Total score.
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {tpRanges.map((range, index) => (
                  <div
                    key={range.tp}
                    className="rounded-xl border border-stone-200 bg-stone-50 p-2.5"
                  >
                    <span className="mb-1.5 block text-xs font-bold text-teal-800">
                      TP{range.tp}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        inputMode="numeric"
                        min="0"
                        value={range.min}
                        aria-label={`TP${range.tp} minimum score`}
                        onChange={(event) =>
                          setTpRanges((current) =>
                            current.map((item, i) =>
                              i === index
                                ? { ...item, min: Number(event.target.value) }
                                : item,
                            ),
                          )
                        }
                        className="h-9 w-full min-w-0 rounded-lg border border-stone-300 bg-white px-2 text-center text-sm font-semibold text-stone-800 focus:border-teal-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30"
                      />
                      <span className="shrink-0 text-xs text-stone-400">–</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min="0"
                        value={range.max}
                        aria-label={`TP${range.tp} maximum score`}
                        onChange={(event) =>
                          setTpRanges((current) =>
                            current.map((item, i) =>
                              i === index
                                ? { ...item, max: Number(event.target.value) }
                                : item,
                            ),
                          )
                        }
                        className="h-9 w-full min-w-0 rounded-lg border border-stone-300 bg-white px-2 text-center text-sm font-semibold text-stone-800 focus:border-teal-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30"
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={applyTpRanges}
                  disabled={applyingRanges}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
                >
                  {applyingRanges && (
                    <LoaderCircle
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  {applyingRanges ? "Applying…" : "Apply TP Ranges"}
                </button>
              </div>
            </div>
          )}
        </PlannerCard>

        {tpNotice && (
          <p className="mb-4 flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-sm font-medium text-teal-800">
            <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
            {tpNotice}
          </p>
        )}
        {tpError && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {tpError}
          </div>
        )}

        {rankingLoading ? (
          <div className="flex justify-center py-16">
            <LoaderCircle className="h-6 w-6 animate-spin text-teal-700" />
          </div>
        ) : rankEntries.length === 0 ? (
          <PlannerCard className="p-8 text-center text-sm text-stone-500">
            No students found for this filter. Adjust the subject, form, or
            class filter above.
          </PlannerCard>
        ) : (
          <PlannerCard className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-3 sm:px-5">
              <h2 className="text-sm font-bold text-stone-900">
                Combined score = homework marks + assessment marks
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
                  Ranking:{" "}
                  {classId ? `Class ${selectedClassName}` : "All My Classes"}
                </span>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={rankEntries.length === 0}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-800 shadow-sm transition-colors hover:bg-teal-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export CSV
                </button>
              </div>
            </div>
            <ol className="divide-y divide-stone-100">
              {rankBoard.map((group) =>
                group.entries.map((entry) => (
                  <li
                    key={entry.student.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5"
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                        group.rank === 1
                          ? "bg-amber-100 text-amber-700"
                          : group.rank === 2
                            ? "bg-stone-200 text-stone-700"
                            : group.rank === 3
                              ? "bg-orange-100 text-orange-700"
                              : "bg-stone-100 text-stone-500"
                      }`}
                    >
                      {group.rank}
                      {group.entries.length > 1 ? "=" : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setStudent360({
                          studentId: entry.student.id,
                          studentName: entry.student.full_name,
                          className:
                            scopedClasses.find((item) => item.id === entry.classId)
                              ?.name ?? "",
                          subjectId: selectedSubject?.id ?? "",
                        })
                      }
                      className="min-w-0 flex-1 truncate text-left text-sm font-semibold text-stone-800 underline-offset-2 transition hover:text-teal-700 hover:underline focus-visible:outline-2 focus-visible:outline-teal-700"
                      title={`Open 360° view for ${entry.student.full_name}`}
                    >
                      {entry.student.full_name}
                    </button>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        label="HW"
                        value={entry.homeworkTotal}
                        tone="homework"
                      />
                      <Badge
                        label="Quiz/Exam"
                        value={entry.assessmentTotal}
                        tone="assessment"
                      />
                      <Badge
                        label="Total"
                        value={entry.combined}
                        tone="combined"
                      />
                      <div
                        role="group"
                        aria-label={`TP value for ${entry.student.full_name}`}
                        className="ml-1 flex gap-1"
                      >
                        {TP_VALUES.map((value) => {
                          const active = tpValues[entry.student.id] === value;
                          return (
                            <button
                              key={value}
                              type="button"
                              onClick={() => saveTpValue(entry, value)}
                              aria-pressed={active}
                              aria-label={`TP${value} for ${entry.student.full_name}`}
                              className={`h-8 min-w-8 rounded-full px-1.5 text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
                                active
                                  ? "bg-teal-700 text-white shadow-sm"
                                  : "bg-stone-100 text-stone-600 hover:bg-teal-50 hover:text-teal-800"
                              }`}
                            >
                              {value}
                            </button>
                          );
                        })}
                      </div>
                      {tpSavingStudentId === entry.student.id && (
                        <LoaderCircle
                          className="h-3.5 w-3.5 shrink-0 animate-spin text-teal-700"
                          aria-hidden="true"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => openUlasanDrawer(entry)}
                        aria-label={`Draft ulasan guru for ${entry.student.full_name}`}
                        title="Draft Ulasan Guru"
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 text-xs font-semibold text-teal-700 transition-colors hover:bg-teal-100 hover:text-teal-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
                      >
                        <MessageSquareText
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        Ulasan
                      </button>
                    </div>
                  </li>
                )),
              )}
            </ol>
          </PlannerCard>
        )}
      </section>

      {classId && (
        <section aria-label="Finalize and saved spreads" className="mt-6">
          <PlannerCard className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-stone-900">
                  Finalize &amp; Lock Official Spread
                </h2>
                <p className="text-sm text-stone-500">
                  Save an immutable, read-only copy of the current Class{" "}
                  {selectedClassName} standings (ranks, scores, and TP levels).
                  Stored on this device only.
                </p>
              </div>
              {confirmingFinalize ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-stone-700">
                    Lock this spread now?
                  </span>
                  <button
                    type="button"
                    onClick={() => setConfirmingFinalize(false)}
                    disabled={finalizing}
                    className="inline-flex min-h-11 items-center rounded-xl bg-stone-100 px-4 text-sm font-semibold text-stone-600 transition-colors hover:bg-stone-200 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleFinalize}
                    disabled={finalizing}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
                  >
                    {finalizing && (
                      <LoaderCircle
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    )}
                    {finalizing ? "Locking…" : "Yes, lock it"}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingFinalize(true)}
                  disabled={rankEntries.length === 0}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
                >
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  Finalize &amp; Lock Official Spread
                </button>
              )}
            </div>
          </PlannerCard>

          {reportError && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {reportError}
            </div>
          )}

          <div className="mt-6">
            <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-stone-500">
              Saved Final Spreads
            </h3>

            {reports.length === 0 ? (
              <PlannerCard className="p-6 text-center text-sm text-stone-500">
                No finalized spreads saved for this class yet.
              </PlannerCard>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {reports.map((report) => {
                  const active = report.id === openReportId;
                  return (
                    <PlannerCard
                      key={report.id}
                      className={`relative p-4 pr-12 transition-shadow ${
                        active ? "ring-2 ring-teal-600" : "hover:shadow-md"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setOpenReportId(active ? "" : report.id)
                        }
                        aria-expanded={active}
                        className="flex w-full flex-col gap-1.5 rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
                      >
                        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-stone-900">
                          <Lock className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                          {report.snapshot_date}
                        </span>
                        <span className="text-xs font-medium text-teal-800">
                          {report.subject_name ?? "—"}
                          {report.form_name ? ` · ${report.form_name}` : ""}
                          {` · ${report.class_name}`}
                        </span>
                        <span className="text-xs text-stone-500">
                          {report.rows.length} student
                          {report.rows.length === 1 ? "" : "s"} · locked{" "}
                          {new Date(report.snapshot_at).toLocaleTimeString(
                            [],
                            { hour: "2-digit", minute: "2-digit" },
                          )}
                        </span>
                        <span className="w-fit rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-500">
                          Saved on this device
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteReport(report);
                        }}
                        disabled={deletingReportId === report.id}
                        aria-label={`Delete saved spread from ${report.snapshot_date}`}
                        className="absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 transition-colors hover:bg-red-50 hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400/40 disabled:opacity-50"
                      >
                        {deletingReportId === report.id ? (
                          <LoaderCircle
                            className="h-4 w-4 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </PlannerCard>
                  );
                })}
              </div>
            )}
          </div>

          {openReport && (
            <PlannerCard className="mt-4 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-3 sm:px-5">
                <div>
                  <h4 className="text-sm font-bold text-stone-900">
                    Final Spread — Class {openReport.class_name}
                  </h4>
                  <p className="text-xs text-stone-500">
                    {openReport.subject_name ?? "—"}
                    {openReport.form_name ? ` · ${openReport.form_name}` : ""}{" "}
                    · locked{" "}
                    {new Date(openReport.snapshot_at).toLocaleString()}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-600">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    Locked (Read-Only)
                  </span>
                  <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-500">
                    Saved on this device
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setReportSort((current) =>
                        current === "name" ? "rank" : "name",
                      )
                    }
                    aria-label="Toggle spread sort order"
                    className="inline-flex min-h-9 items-center rounded-lg bg-stone-100 px-3 text-xs font-semibold text-stone-600 transition-colors hover:bg-stone-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                  >
                    Sort:{" "}
                    {reportSort === "name"
                      ? "Name (A–Z)"
                      : "Rank (1–N)"}
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadReportCsv(openReport)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download CSV
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50 text-left text-xs font-semibold uppercase tracking-wide text-stone-500">
                      <th className="px-4 py-2.5 sm:px-5">Rank</th>
                      <th className="px-4 py-2.5 sm:px-5">Student Name</th>
                      <th className="px-4 py-2.5 sm:px-5">Homework</th>
                      <th className="px-4 py-2.5 sm:px-5">Quiz/Exam</th>
                      <th className="px-4 py-2.5 sm:px-5">Total</th>
                      <th className="px-4 py-2.5 sm:px-5">TP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {sortedReportRows.map((row, index) => (
                      <tr
                        key={`${row.full_name}-${index}`}
                        className="text-stone-800"
                      >
                        <td className="px-4 py-2.5 font-bold sm:px-5">
                          {row.rank}
                        </td>
                        <td className="px-4 py-2.5 font-medium sm:px-5">
                          {row.full_name}
                        </td>
                        <td className="px-4 py-2.5 sm:px-5">{row.homework}</td>
                        <td className="px-4 py-2.5 sm:px-5">
                          {row.assessment}
                        </td>
                        <td className="px-4 py-2.5 font-semibold sm:px-5">
                          {row.total}
                        </td>
                        <td className="px-4 py-2.5 sm:px-5">
                          {row.tp === null ? (
                            <span className="text-stone-400">—</span>
                          ) : (
                            <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-bold text-teal-800">
                              TP{row.tp}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </PlannerCard>
          )}
        </section>
      )}

      {/* AI Ulasan Guru Drawer */}
      <SlideOverDrawer
        open={ulasanDrawerOpen}
        onClose={() => setUlasanDrawerOpen(false)}
        title="Ulasan Guru"
      >
        <div className="flex h-full flex-col gap-4 p-5">
          {ulasanStudent && (
            <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
              <p className="text-sm font-bold text-stone-900">
                {ulasanStudent.student.full_name}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                  HW {ulasanStudent.homeworkTotal} pts
                </span>
                <span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800">
                  Quiz/Exam {ulasanStudent.assessmentTotal}
                </span>
                <span className="rounded-full bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800">
                  {attendanceRates[ulasanStudent.student.id] !== undefined
                    ? `Kehadiran ${attendanceRates[ulasanStudent.student.id]}%`
                    : "Kehadiran –"}
                </span>
                <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-semibold text-stone-600">
                  {tpValues[ulasanStudent.student.id] !== undefined
                    ? `TP${tpValues[ulasanStudent.student.id]}`
                    : "TP –"}
                </span>
              </div>
            </div>
          )}

          <div
            role="group"
            aria-label="Ulasan language"
            className="flex items-center gap-1 rounded-xl border border-stone-200 bg-white p-1 shadow-sm"
          >
            <button
              type="button"
              onClick={() => handleUlasanLangToggle("bm")}
              aria-pressed={ulasanLang === "bm"}
              className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
                ulasanLang === "bm"
                  ? "bg-teal-700 text-white shadow-sm"
                  : "text-stone-600 hover:bg-stone-100"
              }`}
            >
              Bahasa Melayu
            </button>
            <button
              type="button"
              onClick={() => handleUlasanLangToggle("en")}
              aria-pressed={ulasanLang === "en"}
              className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
                ulasanLang === "en"
                  ? "bg-teal-700 text-white shadow-sm"
                  : "text-stone-600 hover:bg-stone-100"
              }`}
            >
              English
            </button>
          </div>

          {ulasanLoading && (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white py-10 text-sm text-stone-500">
              <LoaderCircle
                className="h-4 w-4 animate-spin text-teal-700"
                aria-hidden="true"
              />
              Menulis ulasan…
            </div>
          )}

          {!ulasanLoading && ulasanError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {ulasanError}
            </div>
          )}

          {!ulasanLoading && !ulasanError && ulasanText && (
            <div className="flex-1 overflow-auto rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
              <p className="text-sm leading-relaxed text-stone-800">
                {ulasanText}
              </p>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            {!ulasanLoading && ulasanText && (
              <button
                type="button"
                onClick={() => handleCopyUlasan()}
                className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
                  ulasanCopied
                    ? "bg-teal-100 text-teal-800"
                    : "bg-teal-700 text-white hover:bg-teal-800"
                }`}
              >
                {ulasanCopied ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    Copy
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </SlideOverDrawer>

      {/* Student 360° Drawer */}
      <Student360Drawer
        studentId={student360?.studentId ?? null}
        studentName={student360?.studentName ?? ""}
        className={student360?.className ?? ""}
        subjectId={student360?.subjectId || undefined}
        onClose={() => setStudent360(null)}
      />
    </main>
  );
}
