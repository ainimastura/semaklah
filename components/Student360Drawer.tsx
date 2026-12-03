"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, LoaderCircle, Printer } from "lucide-react";
import SlideOverDrawer from "@/components/ui/SlideOverDrawer";
import PlannerCard from "@/components/ui/PlannerCard";
import { createClient } from "@/lib/supabase";

interface StudentInstance {
  studentId: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
}

interface AssessmentHistoryRow {
  id: string;
  title: string;
  date: string;
  score: number | null;
  maxScore: number;
}

interface HomeworkStatusRow {
  id: string;
  title: string;
  dueDate: string | null;
  status: "complete" | "submitted" | "missing";
  points: number;
}

interface TpHistoryRow {
  date: string;
  tp: number;
}

interface Student360Data {
  attendanceRate: number | null;
  presentCount: number;
  recordedSessions: number;
  absentDates: string[];
  homeworkCompleted: number;
  homeworkTotal: number;
  homeworkPoints: number;
  homeworkStatuses: HomeworkStatusRow[];
  quizAverage: number | null;
  quizCounted: number;
  assessmentHistory: AssessmentHistoryRow[];
  latestTp: number | null;
  tpHistory: TpHistoryRow[];
}

interface Student360DrawerProps {
  studentId: string | null;
  studentName: string;
  className: string;
  subjectId?: string;
  onClose: () => void;
}

interface StudentEmbedRow {
  id: string;
  class_id: string;
  classes: unknown;
}

/** Normalises PostgREST embeds that arrive as object or array. */
function asArray<T>(value: unknown): T[] {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? (value as T[]) : [value as T];
}

function extractInstance(row: StudentEmbedRow): StudentInstance | null {
  const cls = asArray<{
    id: string;
    name: string;
    forms?: unknown;
  }>(row.classes)[0];
  if (!cls) return null;
  const form = asArray<{ subjects?: unknown }>(cls.forms)[0];
  const subject = form
    ? asArray<{ id?: string; name?: string }>(form.subjects)[0]
    : undefined;
  return {
    studentId: row.id,
    classId: cls.id,
    className: cls.name,
    subjectId: subject?.id ?? "",
    subjectName: subject?.name ?? "Umum",
  };
}

const HOMEWORK_STATUS_STYLES = {
  complete: "bg-teal-50 text-teal-800 border border-teal-200",
  submitted: "bg-amber-50 text-amber-800 border border-amber-200",
  missing: "bg-stone-100 text-stone-500 border border-stone-200",
} as const;

/**
 * Reusable 360° student overview drawer: attendance, homework, quizzes,
 * and TP history read live from existing Supabase tables.
 */
export default function Student360Drawer({
  studentId,
  studentName,
  className,
  subjectId,
  onClose,
}: Student360DrawerProps) {
  const supabase = useMemo(() => createClient(), []);
  const requestIdRef = useRef(0);

  const [instances, setInstances] = useState<StudentInstance[]>([]);
  const [activeStudentId, setActiveStudentId] = useState("");
  const [data, setData] = useState<Student360Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const open = Boolean(studentId);

  async function load360(targetStudentId: string, classIdForData: string) {
    if (!classIdForData) return;
    const token = ++requestIdRef.current;
    setLoading(true);
    setError("");
    try {
      const [
        assessmentsRes,
        assessmentMarksRes,
        homeworksRes,
        submissionsRes,
        attSessionsRes,
        attRecordsRes,
        tpSessionsRes,
        tpRecordsRes,
      ] = await Promise.all([
        supabase
          .from("assessments")
          .select("id, title, max_score, assessment_date")
          .eq("class_id", classIdForData)
          .order("assessment_date", { ascending: true }),
        supabase
          .from("assessment_marks")
          .select("assessment_id, score")
          .eq("student_id", targetStudentId),
        supabase
          .from("homeworks")
          .select("id, title, due_date")
          .eq("class_id", classIdForData)
          .order("due_date", { ascending: true }),
        supabase
          .from("homework_submissions")
          .select("homework_id, is_completed, marks_awarded")
          .eq("student_id", targetStudentId),
        supabase
          .from("attendance_sessions")
          .select("id, session_date")
          .eq("class_id", classIdForData)
          .order("session_date", { ascending: true }),
        supabase
          .from("attendance_records")
          .select("session_id, is_present")
          .eq("student_id", targetStudentId),
        supabase
          .from("tp_sessions")
          .select("id, log_date")
          .eq("class_id", classIdForData)
          .order("log_date", { ascending: true }),
        supabase
          .from("tp_student_records")
          .select("tp_session_id, tp_value")
          .eq("student_id", targetStudentId),
      ]);
      if (token !== requestIdRef.current) return;
      if (
        assessmentsRes.error ||
        assessmentMarksRes.error ||
        homeworksRes.error ||
        submissionsRes.error ||
        attSessionsRes.error ||
        attRecordsRes.error ||
        tpSessionsRes.error ||
        tpRecordsRes.error
      ) {
        throw new Error(
          "We couldn’t load this student’s records just now. Please try again.",
        );
      }

      const assessments = (assessmentsRes.data ?? []) as {
        id: string;
        title: string;
        max_score: number;
        assessment_date: string;
      }[];
      const assessmentMarks = (assessmentMarksRes.data ?? []) as {
        assessment_id: string;
        score: number | null;
      }[];
      const homeworks = (homeworksRes.data ?? []) as {
        id: string;
        title: string;
        due_date: string | null;
      }[];
      const submissions = (submissionsRes.data ?? []) as {
        homework_id: string;
        is_completed: boolean | null;
        marks_awarded: number | null;
      }[];
      const attSessions = (attSessionsRes.data ?? []) as {
        id: string;
        session_date: string;
      }[];
      const attRecords = (attRecordsRes.data ?? []) as {
        session_id: string;
        is_present: boolean | null;
      }[];
      const tpSessions = (tpSessionsRes.data ?? []) as {
        id: string;
        log_date: string;
      }[];
      const tpRecords = (tpRecordsRes.data ?? []) as {
        tp_session_id: string;
        tp_value: number;
      }[];

      // Quiz & exam history (newest first).
      const scoreByAssessment = new Map(
        assessmentMarks.map((row) => [row.assessment_id, row.score]),
      );
      const assessmentHistory: AssessmentHistoryRow[] = [
        ...assessments,
      ].reverse().map((assessment) => ({
        id: assessment.id,
        title: assessment.title,
        date: assessment.assessment_date,
        score: scoreByAssessment.get(assessment.id) ?? null,
        maxScore: assessment.max_score,
      }));
      const maxById = new Map(
        assessments.map((assessment) => [assessment.id, assessment.max_score]),
      );
      let pctSum = 0;
      let quizCounted = 0;
      for (const mark of assessmentMarks) {
        if (mark.score === null) continue;
        const max = maxById.get(mark.assessment_id);
        if (!max || max <= 0) continue;
        pctSum += (mark.score / max) * 100;
        quizCounted += 1;
      }
      const quizAverage =
        quizCounted > 0 ? Math.round(pctSum / quizCounted) : null;

      // Homework statuses (newest first).
      const submissionByHomework = new Map(
        submissions.map((row) => [row.homework_id, row]),
      );
      const homeworkStatuses: HomeworkStatusRow[] = [
        ...homeworks,
      ].reverse().map((homework) => {
        const submission = submissionByHomework.get(homework.id);
        const points = submission?.marks_awarded ?? 0;
        const status: HomeworkStatusRow["status"] = submission?.is_completed
          ? "complete"
          : points >= 1
            ? "submitted"
            : "missing";
        return {
          id: homework.id,
          title: homework.title,
          dueDate: homework.due_date,
          status,
          points,
        };
      });
      const homeworkCompleted = homeworkStatuses.filter(
        (row) => row.status === "complete",
      ).length;
      const homeworkPoints = homeworkStatuses.reduce(
        (sum, row) => sum + row.points,
        0,
      );

      // Attendance: rate over sessions where the student has a record;
      // explicitly recorded absences give the absent-date list.
      const presentCount = attRecords.filter(
        (row) => row.is_present === true,
      ).length;
      const recordedSessions = attRecords.length;
      const attendanceRate =
        recordedSessions > 0
          ? Math.round((presentCount / recordedSessions) * 100)
          : null;
      const recordBySession = new Map(
        attRecords.map((row) => [row.session_id, row.is_present === true]),
      );
      const absentDates = attSessions
        .filter(
          (session) =>
            recordBySession.has(session.id) &&
            recordBySession.get(session.id) === false,
        )
        .map((session) => session.session_date)
        .reverse();

      // TP history (latest first).
      const dateBySession = new Map(
        tpSessions.map((session) => [session.id, session.log_date]),
      );
      const tpHistory = tpRecords
        .map((record) => ({
          date: dateBySession.get(record.tp_session_id) ?? "",
          tp: record.tp_value,
        }))
        .filter((row) => row.date !== "")
        .sort((a, b) => a.date.localeCompare(b.date))
        .reverse();
      const latestTp = tpHistory.length > 0 ? tpHistory[0].tp : null;

      setData({
        attendanceRate,
        presentCount,
        recordedSessions,
        absentDates,
        homeworkCompleted,
        homeworkTotal: homeworks.length,
        homeworkPoints,
        homeworkStatuses,
        quizAverage,
        quizCounted,
        assessmentHistory,
        latestTp,
        tpHistory,
      });
    } catch (err) {
      if (token !== requestIdRef.current) return;
      setError(
        err instanceof Error
          ? err.message
          : "We couldn’t load this student’s records. Please try again.",
      );
    } finally {
      if (token === requestIdRef.current) setLoading(false);
    }
  }

  // Load the student's subject instances (same name may exist in several
  // subject classes) and the 360° data for the opened student row.
  useEffect(() => {
    if (!studentId) {
      setInstances([]);
      setActiveStudentId("");
      setData(null);
      setError("");
      return;
    }
    const targetStudentId = studentId;
    let active = true;
    setActiveStudentId(targetStudentId);
    setData(null);
    setError("");

    async function loadInstances() {
      setLoading(true);
      try {
        const { data: rows, error: embedError } = await supabase
          .from("students")
          .select(
            "id, class_id, classes(id, name, forms(name, subjects(id, name)))",
          )
          .eq("full_name", studentName);
        if (!active) return;
        if (embedError) throw embedError;

        const parsed = ((rows ?? []) as StudentEmbedRow[])
          .map(extractInstance)
          .filter((instance): instance is StudentInstance => instance !== null);

        let target = parsed.find((item) => item.studentId === studentId) ?? null;
        if (!target) {
          const { data: ownRow } = await supabase
            .from("students")
            .select("id, class_id")
            .eq("id", studentId)
            .maybeSingle();
          if (!active) return;
          if (ownRow && ownRow.class_id) {
            target = {
              studentId: targetStudentId,
              classId: ownRow.class_id,
              className,
              subjectId: subjectId ?? "",
              subjectName: "",
            };
            parsed.push(target);
          }
        }
        setInstances(parsed);
        if (target) {
          await load360(target.studentId, target.classId);
        } else {
          setLoading(false);
          setError("We couldn’t find this student’s records.");
        }
      } catch {
        if (!active) return;
        setLoading(false);
        setError("We couldn’t load this student’s records just now.");
      }
    }

    void loadInstances();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId, studentName, className, subjectId, supabase]);

  // Subject filter pills: same student name tracked under multiple subjects.
  const distinctSubjects = useMemo(() => {
    const map = new Map<string, string>();
    for (const instance of instances) {
      if (instance.subjectId) {
        map.set(instance.subjectId, instance.subjectName || "Umum");
      }
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [instances]);

  const activeInstance =
    instances.find((item) => item.studentId === activeStudentId) ?? null;
  const activeSubjectId =
    activeInstance?.subjectId || subjectId || distinctSubjects[0]?.id || "";

  function handleSubjectPill(subjectIdForPill: string) {
    if (subjectIdForPill === activeSubjectId) return;
    const instance = instances.find(
      (item) => item.subjectId === subjectIdForPill,
    );
    if (!instance) return;
    setActiveStudentId(instance.studentId);
    void load360(instance.studentId, instance.classId);
  }

  /**
   * Dedicated print-only slip, portaled straight into document.body so the
   * @media print rules can hide everything else cleanly. Hidden on screen
   * (Tailwind `hidden print:block`), visible only when printing.
   */
  const printSlip = open && typeof document !== "undefined" ? (
    <div className="print-only-slip hidden print:block">
      <div className="print-slip-header">
        <h1 className="print-slip-title">Semaklah</h1>
        <p className="print-slip-subtitle">
          Laporan Kemajuan Murid · Hari Terbuka
        </p>
      </div>

      <div className="print-slip-meta">
        <div>
          <span className="print-slip-label">Murid / Student</span>
          <p className="print-slip-value">{studentName}</p>
        </div>
        <div>
          <span className="print-slip-label">Kelas / Class</span>
          <p className="print-slip-value">{activeInstance?.className || className}</p>
        </div>
        <div>
          <span className="print-slip-label">Mata Pelajaran / Subject</span>
          <p className="print-slip-value">
            {activeInstance?.subjectName ||
              distinctSubjects.find((s) => s.id === activeSubjectId)?.name ||
              "–"}
          </p>
        </div>
        <div>
          <span className="print-slip-label">Tarikh Cetak / Print Date</span>
          <p className="print-slip-value">{new Date().toLocaleDateString("en-GB")}</p>
        </div>
      </div>

      {data && (
        <>
          <div className="print-slip-kpis">
            <div className="print-slip-kpi">
              <span className="print-slip-label">Kehadiran / Attendance</span>
              <p className="print-slip-kpi-value">
                {data.attendanceRate === null ? "–" : `${data.attendanceRate}%`}
              </p>
              <p className="print-slip-kpi-note">
                {data.recordedSessions > 0
                  ? `${data.presentCount}/${data.recordedSessions} sessions`
                  : "No records"}
              </p>
            </div>
            <div className="print-slip-kpi">
              <span className="print-slip-label">Kerja Rumah / Homework</span>
              <p className="print-slip-kpi-value">
                {data.homeworkCompleted} / {data.homeworkTotal}
              </p>
              <p className="print-slip-kpi-note">{data.homeworkPoints} pts total</p>
            </div>
            <div className="print-slip-kpi">
              <span className="print-slip-label">Purata Kuiz / Quiz Avg</span>
              <p className="print-slip-kpi-value">
                {data.quizAverage === null ? "–" : `${data.quizAverage}%`}
              </p>
              <p className="print-slip-kpi-note">
                {data.quizCounted} assessment{data.quizCounted === 1 ? "" : "s"}
              </p>
            </div>
            <div className="print-slip-kpi">
              <span className="print-slip-label">TP Terkini / Latest TP</span>
              <p className="print-slip-kpi-value">
                {data.latestTp === null ? "–" : `TP${data.latestTp}`}
              </p>
              <p className="print-slip-kpi-note">
                {data.tpHistory.length} record{data.tpHistory.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>

          <section className="print-slip-section">
            <h2 className="print-slip-section-title">
              Sejarah Kuiz &amp; Peperiksaan / Quiz &amp; Exam History
            </h2>
            {data.assessmentHistory.length === 0 ? (
              <p className="print-slip-empty">
                No quizzes or exams recorded yet.
              </p>
            ) : (
              <table className="print-slip-table">
                <thead>
                  <tr>
                    <th>Assessment</th>
                    <th>Date</th>
                    <th className="print-slip-right">Mark / Max</th>
                  </tr>
                </thead>
                <tbody>
                  {data.assessmentHistory.map((row) => (
                    <tr key={row.id}>
                      <td>{row.title}</td>
                      <td>{row.date}</td>
                      <td className="print-slip-right">
                        {row.score === null ? "–" : `${row.score} / ${row.maxScore}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="print-slip-section">
            <h2 className="print-slip-section-title">
              Kerja Rumah &amp; Kehadiran / Homework &amp; Attendance
            </h2>
            {data.homeworkStatuses.length === 0 && data.absentDates.length === 0 ? (
              <p className="print-slip-empty">
                No homework or attendance records yet.
              </p>
            ) : (
              <>
                <table className="print-slip-table">
                  <thead>
                    <tr>
                      <th>Homework</th>
                      <th>Due Date</th>
                      <th className="print-slip-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.homeworkStatuses.map((row) => (
                      <tr key={row.id}>
                        <td>{row.title}</td>
                        <td>{row.dueDate ?? "–"}</td>
                        <td className="print-slip-right">
                          {row.status === "complete"
                            ? "Complete"
                            : row.status === "submitted"
                              ? "Submitted"
                              : "Missing"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {data.absentDates.length > 0 && (
                  <p className="print-slip-absent">
                    <span className="print-slip-label">
                      Tidak Hadir / Absent on:
                    </span>{" "}
                    {data.absentDates.join(", ")}
                  </p>
                )}
              </>
            )}
          </section>

          <section className="print-slip-section">
            <h2 className="print-slip-section-title">
              Rekod TP (TP1–TP6) / TP Log
            </h2>
            {data.tpHistory.length === 0 ? (
              <p className="print-slip-empty">No TP records yet.</p>
            ) : (
              <table className="print-slip-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="print-slip-right">TP Level</th>
                  </tr>
                </thead>
                <tbody>
                  {data.tpHistory.map((row) => (
                    <tr key={`${row.date}-${row.tp}`}>
                      <td>{row.date}</td>
                      <td className="print-slip-right">TP{row.tp}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <div className="print-slip-signatures">
            <div className="print-slip-signature">
              <span className="print-slip-label">Tandatangan Guru / Teacher</span>
              <span className="print-slip-signature-line" />
            </div>
            <div className="print-slip-signature">
              <span className="print-slip-label">
                Tandatangan Ibu Bapa / Parent
              </span>
              <span className="print-slip-signature-line" />
            </div>
          </div>
        </>
      )}
    </div>
  ) : null;

  return (
    <>
      {printSlip !== null && createPortal(printSlip, document.body)}
      <SlideOverDrawer open={open} onClose={onClose} title="Student 360°">
        <div className="flex h-full flex-col gap-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-stone-900">{studentName}</h2>
            <p className="text-xs font-medium text-stone-500">
              {activeInstance?.className || className}
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            aria-label="Print or save this report as PDF"
            title="Print / Save PDF"
            className="no-print inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-800 shadow-sm transition-colors hover:bg-teal-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print / Save PDF
          </button>
        </div>

        {distinctSubjects.length > 1 && (
          <div
            role="group"
            aria-label="Subject filter"
            className="flex flex-wrap gap-1.5"
          >
            {distinctSubjects.map((subject) => {
              const isActive = subject.id === activeSubjectId;
              return (
                <button
                  key={subject.id}
                  type="button"
                  onClick={() => handleSubjectPill(subject.id)}
                  aria-pressed={isActive}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
                    isActive
                      ? "bg-teal-700 text-white shadow-sm"
                      : "border border-stone-200 bg-white text-stone-600 hover:bg-teal-50 hover:text-teal-800"
                  }`}
                >
                  {subject.name}
                </button>
              );
            })}
          </div>
        )}

        {loading && !data && (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white py-12 text-sm text-stone-500">
            <LoaderCircle
              className="h-4 w-4 animate-spin text-teal-700"
              aria-hidden="true"
            />
            Loading student records…
          </div>
        )}

        {loading && data && (
          <p className="flex items-center gap-2 text-xs font-medium text-stone-500">
            <LoaderCircle
              className="h-3.5 w-3.5 animate-spin text-teal-700"
              aria-hidden="true"
            />
            Refreshing…
          </p>
        )}

        {!loading && error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {error}
          </div>
        )}

        {data && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <PlannerCard className="p-3">
                <p className="text-[10px] font-bold uppercase tracking-wide text-stone-500">
                  Attendance
                </p>
                <p className="mt-1 text-xl font-extrabold text-stone-900">
                  {data.attendanceRate === null
                    ? "–"
                    : `${data.attendanceRate}%`}
                </p>
                <p className="mt-0.5 text-xs text-stone-500">
                  {data.recordedSessions > 0
                    ? `${data.presentCount}/${data.recordedSessions} sessions`
                    : "No records"}
                </p>
              </PlannerCard>
              <PlannerCard className="p-3">
                <p className="text-[10px] font-bold uppercase tracking-wide text-stone-500">
                  Homework
                </p>
                <p className="mt-1 text-xl font-extrabold text-stone-900">
                  {data.homeworkCompleted} / {data.homeworkTotal}
                </p>
                <p className="mt-0.5 text-xs text-stone-500">
                  {data.homeworkPoints} pts total
                </p>
              </PlannerCard>
              <PlannerCard className="p-3">
                <p className="text-[10px] font-bold uppercase tracking-wide text-stone-500">
                  Quiz Avg
                </p>
                <p className="mt-1 text-xl font-extrabold text-stone-900">
                  {data.quizAverage === null ? "–" : `${data.quizAverage}%`}
                </p>
                <p className="mt-0.5 text-xs text-stone-500">
                  {data.quizCounted} assessment
                  {data.quizCounted === 1 ? "" : "s"}
                </p>
              </PlannerCard>
              <PlannerCard className="p-3">
                <p className="text-[10px] font-bold uppercase tracking-wide text-stone-500">
                  Latest TP
                </p>
                <p className="mt-1">
                  {data.latestTp === null ? (
                    <span className="text-xl font-extrabold text-stone-400">
                      –
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-1 text-sm font-bold ${
                        data.latestTp <= 2
                          ? "bg-amber-50 text-amber-800"
                          : data.latestTp >= 5
                            ? "bg-teal-50 text-teal-800"
                            : "bg-stone-100 text-stone-700"
                      }`}
                    >
                      TP{data.latestTp}
                    </span>
                  )}
                </p>
                <p className="mt-0.5 text-xs text-stone-500">
                  {data.tpHistory.length} record
                  {data.tpHistory.length === 1 ? "" : "s"}
                </p>
              </PlannerCard>
            </div>

            <section aria-label="Quiz and exam history">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-stone-500">
                Quiz &amp; Exam History
              </h3>
              <PlannerCard className="divide-y divide-stone-100">
                {data.assessmentHistory.length === 0 ? (
                  <p className="p-4 text-sm text-stone-500">
                    No quizzes or exams recorded yet.
                  </p>
                ) : (
                  data.assessmentHistory.map((row) => (
                    <div
                      key={row.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-stone-800">
                          {row.title}
                        </span>
                        <span className="text-xs text-stone-400">
                          {row.date}
                        </span>
                      </span>
                      {row.score === null ? (
                        <span className="shrink-0 rounded-full border border-stone-200 bg-stone-100 px-2.5 py-1 text-xs font-semibold text-stone-400">
                          No mark
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-full bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-800">
                          {row.score} / {row.maxScore}
                        </span>
                      )}
                    </div>
                  ))
                )}
              </PlannerCard>
            </section>

            <section aria-label="Homework and attendance breakdown">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-stone-500">
                Homework &amp; Attendance
              </h3>
              <PlannerCard className="divide-y divide-stone-100">
                {data.homeworkStatuses.length === 0 &&
                data.absentDates.length === 0 ? (
                  <p className="p-4 text-sm text-stone-500">
                    No homework or attendance records yet.
                  </p>
                ) : (
                  <>
                    {data.homeworkStatuses.map((row) => (
                      <div
                        key={row.id}
                        className="flex items-center justify-between gap-3 px-4 py-2.5"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-stone-800">
                            {row.title}
                          </span>
                          <span className="text-xs text-stone-400">
                            {row.dueDate ? `Due ${row.dueDate}` : "No due date"}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${HOMEWORK_STATUS_STYLES[row.status]}`}
                        >
                          {row.status === "complete"
                            ? "Complete"
                            : row.status === "submitted"
                              ? "Submitted"
                              : "Missing"}
                        </span>
                      </div>
                    ))}
                    {data.absentDates.length > 0 && (
                      <div className="px-4 py-3">
                        <p className="text-xs font-semibold text-stone-500">
                          Absent on
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {data.absentDates.map((date) => (
                            <span
                              key={date}
                              className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700"
                            >
                              {date}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </PlannerCard>
            </section>

            <section aria-label="TP log history">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-stone-500">
                TP Log (TP1–TP6)
              </h3>
              <PlannerCard className="divide-y divide-stone-100">
                {data.tpHistory.length === 0 ? (
                  <p className="p-4 text-sm text-stone-500">
                    No TP records yet.
                  </p>
                ) : (
                  data.tpHistory.map((row, index) => (
                    <div
                      key={`${row.date}-${row.tp}`}
                      className="flex items-center justify-between gap-3 px-4 py-2.5"
                    >
                      <span className="text-sm font-medium text-stone-800">
                        {row.date}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${
                          index === 0
                            ? "bg-teal-700 text-white shadow-sm"
                            : "bg-stone-100 text-stone-600"
                        }`}
                      >
                        TP{row.tp}
                      </span>
                    </div>
                  ))
                )}
              </PlannerCard>
            </section>
          </>
        )}
      </div>
      </SlideOverDrawer>
    </>
  );
}
