"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ClipboardCheck,
  FileText,
  LoaderCircle,
  Plus,
} from "lucide-react";
import PlannerCard from "@/components/ui/PlannerCard";
import SlideOverDrawer from "@/components/ui/SlideOverDrawer";
import { createClient } from "@/lib/supabase";
import { uploadClassPdf } from "@/lib/storage";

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

  const [assessments, setAssessments] = useState<AssessmentRow[]>([]);
  const [selectedAssessmentId, setSelectedAssessmentId] = useState("");

  const [students, setStudents] = useState<StudentRow[]>([]);
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [savingStudentId, setSavingStudentId] = useState<string | null>(null);
  const [markError, setMarkError] = useState("");

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [title, setTitle] = useState("");
  const [maxScore, setMaxScore] = useState("100");
  const [assessmentDate, setAssessmentDate] = useState(
    () => new Date().toISOString().slice(0, 10),
  );
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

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
      .order("name");

    if (error) {
      setFetchError("We couldn’t load your subjects just now. Please try again.");
      setSubjects([]);
      return;
    }

    setSubjects((data ?? []) as SubjectRow[]);
  }, [supabase]);

  useEffect(() => {
    if (!teacherId) return;
    void loadSubjects().finally(() => setLoading(false));
  }, [teacherId, loadSubjects]);

  const selectedSubject = subjects.find((subject) => subject.id === subjectId);
  const selectedForm = selectedSubject?.forms.find((form) => form.id === formId);
  const classes = selectedForm?.classes ?? [];

  const loadAssessments = useCallback(
    async (activeClassId: string) => {
      const { data, error } = await supabase
        .from("assessments")
        .select(
          "id, class_id, title, max_score, question_pdf_url, assessment_date",
        )
        .eq("class_id", activeClassId)
        .order("assessment_date", { ascending: false })
        .order("created_at", { ascending: false });

      if (error) {
        setFetchError("We couldn’t load the assessments for this class.");
        setAssessments([]);
        return;
      }

      setAssessments((data ?? []) as AssessmentRow[]);
    },
    [supabase],
  );

  useEffect(() => {
    if (!classId) {
      setAssessments([]);
      setSelectedAssessmentId("");
      return;
    }
    setSelectedAssessmentId("");
    void loadAssessments(classId);
  }, [classId, loadAssessments]);

  const selectedAssessment =
    assessments.find((item) => item.id === selectedAssessmentId) ?? null;

  const loadMarks = useCallback(
    async (assessment: AssessmentRow) => {
      setMarkError("");
      const [studentsResult, marksResult] = await Promise.all([
        supabase
          .from("students")
          .select("id, full_name")
          .eq("class_id", assessment.class_id)
          .order("full_name"),
        supabase
          .from("assessment_marks")
          .select("student_id, score")
          .eq("assessment_id", assessment.id),
      ]);

      if (studentsResult.error || marksResult.error) {
        setMarkError("We couldn’t load this assessment just now. Please try again.");
        setStudents([]);
        setMarks({});
        return;
      }

      setStudents((studentsResult.data ?? []) as StudentRow[]);
      const markMap: Record<string, string> = {};
      for (const row of (marksResult.data ?? []) as MarkRow[]) {
        markMap[row.student_id] = row.score === null ? "" : String(row.score);
      }
      setMarks(markMap);
    },
    [supabase],
  );

  useEffect(() => {
    if (!selectedAssessment) {
      setStudents([]);
      setMarks({});
      return;
    }
    void loadMarks(selectedAssessment);
  }, [selectedAssessment, loadMarks]);

  async function saveMark(studentId: string, rawValue: string) {
    if (!selectedAssessment) return;
    setMarkError("");

    const trimmed = rawValue.trim();
    if (trimmed === "") {
      setMarks((current) => ({ ...current, [studentId]: "" }));
      const { error } = await supabase
        .from("assessment_marks")
        .delete()
        .eq("assessment_id", selectedAssessment.id)
        .eq("student_id", studentId);
      if (error) {
        setMarkError("We couldn’t clear that mark. Please try again.");
      }
      return;
    }

    const score = Number(trimmed);
    if (!Number.isFinite(score) || score < 0) {
      setMarkError("Marks must be a number of 0 or more.");
      return;
    }
    if (score > selectedAssessment.max_score) {
      setMarkError(
        `Marks can’t be above the maximum score of ${selectedAssessment.max_score}.`,
      );
      return;
    }

    setSavingStudentId(studentId);
    const { error } = await supabase.from("assessment_marks").upsert(
      {
        assessment_id: selectedAssessment.id,
        student_id: studentId,
        score,
      },
      { onConflict: "assessment_id,student_id" },
    );
    setSavingStudentId(null);

    if (error) {
      setMarkError("We couldn’t save that mark. Please try again.");
      return;
    }
    setMarks((current) => ({ ...current, [studentId]: trimmed }));
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!classId) {
      setCreateError("Choose a subject, form, and class first.");
      return;
    }
    const parsedMaxScore = Number(maxScore);
    if (!title.trim()) {
      setCreateError("Please give the assessment a title.");
      return;
    }
    if (!Number.isFinite(parsedMaxScore) || parsedMaxScore <= 0) {
      setCreateError("The maximum score must be a number above 0.");
      return;
    }

    setCreating(true);
    setCreateError("");
    try {
      let questionPdfUrl: string | null = null;
      if (pdfFile) {
        questionPdfUrl = await uploadClassPdf(pdfFile, "exam-pdfs");
      }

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

      setShowCreateForm(false);
      setTitle("");
      setMaxScore("100");
      setPdfFile(null);
      await loadAssessments(classId);
      setSelectedAssessmentId(data.id);
    } catch (error) {
      setCreateError(
        error instanceof Error
          ? error.message
          : "We couldn’t create that assessment. Please try again.",
      );
    } finally {
      setCreating(false);
    }
  }

  function openPdf(url: string | null, titleText: string) {
    if (!url) return;
    setDrawerTitle(titleText);
    setDrawerPdfUrl(url);
    setDrawerOpen(true);
  }

  if (loading) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-[1440px] items-center justify-center px-4">
        <LoaderCircle className="h-6 w-6 animate-spin text-teal-700" />
      </main>
    );
  }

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
            Record quiz and exam marks separately from homework.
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
              label: form.name,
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
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-stone-800">
              Assessments ({assessments.length})
            </h2>
            <button
              type="button"
              onClick={() => setShowCreateForm((current) => !current)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New quiz / exam
            </button>
          </div>

          {showCreateForm && (
            <PlannerCard className="mb-6 p-4 sm:p-5">
              <form onSubmit={handleCreate} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                      Title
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

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                    Question paper PDF (optional)
                  </span>
                  <input
                    type="file"
                    accept="application/pdf"
                    onChange={(event) =>
                      setPdfFile(event.target.files?.[0] ?? null)
                    }
                    className="rounded-xl border border-dashed border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-600 file:mr-3 file:rounded-lg file:border-0 file:bg-teal-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-teal-800"
                  />
                  {pdfFile && (
                    <span className="text-xs text-stone-500">
                      {pdfFile.name}
                    </span>
                  )}
                </label>

                {createError && (
                  <p className="flex items-center gap-2 text-sm text-red-700">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {createError}
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={creating}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
                  >
                    {creating && (
                      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                    )}
                    {creating ? "Creating…" : "Create assessment"}
                  </button>
                </div>
              </form>
            </PlannerCard>
          )}

          {assessments.length === 0 && !showCreateForm ? (
            <PlannerCard className="p-8 text-center text-sm text-stone-500">
              No quizzes or exams yet for this class. Create one to start
              entering marks.
            </PlannerCard>
          ) : (
            <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {assessments.map((assessment) => {
                const active = assessment.id === selectedAssessmentId;
                return (
                  <PlannerCard
                    key={assessment.id}
                    className={`p-4 transition-shadow ${
                      active ? "ring-2 ring-teal-600" : "hover:shadow-md"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedAssessmentId(
                          active ? "" : assessment.id,
                        )
                      }
                      className="flex w-full flex-col gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 rounded-xl"
                    >
                      <span className="text-sm font-bold text-stone-900">
                        {assessment.title}
                      </span>
                      <span className="text-xs font-medium text-stone-500">
                        {assessment.assessment_date} · max{" "}
                        {assessment.max_score}
                      </span>
                    </button>
                    {assessment.question_pdf_url && (
                      <button
                        type="button"
                        onClick={() =>
                          openPdf(
                            assessment.question_pdf_url,
                            `${assessment.title} — question paper`,
                          )
                        }
                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        View question paper
                      </button>
                    )}
                  </PlannerCard>
                );
              })}
            </div>
          )}

          {selectedAssessment && (
            <PlannerCard className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-3 sm:px-5">
                <div>
                  <h3 className="text-sm font-bold text-stone-900">
                    {selectedAssessment.title} — marks entry
                  </h3>
                  <p className="text-xs text-stone-500">
                    Enter each student&apos;s score out of{" "}
                    {selectedAssessment.max_score}. Saves automatically.
                  </p>
                </div>
                <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
                  Total entered: {enteredTotal}
                </span>
              </div>

              {markError && (
                <p className="flex items-center gap-2 border-b border-red-100 bg-red-50 px-4 py-2.5 text-sm text-red-700 sm:px-5">
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {markError}
                </p>
              )}

              {students.length === 0 ? (
                <p className="p-6 text-center text-sm text-stone-500">
                  No students in this class yet. Add students from the My
                  Classes page first.
                </p>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {students.map((student, index) => (
                    <li
                      key={student.id}
                      className="flex items-center gap-3 px-4 py-2.5 sm:px-5"
                    >
                      <span className="w-6 shrink-0 text-xs font-semibold text-stone-400">
                        {index + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-stone-800">
                        {student.full_name}
                      </span>
                      <span className="shrink-0 text-xs text-stone-400">
                        / {selectedAssessment.max_score}
                      </span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        max={selectedAssessment.max_score}
                        value={marks[student.id] ?? ""}
                        onChange={(event) =>
                          setMarks((current) => ({
                            ...current,
                            [student.id]: event.target.value,
                          }))
                        }
                        onBlur={(event) =>
                          saveMark(student.id, event.target.value)
                        }
                        placeholder="–"
                        aria-label={`Score for ${student.full_name}`}
                        className="h-11 w-20 shrink-0 rounded-xl border border-stone-300 bg-white px-3 text-center text-sm font-semibold text-stone-800 shadow-sm focus:border-teal-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30"
                      />
                      {savingStudentId === student.id && (
                        <LoaderCircle
                          className="h-4 w-4 shrink-0 animate-spin text-teal-700"
                          aria-hidden="true"
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </PlannerCard>
          )}
        </>
      )}

      {!classId && !fetchError && (
        <PlannerCard className="p-8 text-center text-sm text-stone-500">
          Choose a subject, form, and class above to see its quizzes and exams.
        </PlannerCard>
      )}

      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={drawerTitle}
        pdfUrl={drawerPdfUrl}
      />
    </main>
  );
}
