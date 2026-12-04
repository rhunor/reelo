import { NextResponse } from "next/server";
import { getT } from "@/lib/i18n/server";
import { hasHappened, loadStaffDashboard, needsScheduling, visitDone } from "@/lib/staff-dashboard";
import { requireStaffApi } from "@/lib/mobile-staff";
import { withdrawableNGN } from "@/lib/withdrawable";

// The field team's dashboard (the website's /dashboard/staff): verification visits in their
// city (`?all=1` for every city), paid tenant inspections to attend, recent inspections to
// report on, and their own wallet.
export async function GET(request: Request) {
  const auth = await requireStaffApi();
  if ("response" in auth) return auth.response;
  const all = new URL(request.url).searchParams.get("all") ?? undefined;
  const data = await loadStaffDashboard(auth.session.user.id, all, await getT());
  if (!data) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { me, money, base, pendingListings, toScheduleCount, awaitingReportCount, confirmedBookings, completed, completedTitle, reportById, userById, listingById } =
    data;
  const person = (id?: { toString(): string }) => {
    const u = id ? userById.get(id.toString()) : undefined;
    return { name: u?.name ?? null, phone: u?.phone ?? null, verified: Boolean(u?.verifiedBadge) };
  };

  return NextResponse.json(
    {
      base: base ?? null,
      showingAll: all === "1",
      counts: { toVerify: pendingListings.length, toSchedule: toScheduleCount, inspections: confirmedBookings.length, awaitingReport: awaitingReportCount },
      verifications: pendingListings.map((l) => {
        const v = l.verification;
        return {
          id: l._id!.toString(),
          title: l.title,
          address: l.fullAddress ?? `${l.location.city}, ${l.location.state}`,
          lat: l.location.coordinates?.[1] ?? null,
          lng: l.location.coordinates?.[0] ?? null,
          landlord: person(l.landlordId),
          needsScheduling: needsScheduling(l),
          scheduledFor: v.scheduledFor ?? null,
          landlordResponse: v.landlordResponse ?? null,
          tasks: v.tasks ?? { videoOfProperty: false, videoOfRoad: false, photos: false },
          checkedInAt: v.checkedInAt ?? null,
          visitDone: visitDone(l),
          report: v.agentReport
            ? {
                condition: v.agentReport.condition,
                rating: v.agentReport.rating ?? null,
                comments: v.agentReport.comments,
                narration: v.agentReport.narration,
                photoUrls: v.agentReport.photoUrls,
                videoUrls: v.agentReport.videoUrls ?? [],
                roadPhotoUrls: v.agentReport.roadPhotoUrls ?? [],
                roadVideoUrls: v.agentReport.roadVideoUrls ?? [],
                submittedAt: v.agentReport.submittedAt,
              }
            : null,
        };
      }),
      inspections: confirmedBookings.map((b) => {
        const listing = listingById.get(b.listingId.toString());
        return {
          id: b._id!.toString(),
          source: b.source,
          targetType: b.source === "meeting" ? "meeting" : "inspection_booking",
          scheduledFor: b.scheduledFor ?? null,
          happened: hasHappened(b.scheduledFor),
          tenant: person(b.tenantId),
          landlord: person(b.landlordId),
          listingTitle: listing?.title ?? null,
          address: listing ? (listing.fullAddress ?? `${listing.location.city}, ${listing.location.state}`) : null,
          report: reportById.get(b._id!.toString()) ?? null,
        };
      }),
      completed: completed.map((c) => ({
        id: c.id,
        targetType: c.source,
        at: c.at,
        listingTitle: completedTitle.get(c.listingId.toString()) ?? null,
        report: reportById.get(c.id) ?? null,
      })),
      wallet: {
        balanceNGN: me.walletBalanceNGN ?? 0,
        referralCode: me.referralCode ?? null,
        hasBankDetails: Boolean(me.payoutAccount),
        ledger: money.ledger,
        earnings: money.earnings,
        withdrawals: money.withdrawals,
        withdrawableNGN: withdrawableNGN({
          walletBalanceNGN: me.walletBalanceNGN ?? 0,
          approvedEarningsNGN: money.earnings.filter((e) => e.status === "approved").reduce((s, e) => s + e.amountNGN, 0),
          withdrawnOrPendingNGN: money.withdrawals.filter((w) => w.status !== "rejected").reduce((s, w) => s + w.amountNGN, 0),
        }),
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
