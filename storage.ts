import "server-only";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Encrypted file storage. Files are encrypted with AES-256-GCM before they
// touch disk, using FILE_ENCRYPTION_KEY. This local-disk version is for
// development and the pilot; for production it can be swapped for cloud
// storage behind the same two functions.

function key(): Buffer {
  const k = Buffer.from(process.env.FILE_ENCRYPTION_KEY ?? "", "base64");
  if (k.length !== 32) throw new Error("FILE_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
  return k;
}

function root(): string {
  return path.resolve(process.env.UPLOAD_DIR || "./uploads");
}

function fullPath(storageKey: string): string {
  if (!/^[a-zA-Z0-9-]+\/[a-f0-9-]+$/.test(storageKey)) throw new Error("Bad storage key");
  return path.join(root(), storageKey);
}

export async function putFile(folder: string, bytes: Uint8Array): Promise<string> {
  const storageKey = `${folder}/${randomUUID()}`;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
  const file = fullPath(storageKey);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, Buffer.concat([iv, cipher.getAuthTag(), body]), { mode: 0o600 });
  return storageKey;
}

export async function getFile(storageKey: string): Promise<Buffer> {
  const data = await readFile(fullPath(storageKey));
  const decipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
}
