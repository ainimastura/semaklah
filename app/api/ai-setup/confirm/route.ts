import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

interface SubjectInput {
  name: string;
  forms: {
    name: string;
    classes: { name: string; students: string[] }[];
  }[];
}

interface ConfirmBody {
  subjects: SubjectInput[];
  teacherId: string;
}

function createAuthenticatedClient(accessToken: string) {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    },
  );
}

function isValidBody(value: unknown): value is ConfirmBody {
  if (typeof value !== "object" || value === null) return false;
  const { subjects, teacherId } = value as Partial<ConfirmBody>;
  return (
    typeof teacherId === "string" &&
    teacherId.length > 0 &&
    Array.isArray(subjects) &&
    subjects.every(
      (subject) =>
        typeof subject === "object" &&
        subject !== null &&
        typeof subject.name === "string" &&
        Array.isArray(subject.forms) &&
        subject.forms.every(
          (form) =>
            typeof form === "object" &&
            form !== null &&
            typeof form.name === "string" &&
            Array.isArray(form.classes) &&
            form.classes.every(
              (cls) =>
                typeof cls === "object" &&
                cls !== null &&
                typeof cls.name === "string" &&
                Array.isArray(cls.students) &&
                cls.students.every((s) => typeof s === "string"),
            ),
        ),
    )
  );
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid JSON request body." },
      { status: 400 },
    );
  }

  if (!isValidBody(body)) {
    return NextResponse.json(
      {
        success: false,
        error: "Request must include a teacherId and a subjects array.",
      },
      { status: 400 },
    );
  }

  const { subjects, teacherId } = body;
  const accessToken = request.headers
    .get("authorization")
    ?.replace(/^Bearer\s+/i, "");
  if (!accessToken) {
    return NextResponse.json(
      { success: false, error: "Please sign in before saving your classes." },
      { status: 401 },
    );
  }

  const supabase = createAuthenticatedClient(accessToken);
  const { data: authData, error: authError } =
    await supabase.auth.getUser(accessToken);
  if (authError || !authData.user) {
    return NextResponse.json(
      { success: false, error: "Your session has expired. Please sign in again." },
      { status: 401 },
    );
  }
  if (authData.user.id !== teacherId) {
    return NextResponse.json(
      { success: false, error: "You can only save classes to your own planner." },
      { status: 403 },
    );
  }

  const subjectsTeacherId = teacherId && teacherId.length > 0 ? teacherId : null;

  const createdSubjectIds: string[] = [];

  try {
    for (const subject of subjects) {
      const { data: subjectRow, error: subjectError } = await supabase
        .from("subjects")
        .insert({ name: subject.name, teacher_id: subjectsTeacherId })
        .select("id")
        .single();

      if (subjectError) throw new Error(`subjects: ${subjectError.message}`);
      if (!subjectRow) throw new Error("subjects: insert returned no row.");
      createdSubjectIds.push(subjectRow.id);

      for (const form of subject.forms) {
        const { data: formRow, error: formError } = await supabase
          .from("forms")
          .insert({
            name: form.name,
            subject_id: subjectRow.id,
          })
          .select("id")
          .single();

        if (formError) throw new Error(`forms: ${formError.message}`);
        if (!formRow) throw new Error("forms: insert returned no row.");

        for (const cls of form.classes) {
          const { data: classRow, error: classError } = await supabase
            .from("classes")
            .insert({
              name: cls.name,
              form_id: formRow.id,
            })
            .select("id")
            .single();

          if (classError) throw new Error(`classes: ${classError.message}`);
          if (!classRow) throw new Error("classes: insert returned no row.");

          const studentRows = cls.students
            .map((name) => name.trim())
            .filter((name) => name.length > 0)
            .map((name) => ({
              full_name: name,
              class_id: classRow.id,
            }));

          if (studentRows.length === 0) continue;

          const { error: studentsError } = await supabase
            .from("students")
            .insert(studentRows);

          if (studentsError) {
            throw new Error(`students: ${studentsError.message}`);
          }
        }
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("ai-setup/confirm error:", err);

    // Rollback: deleting the newly created subjects cascades to their
    // forms, classes, and students.
    if (createdSubjectIds.length > 0) {
      const { error: rollbackError } = await supabase
        .from("subjects")
        .delete()
        .in("id", createdSubjectIds);

      if (rollbackError) {
        console.error(
          "ai-setup/confirm rollback failed:",
          rollbackError.message,
        );
      }
    }

    return NextResponse.json(
      { success: false, error: (err as Error).message },
      { status: 500 },
    );
  }
}
