"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Copy,
  FileText,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { createClient } from "@/lib/supabase";
import { uploadClassPdf } from "@/lib/storage";
import { fetchDailyAttendance } from "@/lib/attendance";
import { displayFormName } from "@/lib/formDisplay";
import PlannerCard from "@/components/ui/PlannerCard";
import SlideOverDrawer from "@/components/ui/SlideOverDrawer";

interface Subject {
  id: string;
  name: string;
}

interface FormItem {
  id: string;
  subject_id: string;
  name: string;
}

interface ClassItem {
  id: string;
  form_id: string;
  name: string;
}

interface Student {
  id: string;
  class_id: string;
  full_name: string;
}

interface Homework {
  id: string;
  class_id: string;
  title: string;
  pdf_url: string | null;
  due_date: string | null;
}

export default function HomeworkPage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();

  // Hierarchy selectors
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [forms, setForms] = useState<FormItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");
  const [selectedFormId, setSelectedFormId] = useState<string>("");
  const [selectedClassId, setSelectedClassId] = useState<string>("");

  // Class data
  const [students, setStudents] = useState<Student[]>([]);
  const [homeworks, setHomeworks] = useState<Homework[]>([]);
  const [selectedHomeworkId, setSelectedHomeworkId] = useState<string>("");
  const [submittedMap, setSubmittedMap] = useState<Record<string, boolean>>({});
  const [completedMap, setCompletedMap] = useState<Record<string, boolean>>({});

  // Create homework form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);

  // SlideOverDrawer PDF preview state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [previewTitle, setPreviewTitle] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // AI WhatsApp reminder state
  const [reminderDrawerOpen, setReminderDrawerOpen] = useState(false);
  const [reminderLoading, setReminderLoading] = useState(false);
  const [reminderError, setReminderError] = useState<string | null>(null);
  const [reminderMessage, setReminderMessage] = useState<string | null>(null);
  const [reminderLang, setReminderLang] = useState<"bm" | "en">("bm");
  const [reminderIncludeNames, setReminderIncludeNames] = useState(true);
  const [reminderCopied, setReminderCopied] = useState(false);

  // Loading & feedback states
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingClassData, setLoadingClassData] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Attendance lock for the selected homework's due date
  const [attendance, setAttendance] = useState<Awaited<
    ReturnType<typeof fetchDailyAttendance>
  > | null>(null);

  // Per-session toggle: allow recording late submissions for absent students
  const [allowLateSubmissions, setAllowLateSubmissions] = useState(true);

  const attendanceMap: Record<string, boolean> = {};
  if (attendance?.logged) {
    for (const id of attendance.absentIds) attendanceMap[id] = true;
  }
  const attendanceLogged = Boolean(attendance?.logged);

  // 1. Authenticate, then load only the signed-in teacher's subjects
  useEffect(() => {
    let active = true;
    async function loadSubjects() {
      setLoadingInitial(true);
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!active) return;
      if (!user) {
        router.replace("/login");
        return;
      }

      const { data, error } = await supabase
        .from("subjects")
        .select("id, name")
        .eq("teacher_id", user.id)
        .order("name");

      if (!active) return;
      if (error) {
        setErrorMsg(error.message);
      } else {
        const list = data ?? [];
        setSubjects(list);
        if (list.length > 0) {
          setSelectedSubjectId(list[0].id);
        }
      }
      setLoadingInitial(false);
    }
    loadSubjects();
    return () => {
      active = false;
    };
  }, [router, supabase]);

  // 2. Load Forms when Subject changes
  useEffect(() => {
    if (!selectedSubjectId) {
      void Promise.resolve().then(() => {
        setForms([]);
        setSelectedFormId("");
      });
      return;
    }
    let active = true;
    async function loadForms() {
      const { data, error } = await supabase
        .from("forms")
        .select("id, subject_id, name")
        .eq("subject_id", selectedSubjectId)
        .order("name");

      if (!active) return;
      if (error) {
        setErrorMsg(error.message);
      } else {
        const list = data ?? [];
        setForms(list);
        setSelectedFormId(list.length > 0 ? list[0].id : "");
      }
    }
    loadForms();
    return () => {
      active = false;
    };
  }, [selectedSubjectId, supabase]);

  // 3. Load Classes when Form changes
  useEffect(() => {
    if (!selectedFormId) {
      void Promise.resolve().then(() => {
        setClasses([]);
        setSelectedClassId("");
      });
      return;
    }
    let active = true;
    async function loadClasses() {
      const { data, error } = await supabase
        .from("classes")
        .select("id, form_id, name")
        .eq("form_id", selectedFormId)
        .order("name");

      if (!active) return;
      if (error) {
        setErrorMsg(error.message);
      } else {
        const list = data ?? [];
        setClasses(list);
        setSelectedClassId(list.length > 0 ? list[0].id : "");
      }
    }
    loadClasses();
    return () => {
      active = false;
    };
  }, [selectedFormId, supabase]);

  // 4. Load Students & Homeworks when Class changes
  const fetchClassData = useCallback(
    async (classId: string) => {
      if (!classId) {
        setStudents([]);
        setHomeworks([]);
        setSelectedHomeworkId("");
        return;
      }
      setLoadingClassData(true);
      setErrorMsg(null);

      const [studentsRes, homeworksRes] = await Promise.all([
        supabase
          .from("students")
          .select("id, class_id, full_name")
          .eq("class_id", classId)
          .order("full_name"),
        supabase
          .from("homeworks")
          .select("id, class_id, title, pdf_url, due_date")
          .eq("class_id", classId)
          .order("due_date", { ascending: true }),
      ]);

      if (studentsRes.error) {
        setErrorMsg(studentsRes.error.message);
      } else {
        setStudents(studentsRes.data ?? []);
      }

      if (homeworksRes.error) {
        setErrorMsg(homeworksRes.error.message);
      } else {
        const hwList = homeworksRes.data ?? [];
        setHomeworks(hwList);
        setSelectedHomeworkId((prev) =>
          hwList.some((h) => h.id === prev) ? prev : (hwList[0]?.id ?? ""),
        );
      }

      setLoadingClassData(false);
    },
    [supabase],
  );

  useEffect(() => {
    void Promise.resolve().then(() => {
      void fetchClassData(selectedClassId);
    });
  }, [selectedClassId, fetchClassData]);

  // 5. Load Submissions whenever Selected Homework changes
  useEffect(() => {
    if (!selectedHomeworkId) {
      void Promise.resolve().then(() => {
        setSubmittedMap({});
        setCompletedMap({});
      });
      return;
    }
    let active = true;
    async function loadSubmissions() {
      const { data, error } = await supabase
        .from("homework_submissions")
        .select("student_id, is_completed, marks_awarded")
        .eq("homework_id", selectedHomeworkId);

      if (!active) return;
      if (error) {
        setErrorMsg(error.message);
      } else {
        const submitted: Record<string, boolean> = {};
        const completed: Record<string, boolean> = {};
        for (const row of data ?? []) {
          // The table has no submitted column: marks >= 1 implies submitted.
          submitted[row.student_id] =
            (row.marks_awarded ?? 0) >= 1 || Boolean(row.is_completed);
          completed[row.student_id] = Boolean(row.is_completed);
        }
        setSubmittedMap(submitted);
        setCompletedMap(completed);
      }
    }
    loadSubmissions();
    return () => {
      active = false;
    };
  }, [selectedHomeworkId, supabase]);

  // Create a new homework assignment
  async function handleCreateHomework(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedClassId || !title.trim()) return;

    setCreating(true);
    setErrorMsg(null);

    try {
      let pdfUrl: string | null = null;
      if (pdfFile) {
        pdfUrl = await uploadClassPdf(pdfFile, "homework-pdfs");
      }

      const { data, error } = await supabase
        .from("homeworks")
        .insert({
          class_id: selectedClassId,
          title: title.trim(),
          due_date: dueDate || null,
          pdf_url: pdfUrl,
        })
        .select("id, class_id, title, pdf_url, due_date")
        .single();

      if (error) throw new Error(error.message);

      if (data) {
        setHomeworks((prev) => [...prev, data]);
        setSelectedHomeworkId(data.id);
        if (data.pdf_url) {
          await ensureHomeworkMaterial(data.class_id, data.title, data.pdf_url);
        }
      }

      setTitle("");
      setDueDate("");
      setPdfFile(null);
      setShowCreateForm(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to create homework.",
      );
    } finally {
      setCreating(false);
    }
  }

  /**
   * Mirrors a homework PDF into teaching_materials so it also appears in the
   * /materials archive (skips silently when a row already exists or the
   * mirror write fails — the homework itself is already saved).
   */
  async function ensureHomeworkMaterial(
    classId: string,
    homeworkTitle: string,
    pdfUrl: string,
  ) {
    try {
      const { data: existing, error: checkError } = await supabase
        .from("teaching_materials")
        .select("id")
        .eq("class_id", classId)
        .eq("material_pdf_url", pdfUrl)
        .limit(1);

      if (checkError || (existing && existing.length > 0)) return;

      await supabase.from("teaching_materials").insert({
        class_id: classId,
        title: homeworkTitle,
        note: "Homework",
        material_pdf_url: pdfUrl,
        answer_pdf_url: null,
      });
    } catch {
      // Non-fatal: the homework is saved; the material mirror is best-effort.
    }
  }

  // Two-tier automatic scoring:
  //   not submitted          -> marks_awarded 0
  //   submitted, incomplete  -> marks_awarded 1
  //   submitted and complete -> marks_awarded 3
  const saveSubmission = useCallback(
    async (
      studentId: string,
      submitted: boolean,
      completed: boolean,
      revert: () => void,
    ) => {
      if (!selectedHomeworkId) return;
      // marks_awarded is a Postgres generated column (0 when not submitted,
      // 1 for submitted, 3 for submitted & complete) so it must not be
      // written; only is_completed drives it.
      const { error } = await supabase.from("homework_submissions").upsert(
        {
          homework_id: selectedHomeworkId,
          student_id: studentId,
          is_completed: completed,
        },
        { onConflict: "homework_id,student_id" },
      );
      if (error) {
        revert();
        setErrorMsg(`Could not save submission: ${error.message}`);
      }
    },
    [selectedHomeworkId, supabase],
  );

  function handleToggleSubmitted(studentId: string, submitted: boolean) {
    if (attendanceMap[studentId] && !allowLateSubmissions) return;
    // Unticking Submitted also unticks Complete (resets to 0 marks).
    const completed = submitted ? completedMap[studentId] : false;
    const prevSubmitted = submittedMap[studentId];
    const prevCompleted = completedMap[studentId];
    setSubmittedMap((prev) => ({ ...prev, [studentId]: submitted }));
    setCompletedMap((prev) => ({ ...prev, [studentId]: completed }));
    void saveSubmission(studentId, submitted, completed, () => {
      setSubmittedMap((prev) => ({ ...prev, [studentId]: prevSubmitted }));
      setCompletedMap((prev) => ({ ...prev, [studentId]: prevCompleted }));
    });
  }

  function handleToggleCompleted(studentId: string, completed: boolean) {
    if (attendanceMap[studentId] && !allowLateSubmissions) return;
    // Ticking Complete forces Submitted on (awards 3 marks).
    const submitted = completed ? true : submittedMap[studentId];
    const prevSubmitted = submittedMap[studentId];
    const prevCompleted = completedMap[studentId];
    setSubmittedMap((prev) => ({ ...prev, [studentId]: submitted }));
    setCompletedMap((prev) => ({ ...prev, [studentId]: completed }));
    void saveSubmission(studentId, submitted, completed, () => {
      setSubmittedMap((prev) => ({ ...prev, [studentId]: prevSubmitted }));
      setCompletedMap((prev) => ({ ...prev, [studentId]: prevCompleted }));
    });
  }

  const [deletingHomeworkId, setDeletingHomeworkId] = useState<string | null>(
    null,
  );

  async function handleDeleteHomework(hw: Homework) {
    if (
      !window.confirm(
        `Delete this homework and all its student submission marks?\n\n"${hw.title}" — Cancel / Confirm (OK)`,
      )
    ) {
      return;
    }

    setDeletingHomeworkId(hw.id);
    setErrorMsg(null);
    try {
      const { error: childError } = await supabase
        .from("homework_submissions")
        .delete()
        .eq("homework_id", hw.id);
      if (childError) throw childError;

      const { error: parentError } = await supabase
        .from("homeworks")
        .delete()
        .eq("id", hw.id);
      if (parentError) throw parentError;

      setHomeworks((prev) => {
        const next = prev.filter((item) => item.id !== hw.id);
        setSelectedHomeworkId((current) =>
          current === hw.id ? (next[0]?.id ?? "") : current,
        );
        return next;
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to delete homework.",
      );
    } finally {
      setDeletingHomeworkId(null);
    }
  }

  const selectedHomework = homeworks.find((h) => h.id === selectedHomeworkId);
  const selectedHomeworkDate = selectedHomework?.due_date ?? "";

  // Attendance for the selected homework's due date: student -> absent
  useEffect(() => {
    let active = true;
    async function loadAttendance() {
      if (!selectedClassId || !selectedHomeworkDate) {
        setAttendance(null);
        return;
      }
      const status = await fetchDailyAttendance(
        supabase,
        selectedClassId,
        selectedHomeworkDate,
        students.map((student) => student.id),
      );
      if (active) setAttendance(status);
    }
    loadAttendance();
    return () => {
      active = false;
    };
  }, [selectedClassId, selectedHomeworkDate, students, supabase]);

  const completedCount = students.filter((s) => completedMap[s.id]).length;
  const totalMarks = students.reduce((sum, student) => {
    return sum + (submittedMap[student.id] ? (completedMap[student.id] ? 3 : 1) : 0);
  }, 0);

  function openPdfPreview(hw: Homework) {
    setPreviewTitle(hw.title);
    setPreviewUrl(hw.pdf_url);
    setDrawerOpen(true);
  }

  /** Students yet to submit the currently selected homework. */
  const notSubmittedStudents = selectedHomeworkId
    ? students
        .filter((s) => !submittedMap[s.id])
        .map((s) => ({
          id: s.id,
          name: s.full_name,
          absent: Boolean(attendanceMap[s.id]),
        }))
    : [];

  const selectedSubjectName =
    subjects.find((s) => s.id === selectedSubjectId)?.name ?? "";
  const selectedClassName =
    classes.find((c) => c.id === selectedClassId)?.name ?? "";

  async function handleDraftReminder(
    language: "bm" | "en",
    includeNames: boolean,
  ) {
    if (!selectedHomework) return;
    setReminderLoading(true);
    setReminderError(null);
    setReminderMessage(null);
    setReminderCopied(false);
    try {
      const response = await fetch("/api/ai-reminder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: selectedSubjectName,
          className: selectedClassName,
          title: selectedHomework.title,
          dueDate: selectedHomework.due_date,
          pending: notSubmittedStudents.map((s) => ({
            name: s.name,
            absent: s.absent,
          })),
          includeNames,
          language,
        }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body?.error ?? "AI request failed.");
      }
      setReminderMessage(body.message ?? "");
    } catch (err) {
      setReminderError(
        err instanceof Error
          ? err.message
          : "We couldn’t draft that reminder. Please try again.",
      );
    } finally {
      setReminderLoading(false);
    }
  }

  function openReminderDrawer() {
    setReminderDrawerOpen(true);
    void handleDraftReminder(reminderLang, reminderIncludeNames);
  }

  function handleReminderLangToggle(language: "bm" | "en") {
    if (language === reminderLang) return;
    setReminderLang(language);
    setReminderCopied(false);
    void handleDraftReminder(language, reminderIncludeNames);
  }

  function handleReminderNamesToggle(includeNames: boolean) {
    if (includeNames === reminderIncludeNames) return;
    setReminderIncludeNames(includeNames);
    setReminderCopied(false);
    void handleDraftReminder(reminderLang, includeNames);
  }

  async function handleCopyReminder() {
    if (!reminderMessage) return;
    try {
      await navigator.clipboard.writeText(reminderMessage);
      setReminderCopied(true);
      window.setTimeout(() => setReminderCopied(false), 2000);
    } catch {
      setReminderError("Couldn’t copy — please select and copy manually.");
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] px-4 pb-28 pt-6 text-stone-800 sm:px-6 lg:px-8 lg:pb-10">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-stone-900">
              <BookOpen className="h-6 w-6 text-[#0F766E]" />
              Homework Tracker
            </h1>
            <p className="mt-1 text-sm text-stone-500">
              Assign class homework, preview worksheets, and tick off completed
              submissions (+1 mark each).
            </p>
          </div>

          {selectedClassId && (
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#115E59] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
            >
              <Plus className="h-4 w-4" />
              {showCreateForm ? "Close Form" : "New Homework"}
            </button>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMsg}
          </div>
        )}

        {/* Subject -> Form -> Class Selector Card */}
        <PlannerCard className="p-4 sm:p-5">
          {loadingInitial ? (
            <div className="flex items-center gap-2 text-sm text-stone-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#0F766E]" />
              Loading classes...
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-stone-500">
                  Subject
                </label>
                <select
                  value={selectedSubjectId}
                  onChange={(e) => setSelectedSubjectId(e.target.value)}
                  className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] px-3 py-2.5 text-sm font-medium text-stone-800 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                >
                  {subjects.length === 0 && (
                    <option value="">No subjects yet</option>
                  )}
                  {subjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-stone-500">
                  Form / Year
                </label>
                <select
                  value={selectedFormId}
                  onChange={(e) => setSelectedFormId(e.target.value)}
                  disabled={forms.length === 0}
                  className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] px-3 py-2.5 text-sm font-medium text-stone-800 disabled:opacity-50 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                >
                  {forms.length === 0 && (
                    <option value="">No forms available</option>
                  )}
                  {forms.map((form) => (
                    <option key={form.id} value={form.id}>
                      {displayFormName(
                        form.name,
                        classes.find((cls) => cls.form_id === form.id)?.name,
                      )}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-stone-500">
                  Class
                </label>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  disabled={classes.length === 0}
                  className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] px-3 py-2.5 text-sm font-medium text-stone-800 disabled:opacity-50 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                >
                  {classes.length === 0 && (
                    <option value="">No classes available</option>
                  )}
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </PlannerCard>

        {/* Create New Homework Form */}
        {showCreateForm && selectedClassId && (
          <PlannerCard className="border-[#0F766E]/30 p-5">
            <h2 className="mb-4 text-base font-semibold text-stone-900">
              Create New Homework
            </h2>
            <form onSubmit={handleCreateHomework} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-600">
                    Homework Title *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Bab 3 Latihan Pengukuhan"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-stone-800 placeholder:text-stone-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-600">
                    Due Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-stone-800 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-600">
                  Worksheet PDF (Optional)
                </label>
                <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-stone-300 bg-[#FAF9F6] px-4 py-3 text-sm text-stone-600 transition-colors hover:border-[#0F766E] hover:bg-teal-50/30">
                  <Upload className="h-4 w-4 shrink-0 text-[#0F766E]" />
                  <span className="truncate">
                    {pdfFile
                      ? pdfFile.name
                      : "Click to upload homework PDF..."}
                  </span>
                  <input
                    type="file"
                    accept="application/pdf"
                    onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium text-stone-600 hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || !title.trim()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0F766E] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#115E59] disabled:opacity-50"
                >
                  {creating && <Loader2 className="h-4 w-4 animate-spin" />}
                  {creating ? "Saving..." : "Save Homework"}
                </button>
              </div>
            </form>
          </PlannerCard>
        )}

        {/* Homework List & Student Submission Checklist */}
        {loadingClassData ? (
          <PlannerCard className="flex items-center justify-center p-10 text-sm text-stone-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#0F766E]" />
            Loading homework & roster...
          </PlannerCard>
        ) : !selectedClassId ? (
          <PlannerCard className="p-8 text-center text-sm text-stone-500">
            Select a Subject, Form, and Class above (or create one on the
            Dashboard first).
          </PlannerCard>
        ) : homeworks.length === 0 ? (
          <PlannerCard className="p-8 text-center">
            <p className="text-sm font-medium text-stone-700">
              No homework assigned to this class yet.
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Click &ldquo;New Homework&rdquo; above to create the first
              assignment.
            </p>
          </PlannerCard>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left column: Homework Selector Cards */}
            <div className="space-y-3 lg:col-span-5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                Assignments ({homeworks.length})
              </h2>
              {homeworks.map((hw) => {
                const isSelected = hw.id === selectedHomeworkId;
                return (
                  <PlannerCard
                    key={hw.id}
                    onClick={() => setSelectedHomeworkId(hw.id)}
                    className={`cursor-pointer p-4 transition-all ${
                      isSelected
                        ? "border-[#0F766E] ring-2 ring-[#0F766E]/20"
                        : "hover:border-stone-300"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-sm font-semibold text-stone-900">
                          {hw.title}
                        </h3>
                        {hw.due_date && (
                          <p className="mt-1 flex items-center gap-1.5 text-xs text-stone-500">
                            <Calendar className="h-3.5 w-3.5 text-stone-400" />
                            Due: {hw.due_date}
                          </p>
                        )}
                      </div>

                      {hw.pdf_url && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openPdfPreview(hw);
                          }}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-[#0F766E] transition-colors hover:bg-teal-100"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          PDF
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteHomework(hw);
                        }}
                        disabled={deletingHomeworkId === hw.id}
                        aria-label={`Delete homework ${hw.title}`}
                        className="inline-flex shrink-0 items-center rounded-lg border border-stone-200 bg-white p-2 text-stone-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400/40 disabled:opacity-50"
                      >
                        {deletingHomeworkId === hw.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </PlannerCard>
                );
              })}
            </div>

            {/* Right column: Student Checklist */}
            <div className="lg:col-span-7">
              {selectedHomework && (
                <PlannerCard className="overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 bg-stone-50/70 px-5 py-4">
                    <div>
                      <h2 className="text-base font-semibold text-stone-900">
                        {selectedHomework.title}
                      </h2>
                      <p className="text-xs text-stone-500">
                        Tap Submitted (+1) and Complete (+2) — score is
                        calculated automatically
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {selectedHomework.pdf_url && (
                        <button
                          type="button"
                          onClick={() => openPdfPreview(selectedHomework)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-xs hover:bg-stone-50"
                        >
                          <FileText className="h-3.5 w-3.5 text-[#0F766E]" />
                          View PDF
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={openReminderDrawer}
                        disabled={reminderLoading || students.length === 0}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-[#0F766E] transition-colors hover:bg-teal-100 disabled:opacity-50"
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        Draft WhatsApp Reminder
                      </button>

                      <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-[#0F766E] ring-1 ring-inset ring-teal-600/20">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {completedCount} / {students.length} complete ·{" "}
                        {totalMarks} pts
                      </span>
                    </div>
                  </div>

                  {selectedHomework.due_date && !attendanceLogged && (
                    <p className="border-b border-stone-100 bg-stone-50 px-5 py-2.5 text-xs font-medium text-stone-500">
                      No attendance logged for this date — all students enabled.
                    </p>
                  )}
                  {selectedHomework.due_date && attendance?.logged && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 bg-stone-50 px-5 py-2.5">
                      <p className="text-xs font-medium text-stone-500">
                        Attendance matched: {attendance.presentCount} present,{" "}
                        {attendance.absentCount} absent for {attendance.date}
                      </p>
                      <label className="flex cursor-pointer select-none items-center gap-2">
                        <span
                          className={`text-xs font-semibold ${
                            allowLateSubmissions
                              ? "text-[#0F766E]"
                              : "text-stone-500"
                          }`}
                        >
                          Allow late submissions (absent)
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={allowLateSubmissions}
                          aria-label="Allow late submissions for absent students"
                          onClick={() =>
                            setAllowLateSubmissions((v) => !v)
                          }
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 ${
                            allowLateSubmissions
                              ? "bg-[#0F766E]"
                              : "bg-stone-300"
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                              allowLateSubmissions
                                ? "translate-x-[17px]"
                                : "translate-x-[3px]"
                            }`}
                          />
                        </button>
                      </label>
                    </div>
                  )}

                  {students.length === 0 ? (
                    <div className="p-8 text-center text-sm text-stone-500">
                      No students in this class yet. Add students on the
                      Dashboard.
                    </div>
                  ) : (
                    <div className="divide-y divide-stone-100 p-2">
                      {students.map((student) => {
                        const absent = Boolean(attendanceMap[student.id]);
                        const submitted = submittedMap[student.id];
                        const completed = completedMap[student.id];
                        const marks = submitted ? (completed ? 3 : 1) : 0;
                        // Late = an absent student who still has a recorded
                        // submission (only possible with the toggle ON).
                        const late =
                          absent && allowLateSubmissions && submitted;
                        const locked = absent && !allowLateSubmissions;
                        return (
                          <div
                            key={student.id}
                            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-2 py-2"
                          >
                            <span
                              className={`min-w-0 flex-1 truncate text-sm font-medium ${
                                absent && !late
                                  ? "text-stone-400"
                                  : "text-stone-800"
                              }`}
                            >
                              {student.full_name}
                            </span>

                            <div
                              role="group"
                              aria-label={`Submission status for ${student.full_name}`}
                              className="flex gap-1.5"
                            >
                              <button
                                type="button"
                                disabled={locked}
                                onClick={() =>
                                  handleToggleSubmitted(
                                    student.id,
                                    !submitted,
                                  )
                                }
                                aria-pressed={submitted}
                                aria-label={`Submitted for ${student.full_name}`}
                                className={`inline-flex min-h-9 items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 disabled:cursor-not-allowed disabled:opacity-50 ${
                                  submitted
                                    ? "bg-[#0F766E] text-white shadow-sm"
                                    : "bg-stone-100 text-stone-600 hover:bg-teal-50 hover:text-[#0F766E]"
                                }`}
                              >
                                Submitted (+1)
                              </button>
                              <button
                                type="button"
                                disabled={locked || !submitted}
                                onClick={() =>
                                  handleToggleCompleted(
                                    student.id,
                                    !completed,
                                  )
                                }
                                aria-pressed={completed}
                                aria-label={`Complete for ${student.full_name}`}
                                className={`inline-flex min-h-9 items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 disabled:cursor-not-allowed disabled:opacity-50 ${
                                  completed
                                    ? "bg-[#0F766E] text-white shadow-sm"
                                    : "bg-stone-100 text-stone-600 hover:bg-teal-50 hover:text-[#0F766E]"
                                }`}
                              >
                                Complete (+2)
                              </button>
                            </div>

                            <span
                              className={`inline-flex min-w-14 items-center justify-center rounded-full px-2.5 py-1 text-xs font-bold ring-1 ring-inset ${
                                marks === 3
                                  ? "bg-teal-50 text-[#0F766E] ring-teal-600/20"
                                  : marks === 1
                                    ? "bg-amber-50 text-amber-800 ring-amber-600/20"
                                    : "bg-stone-100 text-stone-500 ring-stone-300"
                              }`}
                              aria-label={`Score for ${student.full_name}: ${marks} ${marks === 1 ? "pt" : "pts"}`}
                            >
                              {marks} {marks === 1 ? "pt" : "pts"}
                            </span>

                            {late && (
                              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                                Absent · Late
                              </span>
                            )}
                            {absent && !late && (
                              <span className="rounded-full bg-stone-200 px-2 py-0.5 text-xs font-semibold text-stone-500">
                                Absent
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </PlannerCard>
              )}
            </div>
          </div>
        )}
      </div>

      {/* PDF Preview Drawer */}
      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={previewTitle}
        pdfUrl={previewUrl}
      />

      {/* AI WhatsApp Reminder Drawer */}
      <SlideOverDrawer
        open={reminderDrawerOpen}
        onClose={() => setReminderDrawerOpen(false)}
        title="WhatsApp Reminder"
      >
        <div className="flex h-full flex-col gap-4 p-5">
          <p className="text-sm text-stone-600">
            A ready-to-send reminder for parents/guardians about{" "}
            <span className="font-medium text-stone-800">
              {selectedHomework?.title ?? "this homework"}
            </span>
            {selectedHomework?.due_date && (
              <> (due {selectedHomework.due_date})</>
            )}
            .{" "}
            {notSubmittedStudents.length} student
            {notSubmittedStudents.length === 1 ? "" : "s"} yet to submit.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Message language"
              className="flex items-center gap-1 rounded-xl border border-stone-200 bg-white p-1 shadow-sm"
            >
              <button
                type="button"
                onClick={() => handleReminderLangToggle("bm")}
                aria-pressed={reminderLang === "bm"}
                className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 ${
                  reminderLang === "bm"
                    ? "bg-[#0F766E] text-white shadow-sm"
                    : "text-stone-600 hover:bg-stone-100"
                }`}
              >
                Bahasa Melayu
              </button>
              <button
                type="button"
                onClick={() => handleReminderLangToggle("en")}
                aria-pressed={reminderLang === "en"}
                className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 ${
                  reminderLang === "en"
                    ? "bg-[#0F766E] text-white shadow-sm"
                    : "text-stone-600 hover:bg-stone-100"
                }`}
              >
                English
              </button>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={reminderIncludeNames}
              onClick={() => handleReminderNamesToggle(!reminderIncludeNames)}
              disabled={reminderLoading || notSubmittedStudents.length === 0}
              className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 disabled:opacity-50 ${
                reminderIncludeNames
                  ? "border-teal-200 bg-teal-50 text-[#0F766E]"
                  : "border-stone-200 bg-white text-stone-500"
              }`}
            >
              <span
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                  reminderIncludeNames ? "bg-[#0F766E]" : "bg-stone-300"
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${
                    reminderIncludeNames
                      ? "translate-x-[14px]"
                      : "translate-x-[2px]"
                  }`}
                />
              </span>
              List student names
            </button>
          </div>

          {reminderLoading && (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white py-10 text-sm text-stone-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#0F766E]" />
              Drafting your message…
            </div>
          )}

          {!reminderLoading && reminderError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {reminderError}
            </div>
          )}

          {!reminderLoading && !reminderError && reminderMessage && (
            <div className="flex-1 overflow-auto rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-stone-800">
                {reminderMessage}
              </p>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            {!reminderLoading && reminderMessage && (
              <button
                type="button"
                onClick={() => handleCopyReminder()}
                className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 ${
                  reminderCopied
                    ? "bg-teal-100 text-teal-800"
                    : "bg-[#0F766E] text-white hover:bg-[#115E59]"
                }`}
              >
                {reminderCopied ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    Copy Message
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