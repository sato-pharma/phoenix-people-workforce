"use client";

import { Download } from "lucide-react";

export function ExpenseExportButton({
  href,
  disabled = false,
}: {
  href: string;
  disabled?: boolean;
}) {
  if (disabled) {
    return (
      <span className="inline-flex cursor-not-allowed items-center gap-2 rounded-full border border-phx-line bg-phx-paper px-4 py-2 text-xs font-bold uppercase tracking-[0.12em] text-phx-ink-soft">
        <Download className="h-4 w-4" /> Export
      </span>
    );
  }
  return (
    <a
      href={href}
      className="inline-flex items-center gap-2 rounded-full bg-phx-accent px-4 py-2 text-xs font-bold uppercase tracking-[0.12em] text-white shadow-[0_8px_20px_rgba(249,115,22,0.3)] transition-colors hover:bg-phx-accent-hover"
    >
      <Download className="h-4 w-4" /> Export XLSX
    </a>
  );
}
