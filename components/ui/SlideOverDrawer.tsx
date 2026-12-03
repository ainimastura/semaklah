"use client";

import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useEffect } from "react";

interface SlideOverDrawerProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  /** URL of the uploaded homework/exam PDF to preview */
  pdfUrl?: string | null;
  children?: React.ReactNode;
}

/**
 * Right-hand slide-over drawer for previewing uploaded homework or exam PDFs
 * without leaving the page.
 */
export default function SlideOverDrawer({
  open,
  onClose,
  title = "Preview",
  pdfUrl,
  children,
}: SlideOverDrawerProps) {
  useEffect(() => {
    if (!open) return;

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    document.body.style.overflow = "hidden";

    return () => {
      window.removeEventListener("keydown", handleKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.button
            type="button"
            aria-label="Close preview"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-stone-900/40 backdrop-blur-sm"
          />

          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 300, damping: 32 }}
            className="relative flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl"
          >
            <header className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
              <h2 className="truncate text-base font-semibold text-stone-800">
                {title}
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close drawer"
                className="rounded-full p-2 text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <div className="flex-1 overflow-auto bg-[#FAF9F6]">
              {pdfUrl ? (
                <iframe
                  src={pdfUrl}
                  title={title}
                  className={
                    children ? "h-56 w-full border-0" : "h-full w-full border-0"
                  }
                />
              ) : !children ? (
                <div className="flex h-full items-center justify-center p-8 text-center text-sm text-stone-500">
                  No PDF selected.
                </div>
              ) : null}
              {children}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
