import { describe, expect, it } from "vitest";
import { deficienciesFound, deficiencyListUpdated, expirationReminder, monthlyExpirations, uploadResult } from "./templates";

describe("email templates", () => {
  it("deficiency list for the franchisee asks them to act", () => {
    const m = deficienciesFound({
      audience: "franchisee",
      franchisee: "Unit 101 LLC",
      franchisor: "Alpha Franchising",
      items: [{ location: "Unit 101", text: "General Liability: Each occurrence is $500,000; at least $1,000,000 is required." }],
      url: "https://app.example.com/franchisees/1",
    });
    expect(m.subject).toBe("Action needed: 1 insurance deficiency for Alpha Franchising");
    expect(m.text).toContain("- Unit 101: General Liability: Each occurrence is $500,000");
    expect(m.text).toContain("See details and upload: https://app.example.com/franchisees/1");
  });

  it("escapes HTML in names and wording", () => {
    const m = uploadResult({ franchisee: "<b>Bad & Co</b>", compliant: false, deficiencies: [{ location: "A", text: "x < y" }], url: "u" });
    expect(m.html).toContain("&lt;b&gt;Bad &amp; Co&lt;/b&gt;");
    expect(m.html).not.toContain("<b>Bad");
  });

  it("reminder wording for day-of and days-before", () => {
    const items = [{ coverage: "General Liability", policyNumber: "GL-1", expires: "2027-03-01" }];
    expect(expirationReminder({ franchisor: "Alpha", days: 30, items, url: "u" }).subject).toBe("Your insurance expires in 30 days");
    expect(expirationReminder({ franchisor: "Alpha", days: 0, items, url: "u" }).subject).toBe("Your insurance expires today");
  });

  it("updated list with nothing left says so", () => {
    expect(deficiencyListUpdated({ franchisor: "Alpha", items: [], url: "u" }).text).toContain("No deficiencies remain");
  });

  it("monthly list includes lapsed coverage separately", () => {
    const m = monthlyExpirations({
      franchisor: "Alpha",
      month: "January 2027",
      upcoming: [],
      lapsed: [{ franchisee: "X LLC", location: "Unit 1", coverage: "Auto", policyNumber: "A-1", expires: "2026-12-01" }],
      url: "u",
    });
    expect(m.text).toContain("None.");
    expect(m.text).toContain("Already expired with no renewal uploaded:");
    expect(m.text).toContain("X LLC | Unit 1 | Auto | A-1 | 2026-12-01");
  });
});
