import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { loadAgreementForViewer } from "@/lib/agreement-view";
import { SignAgreementForm } from "@/components/sign-agreement-form";
import { ReviewForm } from "@/components/review-form";
import { AgreementPayButton } from "@/components/agreement-pay-button";
import { TerminateAgreementButton } from "@/components/terminate-agreement-button";
import { PaymentBreakdown } from "@/components/payment-breakdown";
import { TenancyAgreementDocument } from "@/components/tenancy-agreement-document";
import { SaleAgreementDocument } from "@/components/sale-agreement-document";
import { PrintButton } from "@/components/print-button";
import { redactContactInfo } from "@/lib/contact-guard";
import { markAgreementPaidOut } from "@/app/dashboard/admin/actions";
import { formatRate } from "@/lib/fees";
import { getLocale, getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n/dictionaries";

export const dynamic = "force-dynamic";

export default async function AgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getT();
  const locale = await getLocale();
  const date = (value: Date | string) => new Date(value).toLocaleDateString(locale === "en" ? "en-NG" : locale);
  const session = await auth();
  if (!session?.user) redirect("/login");
  const viewer = await loadAgreementForViewer(id, session.user);
  if (!viewer) notFound();
  const {
    agreement,
    listing,
    tenant,
    isTenantParty,
    party,
    hasSignedAsParty,
    isSale,
    closed,
    showTenantProfile,
    myReview,
    documentLandlordName,
    documentTenantName,
    documentAddress,
    documentHouseRules,
  } = viewer;

  const termMonths = isSale
    ? null
    : typeof agreement.terms.leaseEndOrTermMonths === "number"
      ? t(agreement.terms.leaseEndOrTermMonths === 1 ? "form.monthOne" : "form.months", {
          count: agreement.terms.leaseEndOrTermMonths,
        })
      : date(agreement.terms.leaseEndOrTermMonths);

  const paymentBreakdown = viewer.breakdown;
  const breakdownLines = [
    { label: t(isSale ? "listing.salePrice" : "txType.rent"), amountNGN: paymentBreakdown.priceNGN },
    ...(paymentBreakdown.cautionFeeNGN > 0 ? [{ label: t("listing.cautionFee"), amountNGN: paymentBreakdown.cautionFeeNGN }] : []),
    ...(paymentBreakdown.estateChargeNGN > 0 ? [{ label: t("listing.estateCharge"), amountNGN: paymentBreakdown.estateChargeNGN }] : []),
    {
      label: t("listing.serviceCharge", { rate: formatRate(paymentBreakdown.serviceChargeRate) }),
      amountNGN: paymentBreakdown.serviceChargeNGN,
    },
    ...(paymentBreakdown.vatNGN > 0
      ? [{ label: t("listing.vat", { rate: formatRate(paymentBreakdown.vatRate) }), amountNGN: paymentBreakdown.vatNGN }]
      : []),
  ];

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-16 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-start justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-semibold">{t(isSale ? "agreement.headingSale" : "agreement.heading")}</h1>
          {listing && <p className="mt-1 text-foreground/70">{listing.title}</p>}
          <p className="mt-1 text-sm font-medium">
            {t(`agreement.page.${agreement.status}` as MessageKey)}
            {termMonths ? ` · ${termMonths}` : ""}
          </p>
        </div>
        <PrintButton label={t("agreement.print")} />
      </div>

      {closed && (
        <div className="mt-6 rounded-xl border border-line bg-foreground/5 p-4 text-sm print:hidden">
          <p className="font-medium">
            {t(agreement.status === "superseded" ? "agreement.supersededTitle" : "agreement.cancelledTitle")}
          </p>
          <p className="mt-1 text-foreground/70">
            {agreement.payment.status === "refunded_to_wallet"
              ? t("agreement.refundedBody", { amount: `₦${agreement.payment.amountNGN?.toLocaleString() ?? 0}` })
              : agreement.payment.status === "refunded"
                ? t("agreement.refundedCardBody", { amount: `₦${agreement.payment.amountNGN?.toLocaleString() ?? 0}` })
                : t("agreement.closedBody")}{" "}
            <Link href="/listings" className="text-clay underline">
              {t("agreement.browseOthers")}
            </Link>
          </p>
        </div>
      )}

      {/* What the tenant/buyer will pay — shown up front, next to the agreement, so they
          see the full picture before signing. Paying unlocks once they've signed. */}
      {isTenantParty && agreement.payment.status === "unpaid" && !closed && agreement.status !== "fully_signed" && (
        <div className="mt-6 rounded-xl border border-clay/30 bg-clay/[0.04] p-4 print:hidden">
          <p className="text-sm font-semibold">{t("agreement.youWillPay")}</p>
          <p className="mt-1 mb-3 text-xs text-foreground/60">{t("agreement.signToUnlock")}</p>
          <PaymentBreakdown lines={breakdownLines} totalNGN={paymentBreakdown.totalNGN} totalLabel={t("agreement.total")} />
        </div>
      )}

      <div className="mt-6 print:mt-0">
        {agreement.document ? (
          <div className="rounded-lg border border-line p-4 sm:p-6">
            <p className="text-sm font-semibold">{t("agreement.uploadedTitle")}</p>
            <p className="mt-1 text-xs text-foreground/60">{t("agreement.uploadedHint")}</p>
            {/\.pdf($|\?)/i.test(agreement.document.url) && (
              <iframe
                src={agreement.document.url}
                title={agreement.document.name}
                className="mt-3 h-[70vh] w-full rounded-md border border-line bg-white print:hidden"
              />
            )}
            <a
              href={agreement.document.url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex h-9 items-center rounded-full border border-line px-4 text-sm font-medium hover:border-clay hover:text-clay"
            >
              {t("agreement.openDocument", { name: agreement.document.name })}
            </a>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {(["landlord", "tenant"] as const).map((side) => {
                const signature = agreement.signatures.find((s) => s.party === side);
                return (
                  <div key={side} className="rounded-md border border-line p-4 text-sm">
                    <p className="text-xs tracking-widest text-foreground/50 uppercase">
                      {t(side === "landlord" ? (isSale ? "agreement.seller" : "agreement.landlordLabel") : isSale ? "agreement.buyer" : "agreement.tenantLabel")}
                    </p>
                    <p className="mt-1 font-medium">{side === "landlord" ? documentLandlordName : documentTenantName}</p>
                    {signature ? (
                      <p className="mt-2 font-display text-lg italic">{signature.fullName}</p>
                    ) : (
                      <p className="mt-2 text-xs text-foreground/50">{t("agreement.notSigned")}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : isSale ? (
          <SaleAgreementDocument
            agreement={agreement}
            sellerName={documentLandlordName}
            buyerName={documentTenantName}
            propertyAddress={documentAddress}
            propertyDescription={agreement.terms.propertyDescription}
            completionStatus={listing?.completionStatus}
          />
        ) : (
          <TenancyAgreementDocument
            agreement={agreement}
            landlordName={documentLandlordName}
            tenantName={documentTenantName}
            propertyAddress={documentAddress}
            propertyDescription={agreement.terms.propertyDescription}
            houseRules={documentHouseRules}
          />
        )}
      </div>

      <div className="print:hidden">
      {showTenantProfile && tenant?.tenantProfile && (
        <div className="mt-6 rounded-lg border border-line p-6">
          <p className="text-sm font-medium">{t("agreement.aboutTenant")}</p>
          <p className="mt-1 text-xs text-foreground/50">
            {t("agreement.aboutTenantNote")}
          </p>
          <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 text-sm">
            {tenant.tenantProfile.occupation && (
              <div>
                <dt className="text-foreground/50">{t("profile.occupation")}</dt>
                <dd className="mt-0.5">{tenant.tenantProfile.occupation}</dd>
              </div>
            )}
            {tenant.tenantProfile.employer && (
              <div>
                <dt className="text-foreground/50">{t("agreement.employer")}</dt>
                <dd className="mt-0.5">{tenant.tenantProfile.employer}</dd>
              </div>
            )}
            {tenant.tenantProfile.monthlyIncomeNGN !== undefined && (
              <div>
                <dt className="text-foreground/50">{t("agreement.monthlyIncome")}</dt>
                <dd className="mt-0.5">₦{tenant.tenantProfile.monthlyIncomeNGN.toLocaleString()}</dd>
              </div>
            )}
            {tenant.tenantProfile.householdSize !== undefined && (
              <div>
                <dt className="text-foreground/50">{t("agreement.householdSize")}</dt>
                <dd className="mt-0.5">{tenant.tenantProfile.householdSize}</dd>
              </div>
            )}
          </dl>
          {tenant.tenantProfile.aboutMe && (
            <p className="mt-3 text-sm text-foreground/70 break-words">{redactContactInfo(tenant.tenantProfile.aboutMe)}</p>
          )}
        </div>
      )}

      {party && !hasSignedAsParty && agreement.status !== "fully_signed" && !closed && (
        <SignAgreementForm agreementId={agreement._id!.toString()} />
      )}

      {agreement.status === "fully_signed" && (
        <>
          <p className="mt-6 text-sm text-foreground/70">
            {t("agreement.bothSigned")}
          </p>

          <div className="mt-6 rounded-lg border border-line p-4">
            <p className="text-sm font-medium">{t(isSale ? "agreement.payment" : "agreement.rentDeposit")}</p>
            <p className="mt-1 text-xs text-foreground/50">
              {t("pay.safeNotice")}
            </p>

            {agreement.payment.status === "unpaid" && isTenantParty && (
              <div className="mt-3 flex flex-col gap-3">
                <PaymentBreakdown
                  lines={breakdownLines}
                  totalNGN={paymentBreakdown.totalNGN}
                  totalLabel={t("agreement.total")}
                />
                <AgreementPayButton
                  agreementId={agreement._id!.toString()}
                  amountNGN={paymentBreakdown.totalNGN}
                  label={t("agreement.payVia", { amount: `₦${paymentBreakdown.totalNGN.toLocaleString()}` })}
                />
              </div>
            )}
            {agreement.payment.status === "unpaid" && !isTenantParty && (
              <p className="mt-3 text-sm text-foreground/70">{t("agreement.awaitingPayment")}</p>
            )}

            {agreement.payment.status === "paid_to_reallow" && (
              <>
                <p className="mt-3 text-sm text-verified">
                  {agreement.payment.paidAt
                    ? t("agreement.receivedOn", {
                        amount: `₦${agreement.payment.amountNGN?.toLocaleString() ?? 0}`,
                        date: date(agreement.payment.paidAt),
                      })
                    : t("agreement.received", { amount: `₦${agreement.payment.amountNGN?.toLocaleString() ?? 0}` })}
                </p>
                <p className="mt-1 text-sm text-foreground/70">
                  {t("agreement.landlordPortion", { amount: `₦${paymentBreakdown.toOwnerNGN.toLocaleString()}` })}
                </p>
                {session.user.role === "admin" && (
                  <form action={markAgreementPaidOut} className="mt-3">
                    <input type="hidden" name="agreementId" value={agreement._id!.toString()} />
                    <button
                      type="submit"
                      className="h-9 rounded-full bg-clay px-4 text-sm font-medium text-white"
                    >
                      Mark payout to landlord complete
                    </button>
                  </form>
                )}
              </>
            )}

            {agreement.payment.status === "paid_out_to_landlord" && (
              <p className="mt-3 text-sm text-verified">
                {agreement.payment.settledVia === "paystack_split"
                  ? t("agreement.settledDirect", {
                      amount: `₦${paymentBreakdown.toOwnerNGN.toLocaleString()}`,
                      date: date(agreement.payment.paidAt ?? agreement.payment.payoutAt ?? agreement.updatedAt),
                    })
                  : agreement.payment.payoutAt
                    ? t("agreement.paidOutOn", { date: date(agreement.payment.payoutAt) })
                    : t("agreement.paidOutDone")}
              </p>
            )}
          </div>

          {agreement.payment.status !== "unpaid" && (
            <div className="mt-6 rounded-lg border border-line p-4">
              <p className="text-sm font-medium">{t("agreement.ending")}</p>
              <p className="mt-1 text-xs text-foreground/50">
                {t("agreement.endingNote")}
              </p>
              <div className="mt-3 flex flex-col gap-1 text-sm">
                <p>
                  {t("agreement.landlordLabel")}:{" "}
                  {agreement.terminatedByLandlord
                    ? t("agreement.endedOn", { date: date(agreement.terminatedByLandlordAt!) })
                    : t("agreement.ongoing")}
                </p>
                <p>
                  {t("agreement.tenantLabel")}:{" "}
                  {agreement.terminatedByTenant
                    ? t("agreement.endedOn", { date: date(agreement.terminatedByTenantAt!) })
                    : t("agreement.ongoing")}
                </p>
              </div>

              {party === "landlord" && !agreement.terminatedByLandlord && (
                <div className="mt-3">
                  <TerminateAgreementButton agreementId={agreement._id!.toString()} />
                </div>
              )}
              {party === "tenant" && !agreement.terminatedByTenant && (
                <div className="mt-3">
                  <TerminateAgreementButton agreementId={agreement._id!.toString()} />
                </div>
              )}
            </div>
          )}

          {party && agreement.payment.status === "unpaid" && (
            <p className="mt-4 text-sm text-foreground/50">
              {t("agreement.reviewsOpen")}
            </p>
          )}
          {party && agreement.payment.status !== "unpaid" && !myReview && (
            <ReviewForm
              agreementId={agreement._id!.toString()}
              reviewee={party === "landlord" ? "tenant" : "landlord"}
            />
          )}
          {party && agreement.payment.status !== "unpaid" && myReview && (
            <p className="mt-4 text-sm text-foreground/70">
              {t(party === "landlord" ? "agreement.youRatedTenant" : "agreement.youRatedLandlord", {
                rating: myReview.rating,
              })}
            </p>
          )}
        </>
      )}
      </div>
    </div>
  );
}
