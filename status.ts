// Compliance status of a location and of a franchisee. Pure, unit tested.

export type Status = "COMPLIANT" | "NOT_COMPLIANT" | "NO_CERTIFICATE" | "NOT_CHECKED" | "NO_REQUIREMENTS" | "NO_LOCATIONS";

export const STATUS_INFO: Record<Status, { label: string; cls: string }> = {
  COMPLIANT: { label: "Compliant", cls: "badge good" },
  NOT_COMPLIANT: { label: "Not compliant", cls: "badge off" },
  NO_CERTIFICATE: { label: "No certificate", cls: "badge off" },
  NOT_CHECKED: { label: "Not checked yet", cls: "badge" },
  NO_REQUIREMENTS: { label: "No requirements set", cls: "badge" },
  NO_LOCATIONS: { label: "No locations", cls: "badge" },
};

export function locationStatus(a: {
  hasRequirements: boolean;
  checked: boolean;
  activeDeficiencies: number;
  noCertificate: boolean;
}): Status {
  if (!a.hasRequirements) return "NO_REQUIREMENTS";
  if (!a.checked) return "NOT_CHECKED";
  if (a.noCertificate) return "NO_CERTIFICATE";
  return a.activeDeficiencies > 0 ? "NOT_COMPLIANT" : "COMPLIANT";
}

// Worst first: a franchisee is only as compliant as its least compliant location.
const SEVERITY: Status[] = ["NO_CERTIFICATE", "NOT_COMPLIANT", "NOT_CHECKED", "NO_REQUIREMENTS", "COMPLIANT"];

export function franchiseeStatus(locations: Status[]): Status {
  if (locations.length === 0) return "NO_LOCATIONS";
  return SEVERITY.find((s) => locations.includes(s)) ?? "COMPLIANT";
}
