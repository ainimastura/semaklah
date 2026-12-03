"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  BookMarked,
  Calendar,
  CheckCircle2,
  FileText,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { createClient } from "@/lib/supabase";
import { uploadClassPdf } from "@/lib/storage";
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

interface TeachingMaterial {
  id: string;
  class_id: string;
  title: string;
  note: string | null;
  material_pdf_url: string;
  answer_pdf_url: string | null;
  created_at: string;
}

function getTodayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getTomorrowDateString() {
  const now = new Date();
  now.setDate(now.getDate() + 1);
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function MaterialsPage() {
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
  const [materials, setMaterials] = useState<TeachingMaterial[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingClassData, setLoadingClassData] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Upload form state
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [materialFile, setMaterialFile] = useState<File | null>(null);
  const [answerFile, setAnswerFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  // Drawer preview state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [previewTitle, setPreviewTitle] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Assign-as-homework flow state (per material)
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [assignDueDate, setAssignDueDate] = useState("");
  const [assigning, setAssigning] = useState(false);
  const [assignedIds, setAssignedIds] = useState<Set<string>>(() => new Set());

  // Add answer PDF flow (per material)
  const [answerMaterialId, setAnswerMaterialId] = useState<string | null>(null);
  const [answerAdding, setAnswerAdding] = useState(false);

  // Deleting
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Default the assign due date to tomorrow once mounted.
  useEffect(() => {
    void Promise.resolve().then(() => {
      setAssignDueDate(getTomorrowDateString());
    });
  }, []);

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

  const loadMaterials = useCallback(
    async (classId: string) => {
      if (!classId) {
        setMaterials([]);
        return;
      }
      setLoadingClassData(true);
      setErrorMsg(null);

      const [materialsRes, homeworksRes] = await Promise.all([
        supabase
          .from("teaching_materials")
          .select(
            "id, class_id, title, note, material_pdf_url, answer_pdf_url, created_at",
          )
          .eq("class_id", classId)
          .order("created_at", { ascending: false }),
        supabase
          .from("homeworks")
          .select("id, title, pdf_url")
          .eq("class_id", classId)
          .order("created_at", { ascending: false }),
      ]);

      if (materialsRes.error) {
        setErrorMsg(materialsRes.error.message);
        setMaterials([]);
        setLoadingClassData(false);
        return;
      }
      if (homeworksRes.error) {
        setErrorMsg(homeworksRes.error.message);
      }

      let list = (materialsRes.data ?? []) as TeachingMaterial[];
      const homeworks = (homeworksRes.data ?? []) as {
        id: string;
        title: string;
        pdf_url: string | null;
      }[];
      const assignedUrls = new Set(
        homeworks
          .map((hw) => hw.pdf_url)
          .filter((url): url is string => url !== null),
      );

      // Backfill: mirror any homework PDF not yet in teaching_materials so
      // PDFs uploaded on /homework also appear in this archive.
      const knownUrls = new Set(list.map((m) => m.material_pdf_url));
      const orphans = homeworks.filter(
        (hw) => hw.pdf_url !== null && !knownUrls.has(hw.pdf_url),
      );
      if (orphans.length > 0) {
        const rows = orphans.map((hw) => ({
          class_id: classId,
          title: hw.title,
          note: "Homework",
          material_pdf_url: hw.pdf_url,
          answer_pdf_url: null,
        }));
        const { data: inserted, error: insertError } = await supabase
          .from("teaching_materials")
          .insert(rows)
          .select(
            "id, class_id, title, note, material_pdf_url, answer_pdf_url, created_at",
          );
        if (insertError) {
          setErrorMsg(insertError.message);
        } else if (inserted) {
          list = [...(inserted as TeachingMaterial[]), ...list];
        }
      }

      setMaterials(list);
      setAssignedIds(
        new Set(
          list
            .filter((m) => assignedUrls.has(m.material_pdf_url))
            .map((m) => m.id),
        ),
      );
      setLoadingClassData(false);
    },
    [supabase],
  );

  // 4. Load Materials when Class changes
  useEffect(() => {
    void Promise.resolve().then(() => {
      void loadMaterials(selectedClassId);
    });
  }, [selectedClassId, loadMaterials]);

  async function handleSaveMaterial(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedClassId || !title.trim() || !materialFile) return;

    setSaving(true);
    setErrorMsg(null);

    try {
      const materialUrl = await uploadClassPdf(materialFile, "homework-pdfs");
      let answerUrl: string | null = null;
      if (answerFile) {
        answerUrl = await uploadClassPdf(answerFile, "homework-pdfs");
      }

      const { error } = await supabase.from("teaching_materials").insert({
        class_id: selectedClassId,
        title: title.trim(),
        note: note.trim() || null,
        material_pdf_url: materialUrl,
        answer_pdf_url: answerUrl,
      });

      if (error) throw new Error(error.message);

      setTitle("");
      setNote("");
      setMaterialFile(null);
      setAnswerFile(null);
      await loadMaterials(selectedClassId);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to save material.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleAddAnswerPdf(material: TeachingMaterial, file: File) {
    if (answerAdding) return;
    setAnswerAdding(true);
    setAnswerMaterialId(material.id);
    setErrorMsg(null);
    try {
      const answerUrl = await uploadClassPdf(file, "homework-pdfs");
      const { error } = await supabase
        .from("teaching_materials")
        .update({ answer_pdf_url: answerUrl })
        .eq("id", material.id);
      if (error) throw new Error(error.message);
      await loadMaterials(selectedClassId);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to attach answer PDF.",
      );
    } finally {
      setAnswerAdding(false);
      setAnswerMaterialId(null);
    }
  }

  function openPreview(url: string, titleText: string) {
    setPreviewTitle(titleText);
    setPreviewUrl(url);
    setDrawerOpen(true);
  }

  async function handleAssignHomework(material: TeachingMaterial) {
    if (!selectedClassId || assigning) return;
    setAssigning(true);
    setErrorMsg(null);
    try {
      const { error } = await supabase.from("homeworks").insert({
        class_id: selectedClassId,
        title: material.title,
        due_date: assignDueDate || null,
        pdf_url: material.material_pdf_url,
      });
      if (error) throw new Error(error.message);

      setAssignedIds((current) => new Set(current).add(material.id));
      setAssigningId(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to assign homework.",
      );
    } finally {
      setAssigning(false);
    }
  }

  async function handleDeleteMaterial(material: TeachingMaterial) {
    if (
      !window.confirm(
        `Delete material "${material.title}"? The uploaded PDFs stay in storage but this entry will be removed.`,
      )
    ) {
      return;
    }

    setDeletingId(material.id);
    setErrorMsg(null);
    try {
      const { error } = await supabase
        .from("teaching_materials")
        .delete()
        .eq("id", material.id);
      if (error) throw new Error(error.message);

      setMaterials((prev) =>
        prev.filter((item) => item.id !== material.id),
      );
      setAssignedIds((current) => {
        const next = new Set(current);
        next.delete(material.id);
        return next;
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to delete material.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  const selectedClassName =
    classes.find((c) => c.id === selectedClassId)?.name ?? "";

  return (
    <div className="min-h-screen bg-[#FAF9F6] px-4 pb-28 pt-6 text-stone-800 sm:px-6 lg:px-8 lg:pb-10">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Header */}
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-stone-900">
            <BookMarked className="h-6 w-6 text-[#0F766E]" />
            Teaching Materials &amp; Answer Keys
          </h1>
          <p className="mt-1 text-sm text-stone-500">
            Keep handouts, notes, and answer schemes organised per class — and
            turn any material into homework in one click.
          </p>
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

        {loadingClassData ? (
          <PlannerCard className="flex items-center justify-center p-10 text-sm text-stone-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#0F766E]" />
            Loading materials...
          </PlannerCard>
        ) : !selectedClassId ? (
          <PlannerCard className="p-8 text-center text-sm text-stone-500">
            Select a Subject, Form, and Class above (or create one on the
            Dashboard first).
          </PlannerCard>
        ) : (
          <>
            {/* Upload Material Card */}
            <PlannerCard className="border-[#0F766E]/30 p-5">
              <h2 className="mb-4 text-base font-semibold text-stone-900">
                Upload New Material
              </h2>
              <form onSubmit={handleSaveMaterial} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-600">
                      Material Title *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Nota Bab 3 — Sejarah"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-stone-800 placeholder:text-stone-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-600">
                      Note / Topic Tag (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Latihan Pengukuhan"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-stone-800 placeholder:text-stone-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-600">
                      Material PDF * (handout / notes / worksheet)
                    </label>
                    <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-stone-300 bg-[#FAF9F6] px-4 py-3 text-sm text-stone-600 transition-colors hover:border-[#0F766E] hover:bg-teal-50/30">
                      <Upload className="h-4 w-4 shrink-0 text-[#0F766E]" />
                      <span className="truncate">
                        {materialFile
                          ? materialFile.name
                          : "Click to upload material PDF..."}
                      </span>
                      <input
                        type="file"
                        accept="application/pdf"
                        required
                        onChange={(e) =>
                          setMaterialFile(e.target.files?.[0] ?? null)
                        }
                        className="hidden"
                      />
                    </label>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-600">
                      Answer Scheme / Skema Jawapan (Optional)
                    </label>
                    <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-stone-300 bg-[#FAF9F6] px-4 py-3 text-sm text-stone-600 transition-colors hover:border-[#0F766E] hover:bg-teal-50/30">
                      <FileText className="h-4 w-4 shrink-0 text-[#0F766E]" />
                      <span className="truncate">
                        {answerFile
                          ? answerFile.name
                          : "Click to upload answer scheme PDF..."}
                      </span>
                      <input
                        type="file"
                        accept="application/pdf"
                        onChange={(e) =>
                          setAnswerFile(e.target.files?.[0] ?? null)
                        }
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={saving || !title.trim() || !materialFile}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#0F766E] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#115E59] disabled:opacity-50"
                  >
                    {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                    {saving ? "Saving..." : "Save Material"}
                  </button>
                </div>
              </form>
            </PlannerCard>

            {/* Materials Archive */}
            <div>
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-stone-500">
                {selectedClassName} Materials ({materials.length})
              </h2>
              {materials.length === 0 ? (
                <PlannerCard className="p-8 text-center">
                  <p className="text-sm font-medium text-stone-700">
                    No materials saved for this class yet.
                  </p>
                  <p className="mt-1 text-xs text-stone-500">
                    Upload your first handout or worksheet above.
                  </p>
                </PlannerCard>
              ) : (
                <div className="space-y-3">
                  {materials.map((material) => {
                    const isAssigned = assignedIds.has(material.id);
                    const isAssigningThis = assigningId === material.id;
                    return (
                      <PlannerCard key={material.id} className="p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <h3 className="truncate text-sm font-semibold text-stone-900">
                              {material.title}
                            </h3>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-stone-500">
                              {material.note && (
                                <span className="rounded-full bg-stone-100 px-2 py-0.5 font-semibold text-stone-600">
                                  {material.note}
                                </span>
                              )}
                              <span className="flex items-center gap-1">
                                <Calendar className="h-3.5 w-3.5 text-stone-400" />
                                {new Date(material.created_at)
                                  .toISOString()
                                  .slice(0, 10)}
                              </span>
                              {isAssigned && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 font-bold text-[#0F766E] ring-1 ring-inset ring-teal-600/20">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Assigned to Homework ✓{" "}
                                  <Link
                                    href="/homework"
                                    className="underline underline-offset-2"
                                  >
                                    View
                                  </Link>
                                </span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            aria-label={`Delete material ${material.title}`}
                            disabled={deletingId === material.id}
                            onClick={() => void handleDeleteMaterial(material)}
                            className="inline-flex shrink-0 items-center rounded-lg border border-stone-200 bg-white p-2 text-stone-400 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400/40 disabled:opacity-50"
                          >
                            {deletingId === material.id ? (
                              <Loader2
                                className="h-4 w-4 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              openPreview(
                                material.material_pdf_url,
                                `${material.title} — material`,
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-[#0F766E] transition-colors hover:bg-teal-100"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            View Material
                          </button>

                          {material.answer_pdf_url ? (
                            <button
                              type="button"
                              onClick={() =>
                                openPreview(
                                  material.answer_pdf_url ?? "",
                                  `${material.title} — skema jawapan`,
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-xs hover:bg-stone-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-[#0F766E]" />
                              View Answer
                            </button>
                          ) : (
                            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-500 transition-colors hover:border-teal-300 hover:bg-teal-50/60 hover:text-teal-800">
                              {answerAdding &&
                              answerMaterialId === material.id ? (
                                <Loader2
                                  className="h-3.5 w-3.5 animate-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              Add Answer PDF
                              <input
                                type="file"
                                accept="application/pdf"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0] ?? null;
                                  e.target.value = "";
                                  if (!file) return;
                                  void handleAddAnswerPdf(material, file);
                                }}
                              />
                            </label>
                          )}

                          {!isAssigned && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isAssigningThis) {
                                  setAssigningId(null);
                                } else {
                                  setAssignDueDate(getTomorrowDateString());
                                  setAssigningId(material.id);
                                }
                              }}
                              className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#115E59]"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                              Assign as Homework
                            </button>
                          )}
                        </div>

                        {isAssigningThis && (
                          <div className="mt-3 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-teal-200 bg-teal-50/50 px-3 py-2.5">
                            <label className="flex items-center gap-2 text-xs font-semibold text-stone-600">
                              Due date
                              <input
                                type="date"
                                value={assignDueDate}
                                onChange={(e) => setAssignDueDate(e.target.value)}
                                className="rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm font-medium text-stone-800 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                              />
                            </label>
                            <button
                              type="button"
                              disabled={assigning}
                              onClick={() => void handleAssignHomework(material)}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#0F766E] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#115E59] disabled:opacity-50"
                            >
                              {assigning ? (
                                <Loader2
                                  className="h-3.5 w-3.5 animate-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                <CheckCircle2
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              )}
                              {assigning ? "Assigning…" : "Confirm Homework"}
                            </button>
                          </div>
                        )}
                      </PlannerCard>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* PDF Preview Drawer */}
      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={previewTitle}
        pdfUrl={previewUrl}
      />
    </div>
  );
}
