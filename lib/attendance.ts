import type { SupabaseClient } from "@supabase/supabase-js";

export interface DailyAttendanceStatus {
  /** True when at least one attendance session exists for class+date. */
  logged: boolean;
  date: string;
  presentCount: number;
  absentCount: number;
  /** Student IDs explicitly marked absent (is_present === false). */
  absentIds: Set<string>;
}

/** Normalises any date-ish string to YYYY-MM-DD (local-safe). */
export function normalizeDate(date: string): string {
  const trimmed = date.trim();
  const plain = /^\d{4}-\d{2}-\d{2}$/.exec(trimmed);
  if (plain) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Mirrors app/attendance/page.tsx's storage model: attendance_sessions
 * (id, class_id, session_date) joined to attendance_records
 * (session_id, student_id, is_present boolean).
 */
export async function fetchDailyAttendance(
  supabase: SupabaseClient,
  classId: string,
  rawDate: string,
): Promise<DailyAttendanceStatus> {
  const date = normalizeDate(rawDate);
  const empty: DailyAttendanceStatus = {
    logged: false,
    date,
    presentCount: 0,
    absentCount: 0,
    absentIds: new Set(),
  };
  if (!classId || !date) return empty;

  const { data: sessionsData, error: sessionsError } = await supabase
    .from("attendance_sessions")
    .select("id, class_id, session_date")
    .eq("class_id", classId)
    .eq("session_date", date);

  if (sessionsError || !sessionsData || sessionsData.length === 0) {
    return empty;
  }

  const sessionIds = sessionsData.map((session) => session.id);
  const { data: recordsData, error: recordsError } = await supabase
    .from("attendance_records")
    .select("student_id, is_present")
    .in("session_id", sessionIds);

  if (recordsError) return empty;

  const statuses = new Map<string, boolean[]>();
  for (const row of (recordsData ?? []) as {
    student_id: string;
    is_present: boolean | null;
  }[]) {
    const list = statuses.get(row.student_id) ?? [];
    list.push(row.is_present === true);
    statuses.set(row.student_id, list);
  }

  const absentIds = new Set<string>();
  let presentCount = 0;
  let absentCount = 0;
  for (const [studentId, values] of statuses) {
    // Present in any session that day counts as present.
    if (values.some(Boolean)) {
      presentCount += 1;
    } else {
      absentIds.add(studentId);
      absentCount += 1;
    }
  }

  return { logged: true, date, presentCount, absentCount, absentIds };
}
