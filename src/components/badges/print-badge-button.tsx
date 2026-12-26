"use client";

/** The browser's own print window, which saves a PDF or prints. The paper is one landscape A4 (badge-sheet.css). */
export function PrintBadgeButton({ className }: { className: string }) {
  return (
    <button className={`cursor-pointer ${className}`} onClick={() => window.print()} type="button">
      Save as PDF
    </button>
  );
}
