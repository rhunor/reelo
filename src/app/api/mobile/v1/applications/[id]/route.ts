import { NextResponse } from "next/server";
import { getApiSession } from "@/lib/api-session";
import { applicantProfileView, isPaidRequest, loadApplicationForOwner } from "@/lib/applications";
import { computeListingCostBreakdown } from "@/lib/fees";
import { MINIMUM_LEASE_TERM_MONTHS } from "@/lib/listing-verification";
import { getT } from "@/lib/i18n/server";

// One applicant, as the property's owner sees them (the website's /dashboard/applications/[id]):
// only what they chose to share, their verification, the decision, and the payment request.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getApiSession();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const loaded = await loadApplicationForOwner(id, session.user);
  if (!loaded) return NextResponse.json({ error: "Application not found" }, { status: 404 });
  const { ticket, listing, applicant, decision, lastMetAt, latestRequest } = loaded;
  const view = applicantProfileView(applicant, await getT());

  return NextResponse.json(
    {
      application: {
        id: ticket._id!.toString(),
        createdAt: ticket.createdAt,
        decision: decision ?? "pending",
        applicant: {
          id: applicant._id!.toString(),
          name: view.displayName,
          pictureUrl: view.pictureUrl ?? null,
          verified: view.verified,
          ratingAverage: view.ratingAverage ?? null,
          ratingCount: view.ratingCount,
          fields: view.fields.map(([label, value]) => ({ label, value })),
          aboutMe: view.aboutMe ?? null,
        },
        listing: {
          id: listing._id!.toString(),
          title: listing.title,
          isSale: listing.listingType === "sale",
          available: listing.status === "published",
          minimumTermMonths: listing.minimumTermMonths ?? MINIMUM_LEASE_TERM_MONTHS,
          totalNGN: computeListingCostBreakdown({
            listingType: listing.listingType,
            priceNGN: listing.priceNGN,
            cautionFeeNGN: listing.depositNGN,
            estateChargeNGN: listing.estateChargeNGN,
          }).totalNGN,
        },
        lastMetAt: lastMetAt ?? null,
        request: latestRequest
          ? {
              id: latestRequest._id!.toString(),
              status: latestRequest.status,
              paid: isPaidRequest(latestRequest),
              requestedAt: latestRequest.paymentRequestedAt ?? latestRequest.createdAt,
            }
          : null,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
