// Email wording. Pure functions: each returns a subject plus plain-text and
// HTML bodies. Unit tested.

export type Rendered = { subject: string; text: string; html: string };

export type DeficiencyLine = { location: string; text: string };
export type ExpiryLine = { franchisee?: string; location?: string; coverage: string; policyNumber: string; expires: string };

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type Block = { p: string } | { list: string[] } | { table: { head: string[]; rows: string[][] } };

function render(subject: string, blocks: Block[], link?: { url: string; label: string }): Rendered {
  const text: string[] = [];
  const html: string[] = [];
  for (const b of blocks) {
    if ("p" in b) {
      text.push(b.p, "");
      html.push(`<p>${esc(b.p)}</p>`);
    } else if ("list" in b) {
      text.push(...b.list.map((l) => `- ${l}`), "");
      html.push(`<ul>${b.list.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`);
    } else {
      text.push(...b.table.rows.map((r) => r.join(" | ")), "");
      html.push(
        `<table cellpadding="6" style="border-collapse:collapse;border:1px solid #d9dde5">` +
          `<tr>${b.table.head.map((h) => `<th align="left" style="border-bottom:1px solid #d9dde5">${esc(h)}</th>`).join("")}</tr>` +
          b.table.rows.map((r) => `<tr>${r.map((c) => `<td style="border-bottom:1px solid #eef0f4">${esc(c)}</td>`).join("")}</tr>`).join("") +
          `</table>`,
      );
    }
  }
  if (link) {
    text.push(`${link.label}: ${link.url}`, "");
    html.push(`<p><a href="${esc(link.url)}">${esc(link.label)}</a></p>`);
  }
  text.push("This is an automatic message from the franchise insurance compliance system.");
  html.push(`<p style="color:#5b6475;font-size:12px">This is an automatic message from the franchise insurance compliance system.</p>`);
  return {
    subject,
    text: text.join("\n"),
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1d2433;max-width:640px">${html.join("")}</div>`,
  };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function uploadResult(a: {
  franchisee: string;
  compliant: boolean;
  deficiencies: DeficiencyLine[];
  url: string;
}): Rendered {
  return render(
    `Certificate uploaded: ${a.franchisee} (${a.compliant ? "compliant" : plural(a.deficiencies.length, "deficiency", "deficiencies")})`,
    [
      { p: `${a.franchisee} uploaded a new certificate of insurance. It has been read and checked against your requirements.` },
      a.compliant
        ? { p: "Result: compliant. Nothing is needed from you." }
        : { p: `Result: ${plural(a.deficiencies.length, "deficiency", "deficiencies")}. The franchisee has been sent the same list. You can approve, edit or dismiss each one.` },
      ...(a.compliant ? [] : [{ list: a.deficiencies.map((d) => `${d.location}: ${d.text}`) }]),
    ],
    { url: a.url, label: "Open the franchisee" },
  );
}

export function reviewNeeded(a: { franchisee: string; reason: "uncertain" | "unreadable"; url: string }): Rendered {
  return render(
    `Review needed: certificate from ${a.franchisee}`,
    [
      { p: `${a.franchisee} uploaded a certificate of insurance.` },
      {
        p:
          a.reason === "unreadable"
            ? "A document couldn't be read. Please open it and ask the franchisee for a clearer or correct copy."
            : "Some readings are uncertain. Please confirm each one, or ask the franchisee for a clearer or correct copy.",
      },
    ],
    { url: a.url, label: "Review the upload" },
  );
}

export function reuploadRequest(a: { franchisor: string; reason: string; url: string }): Rendered {
  return render(
    `Please upload a new certificate for ${a.franchisor}`,
    [
      { p: `${a.franchisor} reviewed the certificate you uploaded and asked for a new copy:` },
      { p: `"${a.reason}"` },
      { p: "Please upload the certificate and endorsements exactly as your insurance agent or carrier sent them." },
    ],
    { url: a.url, label: "Upload a new certificate" },
  );
}

export function deficienciesFound(a: {
  audience: "franchisor" | "franchisee";
  franchisee: string;
  franchisor: string;
  items: DeficiencyLine[];
  url: string;
}): Rendered {
  const n = plural(a.items.length, "insurance deficiency", "insurance deficiencies");
  return render(
    a.audience === "franchisee" ? `Action needed: ${n} for ${a.franchisor}` : `${a.franchisee}: ${n} found`,
    [
      {
        p:
          a.audience === "franchisee"
            ? `Your insurance was checked against ${a.franchisor}'s requirements and the following needs attention:`
            : `${a.franchisee}'s insurance was checked against your requirements and the following was found. The franchisee has been sent the same list. You can approve, edit or dismiss each one.`,
      },
      { list: a.items.map((d) => `${d.location}: ${d.text}`) },
      ...(a.audience === "franchisee"
        ? [{ p: "Please ask your insurance agent to fix these and upload the updated certificate and endorsements." }]
        : []),
    ],
    { url: a.url, label: a.audience === "franchisee" ? "See details and upload" : "Open the franchisee" },
  );
}

export function deficiencyListUpdated(a: { franchisor: string; items: DeficiencyLine[]; url: string }): Rendered {
  return render(
    `Updated insurance deficiency list from ${a.franchisor}`,
    [
      { p: `${a.franchisor} reviewed your insurance deficiencies. Here is the current list:` },
      a.items.length ? { list: a.items.map((d) => `${d.location}: ${d.text}`) } : { p: "No deficiencies remain. Nothing is needed from you." },
    ],
    { url: a.url, label: "See details" },
  );
}

export function specificRuleApplied(a: {
  audience: "franchisor" | "franchisee";
  franchisee: string;
  location: string;
  items: { item: string; rule: string }[];
  url: string;
}): Rendered {
  return render(
    a.audience === "franchisee"
      ? `Insurance requirements for ${a.location} differ from the standard requirements`
      : `Specific requirements now apply to ${a.franchisee}, ${a.location}`,
    [
      {
        p:
          a.audience === "franchisee"
            ? `For ${a.location}, these requirements replace the franchise-wide ones:`
            : `For ${a.franchisee}, ${a.location}, these specific rules replace the franchise-wide ones:`,
      },
      { list: a.items.map((i) => `${i.item} (${i.rule} rule)`) },
    ],
    { url: a.url, label: "See the requirements" },
  );
}

export function expirationReminder(a: { franchisor: string; days: number; items: ExpiryLine[]; url: string }): Rendered {
  const when = a.days === 0 ? "today" : `in ${a.days} days`;
  return render(
    a.days === 0 ? "Your insurance expires today" : `Your insurance expires in ${a.days} days`,
    [
      { p: `The following coverage required by ${a.franchisor} expires ${when}:` },
      { table: { head: ["Coverage", "Policy", "Expires"], rows: a.items.map((i) => [i.coverage, i.policyNumber, i.expires]) } },
      { p: "Please upload the renewal certificate and endorsements from your insurance agent once you have them. Reminders stop when the renewal is uploaded." },
    ],
    { url: a.url, label: "Upload the renewal" },
  );
}

export function lapseNotice(a: { franchisee: string; items: ExpiryLine[]; url: string }): Rendered {
  return render(
    `Coverage lapsed: ${a.franchisee}`,
    [
      { p: `${a.franchisee}'s required coverage has expired and no renewal has been uploaded:` },
      { table: { head: ["Coverage", "Policy", "Expired"], rows: a.items.map((i) => [i.coverage, i.policyNumber, i.expires]) } },
    ],
    { url: a.url, label: "Open the franchisee" },
  );
}

export function monthlyExpirations(a: {
  franchisor: string;
  month: string;
  upcoming: ExpiryLine[];
  lapsed: ExpiryLine[];
  url: string;
}): Rendered {
  const row = (i: ExpiryLine) => [i.franchisee ?? "", i.location ?? "", i.coverage, i.policyNumber, i.expires];
  const head = ["Franchisee", "Location", "Coverage", "Policy", "Expires"];
  return render(
    `${a.month} insurance expirations: ${a.franchisor}`,
    [
      { p: "Required coverage expiring between now and the end of next month:" },
      a.upcoming.length ? { table: { head, rows: a.upcoming.map(row) } } : { p: "None." },
      ...(a.lapsed.length
        ? [{ p: "Already expired with no renewal uploaded:" }, { table: { head, rows: a.lapsed.map(row) } }]
        : []),
    ],
    { url: a.url, label: "Open the dashboard" },
  );
}
