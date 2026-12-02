import type { HTMLAttributes, ReactNode } from "react";

interface PlannerCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

/**
 * Warm paper-white tactile card used throughout the Digital Teacher's Planner.
 */
export default function PlannerCard({
  children,
  className = "",
  ...rest
}: PlannerCardProps) {
  return (
    <div
      className={`bg-white border border-stone-200 rounded-2xl shadow-sm ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
