"use client";

import { motion, useAnimationControls } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";

interface TactileCheckRowProps {
  studentId: string;
  studentName: string;
  checked?: boolean;
  onToggle?: (studentId: string, checked: boolean) => void;
}

/**
 * Interactive student row for the Digital Teacher's Planner.
 * Bounces when tapped and shows a floating emerald +1 badge when checked.
 */
export default function TactileCheckRow({
  studentId,
  studentName,
  checked = false,
  onToggle,
}: TactileCheckRowProps) {
  const [isChecked, setIsChecked] = useState(checked);
  const [lastChecked, setLastChecked] = useState(checked);
  const [showBadge, setShowBadge] = useState(false);
  const controls = useAnimationControls();
  const badgeTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Adjust internal state when the parent changes the checked prop
  // (recommended pattern instead of syncing in an effect).
  if (checked !== lastChecked) {
    setLastChecked(checked);
    setIsChecked(checked);
  }

  useEffect(() => {
    return () => {
      if (badgeTimeout.current) clearTimeout(badgeTimeout.current);
    };
  }, []);

  const handleTap = useCallback(async () => {
    const next = !isChecked;
    setIsChecked(next);
    onToggle?.(studentId, next);

    await controls.start({
      scale: [1, 0.96, 1.04, 1],
      transition: { duration: 0.35, ease: "easeOut" },
    });

    if (next) {
      setShowBadge(true);
      if (badgeTimeout.current) clearTimeout(badgeTimeout.current);
      badgeTimeout.current = setTimeout(() => setShowBadge(false), 900);
    } else {
      setShowBadge(false);
    }
  }, [controls, isChecked, onToggle, studentId]);

  return (
    <motion.button
      type="button"
      animate={controls}
      whileTap={{ scale: 0.96 }}
      onClick={handleTap}
      aria-pressed={isChecked}
      className="relative flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-stone-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-xl"
    >
      <span
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 transition-colors ${
          isChecked
            ? "border-emerald-500 bg-emerald-500 text-white"
            : "border-stone-300 bg-white"
        }`}
        aria-hidden="true"
      >
        {isChecked && (
          <motion.svg
            initial={{ scale: 0, rotate: -30 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: "spring", stiffness: 500, damping: 20 }}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={3}
            className="h-4 w-4"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M5 13l4 4L19 7"
            />
          </motion.svg>
        )}
      </span>

      <span
        className={`flex-1 truncate text-sm font-medium ${
          isChecked ? "text-stone-400 line-through" : "text-stone-800"
        }`}
      >
        {studentName}
      </span>

      {showBadge && (
        <motion.span
          initial={{ opacity: 0, y: 8, scale: 0.6 }}
          animate={{ opacity: [0, 1, 1, 0], y: -28, scale: 1 }}
          transition={{ duration: 0.9, times: [0, 0.15, 0.6, 1] }}
          className="pointer-events-none absolute right-3 top-1/2 rounded-full bg-emerald-500 px-2 py-0.5 text-xs font-bold text-white shadow"
        >
          +1
        </motion.span>
      )}
    </motion.button>
  );
}
