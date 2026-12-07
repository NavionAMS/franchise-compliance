import { describe, expect, it } from "vitest";
import { franchiseeStatus, locationStatus } from "./status";

const base = { hasRequirements: true, checked: true, activeDeficiencies: 0, noCertificate: false };

describe("locationStatus", () => {
  it("covers each case", () => {
    expect(locationStatus(base)).toBe("COMPLIANT");
    expect(locationStatus({ ...base, activeDeficiencies: 2 })).toBe("NOT_COMPLIANT");
    expect(locationStatus({ ...base, activeDeficiencies: 1, noCertificate: true })).toBe("NO_CERTIFICATE");
    expect(locationStatus({ ...base, checked: false })).toBe("NOT_CHECKED");
    expect(locationStatus({ ...base, hasRequirements: false, activeDeficiencies: 3 })).toBe("NO_REQUIREMENTS");
  });
});

describe("franchiseeStatus", () => {
  it("is the worst of its locations", () => {
    expect(franchiseeStatus([])).toBe("NO_LOCATIONS");
    expect(franchiseeStatus(["COMPLIANT", "COMPLIANT"])).toBe("COMPLIANT");
    expect(franchiseeStatus(["COMPLIANT", "NOT_COMPLIANT"])).toBe("NOT_COMPLIANT");
    expect(franchiseeStatus(["NOT_COMPLIANT", "NO_CERTIFICATE"])).toBe("NO_CERTIFICATE");
    expect(franchiseeStatus(["COMPLIANT", "NO_REQUIREMENTS"])).toBe("NO_REQUIREMENTS");
  });
});
