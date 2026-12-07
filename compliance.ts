// The compliance engine: compares what a location's accepted certificates
// and endorsements show against the requirements that apply to it.
// Pure functions (no database access), unit tested.
import { canonicalCoverage, formatDollars, type CoverageLine } from "./coverage";
import { umbrellaCountsFor, type Effective } from "./requirements";
import type { CertificateExtraction, EndorsementExtraction } from "./reading/types";

export type DeficiencyCode =
  | "NO_CERTIFICATE"
  | "MISSING_COVERAGE"
  | "EXPIRED"
  | "NOT_YET_EFFECTIVE"
  | "STATUTORY_NOT_SHOWN"
  | "LIMIT_NOT_SHOWN"
  | "LIMIT_TOO_LOW"
  | "CERTIFICATE_HOLDER"
  | "ENDORSEMENT_MISSING";

export type Finding = {
  code: DeficiencyCode;
  item: string; // what it's about, e.g. "General Liability: Each occurrence"
  required: string;
  found: string;
  message: string; // plain-English sentence shown to both sides
};

// Accepted readings for one location: every accepted certificate and
// endorsement that covers it (from any number of uploads).
export type Evidence = {
  certificates: { data: CertificateExtraction; uploadedAt: Date }[];
  endorsements: { data: EndorsementExtraction; uploadedAt: Date }[];
};

type Policy = CertificateExtraction["policies"][number];

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Maps the many ways limits are printed to one name, so "EACH OCCURRENCE",
// "Per occurrence" and "Occurrence" all match.
export function canonicalLimit(name: string): string {
  const n = norm(name);
  if (/disease/.test(n) && /employee/.test(n)) return "disease each employee";
  if (/disease/.test(n) && /policy/.test(n)) return "disease policy limit";
  if (/each accident|el each|e l each/.test(n)) return "each accident";
  if (/product|completed/.test(n)) return "products completed operations aggregate";
  if (/personal|advertis|adv inj/.test(n)) return "personal advertising injury";
  if (/rent|premises/.test(n)) return "damage to rented premises";
  if (/^med|medical/.test(n)) return "medical expense";
  if (/combined|csl/.test(n)) return "combined single limit";
  if (/bodily injury/.test(n) && /person/.test(n)) return "bodily injury per person";
  if (/bodily injury/.test(n) && /accident/.test(n)) return "bodily injury per accident";
  if (/property damage/.test(n)) return "property damage";
  if (/occurr|occur/.test(n)) return "each occurrence";
  if (/general aggregate|gen agg/.test(n)) return "general aggregate";
  if (/aggregate|agg/.test(n)) return "aggregate";
  return n;
}

function limitsMatch(required: string, printed: string): boolean {
  const r = canonicalLimit(required);
  const p = canonicalLimit(printed);
  if (r === p) return true;
  // Umbrella/excess certificates often print just "Aggregate".
  return (r === "general aggregate" && p === "aggregate") || (r === "aggregate" && p === "general aggregate");
}

const sameCoverage = (a: string | null, b: string) => norm(a) === norm(b);

// For each coverage type, the policy to judge by: the one with the latest
// expiration date across all accepted certificates.
function bestPolicies(ev: Evidence, lines: CoverageLine[]): Map<string, Policy> {
  const best = new Map<string, Policy>();
  for (const c of ev.certificates) {
    for (const p of c.data.policies) {
      // Printed names like "Commercial General Liability" or "E&O" map to the
      // requirement's name.
      const key = norm(canonicalCoverage(p.coverageType.value, lines));
      if (!key) continue;
      const cur = best.get(key);
      if (!cur || (p.expirationDate.value ?? "") > (cur.expirationDate.value ?? "")) best.set(key, p);
    }
  }
  return best;
}

// Employers liability limits are printed inside the workers comp row on
// ACORD 25, so fall back to the workers comp policy for them.
function findPolicy(best: Map<string, Policy>, coverageType: string): Policy | undefined {
  return (
    best.get(norm(coverageType)) ??
    (norm(coverageType) === "employers liability" ? best.get("workers compensation") : undefined)
  );
}

const nameOf = (holder: string) => norm(holder.split(/,|\n/)[0]);

export function checkCompliance(effective: Effective, ev: Evidence, today: string, lines: CoverageLine[] = []): Finding[] {
  const findings: Finding[] = [];
  if (effective.coverages.length === 0) return findings;

  if (ev.certificates.length === 0) {
    return [
      {
        code: "NO_CERTIFICATE",
        item: "Certificate",
        required: "An accepted certificate of insurance",
        found: "None",
        message: "No accepted certificate of insurance is on file for this location.",
      },
    ];
  }

  const best = bestPolicies(ev, lines);

  // Umbrella / excess limit that can be added on top of a GL limit: its
  // "each occurrence" for per-occurrence limits, its aggregate for aggregate
  // limits. Only counts while the umbrella policy is in force.
  const umbrella = best.get("umbrella excess liability");
  const umbrellaInForce =
    !!umbrella &&
    !(umbrella.expirationDate.value && umbrella.expirationDate.value <= today) &&
    !(umbrella.effectiveDate.value && umbrella.effectiveDate.value > today);
  const umbrellaFor = (limitName: string): number => {
    if (!umbrella || !umbrellaInForce) return 0;
    const kind = canonicalLimit(limitName);
    // Per-occurrence / per-accident limits take the umbrella's each-occurrence
    // limit; aggregate limits take its aggregate.
    const perEvent = ["each occurrence", "combined single limit", "bodily injury per accident"];
    const want = perEvent.includes(kind) ? ["each occurrence"] : /aggregate/.test(kind) ? ["aggregate", "general aggregate"] : [];
    const l = umbrella.limits.find((x) => want.includes(canonicalLimit(x.limitName)));
    return l?.amount.value ?? 0;
  };

  for (const req of effective.coverages) {
    const cov = req.coverageType;
    const p = findPolicy(best, cov);
    if (!p) {
      findings.push({
        code: "MISSING_COVERAGE",
        item: cov,
        required: `${cov} coverage`,
        found: "Not on the certificate",
        message: `${cov} is required but isn't shown on the certificate.`,
      });
      continue;
    }

    // Employers liability read from the workers comp row: dates are already
    // checked under workers comp, so don't report them twice.
    const sharedRow = norm(cov) === "employers liability" && !best.has("employers liability");
    const exp = sharedRow ? null : p.expirationDate.value;
    const eff = sharedRow ? null : p.effectiveDate.value;
    if (exp && exp <= today) {
      findings.push({
        code: "EXPIRED",
        item: cov,
        required: "A policy in force",
        found: `Expired ${exp}`,
        message: `The ${cov} policy expired on ${exp}.`,
      });
    } else if (eff && eff > today) {
      findings.push({
        code: "NOT_YET_EFFECTIVE",
        item: cov,
        required: "A policy in force",
        found: `Starts ${eff}`,
        message: `The ${cov} policy doesn't start until ${eff}.`,
      });
    }

    if (req.statutory && p.statutory.value !== true && norm(cov) !== "employers liability") {
      findings.push({
        code: "STATUTORY_NOT_SHOWN",
        item: `${cov}: statutory limits`,
        required: "Statutory limits",
        found: "Not marked",
        message: `${cov} must show statutory limits, but the certificate doesn't mark them.`,
      });
    }

    for (const lim of req.limits) {
      const printed = p.limits.find((l) => limitsMatch(lim.limitName, l.limitName));
      const item = `${cov}: ${lim.limitName}`;
      if (!printed || printed.amount.value === null) {
        findings.push({
          code: "LIMIT_NOT_SHOWN",
          item,
          required: `At least ${formatDollars(lim.minAmount)}`,
          found: "Not shown",
          message: `${item} must be at least ${formatDollars(lim.minAmount)}, but the certificate doesn't show it.`,
        });
        continue;
      }
      const base = printed.amount.value;
      // Decision: the underlying limit plus the umbrella / excess limit together
      // must meet the requirement — always for general liability, and for
      // automobile liability when the franchisor's requirement allows it.
      const extra = base < lim.minAmount && umbrellaCountsFor(req) ? umbrellaFor(lim.limitName) : 0;
      if (base + extra < lim.minAmount) {
        const found = extra
          ? `${formatDollars(base)} + ${formatDollars(extra)} umbrella = ${formatDollars(base + extra)}`
          : formatDollars(base);
        findings.push({
          code: "LIMIT_TOO_LOW",
          item,
          required: `At least ${formatDollars(lim.minAmount)}`,
          found,
          message: `${item} is ${found}; at least ${formatDollars(lim.minAmount)} is required.`,
        });
      }
    }
  }

  if (effective.certificateHolder) {
    const want = nameOf(effective.certificateHolder.value);
    const holders = ev.certificates.map((c) => c.data.certificateHolder.value ?? "");
    if (want && !holders.some((h) => norm(h).includes(want))) {
      findings.push({
        code: "CERTIFICATE_HOLDER",
        item: "Certificate holder",
        required: effective.certificateHolder.value,
        found: holders.filter(Boolean).join("; ") || "Not shown",
        message: `The certificate holder must be ${effective.certificateHolder.value}.`,
      });
    }
  }

  for (const req of effective.endorsements) {
    const policy = findPolicy(best, req.coverageType);
    const policyNo = norm(policy?.policyNumber.value);
    const match = ev.endorsements.find((e) => {
      const d = e.data;
      if (norm(d.endorsementType.value) !== norm(req.endorsementType)) return false;
      if (d.coverageType.value && !sameCoverage(canonicalCoverage(d.coverageType.value, lines), req.coverageType)) return false;
      // If both policy numbers are known they must agree.
      const eNo = norm(d.policyNumber.value);
      return !(eNo && policyNo && eNo !== policyNo);
    });
    if (!match) {
      const item = `${req.coverageType}: ${req.endorsementType}`;
      findings.push({
        code: "ENDORSEMENT_MISSING",
        item,
        required: `${req.endorsementType} endorsement${req.wording ? ` (${req.wording})` : ""}`,
        found: "No matching endorsement uploaded",
        message: `A ${req.endorsementType} endorsement on the ${req.coverageType} policy${req.wording ? ` naming ${req.wording}` : ""} must be uploaded.`,
      });
    }
  }

  return findings;
}

// Identifies "the same problem" across re-checks, so a dismissed deficiency
// stays dismissed and a fixed one is marked resolved.
// A changed requirement counts as a new problem; a different "found" value doesn't.
export function fingerprint(locationId: string, f: Pick<Finding, "code" | "item" | "required">): string {
  return `${locationId}|${f.code}|${norm(f.item)}|${norm(f.required)}`;
}

// ---------- Expirations (used by the daily job) ----------

export type RequiredPolicy = { coverageType: string; policyNumber: string; carrier: string; expirationDate: string };

// The policy currently counted for each required coverage, with its
// expiration date. A renewal uploaded later replaces it automatically.
export function requiredPolicies(effective: Effective, ev: Evidence, lines: CoverageLine[] = []): RequiredPolicy[] {
  const best = bestPolicies(ev, lines);
  const out: RequiredPolicy[] = [];
  for (const req of effective.coverages) {
    const p = best.get(norm(req.coverageType));
    if (!p?.expirationDate.value) continue;
    out.push({
      coverageType: req.coverageType,
      policyNumber: p.policyNumber.value ?? "(no number)",
      carrier: p.carrier.value ?? "",
      expirationDate: p.expirationDate.value,
    });
  }
  return out;
}

export const REMINDER_DAYS = [90, 60, 30, 10, 0] as const;

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

// Which reminder is due: the smallest of 90/60/30/10/0 that is at or above
// the days left. Each is sent once, so if a day is missed (or the franchisee
// joins late) the reminder for the current stage still goes out, and earlier
// stages are skipped. Null when more than 90 days remain or it has expired.
export function reminderStage(daysLeft: number): number | null {
  if (daysLeft < 0 || daysLeft > 90) return null;
  return [...REMINDER_DAYS].reverse().find((d) => d >= daysLeft) ?? null;
}
