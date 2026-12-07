import { timingSafeEqual } from "node:crypto";

// Scheduled jobs are called by an outside scheduler with
// "Authorization: Bearer <JOB_SECRET>".
export function jobAuthorized(req: Request): boolean {
  const secret = process.env.JOB_SECRET;
  if (!secret || secret.length < 16) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}
