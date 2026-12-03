# Semaklah 📘

**The Digital Teacher's Planner for Malaysian secondary schools.**

Semaklah (Malay: *"semak lah"* — "go on, check it") streamlines the daily admin that eats a Malaysian teacher's day: PBD record-keeping, attendance, homework tracking, marks entry, and relief-teacher handovers — all in one warm, tactile planner that works on the classroom laptop or a phone in the staff room.

---

## The Real-World Problem

Malaysian secondary school teachers juggle **Pentaksiran Bilik Darjah (PBD)** — classroom-based assessment requiring per-student TP1–TP6 mastery tracking — alongside attendance logs, homework collection, exam marks, and *Hari Terbuka* (Open Day) parent reports. Today this lives in scattered WhatsApp messages, Excel files, and paper lists:

- Marks arrive as **messy WhatsApp text** ("1. Ahmad 85, Chong 92...") that must be retyped student-by-student.
- A **relief teacher (Guru Ganti)** walks into a class knowing nothing about who needs supervision or what homework to collect.
- Answer schemes, handouts, and worksheets live in a phone gallery, impossible to find when needed.
- Building a class roster or flagging struggling students means cross-checking three different lists.

**Semaklah replaces all of that with one planner, powered by AI that understands how Malaysian teachers actually write.**

---

## Features

### Core Planner

| Feature | What it does |
|---|---|
| **Class Hierarchy** | Subjects → Forms → Classes → Students, all owner-scoped |
| **Attendance** | Daily sessions with one-tap present/absent marking per class |
| **Homework Tracker** | Assignment cards with PDF worksheets, two-tier scoring (Submitted +1 / Complete +3), and an "allow late submissions (absent)" toggle |
| **Quiz & Exam Marks** | Per-assessment logs with PDF question papers, live roster entry, and a full assessment history with marked counts & class averages |
| **Rank & TP** | Combined-score leaderboard with inline TP1–TP6 logging and TP-range auto-assignment |
| **Student 360°** | One drawer per student: attendance %, homework completion, quiz history, TP log — with a **printable *Laporan Kemajuan Murid* (Hari Terbuka) slip** |
| **Teaching Materials & Answer Keys** | Archive of handouts + *Skema Jawapan* PDFs per class, with 1-click "Assign as Homework" |
| **Needs Attention** | Dashboard card auto-flagging students with < 80% attendance, 2+ missing homeworks, or TP1–TP2 |
| **PBD CSV Export** | 1-click UTF-8 (BOM) Excel export of ranks, attendance, homework, scores, and TP levels |
| **Finalize & Lock Official Spread** | Snapshot the ranking spread for report cards, downloadable as CSV |

### The 6 ILMU GLM 5.3 AI Workflows

1. **✨ AI Quick Setup** — paste a messy WhatsApp class list; AI extracts subjects, forms, classes, and students (preserving `bin`/`binti`/`a/l`/`a/p` names) into a reviewable, editable preview before saving.
2. **✨ Natural-Language Quick Log** — type *"Semua murid 1 Bestari hadir hari ini kecuali Ali, dan set homework Bab 3 esok"* in BM, English, or Manglish; AI parses it into an attendance log + homework assignment, shown for confirmation before any write.
3. **✨ AI Quick-Fill Marks** — paste messy marks text from WhatsApp/Excel/notes; AI extracts name–score pairs, fuzzy-matches them to the roster, previews every match, then applies and saves them.
4. **✨ Numbered WhatsApp Reminders** — draft a ready-to-send BM/English reminder listing every student who hasn't submitted (with `(Tidak hadir)` annotations), with language and name-listing toggles.
5. **✨ AI Ulasan Guru** — generate a personalized 2-sentence PBD *Ulasan Guru* per student from their attendance, homework, quiz average, and TP level, in BM or English.
6. **✨ AI Guru Ganti & Pelan Intervensi PBD** — one click produces a WhatsApp-ready relief-teacher handover note (headcount, homework to collect, students to watch) or a structured remedial intervention plan grouping flagged students by root cause with concrete next steps.

---

## Architecture

```mermaid
flowchart TB
    subgraph Client["Browser (Teacher)"]
        UI["Next.js App Router<br/>Client Components<br/>Tailwind CSS · framer-motion"]
    end

    subgraph Server["Next.js Server"]
        PAGES["Pages<br/>/ · /homework · /attendance<br/>/assessments · /materials · /ranking"]
        API["Route Handlers<br/>/api/ai-setup · /api/ai-quick-log<br/>/api/ai-marks · /api/ai-reminder<br/>/api/ai-ulasan · /api/ai-teacher-brief"]
    end

    subgraph Supabase["Supabase"]
        PG[("PostgreSQL<br/>subjects · forms · classes · students<br/>attendance_sessions / records<br/>homeworks · homework_submissions<br/>assessments · assessment_marks<br/>tp_sessions · tp_student_records<br/>teaching_materials")]
        STORAGE[("Storage Buckets<br/>homework-pdfs · exam-pdfs")]
        RLS["Row-Level Security<br/>owner-scoped by teacher_id"]
        AUTH["Supabase Auth"]
    end

    LLM["ILMU GLM 5.3<br/>Chat Completions API"]

    UI -->|reads/writes via supabase-js| PG
    UI -->|upload PDFs| STORAGE
    UI -->|sign in| AUTH
    UI -->|natural-language prompts| API
    API -->|structured extraction prompts| LLM
    LLM -->|strict JSON| API
    API -->|validated actions| UI
    PG & STORAGE & AUTH --- RLS
```

**Design decisions:**

- **Strict JSON contracts** — every AI route validates the model's output shape (`parseJsonLoose` + structural guards) before the client touches it; malformed responses surface as friendly errors, never crashes.
- **Zero-trust ID validation** — AI-returned IDs are checked against real roster IDs server-side before any database write.
- **Preview & confirm** — all generative features show a review card before writing to the database.
- **Row-Level Security** — every table is scoped to the signed-in teacher, so data isolation happens in the database, not just the UI.

---

## Local Setup

### Prerequisites

- Node.js 18+
- A [Supabase](https://supabase.com) project
- An ILMU API key with access to the GLM 5.3 model

### Install & Run

```bash
npm install
npm run dev
# open http://localhost:3000
```

### Environment Variables

Create `.env.local` in the project root:

```bash
# Supabase (Project Settings → API)
NEXT_PUBLIC_SUPABASE_URL=https://<your-project>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<your-anon-key>

# ILMU GLM 5.3 (AI helper routes)
ILMU_API_BASE_URL=https://<your-ilmu-endpoint>
ILMU_API_KEY=<your-ilmu-key>
ILMU_MODEL=ilmu-glm-5.3

# Optional: demo account for quick sign-in on the login page
NEXT_PUBLIC_DEMO_EMAIL=demo@semaklah.my
NEXT_PUBLIC_DEMO_PASSWORD=SemaklahDemo2026!
```

### Database Schema

Create these tables in your Supabase project (all with RLS policies scoping rows by the owning `teacher_id`):

```
subjects, forms, classes, students,
attendance_sessions, attendance_records,
homeworks, homework_submissions,
assessments, assessment_marks,
tp_sessions, tp_student_records,
teaching_materials
```

Create two **public** storage buckets: `homework-pdfs` and `exam-pdfs`.

### Demo Account

The login page includes a **"Sign in with Demo Account"** button for judges and quick evaluation. It signs in with the `NEXT_PUBLIC_DEMO_EMAIL` / `NEXT_PUBLIC_DEMO_PASSWORD` pair (seed the demo teacher in Supabase Auth with those credentials, then use **AI Quick Setup** with the built-in sample list to populate demo data in one tap).

---

## Tech Stack

- **Next.js (App Router)** + TypeScript
- **Tailwind CSS** — warm paper `#FAF9F6`, Deep Teal `#0F766E`, tactile `PlannerCard` design system
- **Supabase** — PostgreSQL, Storage, Auth, Row-Level Security
- **ILMU GLM 5.3** — natural-language AI helpers
- **framer-motion** — slide-over drawers

---

Made with care for Malaysian teachers. 🇲🇾
