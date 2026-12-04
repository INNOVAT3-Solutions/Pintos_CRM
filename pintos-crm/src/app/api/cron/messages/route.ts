import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { processDueMessages } from "@/lib/messages/scheduled";
import { checkSmsConfirmations } from "@/lib/jobs/confirm";

/**
 * Sends automatic texts that are due. Called by Vercel Cron (vercel.json),
 * which sends "Authorization: Bearer <CRON_SECRET>" when CRON_SECRET is set.
 */
export const dynamic = "force-dynamic";

function authorized(req: NextRequest) {
  const secret = process.env.CRON_SECRET ?? "";
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  if (secret.length < 16 || given.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(secret));
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const sent = await processDueMessages(50);
  const confirmed = await checkSmsConfirmations().catch(() => 0);
  return NextResponse.json({ ok: true, ...sent, confirmedByText: confirmed });
}
