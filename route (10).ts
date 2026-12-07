import { jobAuthorized } from "@/lib/job-auth";
import { flushEmails } from "@/lib/email/outbox";
import { processStuckSubmissions } from "@/lib/reading/process";

// Run every 5 minutes: sends delayed emails (e.g. the franchisee's updated
// deficiency list) and retries failed ones; finishes interrupted readings.
export async function POST(req: Request) {
  if (!jobAuthorized(req)) return new Response("Unauthorized", { status: 401 });
  const stuck = await processStuckSubmissions();
  return Response.json({ ...(await flushEmails(500)), resumedReadings: stuck });
}
