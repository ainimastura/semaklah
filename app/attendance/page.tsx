"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
    CalendarCheck2,
    CheckCheck,
    Clock,
    Loader2,
    Plus,
    UserCheck,
} from "lucide-react";
import { createClient } from "@/lib/supabase";
import PlannerCard from "@/components/ui/PlannerCard";
import TactileCheckRow from "@/components/ui/TactileCheckRow";
import { displayFormName } from "@/lib/formDisplay";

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

interface AttendanceSession {
    id: string;
    class_id: string;
    session_date: string;
    session_time: string;
}

function getTodayDateString() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function getCurrentTimeString() {
    const now = new Date();
    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");
    return `${hours}:${minutes}`;
}

export default function AttendancePage() {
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
    const [sessions, setSessions] = useState<AttendanceSession[]>([]);
    const [selectedSessionId, setSelectedSessionId] = useState<string>("");
    const [presentMap, setPresentMap] = useState<Record<string, boolean>>({});

    // Create session form state
    const [sessionDate, setSessionDate] = useState<string>("");
    const [sessionTime, setSessionTime] = useState<string>("");
    useEffect(() => {
        void Promise.resolve().then(() => {
            setSessionDate(getTodayDateString());
            setSessionTime(getCurrentTimeString());
        });
    }, []);
    const [creatingSession, setCreatingSession] = useState(false);
    const [markingAll, setMarkingAll] = useState(false);

    // Loading & feedback
    const [loadingInitial, setLoadingInitial] = useState(true);
    const [loadingClassData, setLoadingClassData] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

    // 4. Load Students & Attendance Sessions when Class changes
    const fetchClassData = useCallback(
        async (classId: string) => {
            if (!classId) {
                setStudents([]);
                setSessions([]);
                setSelectedSessionId("");
                return;
            }
            setLoadingClassData(true);
            setErrorMsg(null);

            const [studentsRes, sessionsRes] = await Promise.all([
                supabase
                    .from("students")
                    .select("id, class_id, full_name")
                    .eq("class_id", classId)
                    .order("full_name"),
                supabase
                    .from("attendance_sessions")
                    .select("id, class_id, session_date, session_time")
                    .eq("class_id", classId)
                    .order("session_date", { ascending: false })
                    .order("session_time", { ascending: false }),
            ]);

            if (studentsRes.error) {
                setErrorMsg(studentsRes.error.message);
            } else {
                setStudents(studentsRes.data ?? []);
            }

            if (sessionsRes.error) {
                setErrorMsg(sessionsRes.error.message);
            } else {
                const sessionList = sessionsRes.data ?? [];
                setSessions(sessionList);
                setSelectedSessionId((prev) =>
                    sessionList.some((s) => s.id === prev)
                        ? prev
                        : (sessionList[0]?.id ?? ""),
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

    // 5. Load Attendance Records whenever Selected Session changes
    useEffect(() => {
        if (!selectedSessionId) {
            void Promise.resolve().then(() => {
                setPresentMap({});
            });
            return;
        }
        let active = true;
        async function loadRecords() {
            const { data, error } = await supabase
                .from("attendance_records")
                .select("student_id, is_present")
                .eq("session_id", selectedSessionId);

            if (!active) return;
            if (error) {
                setErrorMsg(error.message);
            } else {
                const map: Record<string, boolean> = {};
                for (const row of data ?? []) {
                    map[row.student_id] = Boolean(row.is_present);
                }
                setPresentMap(map);
            }
        }
        loadRecords();
        return () => {
            active = false;
        };
    }, [selectedSessionId, supabase]);

    // Create or select an attendance session for the chosen date & time
    async function handleCreateSession(e: React.FormEvent) {
        e.preventDefault();
        if (!selectedClassId || !sessionDate || !sessionTime) return;

        // If a session with the exact same date & time already exists, select it
        const existing = sessions.find(
            (s) =>
                s.session_date === sessionDate &&
                s.session_time.slice(0, 5) === sessionTime.slice(0, 5),
        );
        if (existing) {
            setSelectedSessionId(existing.id);
            return;
        }

        setCreatingSession(true);
        setErrorMsg(null);

        try {
            const { data, error } = await supabase
                .from("attendance_sessions")
                .insert({
                    class_id: selectedClassId,
                    session_date: sessionDate,
                    session_time: sessionTime,
                })
                .select("id, class_id, session_date, session_time")
                .single();

            if (error) throw new Error(error.message);

            if (data) {
                setSessions((prev) => [data, ...prev]);
                setSelectedSessionId(data.id);
                setPresentMap({});

                // Seed every roster student as absent (is_present: false) so
                // unchecked students are always explicitly represented.
                const roster = students.map((student) => ({
                    session_id: data.id,
                    student_id: student.id,
                    is_present: false,
                }));
                if (roster.length > 0) {
                    const { error: seedError } = await supabase
                        .from("attendance_records")
                        .upsert(roster, {
                            onConflict: "session_id,student_id",
                        });
                    if (seedError) {
                        setErrorMsg(
                            `Session created, but could not seed absent records: ${seedError.message}`,
                        );
                    }
                }
            }
        } catch (err) {
            setErrorMsg(
                err instanceof Error ? err.message : "Failed to create session.",
            );
        } finally {
            setCreatingSession(false);
        }
    }

    // Toggle single student attendance
    const handleToggleStudent = useCallback(
        async (studentId: string, checked: boolean) => {
            if (!selectedSessionId) return;

            setPresentMap((prev) => ({ ...prev, [studentId]: checked }));

            const { error } = await supabase.from("attendance_records").upsert(
                {
                    session_id: selectedSessionId,
                    student_id: studentId,
                    is_present: checked,
                },
                { onConflict: "session_id,student_id" },
            );

            if (error) {
                setPresentMap((prev) => ({ ...prev, [studentId]: !checked }));
                setErrorMsg(`Could not update attendance: ${error.message}`);
            }
        },
        [selectedSessionId, supabase],
    );

    // Quick action: Mark All Present
    async function handleMarkAllPresent() {
        if (!selectedSessionId || students.length === 0) return;

        setMarkingAll(true);
        setErrorMsg(null);

        const previousMap = { ...presentMap };
        const nextMap: Record<string, boolean> = {};
        for (const s of students) {
            nextMap[s.id] = true;
        }
        setPresentMap(nextMap);

        const payload = students.map((student) => ({
            session_id: selectedSessionId,
            student_id: student.id,
            is_present: true,
        }));

        const { error } = await supabase
            .from("attendance_records")
            .upsert(payload, { onConflict: "session_id,student_id" });

        if (error) {
            setPresentMap(previousMap);
            setErrorMsg(`Failed to mark all present: ${error.message}`);
        }

        setMarkingAll(false);
    }

    const selectedSession = sessions.find((s) => s.id === selectedSessionId);
    const presentCount = students.filter((s) => presentMap[s.id]).length;

    return (
        <div className="min-h-screen bg-[#FAF9F6] px-4 pb-28 pt-6 text-stone-800 sm:px-6 lg:px-8 lg:pb-10">
            <div className="mx-auto max-w-4xl space-y-6">
                {/* Header */}
                <div>
                    <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-stone-900">
                        <CalendarCheck2 className="h-6 w-6 text-[#0F766E]" />
                        Class Attendance
                    </h1>
                    <p className="mt-1 text-sm text-stone-500">
                        Select a class session by date and time, or tap &ldquo;Mark All
                        Present&rdquo; for fast roll call.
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
                                                classes.find(
                                                    (cls) => cls.form_id === form.id,
                                                )?.name,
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

                {/* Session Creator & Selector */}
                {selectedClassId && (
                    <PlannerCard className="p-4 sm:p-5">
                        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-end">
                            {/* Create new session */}
                            <form
                                onSubmit={handleCreateSession}
                                className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:col-span-7"
                            >
                                <div>
                                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
                                        Session Date
                                    </label>
                                    <input
                                        type="date"
                                        required
                                        value={sessionDate}
                                        onChange={(e) => setSessionDate(e.target.value)}
                                        className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] px-3 py-2 text-sm text-stone-800 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                                    />
                                </div>

                                <div>
                                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
                                        Session Time
                                    </label>
                                    <input
                                        type="time"
                                        required
                                        value={sessionTime}
                                        onChange={(e) => setSessionTime(e.target.value)}
                                        className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] px-3 py-2 text-sm text-stone-800 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                                    />
                                </div>

                                <div className="flex items-end">
                                    <button
                                        type="submit"
                                        disabled={creatingSession}
                                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#115E59] disabled:opacity-50"
                                    >
                                        {creatingSession ? (
                                            <Loader2 className="h-4 w-4 animate-spin" />
                                        ) : (
                                            <Plus className="h-4 w-4" />
                                        )}
                                        Start Session
                                    </button>
                                </div>
                            </form>

                            {/* Select existing session */}
                            <div className="lg:col-span-5">
                                <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
                                    Saved Sessions ({sessions.length})
                                </label>
                                <select
                                    value={selectedSessionId}
                                    onChange={(e) => setSelectedSessionId(e.target.value)}
                                    disabled={sessions.length === 0}
                                    className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] px-3 py-2 text-sm font-medium text-stone-800 disabled:opacity-50 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                                >
                                    {sessions.length === 0 && (
                                        <option value="">No sessions logged yet</option>
                                    )}
                                    {sessions.map((sess) => (
                                        <option key={sess.id} value={sess.id}>
                                            {sess.session_date} • {sess.session_time.slice(0, 5)}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>
                    </PlannerCard>
                )}

                {/* Roll Call Student Checklist */}
                {loadingClassData ? (
                    <PlannerCard className="flex items-center justify-center p-10 text-sm text-stone-500">
                        <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#0F766E]" />
                        Loading class roster...
                    </PlannerCard>
                ) : !selectedClassId ? (
                    <PlannerCard className="p-8 text-center text-sm text-stone-500">
                        Select a Subject, Form, and Class above (or create one on the
                        Dashboard first).
                    </PlannerCard>
                ) : !selectedSession ? (
                    <PlannerCard className="p-8 text-center">
                        <p className="text-sm font-medium text-stone-700">
                            No attendance session selected.
                        </p>
                        <p className="mt-1 text-xs text-stone-500">
                            Pick a date and time above and click &ldquo;Start Session&rdquo;
                            to begin taking attendance.
                        </p>
                    </PlannerCard>
                ) : (
                    <PlannerCard className="overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 bg-stone-50/70 px-5 py-4">
                            <div>
                                <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
                                    <span>{selectedSession.session_date}</span>
                                    <span className="inline-flex items-center gap-1 rounded-md bg-stone-200/70 px-2 py-0.5 text-xs font-medium text-stone-700">
                                        <Clock className="h-3 w-3" />
                                        {selectedSession.session_time.slice(0, 5)}
                                    </span>
                                </h2>
                                <p className="mt-0.5 text-xs text-stone-500">
                                    Tap each student to toggle present / absent
                                </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-[#0F766E] ring-1 ring-inset ring-teal-600/20">
                                    <UserCheck className="h-3.5 w-3.5" />
                                    {presentCount} / {students.length} Present
                                </span>

                                {students.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={handleMarkAllPresent}
                                        disabled={markingAll}
                                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#115E59] disabled:opacity-50"
                                    >
                                        {markingAll ? (
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                            <CheckCheck className="h-3.5 w-3.5" />
                                        )}
                                        Mark All Present
                                    </button>
                                )}
                            </div>
                        </div>

                        {students.length === 0 ? (
                            <div className="p-8 text-center text-sm text-stone-500">
                                No students in this class yet. Add students on the Dashboard.
                            </div>
                        ) : (
                            <div className="divide-y divide-stone-100 p-2">
                                {students.map((student) => (
                                    <TactileCheckRow
                                        key={student.id}
                                        studentId={student.id}
                                        studentName={student.full_name}
                                        checked={Boolean(presentMap[student.id])}
                                        onToggle={handleToggleStudent}
                                    />
                                ))}
                            </div>
                        )}
                    </PlannerCard>
                )}
            </div>
        </div>
    );
}