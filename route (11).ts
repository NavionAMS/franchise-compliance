import { eq } from "drizzle-orm";
import { documents, submissions } from "@/db/schema";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { canAccessFranchisee } from "@/lib/permissions";
import { getFile } from "@/lib/storage";

// Opens an uploaded document for someone allowed to see it: brokerage admins,
// the franchisor, and the franchisee that uploaded it.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return new Response("Not signed in", { status: 401 });

  const doc = await db.query.documents.findFirst({ where: eq(documents.id, id) });
  const sub = doc && (await db.query.submissions.findFirst({ where: eq(submissions.id, doc.submissionId) }));
  if (!doc || !sub || !canAccessFranchisee(user, { id: sub.franchiseeId, franchisorId: sub.franchisorId })) {
    return new Response("Not found", { status: 404 });
  }

  const body = await getFile(doc.storageKey);
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": doc.mimeType,
      "Content-Disposition": `inline; filename="${doc.fileName.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
    },
  });
}
