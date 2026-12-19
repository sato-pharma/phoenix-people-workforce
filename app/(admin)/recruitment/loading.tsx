import { AppRouteLoadingState } from "@/components/ui/loading-state";

// Shown for EVERY Recruitment page while it loads — Intake Health, WhatsApp Applicants, Job Posts and
// the rest — so its words name none of them (19 Dec 2026 walk-through: each sub-page read "Preparing
// every role's CVs, their answers and the counts"). The workspace page keeps that sentence in its own
// Suspense fallback (page.tsx), where it is true.
export default function Loading() {
  return <AppRouteLoadingState title="Loading Recruitment" description="Reading this page's latest figures." />;
}
