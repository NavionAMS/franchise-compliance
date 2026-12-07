// Checks uploaded files. The type is decided from the file's first bytes,
// not its name or the browser's claim, so a renamed file can't slip through.

export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_ENDORSEMENTS = 10;

export type AllowedType = "application/pdf" | "image/png" | "image/jpeg";

export function sniffType(bytes: Uint8Array): AllowedType | null {
  const starts = (sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf"; // %PDF-
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (starts([0xff, 0xd8, 0xff])) return "image/jpeg";
  return null;
}

export function checkFile(name: string, bytes: Uint8Array): { ok: true; type: AllowedType } | { ok: false; error: string } {
  if (bytes.length === 0) return { ok: false, error: `${name} is empty.` };
  if (bytes.length > MAX_FILE_BYTES) return { ok: false, error: `${name} is larger than 10 MB.` };
  const type = sniffType(bytes);
  if (!type) return { ok: false, error: `${name} isn't a PDF, PNG or JPEG file.` };
  return { ok: true, type };
}

// Keeps a file name safe to show and to send in a download header.
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  return base.replace(/[^\w.\- ()]/g, "_").slice(0, 120) || "file";
}
