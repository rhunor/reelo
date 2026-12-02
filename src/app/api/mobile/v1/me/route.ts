import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getApiSession } from "@/lib/api-session";
import { getCollections } from "@/lib/db";
import { ensureReferralCode } from "@/lib/referrals";
import { ownAccountDto } from "@/lib/mobile-dto";

// The signed-in account — what the website's dashboard and settings pages read server-side.
export async function GET() {
  const session = await getApiSession();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { users } = await getCollections();
  const found = await users.findOne({ _id: new ObjectId(session.user.id) });
  if (!found) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Older accounts predate referral codes — the dashboards backfill one on first visit too.
  const user = await ensureReferralCode(found);

  return NextResponse.json({ user: ownAccountDto(user) }, { headers: { "Cache-Control": "no-store" } });
}
