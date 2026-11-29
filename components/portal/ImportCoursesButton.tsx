"use client";

import { useApiPending } from "./ApiForm";

export function ImportCoursesButton({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const pending = useApiPending();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-[#001A3F] bg-white px-4 text-sm font-bold text-[#001A3F] transition hover:bg-[#001A3F] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#35B8FF] disabled:cursor-progress disabled:opacity-70"
    >
      {pending && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />}
      {pending ? pendingLabel : label}
    </button>
  );
}
