import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getApiSession } from "@/lib/api-session";
import { getCollections } from "@/lib/db";
import { loadDashboardData } from "@/lib/dashboard-data";
import { ensureReferralCode } from "@/lib/referrals";
import { getT } from "@/lib/i18n/server";
import { isStaffRole } from "@/lib/roles";
import { listingCardDto, ownListingDto } from "@/lib/mobile-dto";
import { MEETING_FEE_NGN, vatOn } from "@/lib/fees";
import { withdrawableNGN } from "@/lib/withdrawable";

// Everything the website's /dashboard shows: meetings (with what's waiting on you),
// money history, wallet, saved properties and your own listings. Built by the same
// loadDashboardData the website uses, so the two never disagree.
export async function GET() {
  const session = await getApiSession();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (isStaffRole(session.user.role)) return NextResponse.json({ error: "web_only", code: "web_only" }, { status: 403 });

  const t = await getT();
  const { users, properties } = await getCollections();
  const userId = new ObjectId(session.user.id);
  const [found, listings] = await Promise.all([
    users.findOne({ _id: userId }),
    properties.find({ landlordId: userId }).sort({ createdAt: -1 }).toArray(),
  ]);
  if (!found) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const user = await ensureReferralCode(found);

  const [data, saved] = await Promise.all([
    loadDashboardData(session.user.id, listings, t),
    user.savedListingIds?.length
      ? properties.find({ _id: { $in: user.savedListingIds }, status: "published" }).toArray()
      : Promise.resolve([]),
  ]);

  return NextResponse.json(
    {
      ...data,
      saved: saved.map(listingCardDto),
      ownListings: listings.map(ownListingDto),
      walletBalanceNGN: user.walletBalanceNGN ?? 0,
      // The same sum the wallet panel shows and the withdrawal route enforces.
      withdrawableNGN: withdrawableNGN({
        walletBalanceNGN: user.walletBalanceNGN ?? 0,
        approvedEarningsNGN: data.earnings.filter((e) => e.status === "approved").reduce((s, e) => s + e.amountNGN, 0),
        withdrawnOrPendingNGN: data.withdrawals.filter((w) => w.status !== "rejected").reduce((s, w) => s + w.amountNGN, 0),
      }),
      referralCode: user.referralCode ?? null,
      hasBankDetails: Boolean(user.payoutAccount),
      meetingFeeNGN: MEETING_FEE_NGN,
      meetingVatNGN: vatOn(MEETING_FEE_NGN),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
