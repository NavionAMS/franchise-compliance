// Checks the Claude reader's request and how it handles answers, with the
// API replaced by a fake (no network, no API key needed).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sampleCertificate } from "./sample";

vi.mock("server-only", () => ({}));
const create = vi.fn();
vi.mock("@anthropic-ai/sdk", () => ({ default: vi.fn(() => ({ messages: { create } })) }));

const { readCertificateWithClaude, ReadError } = await import("./claude");

describe("readCertificateWithClaude", () => {
  beforeEach(() => {
    create.mockReset();
    process.env.ANTHROPIC_API_KEY = "test-key";
    delete process.env.ANTHROPIC_MODEL;
  });

  it("sends the PDF and forces the record tool, then returns the checked reading", async () => {
    const reading = sampleCertificate("clean");
    create.mockResolvedValue({ content: [{ type: "tool_use", name: "record_certificate", input: reading }] });

    const out = await readCertificateWithClaude(Buffer.from("%PDF-1.7 test"), "application/pdf");

    expect(out.data).toEqual(reading);
    const req = create.mock.calls[0][0];
    expect(req.model).toBe("claude-sonnet-5-5");
    expect(req.tool_choice).toEqual({ type: "tool", name: "record_certificate" });
    expect(req.messages[0].content[0]).toMatchObject({ type: "document", source: { media_type: "application/pdf" } });
  });

  it("tells the reader about the franchisor's own coverage lines", async () => {
    create.mockResolvedValue({ content: [{ type: "tool_use", input: sampleCertificate("clean") }] });
    await readCertificateWithClaude(Buffer.from("%PDF-"), "application/pdf", [{ name: "Food Contamination", aliases: ["Spoilage"] }]);
    const text = create.mock.calls[0][0].messages[0].content[1].text;
    expect(text).toContain("Food Contamination (may be printed as Spoilage)");
  });

  it("sends images as image blocks", async () => {
    create.mockResolvedValue({ content: [{ type: "tool_use", input: sampleCertificate("clean") }] });
    await readCertificateWithClaude(Buffer.from([0xff, 0xd8, 0xff]), "image/jpeg");
    expect(create.mock.calls[0][0].messages[0].content[0]).toMatchObject({ type: "image", source: { media_type: "image/jpeg" } });
  });

  it("rejects an answer that doesn't match the schema", async () => {
    create.mockResolvedValue({ content: [{ type: "tool_use", input: { insuredName: "no confidence" } }] });
    await expect(readCertificateWithClaude(Buffer.from("%PDF-"), "application/pdf")).rejects.toBeInstanceOf(ReadError);
  });

  it("explains when no API key is set", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    await expect(readCertificateWithClaude(Buffer.from("%PDF-"), "application/pdf")).rejects.toThrow(/ANTHROPIC_API_KEY/);
  });
});
