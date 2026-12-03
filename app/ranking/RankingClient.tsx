"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ClipboardList,
  LoaderCircle,
  Plus,
  Trophy,
} from "lucide-react";
import PlannerCard from "@/components/ui/PlannerCard";
import { createClient } from "@/lib/supabase";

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
  student_id: string;
  tp_value: number;
}

const TP_VALUES = [1, 2, 3, 4, 5, 6];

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

  const [activeTab, setActiveTab] = useState<"ranking" | "tp">("ranking");

  // Shared filters (used by both tabs)
  const [subjectId, setSubjectId] = useState("");
  const [formId, setFormId] = useState("");
  const [classId, setClassId] = useState("");

  // Tab 1: ranking
  const [rankEntries, setRankEntries] = useState<RankEntry[]>([]);
  const [rankingLoading, setRankingLoading] = useState(false);
  const [rankError, setRankError] = useState("");

  // Tab 2: TP log
  const [sessions, setSessions] = useState<TpSessionRow[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [sessionStudents, setSessionStudents] = useState<StudentRow[]>([]);
  const [tpRecords, setTpRecords] = useState<Record<string, number>>({});
  const [tpLoading, setTpLoading] = useState(false);
  const [tpError, setTpError] = useState("");
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [logDate, setLogDate] = useState(
    () => new Date().toISOString().slice(0, 10),
  );
  const [tpCriteria, setTpCriteria] = useState("TP1 - TP6");
  const [savingSession, setSavingSession] = useState(false);
  const [sessionError, setSessionError] = useState("");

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

  // Classes in scope for the current filter combination.
  const scopedClasses = useMemo(() => {
    if (classId) {
      const scope = selectedForm?.classes.find((item) => item.id === classId);
      return scope ? [scope] : [];
    }
    if (formId) return selectedForm?.classes ?? [];
    if (subjectId)
      return (selectedSubject?.forms ?? []).flatMap((form) => form.classes);
    return subjects.flatMap((subject) =>
      subject.forms.flatMap((form) => form.classes),
    );
  }, [classId, formId, subjectId, selectedSubject, selectedForm, subjects]);

  const scopedClassIds = useMemo(
    () => scopedClasses.map((item) => item.id),
    [scopedClasses],
  );

  const studentsByClass = useMemo(() => {
    const map = new Map<string, StudentRow[]>();
    for (const item of scopedClasses) map.set(item.id, []);
    return map;
  }, [scopedClasses]);

  const loadRanking = useCallback(async () => {
    if (scopedClassIds.length === 0) {
      setRankEntries([]);
      return;
    }

    setRankingLoading(true);
    setRankError("");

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
            .select("student_id, marks_awarded")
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
    for (const row of (homeworkMarksResult.data ?? []) as {
      student_id: string;
      marks_awarded: number | null;
    }[]) {
      if (row.marks_awarded === null) continue;
      homeworkTotals.set(
        row.student_id,
        (homeworkTotals.get(row.student_id) ?? 0) + row.marks_awarded,
      );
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
    setRankingLoading(false);
  }, [supabase, scopedClassIds]);

  useEffect(() => {
    if (activeTab !== "ranking") return;
    void loadRanking();
  }, [activeTab, loadRanking]);

  const loadSessions = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) {
        setSessions([]);
        return;
      }
      const { data, error } = await supabase
        .from("tp_sessions")
        .select("id, class_id, log_date, tp_criteria")
        .in("class_id", ids)
        .order("log_date", { ascending: false });

      if (error) {
        setTpError("We couldn’t load TP sessions just now. Please try again.");
        setSessions([]);
        return;
      }

      setSessions((data ?? []) as TpSessionRow[]);
    },
    [supabase],
  );

  useEffect(() => {
    if (activeTab !== "tp") return;
    setSelectedSessionId("");
    setSessionStudents([]);
    setTpRecords({});
    void loadSessions(scopedClassIds);
  }, [activeTab, scopedClassIds, loadSessions]);

  const selectedSession = sessions.find(
    (session) => session.id === selectedSessionId,
  );

  const loadSessionDetail = useCallback(
    async (session: TpSessionRow) => {
      setTpLoading(true);
      setTpError("");
      const [studentsResult, recordsResult] = await Promise.all([
        supabase
          .from("students")
          .select("id, full_name")
          .eq("class_id", session.class_id)
          .order("full_name"),
        supabase
          .from("tp_student_records")
          .select("id, student_id, tp_value")
          .eq("tp_session_id", session.id),
      ]);

      if (studentsResult.error || recordsResult.error) {
        setTpError("We couldn’t load this TP session just now. Please try again.");
        setSessionStudents([]);
        setTpRecords({});
        setTpLoading(false);
        return;
      }

      setSessionStudents((studentsResult.data ?? []) as StudentRow[]);
      const recordMap: Record<string, number> = {};
      for (const row of (recordsResult.data ?? []) as TpRecordRow[]) {
        recordMap[row.student_id] = row.tp_value;
      }
      setTpRecords(recordMap);
      setTpLoading(false);
    },
    [supabase],
  );

  useEffect(() => {
    if (!selectedSession) {
      setSessionStudents([]);
      setTpRecords({});
      return;
    }
    void loadSessionDetail(selectedSession);
  }, [selectedSession, loadSessionDetail]);

  async function saveTpValue(studentId: string, tpValue: number | null) {
    if (!selectedSession) return;
    setTpError("");

    if (tpValue === null) {
      setTpRecords((current) => {
        const next = { ...current };
        delete next[studentId];
        return next;
      });
      const { error } = await supabase
        .from("tp_student_records")
        .delete()
        .eq("tp_session_id", selectedSession.id)
        .eq("student_id", studentId);
      if (error) setTpError("We couldn’t clear that TP value. Please try again.");
      return;
    }

    const previous = tpRecords[studentId];
    setTpRecords((current) => ({ ...current, [studentId]: tpValue }));

    const { error } = await supabase.from("tp_student_records").upsert(
      {
        tp_session_id: selectedSession.id,
        student_id: studentId,
        tp_value: tpValue,
      },
      { onConflict: "tp_session_id,student_id" },
    );

    if (error) {
      setTpError("We couldn’t save that TP value. Please try again.");
      setTpRecords((current) => {
        const next = { ...current };
        if (previous === undefined) delete next[studentId];
        else next[studentId] = previous;
        return next;
      });
    }
  }

  async function handleCreateSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (scopedClassIds.length === 0) {
      setSessionError("Choose a subject, form, or class first.");
      return;
    }
    if (!tpCriteria.trim()) {
      setSessionError("Please describe the TP criteria, e.g. “TP1 - TP6”.");
      return;
    }

    setSavingSession(true);
    setSessionError("");
    try {
      // When a specific class is chosen, log for that class; otherwise log
      // one session per class in the current filter scope.
      const targetClassIds = classId ? [classId] : scopedClassIds;
      const inserts = targetClassIds.map((id) => ({
        class_id: id,
        log_date: logDate,
        tp_criteria: tpCriteria.trim(),
      }));

      const { data, error } = await supabase
        .from("tp_sessions")
        .insert(inserts)
        .select("id, class_id, log_date, tp_criteria");

      if (error) throw error;

      setShowSessionForm(false);
      setTpCriteria("TP1 - TP6");
      await loadSessions(scopedClassIds);
      if (data && data.length > 0) {
        setSelectedSessionId(data[0].id);
      }
    } catch (error) {
      setSessionError(
        error instanceof Error
          ? error.message
          : "We couldn’t create that TP session. Please try again.",
      );
    } finally {
      setSavingSession(false);
    }
  }

  const rankBoard = useMemo(() => {
    const board: { rank: number; entries: RankEntry[] }[] = [];
    let currentRank = 0;
    let previousScore: number | null = null;
    for (const entry of rankEntries) {
      if (entry.combined !== previousScore) {
        currentRank = board.reduce(
          (sum, group) => sum + group.entries.length,
          0,
        ) + 1;
        board.push({ rank: currentRank, entries: [entry] });
        previousScore = entry.combined;
      } else {
        board[board.length - 1].entries.push(entry);
      }
    }
    return board;
  }, [rankEntries]);

  if (loading) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-[1440px] items-center justify-center px-4">
        <LoaderCircle className="h-6 w-6 animate-spin text-teal-700" />
      </main>
    );
  }

  const tabBase =
    "inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 sm:flex-none sm:px-6";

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
            Combined student rankings and Taksonomi Preston (TP) logging.
          </p>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Ranking sections"
        className="mb-6 flex w-full gap-1 rounded-2xl border border-stone-200 bg-white p-1.5 shadow-sm sm:w-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "ranking"}
          onClick={() => setActiveTab("ranking")}
          className={`${tabBase} ${
            activeTab === "ranking"
              ? "bg-teal-700 text-white shadow-sm"
              : "text-stone-600 hover:bg-stone-100"
          }`}
        >
          <Trophy className="h-4 w-4" aria-hidden="true" />
          Student Rank List
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "tp"}
          onClick={() => setActiveTab("tp")}
          className={`${tabBase} ${
            activeTab === "tp"
              ? "bg-teal-700 text-white shadow-sm"
              : "text-stone-600 hover:bg-stone-100"
          }`}
        >
          <ClipboardList className="h-4 w-4" aria-hidden="true" />
          TP Log
        </button>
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
            onChange={setClassId}
            disabled={!formId}
            placeholder="All classes"
            options={(selectedForm?.classes ?? []).map((item) => ({
              value: item.id,
              label: item.name,
            }))}
          />
        </div>
        <p className="mt-3 text-xs font-medium text-stone-500">
          Scope:{" "}
          {scopedClasses.length === 0
            ? "no classes match this filter"
            : scopedClasses.length === 1
              ? `${scopedClasses[0].name} (${scopedClasses.length} class)`
              : `${scopedClasses.length} classes`}
        </p>
      </PlannerCard>

      {activeTab === "ranking" ? (
        <section aria-label="Student rank list">
          {rankError && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {rankError}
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
              <div className="border-b border-stone-200 px-4 py-3 sm:px-5">
                <h2 className="text-sm font-bold text-stone-900">
                  Combined score = homework marks + assessment marks
                </h2>
              </div>
              <ol className="divide-y divide-stone-100">
                {rankBoard.map((group) =>
                  group.entries.map((entry, index) => (
                    <li
                      key={entry.student.id}
                      className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5"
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
                        {group.entries.length > 1 && index === 0
                          ? "="
                          : group.entries.length > 1
                            ? "="
                            : ""}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-stone-800">
                        {entry.student.full_name}
                      </span>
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
                      </div>
                    </li>
                  )),
                )}
              </ol>
            </PlannerCard>
          )}
        </section>
      ) : (
        <section aria-label="TP log">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-stone-800">
              TP Sessions ({sessions.length})
            </h2>
            <button
              type="button"
              onClick={() => setShowSessionForm((current) => !current)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New TP session
            </button>
          </div>

          {showSessionForm && (
            <PlannerCard className="mb-6 p-4 sm:p-5">
              <form onSubmit={handleCreateSession} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                      Log date
                    </span>
                    <input
                      type="date"
                      value={logDate}
                      onChange={(event) => setLogDate(event.target.value)}
                      className="min-h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-800 shadow-sm focus:border-teal-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                      TP criteria
                    </span>
                    <input
                      type="text"
                      value={tpCriteria}
                      onChange={(event) => setTpCriteria(event.target.value)}
                      placeholder='e.g. "TP1 - TP6" or "TP3 — Applying"'
                      className="min-h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-800 shadow-sm focus:border-teal-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30"
                    />
                  </label>
                </div>

                {sessionError && (
                  <p className="flex items-center gap-2 text-sm text-red-700">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {sessionError}
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingSession}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
                  >
                    {savingSession && (
                      <LoaderCircle
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    )}
                    {savingSession ? "Creating…" : "Create TP session"}
                  </button>
                </div>
              </form>
            </PlannerCard>
          )}

          {tpError && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {tpError}
            </div>
          )}

          {sessions.length === 0 && !showSessionForm ? (
            <PlannerCard className="p-8 text-center text-sm text-stone-500">
              No TP sessions yet for this filter. Create a session to start
              logging TP values.
            </PlannerCard>
          ) : (
            <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {sessions.map((session) => {
                const active = session.id === selectedSessionId;
                const className =
                  scopedClasses.find((item) => item.id === session.class_id)
                    ?.name ?? "Class";
                return (
                  <PlannerCard
                    key={session.id}
                    className={`p-4 transition-shadow ${
                      active ? "ring-2 ring-teal-600" : "hover:shadow-md"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedSessionId(active ? "" : session.id)
                      }
                      className="flex w-full flex-col gap-1.5 rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
                    >
                      <span className="text-sm font-bold text-stone-900">
                        {session.log_date}
                      </span>
                      <span className="text-xs font-medium text-teal-800">
                        {session.tp_criteria}
                      </span>
                      <span className="text-xs text-stone-500">{className}</span>
                    </button>
                  </PlannerCard>
                );
              })}
            </div>
          )}

          {selectedSession && (
            <PlannerCard className="overflow-hidden">
              <div className="border-b border-stone-200 px-4 py-3 sm:px-5">
                <h3 className="text-sm font-bold text-stone-900">
                  {selectedSession.log_date} — {selectedSession.tp_criteria}
                </h3>
                <p className="text-xs text-stone-500">
                  Tap a TP pill for each student. Saves automatically.
                </p>
              </div>

              {tpLoading ? (
                <div className="flex justify-center py-12">
                  <LoaderCircle className="h-6 w-6 animate-spin text-teal-700" />
                </div>
              ) : sessionStudents.length === 0 ? (
                <p className="p-6 text-center text-sm text-stone-500">
                  No students in this class yet. Add students from the My
                  Classes page first.
                </p>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {sessionStudents.map((student, index) => (
                    <li
                      key={student.id}
                      className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5"
                    >
                      <span className="w-6 shrink-0 text-xs font-semibold text-stone-400">
                        {index + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-stone-800">
                        {student.full_name}
                      </span>
                      <div
                        role="group"
                        aria-label={`TP value for ${student.full_name}`}
                        className="flex gap-1"
                      >
                        {TP_VALUES.map((value) => {
                          const active = tpRecords[student.id] === value;
                          return (
                            <button
                              key={value}
                              type="button"
                              onClick={() =>
                                saveTpValue(
                                  student.id,
                                  active ? null : value,
                                )
                              }
                              aria-pressed={active}
                              aria-label={`TP${value} for ${student.full_name}`}
                              className={`h-11 w-11 rounded-full text-sm font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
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
                    </li>
                  ))}
                </ul>
              )}
            </PlannerCard>
          )}
        </section>
      )}
    </main>
  );
}
