/** The two seats that do HR's work: the Talent Acquisition seat, and the HR Manager, whose account is the Super Admin's. */
import type { PhoenixRole } from "@/lib/auth/permissions";

export const TALENT = ["HR Resourcing"] as const satisfies readonly PhoenixRole[];
export const HR_MANAGER = ["Super Admin"] as const satisfies readonly PhoenixRole[];
export const HR_SEATS = [...TALENT, ...HR_MANAGER] as const satisfies readonly PhoenixRole[];
