import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { VerifiedBadge } from "@/components/verified-badge";
import { PreferCandidateButton } from "@/components/prefer-candidate-button";
import { ReportButton } from "@/components/report-button";
import { UserAvatar } from "@/components/user-avatar";
import { formatLagos } from "@/lib/time";
import { getT } from "@/lib/i18n/server";
import { applicantProfileView, isPaidRequest, loadApplicationForOwner } from "@/lib/applications";
import { RequestPaymentPanel } from "@/components/request-payment-panel";
import { computeListingCostBreakdown } from "@/lib/fees";
import { MINIMUM_LEASE_TERM_MONTHS } from "@/lib/listing-verification";

export const dynamic = "force-dynamic";

// What a landlord sees when they open an application: only what the applicant chose to
// make visible on their profile (each field has its own toggle), plus verification status,
// which always shows. Phone, email, address, date of birth, and bank details never do.
export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) redirect("/login");
  const loaded = await loadApplicationForOwner(id, session.user);
  if (!loaded) notFound();
  const { ticket, listing, applicant, decision, onBehalfOfReallow, lastMetAt, latestRequest } = loaded;
  const t = await getT();
  const view = applicantProfileView(applicant, t);
  const { displayName } = view;
  const shownFields = view.fields;

  return (
    <div className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 sm:px-6">
      <Link
        href={onBehalfOfReallow ? "/dashboard/admin/applications" : "/dashboard/landlord/candidates"}
        className="text-sm text-foreground/60 hover:text-clay"
      >
        ← {t("app.all")}
      </Link>
      {onBehalfOfReallow && (
        <p className="mt-3 rounded-xl border border-clay/30 bg-clay/5 px-3 py-2 text-xs">
          {t("app.onBehalf")}
        </p>
      )}

      <p className="mt-6 text-xs text-foreground/50">
        {t("app.applicationFor")}{" "}
        <Link href={`/listings/${listing._id}`} className="underline">
          {listing.title}
        </Link>{" "}
        · {formatLagos(ticket.createdAt)}
      </p>

      <div className="mt-3 flex items-center gap-4 rounded-2xl border border-line p-5">
        <UserAvatar
          name={displayName}
          pictureUrl={view.pictureUrl}
          size={64}
        />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold">{displayName}</h1>
            {applicant.verifiedBadge ? (
              <VerifiedBadge />
            ) : (
              <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-medium text-red-600">{t("app.notVerified")}</span>
            )}
          </div>
          {applicant.ratingCount ? (
            <p className="mt-0.5 text-xs text-foreground/60">
              ★ {t(applicant.ratingCount === 1 ? "app.ratingOne" : "app.rating", { avg: applicant.ratingAverage!.toFixed(1), count: applicant.ratingCount })}
            </p>
          ) : null}
        </div>
      </div>

      <section className="mt-4 rounded-2xl border border-line p-5">
        <h2 className="text-sm font-semibold">{t("app.shared")}</h2>
        {shownFields.length === 0 && !view.aboutMe ? (
          <p className="mt-2 text-sm text-foreground/50">{t("app.sharedNone")}</p>
        ) : (
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {shownFields.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-foreground/50">{label}</dt>
                <dd className="mt-0.5 capitalize">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {view.aboutMe && <p className="mt-4 text-sm text-foreground/80">{view.aboutMe}</p>}
      </section>

      <section className="mt-4 rounded-2xl border border-line p-5">
        <h2 className="text-sm font-semibold">{t("app.decision")}</h2>
        <p className="mt-1 mb-3 text-xs text-foreground/60">{t("app.decisionHint")}</p>
        <PreferCandidateButton ticketId={ticket._id!.toString()} decision={decision} />
        {decision === "approved" && onBehalfOfReallow && (
          <p className="mt-4 text-xs text-foreground/60">
            The applicant can now book a meeting. Their requests appear in{" "}
            <Link href="/dashboard/admin/applications" className="text-clay underline">
              Admin → Applications
            </Link>{" "}
            for you to accept, decline or reschedule.
          </p>
        )}
        {decision === "approved" && !onBehalfOfReallow && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href={`/dashboard?panel=meetings&ticket=${ticket._id}`}
              className="flex h-9 items-center rounded-full bg-clay px-4 text-sm font-medium text-white"
            >
              {t("meetings.bookMeeting")}
            </Link>
          </div>
        )}
      </section>

      {decision === "approved" && (
        <RequestPaymentPanel
          ticketId={ticket._id!.toString()}
          applicantName={displayName}
          isSale={listing.listingType === "sale"}
          minimumMonths={listing.minimumTermMonths ?? MINIMUM_LEASE_TERM_MONTHS}
          totalNGN={
            computeListingCostBreakdown({
              listingType: listing.listingType,
              priceNGN: listing.priceNGN,
              cautionFeeNGN: listing.depositNGN,
              estateChargeNGN: listing.estateChargeNGN,
            }).totalNGN
          }
          lastMetAt={lastMetAt ? formatLagos(lastMetAt) : null}
          available={listing.status === "published"}
          existing={
            latestRequest
              ? {
                  id: latestRequest._id!.toString(),
                  status: latestRequest.status,
                  paid: isPaidRequest(latestRequest),
                  requestedAt: formatLagos(latestRequest.paymentRequestedAt ?? latestRequest.createdAt),
                }
              : null
          }
        />
      )}

      <div className="mt-4">
        <ReportButton targetType="user" targetId={applicant._id!.toString()} label={t("report.applicant")} />
      </div>
    </div>
  );
}
