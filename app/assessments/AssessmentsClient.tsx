"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ClipboardCheck,
  FileText,
  LoaderCircle,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import PlannerCard from "@/components/ui/PlannerCard";
import SlideOverDrawer from "@/components/ui/SlideOverDrawer";
import { createClient } from "@/lib/supabase";
import { uploadClassPdf } from "@/lib/storage";
import {
  fetchDailyAttendance,
  normalizeDate,
  type DailyAttendanceStatus,
} from "@/lib/attendance";
import { displayFormName } from "@/lib/formDisplay";

interface SubjectRow {
  id: string;
  name: string;
  forms: { id: string; name: string; classes: { id: string; name: string }[] }[];
}

interface AssessmentRow {
  id: string;
  class_id: string;
  title: string;
  max_score: number;
  question_pdf_url: string | null;
  assessment_date: string;
}

interface StudentRow {
  id: string;
  full_name: string;
}

interface MarkRow {
  student_id: string;
  score: number | null;
}

interface ClassMarkRow {
  assessment_id: string;
  student_id: string;
  score: number | null;
}

interface AiMatch {
  studentId: string;
  studentName: string;
  parsedName: string;
  score: number;
}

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

/** Normalises a name for fuzzy comparison: lowercase, strip titles/prefixes. */
function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z\s/]/g, " ")
    .replace(/\b(mr|mrs|ms|dr|sir|madam)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function nameTokens(name: string): string[] {
  return normalizeName(name).split(" ").filter(Boolean);
}

/**
 * Scores similarity between a parsed name and a student name.
 * Handles exact match, full containment (e.g. "Ahmad" -> "Ahmad bin Abu"),
 * and token overlap ratios. Returns 0 when too dissimilar.
 */
function matchScore(parsedName: string, studentName: string): number {
  const parsed = normalizeName(parsedName);
  const student = normalizeName(studentName);
  if (!parsed || !student) return 0;

  if (parsed === student) return 1;

  const parsedTokens = nameTokens(parsedName);
  const studentTokens = nameTokens(studentName);
  if (parsedTokens.length === 0 || studentTokens.length === 0) return 0;

  const longTokens =
    parsedTokens.length <= studentTokens.length ? studentTokens : parsedTokens;
  const shortTokens =
    parsedTokens.length <= studentTokens.length ? parsedTokens : studentTokens;

  // Full containment: every token of the shorter name appears in the longer.
  const contained = shortTokens.every((token) =>
    longTokens.some((candidate) => candidate === token),
  );
  if (contained) return 0.9;

  // Weighted token overlap (first/middle-name tokens matter most).
  const matched = shortTokens.filter((token) =>
    longTokens.some((candidate) => candidate === token),
  ).length;
  const ratio = matched / shortTokens.length;
  return ratio >= 0.6 ? ratio * 0.8 : 0;
}

export default function AssessmentsClient() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState("");
  const [teacherId, setTeacherId] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);

  const [subjectId, setSubjectId] = useState("");
  const [formId, setFormId] = useState("");
  const [classId, setClassId] = useState("");

  // Quiz/Exam log bar
  const [assessments, setAssessments] = useState<AssessmentRow[]>([]);
  // Mirror of `assessments` readable inside effects without re-triggering them
  // (so saving the log does not wipe in-progress mark edits).
  const assessmentsRef = useRef<AssessmentRow[]>([]);
  const [selectedAssessmentId, setSelectedAssessmentId] = useState("");
  const [title, setTitle] = useState("");
  const [maxScore, setMaxScore] = useState("100");
  const [assessmentDate, setAssessmentDate] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [existingPdfUrl, setExistingPdfUrl] = useState<string | null>(null);
  const [savingLog, setSavingLog] = useState(false);
  const [logError, setLogError] = useState("");

  // Roster + marks
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [marks, setMarks] = useState<Record<string, string>>({});
  // Snapshot of the marks as recorded in the database for the selected
  // assessment — used to detect unsaved changes.
  const [savedMarksSnapshot, setSavedMarksSnapshot] = useState<
    Record<string, string>
  >({});
  // All mark rows for the selected class's assessments (history stats).
  const [classMarkRows, setClassMarkRows] = useState<ClassMarkRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveNotice, setSaveNotice] = useState("");

  // Attendance for the assessment date
  const [attendance, setAttendance] = useState<DailyAttendanceStatus | null>(
    null,
  );

  const attendanceMap: Record<string, "absent"> = {};
  if (attendance?.logged) {
    for (const id of attendance.absentIds) attendanceMap[id] = "absent";
  }
  const attendanceLogged = Boolean(attendance?.logged);

  // AI quick-fill
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiText, setAiText] = useState("");
  const [aiParsing, setAiParsing] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiResult, setAiResult] = useState<{
    matched: AiMatch[];
    unmatched: { parsedName: string; score: number }[];
    absentSkipped: string[];
  } | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTitle, setDrawerTitle] = useState("Question paper");
  const [drawerPdfUrl, setDrawerPdfUrl] = useState<string | null>(null);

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

  const loadSubjects = useCallback(async () => {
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
  }, [supabase, teacherId]);

  useEffect(() => {
    if (!teacherId) return;
    void Promise.resolve().then(async () => {
      await loadSubjects();
      setLoading(false);
    });
  }, [teacherId, loadSubjects]);

  const selectedSubject = subjects.find((subject) => subject.id === subjectId);
  const selectedForm = selectedSubject?.forms.find((form) => form.id === formId);
  const classes = selectedForm?.classes ?? [];

  useEffect(() => {
    void Promise.resolve().then(() => {
      setAssessmentDate(new Date().toISOString().slice(0, 10));
    });
  }, []);

  const loadAssessments = useCallback(
    async (activeClassId: string, options?: { autoSelect?: boolean }) => {
      const assessmentsResult = await supabase
        .from("assessments")
        .select(
          "id, class_id, title, max_score, question_pdf_url, assessment_date",
        )
        .eq("class_id", activeClassId)
        .order("assessment_date", { ascending: false })
        .order("created_at", { ascending: false });

      if (assessmentsResult.error) {
        setLogError("We couldn’t load the logged quizzes for this class.");
        setAssessments([]);
        setClassMarkRows([]);
        return;
      }

      const rows = (assessmentsResult.data ?? []) as AssessmentRow[];
      const ids = rows.map((row) => row.id);
      let markRows: ClassMarkRow[] = [];
      if (ids.length > 0) {
        const { data, error } = await supabase
          .from("assessment_marks")
          .select("assessment_id, student_id, score")
          .in("assessment_id", ids);
        if (error) {
          markRows = [];
        } else {
          markRows = (data ?? []) as ClassMarkRow[];
        }
      }

      setClassMarkRows(markRows);
      setAssessments(rows);

      // On first load for a class, pre-select the most recent assessment so
      // its recorded marks hydrate immediately.
      if (options?.autoSelect && rows.length > 0 && !assessmentsRef.current.length) {
        setSelectedAssessmentId((current) => current || rows[0].id);
      }
    },
    [supabase],
  );

  useEffect(() => {
    if (!classId) {
      void Promise.resolve().then(() => {
        setAssessments([]);
        setSelectedAssessmentId("");
        setStudents([]);
        setMarks({});
        setSavedMarksSnapshot({});
        setClassMarkRows([]);
      });
      return;
    }
    void Promise.resolve().then(() => {
      setSelectedAssessmentId("");
      setAssessments([]);
      assessmentsRef.current = [];
      void loadAssessments(classId, { autoSelect: true });
    });
  }, [classId, loadAssessments]);

  useEffect(() => {
    assessmentsRef.current = assessments;
  }, [assessments]);

  const loadRoster = useCallback(
    async (activeClassId: string, assessment: AssessmentRow | null) => {
      const [studentsResult, marksResult] = await Promise.all([
        supabase
          .from("students")
          .select("id, full_name")
          .eq("class_id", activeClassId)
          .order("full_name"),
        assessment
          ? supabase
              .from("assessment_marks")
              .select("student_id, score")
              .eq("assessment_id", assessment.id)
          : Promise.resolve({ data: [], error: null } as const),
      ]);

      if (studentsResult.error || marksResult.error) {
        setSaveError("We couldn’t load the class roster just now. Please try again.");
        setStudents([]);
        setMarks({});
        setSavedMarksSnapshot({});
        return;
      }

      setStudents((studentsResult.data ?? []) as StudentRow[]);
      const markMap: Record<string, string> = {};
      for (const row of (marksResult.data ?? []) as MarkRow[]) {
        markMap[row.student_id] = row.score === null ? "" : String(row.score);
      }
      setMarks(markMap);
      // Snapshot the DB state so "Unsaved changes" detection is accurate.
      setSavedMarksSnapshot({ ...markMap });
    },
    [supabase],
  );

  const selectedAssessment =
    assessments.find((item) => item.id === selectedAssessmentId) ?? null;

  // Selecting an existing quiz switches the log bar into "editing" mode.
  // Uses assessmentsRef instead of `assessments` so re-fetching the list
  // (e.g. after saving the log) does not re-run and wipe unsaved mark edits.
  useEffect(() => {
    if (!classId) return;
    if (!selectedAssessmentId) {
      void Promise.resolve().then(() => {
        setStudents([]);
        setMarks({});
        setSavedMarksSnapshot({});
        setExistingPdfUrl(null);
        setPdfFile(null);
      });
      return;
    }
    const assessment = assessmentsRef.current.find(
      (item) => item.id === selectedAssessmentId,
    );
    if (!assessment) return;
    void Promise.resolve().then(() => {
      setTitle(assessment.title);
      setMaxScore(String(assessment.max_score));
      setAssessmentDate(assessment.assessment_date);
      setExistingPdfUrl(assessment.question_pdf_url);
      setPdfFile(null);
      void loadRoster(classId, assessment);
    });
  }, [selectedAssessmentId, classId, loadRoster]);

  // Class changed without a selected quiz: still show the roster ready for
  // a new log entry.
  useEffect(() => {
    if (classId && !selectedAssessmentId) {
      void Promise.resolve().then(() => {
        void loadRoster(classId, null);
      });
    }
  }, [classId, selectedAssessmentId, loadRoster]);

  const currentMaxScore = Number(maxScore) || 0;

  const loadAttendance = useCallback(async () => {
    if (!classId || !assessmentDate) {
      setAttendance(null);
      return;
    }
    const status = await fetchDailyAttendance(
      supabase,
      classId,
      assessmentDate,
      students.map((student) => student.id),
    );
    setAttendance(status);
  }, [supabase, classId, assessmentDate, students]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      void loadAttendance();
    });
  }, [loadAttendance]);

  async function handleSaveLog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!classId) {
      setLogError("Choose a subject, form, and class first.");
      return;
    }
    if (!title.trim()) {
      setLogError("Please give the assessment a title.");
      return;
    }
    const parsedMaxScore = Number(maxScore);
    if (!Number.isFinite(parsedMaxScore) || parsedMaxScore <= 0) {
      setLogError("The maximum score must be a number above 0.");
      return;
    }

    setSavingLog(true);
    setLogError("");
    try {
      let questionPdfUrl = existingPdfUrl;
      if (pdfFile) {
        questionPdfUrl = await uploadClassPdf(pdfFile, "exam-pdfs");
      }

      let savedId = selectedAssessmentId;
      if (selectedAssessmentId) {
        const { error } = await supabase
          .from("assessments")
          .update({
            title: title.trim(),
            max_score: parsedMaxScore,
            assessment_date: assessmentDate,
            question_pdf_url: questionPdfUrl,
          })
          .eq("id", selectedAssessmentId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from("assessments")
          .insert({
            class_id: classId,
            title: title.trim(),
            max_score: parsedMaxScore,
            assessment_date: assessmentDate,
            question_pdf_url: questionPdfUrl,
          })
          .select("id")
          .single();
        if (error) throw error;
        savedId = data.id;
      }

      setPdfFile(null);
      // Re-fetch the list for the history section; the ref guard inside
      // loadAssessments and the selection effect keep the current selection
      // and any unsaved mark edits intact.
      await loadAssessments(classId, { autoSelect: true });
      setSelectedAssessmentId(savedId);
      setSaveNotice("Log saved. Marks below save together when you click Save marks.");
    } catch (error) {
      setLogError(
        error instanceof Error
          ? error.message
          : "We couldn’t save that assessment log. Please try again.",
      );
    } finally {
      setSavingLog(false);
    }
  }

  async function handleSaveMarks() {
    if (!selectedAssessmentId) {
      setSaveError("Save the quiz/exam log above first, then save marks.");
      return;
    }
    setSaving(true);
    setSaveError("");
    setSaveNotice("");

    const rows: { assessment_id: string; student_id: string; score: number }[] =
      [];
    const clearIds: string[] = [];
    for (const student of students) {
      if (attendanceMap[student.id] === "absent") continue;
      const raw = (marks[student.id] ?? "").trim();
      if (raw === "") continue;
      const score = Number(raw);
      if (!Number.isFinite(score) || score < 0) {
        setSaveError(
          `${student.full_name} has an invalid mark. Marks must be 0 or more.`,
        );
        setSaving(false);
        return;
      }
      if (score > currentMaxScore) {
        setSaveError(
          `${student.full_name}’s mark is above the maximum score of ${currentMaxScore}.`,
        );
        setSaving(false);
        return;
      }
      rows.push({
        assessment_id: selectedAssessmentId,
        student_id: student.id,
        score,
      });
    }
    for (const student of students) {
      if (!(student.id in marks) || (marks[student.id] ?? "").trim() === "") {
        clearIds.push(student.id);
      }
    }

    try {
      if (rows.length > 0) {
        const { error } = await supabase
          .from("assessment_marks")
          .upsert(rows, { onConflict: "assessment_id,student_id" });
        if (error) throw error;
      }
      if (clearIds.length > 0) {
        const { error } = await supabase
          .from("assessment_marks")
          .delete()
          .eq("assessment_id", selectedAssessmentId)
          .in("student_id", clearIds);
        if (error) throw error;
      }
      setSaveNotice(
        `Marks saved for ${rows.length} student${rows.length === 1 ? "" : "s"}.`,
      );
      setSavedMarksSnapshot({ ...marks });
      void loadAssessments(classId);
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "We couldn’t save the marks. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  /**
   * Applies AI-extracted marks to the inputs and persists them straight to
   * assessment_marks so nothing is lost on refresh. Falls back to a clear
   * unsaved warning if the write fails.
   */
  async function applyAiMatches(matched: AiMatch[]) {
    setMarks((current) => {
      const next = { ...current };
      for (const item of matched) {
        next[item.studentId] = String(item.score);
      }
      return next;
    });

    if (!selectedAssessmentId) {
      setSaveNotice("");
      setSaveError(
        "AI filled the inputs, but the log isn’t saved yet — click “Log quiz / exam” first, then Save marks.",
      );
      return;
    }

    setAiParsing(true);
    setAiError("");
    try {
      const rows = matched.map((item) => ({
        assessment_id: selectedAssessmentId,
        student_id: item.studentId,
        score: item.score,
      }));
      const { error } = await supabase
        .from("assessment_marks")
        .upsert(rows, { onConflict: "assessment_id,student_id" });
      if (error) throw error;

      // Keep the DB snapshot and history stats in sync.
      setSavedMarksSnapshot((current) => ({
        ...current,
        ...Object.fromEntries(
          matched.map((item) => [item.studentId, String(item.score)]),
        ),
      }));
      setClassMarkRows((current) => {
        const map = new Map(current.map((row) => [row.student_id + row.assessment_id, row]));
        for (const item of matched) {
          map.set(item.studentId + selectedAssessmentId, {
            assessment_id: selectedAssessmentId,
            student_id: item.studentId,
            score: item.score,
          });
        }
        return [...map.values()];
      });
    } catch (error) {
      setAiError(
        error instanceof Error
          ? error.message
          : "We couldn’t auto-save the AI marks. Click Save marks below so they are not lost.",
      );
    } finally {
      setAiParsing(false);
    }
  }

  /** Fills the AI textarea with realistic sample marks for the current roster. */
  function handleFillSample() {
    const max = currentMaxScore || 100;
    const sample = students
      .map((student, index) => {
        const seed = (index + 1) * 37;
        const spread = Math.max(10, Math.round(max * 0.35));
        const score = Math.min(
          max,
          Math.max(
            0,
            Math.round(max * 0.72 + ((seed % spread) - spread / 2)),
          ),
        );
        return `${index + 1}. ${student.full_name} ${score}`;
      })
      .join("\n");
    setAiText(sample);
    setAiError("");
  }

  async function handleAiParse() {
    if (!aiText.trim()) {
      setAiError("Type or paste the marks list first.");
      return;
    }
    if (students.length === 0) {
      setAiError("Select a class with students first.");
      return;
    }

    setAiParsing(true);
    setAiError("");
    try {
      const response = await fetch("/api/ai-marks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText: aiText }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body?.error ?? "AI request failed.");
      }

      const parsedMarks: { name: string; score: number }[] = body.marks ?? [];
      const parsedMax = currentMaxScore || Infinity;

      const matched: AiMatch[] = [];
      const unmatched: { parsedName: string; score: number }[] = [];
      const usedStudentIds = new Set<string>();

      for (const entry of parsedMarks) {
        let bestStudent: StudentRow | null = null;
        let bestScore = 0;
        for (const student of students) {
          if (usedStudentIds.has(student.id)) continue;
          if (attendanceMap[student.id] === "absent") continue;
          const score = matchScore(entry.name, student.full_name);
          if (score > bestScore) {
            bestScore = score;
            bestStudent = student;
          }
        }
        if (bestStudent && bestScore >= 0.6) {
          usedStudentIds.add(bestStudent.id);
          matched.push({
            studentId: bestStudent.id,
            studentName: bestStudent.full_name,
            parsedName: entry.name,
            score: entry.score,
          });
        } else {
          unmatched.push({ parsedName: entry.name, score: entry.score });
        }
      }

      const absentSkipped = students.filter(
        (student) => attendanceMap[student.id] === "absent",
      );
      const absentInText = absentSkipped.filter((absent) =>
        parsedMarks.some((entry) => matchScore(entry.name, absent.full_name) >= 0.6),
      );

      const overMax = matched.filter((item) => item.score > parsedMax);
      if (overMax.length > 0) {
        setAiError(
          `${overMax.length} mark${overMax.length === 1 ? " exceeds" : "s exceed"} the maximum score of ${currentMaxScore}. Review before saving.`,
        );
      }

      setAiResult({
        matched,
        unmatched,
        absentSkipped: absentInText.map((student) => student.full_name),
      });
    } catch (error) {
      setAiError(
        error instanceof Error
          ? error.message
          : "We couldn’t read that marks list. Please try again.",
      );
    } finally {
      setAiParsing(false);
    }
  }

  function openPdf(url: string | null | undefined, titleText: string) {
    if (!url) return;
    setDrawerTitle(titleText);
    setDrawerPdfUrl(url);
    setDrawerOpen(true);
  }

  const [deletingAssessmentId, setDeletingAssessmentId] = useState<
    string | null
  >(null);

  async function handleDeleteAssessment(assessment: AssessmentRow) {
    if (
      !window.confirm(
        `Delete this assessment and all its recorded student marks?\n\n"${assessment.title}" (${assessment.assessment_date}) — Cancel / Confirm (OK)`,
      )
    ) {
      return;
    }

    setDeletingAssessmentId(assessment.id);
    setLogError("");
    setSaveError("");
    try {
      const { error: childError } = await supabase
        .from("assessment_marks")
        .delete()
        .eq("assessment_id", assessment.id);
      if (childError) throw childError;

      const { error: parentError } = await supabase
        .from("assessments")
        .delete()
        .eq("id", assessment.id);
      if (parentError) throw parentError;

      setAssessments((prev) => {
        const next = prev.filter((item) => item.id !== assessment.id);
        setSelectedAssessmentId((current) =>
          current === assessment.id ? (next[0]?.id ?? "") : current,
        );
        return next;
      });
      setClassMarkRows((prev) =>
        prev.filter((row) => row.assessment_id !== assessment.id),
      );
    } catch (error) {
      setLogError(
        error instanceof Error
          ? error.message
          : "We couldn’t delete that assessment. Please try again.",
      );
    } finally {
      setDeletingAssessmentId(null);
    }
  }

  const selectedClassName = classes.find((item) => item.id === classId)?.name;

  /** Switches to a blank new log entry (deselects any assessment). */
  function handleNewAssessment() {
    setSelectedAssessmentId("");
    setTitle("");
    setMaxScore("100");
    setAssessmentDate(new Date().toISOString().slice(0, 10));
    setExistingPdfUrl(null);
    setPdfFile(null);
    setMarks({});
    setSavedMarksSnapshot({});
    setSaveNotice("");
    setSaveError("");
    setLogError("");
  }

  /** Marks recorded in the DB for the selected assessment. */
  const savedCount = students.filter(
    (student) =>
      (savedMarksSnapshot[student.id] ?? "").trim() !== "" &&
      attendanceMap[student.id] !== "absent",
  ).length;
  const hasUnsavedChanges =
    selectedAssessmentId !== "" &&
    (saving
      ? false
      : students.some(
          (student) =>
            (marks[student.id] ?? "").trim() !==
            (savedMarksSnapshot[student.id] ?? "").trim(),
        ));

  /** Marked count + class average for every assessment card in the history. */
  const assessmentStats = new Map(
    assessments.map((assessment) => {
      const rows = classMarkRows.filter(
        (row) => row.assessment_id === assessment.id,
      );
      const scores = rows
        .map((row) => row.score)
        .filter((score): score is number => score !== null);
      const total = scores.reduce((sum, score) => sum + score, 0);
      const average =
        scores.length > 0 && assessment.max_score > 0
          ? Math.round((total / scores.length / assessment.max_score) * 100)
          : null;
      return [
        assessment.id,
        {
          marked: scores.length,
          average,
        },
      ];
    }),
  );

  if (loading) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-[1440px] items-center justify-center px-4">
        <LoaderCircle className="h-6 w-6 animate-spin text-teal-700" />
      </main>
    );
  }

  const enteredCount = students.filter(
    (student) => (marks[student.id] ?? "").trim() !== "",
  ).length;
  const enteredTotal = students.reduce((sum, student) => {
    const value = Number(marks[student.id]);
    return Number.isFinite(value) ? sum + value : sum;
  }, 0);

  return (
    <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pb-10">
      <div className="mb-6 flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-sm">
          <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900">
            Quiz &amp; Exam Marks
          </h1>
          <p className="text-sm text-stone-500">
            Log quizzes and exams, then enter marks per student.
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
            placeholder="Choose a subject"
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
            placeholder="Choose a form"
            options={(selectedSubject?.forms ?? []).map((form) => ({
              value: form.id,
              label: displayFormName(
                form.name,
                form.classes[0]?.name,
              ),
            }))}
          />
          <Select
            label="Class"
            value={classId}
            onChange={setClassId}
            disabled={!formId}
            placeholder="Choose a class"
            options={classes.map((item) => ({
              value: item.id,
              label: item.name,
            }))}
          />
        </div>
      </PlannerCard>

      {classId && (
        <>
          {assessments.length > 0 && (
            <section aria-label="Quiz & exam history" className="mb-6">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold text-stone-800">
                  Quiz &amp; Exam History
                </h2>
                <button
                  type="button"
                  onClick={handleNewAssessment}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 text-sm font-semibold text-teal-800 shadow-sm transition-colors hover:bg-teal-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New Quiz / Exam
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {assessments.map((assessment) => {
                  const stats = assessmentStats.get(assessment.id);
                  const isSelected = assessment.id === selectedAssessmentId;
                  return (
                    <button
                      key={assessment.id}
                      type="button"
                      onClick={() => setSelectedAssessmentId(assessment.id)}
                      aria-current={isSelected ? "true" : "false"}
                      className={`group flex flex-col gap-2 rounded-2xl border p-4 text-left shadow-sm transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
                        isSelected
                          ? "border-teal-600 bg-teal-50 ring-1 ring-teal-600/30"
                          : "border-stone-200 bg-white hover:border-teal-300 hover:bg-[#FAF9F6]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`min-w-0 truncate text-sm font-bold ${
                            isSelected ? "text-teal-900" : "text-stone-800"
                          }`}
                        >
                          {assessment.title}
                        </span>
                        {assessment.question_pdf_url && (
                          <FileText
                            className="h-4 w-4 shrink-0 text-teal-700"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <p className="text-xs font-medium text-stone-500">
                        {assessment.assessment_date} · out of{" "}
                        {assessment.max_score}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                            (stats?.marked ?? 0) > 0
                              ? "bg-teal-100 text-teal-800"
                              : "bg-stone-100 text-stone-500"
                          }`}
                        >
                          {stats?.marked ?? 0}/{students.length || "–"} marked
                        </span>
                        {stats?.average !== null &&
                          stats?.average !== undefined && (
                            <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-semibold text-stone-600">
                              Avg: {stats.average}%
                            </span>
                          )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <PlannerCard className="mb-6 p-4 sm:p-5">
            <form onSubmit={handleSaveLog} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-stone-900">
                  Quiz / Exam Log
                </h2>
                {assessments.length > 0 && (
                  <label className="flex items-center gap-2 text-xs font-semibold text-stone-500">
                    Existing log
                    <select
                      value={selectedAssessmentId}
                      onChange={(event) =>
                        setSelectedAssessmentId(event.target.value)
                      }
                      className="min-h-9 rounded-lg border border-stone-300 bg-white px-2 text-sm font-medium text-stone-800 shadow-sm focus:border-teal-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30"
                    >
                      <option value="">New log entry…</option>
                      {assessments.map((assessment) => (
                        <option key={assessment.id} value={assessment.id}>
                          {assessment.title} · {assessment.assessment_date}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {selectedAssessmentId && selectedAssessment && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleDeleteAssessment(selectedAssessment)
                    }
                    disabled={deletingAssessmentId === selectedAssessment.id}
                    aria-label={`Delete assessment ${selectedAssessment.title}`}
                    className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-semibold text-stone-500 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400/40 disabled:opacity-50"
                  >
                    {deletingAssessmentId === selectedAssessment.id ? (
                      <LoaderCircle
                        className="h-3.5 w-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Delete log
                  </button>
                )}
              </div>

              <div className="grid gap-4 lg:grid-cols-[2fr_1fr_1fr]">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                    Assessment title
                  </span>
                  <input
                    type="text"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder="e.g. Ujian 1"
                    className="min-h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-800 shadow-sm focus:border-teal-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                    Max score
                  </span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    value={maxScore}
                    onChange={(event) => setMaxScore(event.target.value)}
                    className="min-h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-800 shadow-sm focus:border-teal-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                    Date
                  </span>
                  <input
                    type="date"
                    value={assessmentDate}
                    onChange={(event) => setAssessmentDate(event.target.value)}
                    className="min-h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-800 shadow-sm focus:border-teal-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="flex min-h-11 flex-1 items-center gap-2 rounded-xl border border-dashed border-stone-300 bg-white px-3 text-sm text-stone-600">
                  <FileText className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
                  <input
                    type="file"
                    accept="application/pdf"
                    onChange={(event) =>
                      setPdfFile(event.target.files?.[0] ?? null)
                    }
                    className="w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-teal-50 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-teal-800"
                  />
                </label>
                {pdfFile && (
                  <button
                    type="button"
                    onClick={() => setPdfFile(null)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-stone-100 px-3 text-sm font-semibold text-stone-600 transition-colors hover:bg-stone-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Remove
                  </button>
                )}
                {(pdfFile || existingPdfUrl) && (
                  <button
                    type="button"
                    onClick={() =>
                      openPdf(
                        pdfFile ? undefined : existingPdfUrl,
                        `${title || "Log entry"} — question paper`,
                      )
                    }
                    disabled={!existingPdfUrl}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-teal-50 px-3 text-sm font-semibold text-teal-800 transition-colors hover:bg-teal-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 disabled:opacity-50"
                  >
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    {existingPdfUrl ? "Preview paper" : "Preview after save"}
                  </button>
                )}
              </div>

              {logError && (
                <p className="flex items-center gap-2 text-sm text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {logError}
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingLog}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
                >
                  {savingLog && (
                    <LoaderCircle
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  {savingLog
                    ? "Saving…"
                    : selectedAssessmentId
                      ? "Save log"
                      : "Log quiz / exam"}
                </button>
              </div>
            </form>
          </PlannerCard>

          <div className="mb-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-stone-800">
                {selectedClassName ? `${selectedClassName} roster` : "Roster"}
                <span className="ml-2 text-sm font-medium text-stone-500">
                  {students.length} student{students.length === 1 ? "" : "s"}
                </span>
              </h2>
              <button
                type="button"
                onClick={() => {
                  setAiDrawerOpen(true);
                  setAiError("");
                }}
                disabled={students.length === 0}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                AI Quick-Fill
              </button>
            </div>

            {saveNotice && (
              <p className="mb-3 flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-sm font-medium text-teal-800">
                <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                {saveNotice}
              </p>
            )}
            {saveError && (
              <p className="mb-3 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {saveError}
              </p>
            )}

            {students.length > 0 && !attendanceLogged && (
              <p className="mb-3 rounded-xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-xs font-medium text-stone-500">
                No attendance logged for this date — showing all students.
              </p>
            )}
            {students.length > 0 && assessmentDate && (
              <p className="mb-3 rounded-xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-xs font-medium text-stone-500">
                {attendance?.logged
                  ? `Attendance matched: ${attendance.presentCount} present, ${attendance.absentCount} absent for ${attendance.date}`
                  : `No attendance record found in DB for ${normalizeDate(assessmentDate)}`}
              </p>
            )}

            {students.length === 0 ? (
              <PlannerCard className="p-8 text-center text-sm text-stone-500">
                No students in this class yet. Add students from the My Classes
                page first.
              </PlannerCard>
            ) : (
              <PlannerCard className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-3 sm:px-5">
                  <p className="text-xs font-medium text-stone-500">
                    Enter marks out of {currentMaxScore || "–"}. Click{" "}
                    <span className="font-semibold text-stone-700">
                      Save marks
                    </span>{" "}
                    to record them.
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-600">
                      {enteredCount}/{students.length} entered
                    </span>
                    <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
                      Total: {enteredTotal}
                    </span>
                  </div>
                </div>
                <ul className="divide-y divide-stone-100">
                  {students.map((student, index) => {
                    const absent = attendanceMap[student.id] === "absent";
                    return (
                      <li
                        key={student.id}
                        className="flex items-center gap-3 px-4 py-2.5 sm:px-5"
                      >
                        <span className="w-6 shrink-0 text-xs font-semibold text-stone-400">
                          {index + 1}
                        </span>
                        <span
                          className={`min-w-0 flex-1 truncate text-sm font-medium ${
                            absent ? "text-stone-400" : "text-stone-800"
                          }`}
                        >
                          {student.full_name}
                        </span>
                        {absent && (
                          <span className="shrink-0 rounded-full bg-stone-200 px-2 py-0.5 text-xs font-semibold text-stone-500">
                            Absent
                          </span>
                        )}
                        <span className="shrink-0 text-xs text-stone-400">
                          / {currentMaxScore || "?"}
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          max={currentMaxScore || undefined}
                          value={marks[student.id] ?? ""}
                          disabled={absent}
                          onChange={(event) => {
                            setMarks((current) => ({
                              ...current,
                              [student.id]: event.target.value,
                            }));
                            setSaveNotice("");
                          }}
                          placeholder="–"
                          aria-label={`Mark for ${student.full_name}`}
                          aria-disabled={absent}
                          className="h-11 w-20 shrink-0 rounded-xl border border-stone-300 bg-white px-3 text-center text-sm font-semibold text-stone-800 shadow-sm focus:border-teal-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30 disabled:bg-stone-100 disabled:text-stone-300"
                        />
                      </li>
                    );
                  })}
                </ul>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 px-4 py-3 sm:px-5">
                  <div className="flex items-center gap-2">
                    {selectedAssessmentId ? (
                      hasUnsavedChanges ? (
                        <span
                          title="You have edits that are not saved to the database yet."
                          className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800"
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-amber-500"
                            aria-hidden="true"
                          />
                          Unsaved changes
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-teal-600"
                            aria-hidden="true"
                          />
                          Saved in database · {savedCount}/
                          {students.length} marked
                        </span>
                      )
                    ) : (
                      <span className="rounded-full border border-stone-200 bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-500">
                        Save the log first to record marks
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveMarks}
                    disabled={saving || !selectedAssessmentId}
                    className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 disabled:opacity-60 ${
                      hasUnsavedChanges
                        ? "bg-teal-600 ring-2 ring-amber-300 ring-offset-1 hover:bg-teal-800"
                        : "bg-teal-700 hover:bg-teal-800"
                    }`}
                  >
                    {saving && (
                      <LoaderCircle
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    )}
                    {saving ? "Saving…" : "Save marks"}
                  </button>
                </div>
              </PlannerCard>
            )}
          </div>
        </>
      )}

      {!classId && !fetchError && (
        <PlannerCard className="p-8 text-center text-sm text-stone-500">
          Choose a subject, form, and class above to log a quiz or exam.
        </PlannerCard>
      )}

      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={drawerTitle}
        pdfUrl={drawerPdfUrl}
      />

      <SlideOverDrawer
        open={aiDrawerOpen}
        onClose={() => setAiDrawerOpen(false)}
        title="AI Quick-Fill Marks"
      >
        <div className="flex h-full flex-col gap-4 p-5">
          {(existingPdfUrl || pdfFile) && (
            <div className="flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm">
              <FileText
                className="h-4 w-4 shrink-0 text-teal-700"
                aria-hidden="true"
              />
              {pdfFile ? (
                <span className="min-w-0 flex-1 truncate font-medium text-stone-600">
                  {pdfFile.name} — save the log to preview it.
                </span>
              ) : (
                <a
                  href={existingPdfUrl ?? "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 flex-1 truncate font-semibold text-teal-700 underline decoration-teal-300 underline-offset-2 hover:text-teal-800"
                >
                  {title || "Question paper"} (PDF)
                </a>
              )}
            </div>
          )}

          <p className="text-sm text-stone-600">
            Paste or type the marks list — for example{" "}
            <span className="font-medium text-stone-800">
              “Ahmad 85, Chong Wei Ming 92, Kavitha 78”
            </span>{" "}
            — from WhatsApp, Excel, or notes. The assistant matches names
            against the {selectedClassName ?? "selected class"} roster and
            previews the marks before applying them.
          </p>

          <textarea
            value={aiText}
            onChange={(event) => {
              setAiText(event.target.value);
              setAiResult(null);
            }}
            rows={8}
            placeholder={"Ahmad 85\nChong Wei Ming 92\nKavitha 78"}
            aria-label="Marks list text"
            className="w-full flex-1 resize-none rounded-xl border border-stone-300 bg-white p-3 font-mono text-sm text-stone-800 shadow-sm focus:border-teal-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30"
          />

          {aiError && (
            <p className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {aiError}
            </p>
          )}

          {aiResult && (
            <div className="rounded-xl border border-stone-200 bg-white p-4 text-sm shadow-sm">
              <p className="mb-2 font-semibold text-stone-800">
                Preview — {aiResult.matched.length} match
                {aiResult.matched.length === 1 ? "" : "es"}
              </p>
              {aiResult.matched.length > 0 && (
                <ul className="mb-2 max-h-56 space-y-1 overflow-auto">
                  {aiResult.matched.map((item) => (
                    <li
                      key={item.studentId}
                      className="flex items-center justify-between gap-2 text-stone-700"
                    >
                      <span className="min-w-0 truncate">
                        <span className="font-semibold text-teal-800">
                          ✓
                        </span>{" "}
                        {item.studentName}
                        {item.parsedName !== item.studentName && (
                          <span className="text-xs text-stone-400">
                            {" "}
                            (matched “{item.parsedName}”)
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 font-bold text-stone-900">
                        {item.score}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {aiResult.unmatched.length > 0 && (
                <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide">
                    Not matched — fill these manually
                  </p>
                  <p className="text-xs">
                    {aiResult.unmatched
                      .map(
                        (item) => `${item.parsedName} (${item.score})`,
                      )
                      .join(", ")}
                  </p>
                </div>
              )}
              {aiResult.absentSkipped.length > 0 && (
                <div className="mt-2 rounded-lg bg-stone-100 px-3 py-2 text-stone-600">
                  <p className="text-xs font-semibold">
                    Skipped — absent on {assessmentDate}:
                  </p>
                  <p className="mt-0.5 text-xs">
                    {aiResult.absentSkipped.join(", ")}
                  </p>
                </div>
              )}
              {aiResult.matched.length === 0 &&
                aiResult.unmatched.length === 0 && (
                  <p className="text-stone-500">
                    No marks were found in that text.
                  </p>
                )}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={handleFillSample}
              disabled={aiParsing || students.length === 0}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 text-sm font-medium text-stone-500 shadow-sm transition-colors hover:border-stone-400 hover:bg-stone-50 hover:text-stone-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 disabled:opacity-50"
            >
              Fill sample marks
            </button>
            {aiResult && aiResult.matched.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  void applyAiMatches(aiResult.matched);
                  setAiDrawerOpen(false);
                  setSaveNotice(
                    `AI filled ${aiResult.matched.length} mark${aiResult.matched.length === 1 ? "" : "s"} and saved them to the database.`,
                  );
                }}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 text-sm font-semibold text-teal-800 transition-colors hover:bg-teal-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
              >
                <ClipboardCheck
                  className="h-4 w-4"
                  aria-hidden="true"
                />
                Apply {aiResult.matched.length} mark
                {aiResult.matched.length === 1 ? "" : "s"}
              </button>
            )}
            <button
              type="button"
              onClick={handleAiParse}
              disabled={aiParsing}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
            >
              {aiParsing ? (
                <LoaderCircle
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              )}
              {aiParsing ? "Reading marks…" : "Extract Marks with AI"}
            </button>
          </div>
        </div>
      </SlideOverDrawer>
    </main>
  );
}
