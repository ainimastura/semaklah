"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookMarked,
  BookOpenCheck,
  CalendarCheck2,
  ClipboardCheck,
  ClipboardList,
  Home,
  LogOut,
  Trophy,
} from "lucide-react";
import { createClient } from "@/lib/supabase";

const navigation = [
  { href: "/", label: "My Classes", icon: Home },
  { href: "/homework", label: "Homework", icon: ClipboardList },
  { href: "/attendance", label: "Attendance", icon: CalendarCheck2 },
  { href: "/assessments", label: "Quiz & Exam", icon: ClipboardCheck },
  { href: "/materials", label: "Materials", icon: BookMarked },
  { href: "/ranking", label: "Rank & TP", icon: Trophy },
];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [signedIn, setSignedIn] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const isLoginPage = pathname === "/login";
  const showNavigation = !isLoginPage && signedIn;

  useEffect(() => {
    let active = true;

    void supabase.auth.getUser().then(({ data }) => {
      if (active) setSignedIn(Boolean(data.user));
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedIn(Boolean(session?.user));
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [supabase]);

  async function signOut() {
    setSignOutError("");
    const { error } = await supabase.auth.signOut();
    if (error) {
      setSignOutError("We couldn’t sign you out. Please try again.");
      return;
    }
    router.replace("/login");
  }

  function navLink(item: (typeof navigation)[number], mobile = false) {
    const active = pathname === item.href;
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={`flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors ${
          active
            ? "bg-teal-50 text-teal-800"
            : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
        } ${mobile ? "min-w-0 flex-1 flex-col justify-center gap-1 px-1 py-2 text-[10px]" : ""}`}
      >
        <Icon
          className={`${mobile ? "h-5 w-5" : "h-5 w-5"} shrink-0 ${
            active ? "text-teal-700" : "text-stone-500"
          }`}
          aria-hidden="true"
        />
        <span className={mobile ? "max-w-full truncate" : ""}>{item.label}</span>
      </Link>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#FAF9F6]">
      <header className="sticky top-0 z-40 border-b border-stone-200/70 bg-[#FAF9F6]">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex min-h-12 items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700 text-white shadow-sm">
              <BookOpenCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <span>
              <span className="block text-base font-extrabold tracking-tight text-stone-900">
                Semaklah
              </span>
              <span className="hidden text-[11px] font-medium text-stone-500 sm:block">
                Digital Teacher&apos;s Planner
              </span>
            </span>
          </Link>

          {showNavigation && (
            <div className="flex items-center gap-3">
              {signOutError && (
                <span
                  role="alert"
                  className="max-w-28 text-[10px] leading-4 text-rose-700 sm:max-w-none sm:text-xs"
                >
                  {signOutError}
                </span>
              )}
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold text-stone-700 shadow-sm transition hover:border-stone-300 hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </div>
          )}
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1440px] flex-1">
        {showNavigation && (
          <aside className="hidden w-64 shrink-0 border-r border-stone-200 px-4 py-6 lg:block">
            <nav aria-label="Main navigation" className="space-y-1">
              {navigation.map((item) => navLink(item))}
            </nav>
          </aside>
        )}

        <main className="flex min-w-0 flex-1 flex-col px-4 pb-20 sm:px-6 lg:px-8 lg:pb-0">
          {children}
          {showNavigation && (
            <nav
              aria-label="Main navigation"
              className="fixed inset-x-0 bottom-0 z-30 flex border-t border-stone-200 bg-white/95 px-1 pb-[env(safe-area-inset-bottom)] pt-1 backdrop-blur lg:hidden"
            >
              {navigation.map((item) => navLink(item, true))}
            </nav>
          )}
        </main>
      </div>
    </div>
  );
}
