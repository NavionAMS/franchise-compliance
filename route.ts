import { jobAuthorized } from "@/lib/job-auth";
import { runDaily } from "@/lib/jobs";

// Run once a day (e.g. 6:00 AM): re-checks, expiration reminders, lapse
// notices, monthly lists. Safe to run more than once a day: nothing is sent twice.
export async function POST(req: Request) {
  if (!jobAuthorized(req)) return new Response("Unauthorized", { status: 401 });
  // For testing only: run "as of" another date.
  const asOf = new URL(req.url).searchParams.get("today");
  const today = asOf && process.env.ALLOW_JOB_DATE_OVERRIDE === "true" && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : undefined;
  return Response.json(await runDaily(today));
}
