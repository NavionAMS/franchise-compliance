import "server-only";
import { z } from "zod";
import { getCurrentUser, type CurrentUser } from "./auth";
import { can, type Capability } from "./permissions";

export type ActionResult = { ok?: string; error?: string; link?: string };

// The signed-in user, or an error result if signed out / not permitted.
export async function actor(capability?: Capability): Promise<CurrentUser | ActionResult> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please sign in again." };
  if (capability && !can(user, capability)) return { error: "You don't have permission to do that." };
  return user;
}
export const isResult = (x: CurrentUser | ActionResult): x is ActionResult => !("role" in x);

export const DENIED: ActionResult = { error: "You don't have permission to do that." };

export function firstIssue(e: z.ZodError): string {
  return e.issues[0]?.message ?? "Please check the form.";
}

export const text = (label: string, max = 200) =>
  z.string({ required_error: `${label} is required.` }).trim().min(1, `${label} is required.`).max(max);
export const email = z.string().trim().toLowerCase().email("Enter a valid email address.");
