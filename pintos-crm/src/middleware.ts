import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth/session";

// Everything requires a signed-in staff member except these.
// /e/<token> is the homeowner's estimate page: no login, protected by its secret link.
// /api/webhooks/* and /api/cron/* authenticate with their own secret key.
const PUBLIC = ["/login", "/setup", "/e", "/c", "/api/webhooks", "/api/cron", "/api/public"];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();

  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (session) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  // Skip Next internals and static files.
  // manifest.webmanifest must be public so phones can read the home-screen icon before sign-in.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|logo.png|manifest.webmanifest|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};
