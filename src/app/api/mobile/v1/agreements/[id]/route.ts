import { NextResponse } from "next/server";
import { getApiSession } from "@/lib/api-session";
import { loadAgreementForViewer } from "@/lib/agreement-view";
import { redactContactInfo } from "@/lib/contact-guard";
import { appBaseUrl } from "@/lib/email";
import { signDocumentLink } from "@/lib/mobile-tokens";

// One agreement as the website's /agreements/[id] shows it: status, what's to pay, who has
// signed, payment and ending, and your review. The full document opens from `documentUrl`
// (a 10-minute private link) in the in-app browser.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getApiSession();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const view = await loadAgreementForViewer(id, session.user);
  if (!view) return NextResponse.json({ error: "Agreement not found" }, { status: 404 });
  const { agreement, listing, tenant, party, hasSignedAsParty, isSale, closed, showTenantProfile, myReview, breakdown } = view;
  const terms = agreement.terms;
  const tp = showTenantProfile ? tenant?.tenantProfile : undefined;
  const link = await signDocumentLink(agreement._id!.toString(), session.user.id);

  return NextResponse.json(
    {
      agreement: {
        id: agreement._id!.toString(),
        listingId: agreement.listingId.toString(),
        listingTitle: listing?.title ?? null,
        isSale,
        status: agreement.status,
        closed,
        party,
        canSign: Boolean(party && !hasSignedAsParty && agreement.status !== "fully_signed" && !closed),
        leaseStart: isSale ? null : terms.leaseStart,
        termMonths: isSale || typeof terms.leaseEndOrTermMonths !== "number" ? null : terms.leaseEndOrTermMonths,
        leaseEnd: isSale || typeof terms.leaseEndOrTermMonths === "number" ? null : terms.leaseEndOrTermMonths,
        landlordName: view.documentLandlordName,
        tenantName: view.documentTenantName,
        signatures: agreement.signatures.map((s) => ({ party: s.party, fullName: s.fullName ?? null, signedAt: s.signedAt })),
        uploadedDocument: agreement.document ? { name: agreement.document.name, url: agreement.document.url } : null,
        documentUrl: `${appBaseUrl()}/api/mobile/v1/agreements/${agreement._id}/document?key=${encodeURIComponent(link)}`,
        cost: {
          priceNGN: breakdown.priceNGN,
          cautionFeeNGN: breakdown.cautionFeeNGN,
          estateChargeNGN: breakdown.estateChargeNGN,
          serviceChargeRate: breakdown.serviceChargeRate,
          serviceChargeNGN: breakdown.serviceChargeNGN,
          // 0 on agreements drafted before VAT was added.
          vatRate: breakdown.vatRate,
          vatNGN: breakdown.vatNGN,
          totalNGN: breakdown.totalNGN,
          toOwnerNGN: breakdown.toOwnerNGN,
        },
        payment: {
          status: agreement.payment.status,
          amountNGN: agreement.payment.amountNGN ?? null,
          paidAt: agreement.payment.paidAt ?? null,
          payoutAt: agreement.payment.payoutAt ?? null,
          settledDirect: agreement.payment.settledVia === "paystack_split",
        },
        terminatedByLandlordAt: agreement.terminatedByLandlord ? (agreement.terminatedByLandlordAt ?? null) : null,
        terminatedByTenantAt: agreement.terminatedByTenant ? (agreement.terminatedByTenantAt ?? null) : null,
        tenantProfile: tp
          ? {
              occupation: tp.occupation ?? null,
              employer: tp.employer ?? null,
              monthlyIncomeNGN: tp.monthlyIncomeNGN ?? null,
              householdSize: tp.householdSize ?? null,
              aboutMe: tp.aboutMe ? redactContactInfo(tp.aboutMe) : null,
            }
          : null,
        myReviewRating: myReview?.rating ?? null,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
