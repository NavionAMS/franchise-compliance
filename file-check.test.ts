import { describe, expect, it } from "vitest";
import { checkFile, cleanFileName, MAX_FILE_BYTES } from "./file-check";

const bytes = (...b: number[]) => new Uint8Array(b);

describe("checkFile", () => {
  it("accepts PDF, PNG and JPEG by their contents", () => {
    expect(checkFile("a.pdf", new TextEncoder().encode("%PDF-1.7"))).toEqual({ ok: true, type: "application/pdf" });
    expect(checkFile("a.png", bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toEqual({ ok: true, type: "image/png" });
    expect(checkFile("a.jpg", bytes(0xff, 0xd8, 0xff, 0xe0))).toEqual({ ok: true, type: "image/jpeg" });
  });

  it("rejects other files even if renamed", () => {
    expect(checkFile("evil.pdf", new TextEncoder().encode("MZ executable")).ok).toBe(false);
    expect(checkFile("empty.pdf", bytes()).ok).toBe(false);
  });

  it("rejects files over 10 MB", () => {
    const big = new Uint8Array(MAX_FILE_BYTES + 1);
    big.set(new TextEncoder().encode("%PDF-"));
    expect(checkFile("big.pdf", big)).toEqual({ ok: false, error: "big.pdf is larger than 10 MB." });
  });
});

describe("cleanFileName", () => {
  it("strips paths and odd characters", () => {
    expect(cleanFileName("C:\\Users\\me\\COI 2026 (final).pdf")).toBe("COI 2026 (final).pdf");
    expect(cleanFileName('../../a"b<c>.pdf')).toBe("a_b_c_.pdf");
  });
});
