import { Suspense } from "react";
import AssessmentsClient from "./AssessmentsClient";

export default function AssessmentsPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex min-h-[60vh] max-w-[1440px] items-center justify-center px-4">
          <span className="h-6 w-6 animate-spin rounded-full border-2 border-teal-700 border-t-transparent" />
        </main>
      }
    >
      <AssessmentsClient />
    </Suspense>
  );
}
