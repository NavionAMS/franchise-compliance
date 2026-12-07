import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session-token";

// Anyone without a valid session is sent to the login page.
// Pages still re-check the user and their permissions on the server.
export async function middleware(req: NextRequest) {
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Protect everything except the login page, Next.js assets and the favicon.
  matcher: ["/((?!login|_next/static|_next/image|favicon.ico).*)"],
};
