"use client";

import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, BookOpenCheck, LoaderCircle, Sparkles } from "lucide-react";
import PlannerCard from "@/components/ui/PlannerCard";
import { createClient } from "@/lib/supabase";

type AuthMode = "login" | "signup";

function friendlyAuthError(message: string) {
  const normalized = message.toLowerCase();
  if (
    normalized.includes("invalid login credentials") ||
    normalized.includes("invalid credentials")
  ) {
    return "That email and password don’t match. Please check them and try again.";
  }
  if (
    normalized.includes("already registered") ||
    normalized.includes("user already exists")
  ) {
    return "That email already has an account. Try signing in instead.";
  }
  if (normalized.includes("password") && normalized.includes("least")) {
    return "Please choose a password with at least 6 characters.";
  }
  if (normalized.includes("email") && normalized.includes("valid")) {
    return "Please enter a valid email address.";
  }
  return "We couldn’t complete that just now. Please try again in a moment.";
}

export default function LoginPage() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setErrorMessage("");
    setNotice("");

    try {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        router.replace("/");
        router.refresh();
        return;
      }

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
      });
      if (error) throw error;

      if (data.session) {
        router.replace("/");
        router.refresh();
        return;
      }

      setNotice(
        "You’re nearly there! Check your email for a confirmation link, then come back to sign in.",
      );
    } catch (error) {
      setErrorMessage(
        friendlyAuthError(
          error instanceof Error ? error.message : "Authentication failed",
        ),
      );
    } finally {
      setPending(false);
    }
  }

  function chooseMode(nextMode: AuthMode) {
    setMode(nextMode);
    setErrorMessage("");
    setNotice("");
  }

  async function handleDemoSignIn() {
    setPending(true);
    setErrorMessage("");
    setNotice("");

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: process.env.NEXT_PUBLIC_DEMO_EMAIL || "demo@semaklah.my",
        password: process.env.NEXT_PUBLIC_DEMO_PASSWORD || "SemaklahDemo2026!",
      });
      if (error) throw error;
      router.replace("/");
      router.refresh();
    } catch (error) {
      setErrorMessage(
        friendlyAuthError(
          error instanceof Error ? error.message : "Demo sign-in failed",
        ),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex w-full flex-1 items-center justify-center px-4 py-8 sm:px-6">
      <PlannerCard className="w-full max-w-md overflow-hidden">
        <div className="border-b border-stone-100 px-6 pb-5 pt-7 text-center sm:px-8">
          <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
            <BookOpenCheck className="h-7 w-7" aria-hidden="true" />
          </span>
          <p className="text-sm font-semibold text-teal-700">
            Your teaching day, a little lighter
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-stone-900">
            {mode === "login" ? "Welcome back, Cikgu" : "Join Semaklah"}
          </h1>
          <p className="mt-2 text-sm leading-6 text-stone-600">
            {mode === "login"
              ? "Sign in to pick up where you left off."
              : "Create your teacher account and start planning."}
          </p>
        </div>

        <div className="p-6 sm:p-8">
          <div
            role="tablist"
            aria-label="Choose sign in or sign up"
            className="mb-6 grid grid-cols-2 rounded-xl bg-stone-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              onClick={() => chooseMode("login")}
              className={`min-h-11 rounded-lg px-3 text-sm font-semibold transition ${
                mode === "login"
                  ? "bg-white text-teal-800 shadow-sm"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              Log in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signup"}
              onClick={() => chooseMode("signup")}
              className={`min-h-11 rounded-lg px-3 text-sm font-semibold transition ${
                mode === "signup"
                  ? "bg-white text-teal-800 shadow-sm"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              Sign up
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold text-stone-700">
                Email address
              </span>
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="cikgu@sekolah.edu.my"
                className="min-h-12 w-full rounded-xl border border-stone-300 bg-white px-4 text-base text-stone-900 outline-none placeholder:text-stone-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold text-stone-700">
                Password
              </span>
              <input
                type="password"
                name="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                minLength={6}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 6 characters"
                className="min-h-12 w-full rounded-xl border border-stone-300 bg-white px-4 text-base text-stone-900 outline-none placeholder:text-stone-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              />
            </label>

            {errorMessage && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm leading-5 text-rose-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {errorMessage}
              </p>
            )}
            {notice && (
              <p
                role="status"
                className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm leading-5 text-emerald-800"
              >
                {notice}
              </p>
            )}

            <button
              type="submit"
              disabled={pending}
              className="mt-2 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-bold text-white transition hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {pending && (
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              {pending
                ? "One moment…"
                : mode === "login"
                  ? "Log in to your planner"
                  : "Create teacher account"}
            </button>
          </form>

          {/* Divider */}
          <div className="my-6 flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-stone-200" />
            <span className="text-xs font-semibold uppercase tracking-wide text-stone-400">
              or
            </span>
            <span className="h-px flex-1 bg-stone-200" />
          </div>

          {/* Demo account sign-in */}
          <button
            type="button"
            onClick={() => void handleDemoSignIn()}
            disabled={pending}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-bold text-teal-800 transition hover:bg-teal-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pending ? (
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
            )}
            {pending ? "Signing in…" : "Sign in with Demo Account"}
            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-teal-700 ring-1 ring-inset ring-teal-600/20">
              Judge / Quick Demo
            </span>
          </button>

          <p className="mt-5 text-center text-xs leading-5 text-stone-500">
            Made with care for Malaysian teachers.
          </p>
        </div>
      </PlannerCard>
    </div>
  );
}
