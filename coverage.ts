// Standard lists used by the requirement builder (and later, by certificate
// reading). Franchisors pick from these so requirements and certificates use
// the same names.

export const COVERAGE_TYPES = [
  "General Liability",
  "Automobile Liability",
  "Workers Compensation",
  "Employers Liability",
  "Umbrella / Excess Liability",
  "Property",
  "Professional Liability",
  "Cyber Liability",
  "Employment Practices Liability",
  "Liquor Liability",
  "Crime",
  "Garage Keepers",
  "Pollution Liability",
] as const;

// Common limit names per coverage, offered as suggestions (any name is allowed).
export const LIMIT_SUGGESTIONS: Record<string, string[]> = {
  "General Liability": [
    "Each occurrence",
    "General aggregate",
    "Products / completed operations aggregate",
    "Personal & advertising injury",
    "Damage to rented premises",
    "Medical expense",
  ],
  "Automobile Liability": ["Combined single limit", "Bodily injury per person", "Bodily injury per accident", "Property damage"],
  "Employers Liability": ["Each accident", "Disease - each employee", "Disease - policy limit"],
  "Umbrella / Excess Liability": ["Each occurrence", "Aggregate"],
  "Property": ["Building", "Business personal property", "Business income"],
};

export const ENDORSEMENT_TYPES = [
  "Additional Insured",
  "Waiver of Subrogation",
  "Primary and Non-Contributory",
  "Notice of Cancellation",
  "Loss Payee",
] as const;

export function formatDollars(n: number): string {
  return "$" + n.toLocaleString("en-US");
}

// Accepts "1,000,000", "$1000000", "1m", "2.5M", "500k".
export function parseDollars(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/[$,\s]/g, "");
  const m = /^(\d+(?:\.\d+)?)([km]?)$/.exec(s);
  if (!m) return null;
  const mult = m[2] === "m" ? 1_000_000 : m[2] === "k" ? 1_000 : 1;
  const n = Math.round(Number(m[1]) * mult);
  return Number.isFinite(n) && n > 0 ? n : null;
}
