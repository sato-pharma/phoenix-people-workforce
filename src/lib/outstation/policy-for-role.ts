import type { OutstationPolicyRule } from "@/lib/outstation/types";

/** The role whose rule pays everybody who has no rule of their own. */
export const EVERYONE_ELSE_ROLE = "Medical Rep";

/** The rule that pays this role's trips: its own, else the one for everyone else. Null when neither is active. */
export function activePolicyForRole(policies: readonly OutstationPolicyRule[], roleName: string): OutstationPolicyRule | null {
  const named = (name: string) => policies.find((policy) => policy.active && policy.roleName.toLowerCase() === name.toLowerCase());
  const fallback = policies.find(
    (policy) => policy.active && ["employee", EVERYONE_ELSE_ROLE.toLowerCase()].includes(policy.roleName.toLowerCase()),
  );
  return named(roleName) ?? fallback ?? null;
}
