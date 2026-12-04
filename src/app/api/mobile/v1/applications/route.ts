import { NextResponse } from "next/server";
import { getApiSession } from "@/lib/api-session";
import { decisionOf, loadCandidates, requestBadge } from "@/lib/applications";
import { redactContactInfo } from "@/lib/contact-guard";

// People who applied for your properties (the website's /dashboard/landlord/candidates).
export async function GET() {
  const session = await getApiSession();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { inquiries, tenantById, listingById, bookingByTicketId, metAt, requestByTicket } = await loadCandidates(session.user.id);

  return NextResponse.json(
    {
      applications: inquiries.map((ticket) => {
        const id = ticket._id!.toString();
        const tenant = tenantById.get(ticket.userId.toString());
        const listing = listingById.get(ticket.listingId!.toString());
        const profile = tenant?.tenantProfile?.visibleToLandlords ? tenant.tenantProfile : null;
        const request = requestByTicket.get(id);
        return {
          id,
          listingId: ticket.listingId!.toString(),
          listingTitle: listing?.title ?? null,
          listingPublished: listing?.status === "published",
          // The list shows the applicant's name only when they share their renter profile.
          name: profile ? (tenant?.name ?? null) : null,
          applicantId: tenant?._id?.toString() ?? null,
          verified: Boolean(tenant?.verifiedBadge),
          decision: decisionOf(ticket) ?? "pending",
          metAt: metAt.get(id) ?? null,
          request: request ? requestBadge(request) : null,
          hasRequest: Boolean(request),
          profile: profile
            ? {
                occupation: profile.occupation ?? null,
                monthlyIncomeNGN: profile.monthlyIncomeNGN ?? null,
                householdSize: profile.householdSize ?? null,
                aboutMe: profile.aboutMe ? redactContactInfo(profile.aboutMe) : null,
              }
            : null,
          // Inspections booked the older way are answered on the website.
          legacyInspection: bookingByTicketId.has(id),
          createdAt: ticket.createdAt,
        };
      }),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
