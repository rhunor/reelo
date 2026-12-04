import { ObjectId } from "mongodb";
import { getCollections } from "@/lib/db";
import { canActAsLandlord } from "@/lib/reallow-landlord";
import { redactContactInfo } from "@/lib/contact-guard";
import type { MessageKey, Translator } from "@/lib/i18n/dictionaries";
import type { Agreement, User } from "@/types/models";

// The owner's side of applications — used by the website's /dashboard/landlord/candidates and
// /dashboard/applications/[id], and by the mobile app, so both show the same people the same way.

export const decisionOf = (ticket: { landlordDecision?: "approved" | "declined"; landlordPreferred?: boolean }) =>
  ticket.landlordDecision ?? (ticket.landlordPreferred ? ("approved" as const) : undefined);

export const isPaidRequest = (agreement: Pick<Agreement, "payment">) =>
  agreement.payment.status === "paid_to_reallow" || agreement.payment.status === "paid_out_to_landlord";

// Where an applicant's payment request stands, for the badge on the list: paid, waiting, or
// nothing to show (withdrawn / replaced).
export function requestBadge(agreement: Pick<Agreement, "payment" | "status">): "paid" | "waiting" | null {
  if (isPaidRequest(agreement)) return "paid";
  if (agreement.status === "superseded" || agreement.status === "cancelled") return null;
  return "waiting";
}

// Every live application to this owner's properties, newest first, with what the list shows
// next to each: the applicant, the property, an older-style inspection booking, when they
// last met, and the latest payment request.
export async function loadCandidates(ownerId: string) {
  const { properties, tickets, users, inspectionBookings, meetings, agreements } = await getCollections();
  const owner = new ObjectId(ownerId);
  const listings = await properties.find({ landlordId: owner }).toArray();
  const listingIds = listings.map((listing) => listing._id!);
  const inquiries =
    listingIds.length === 0
      ? []
      : await tickets
          .find({ listingId: { $in: listingIds }, userId: { $ne: owner }, withdrawnAt: { $exists: false } })
          .sort({ createdAt: -1 })
          .toArray();

  const tenantIds = [...new Set(inquiries.map((ticket) => ticket.userId.toString()))].map((id) => new ObjectId(id));
  const tenants = tenantIds.length === 0 ? [] : await users.find({ _id: { $in: tenantIds } }).toArray();
  const tenantById = new Map(tenants.map((tenant) => [tenant._id!.toString(), tenant]));
  const listingById = new Map(listings.map((listing) => [listing._id!.toString(), listing]));

  const approvedTicketIds = inquiries.filter((ticket) => decisionOf(ticket) === "approved").map((ticket) => ticket._id!);
  const bookings =
    approvedTicketIds.length === 0 ? [] : await inspectionBookings.find({ ticketId: { $in: approvedTicketIds } }).toArray();
  const bookingByTicketId = new Map(bookings.map((booking) => [booking.ticketId!.toString(), booking]));

  // Who you've already met, and where each payment request stands — so you can scroll
  // the list and pick who to ask for payment.
  const [heldMeetings, requests] = approvedTicketIds.length
    ? await Promise.all([
        meetings
          .find({ ticketId: { $in: approvedTicketIds }, status: { $in: ["confirmed", "completed"] }, scheduledFor: { $lte: new Date() } })
          .sort({ scheduledFor: -1 })
          .toArray(),
        agreements.find({ listingId: { $in: listingIds }, ticketId: { $in: approvedTicketIds } }).sort({ createdAt: -1 }).toArray(),
      ])
    : [[], []];
  const metAt = new Map<string, Date>();
  for (const m of heldMeetings) if (!metAt.has(m.ticketId.toString())) metAt.set(m.ticketId.toString(), m.scheduledFor!);
  const requestByTicket = new Map<string, (typeof requests)[number]>();
  for (const r of requests) if (r.ticketId && !requestByTicket.has(r.ticketId.toString())) requestByTicket.set(r.ticketId.toString(), r);

  return { inquiries, tenantById, listingById, bookingByTicketId, metAt, requestByTicket };
}

const EMPLOYMENT: Record<string, MessageKey> = {
  student: "profile.student",
  self_employed: "profile.selfEmployed",
  employed: "profile.employed",
};

// What an owner may see of an applicant: only what the applicant chose to make visible
// (each field has its own toggle), plus verification status, which always shows. Phone,
// email, address, date of birth and bank details never do. Their first name only shows once
// they've chosen to share something about themselves.
export function applicantProfileView(applicant: User, t: Translator) {
  const p = applicant.profile ?? {};
  // Stored choices (gender, marital status) have translated labels; free text stays as typed.
  const choice = (value?: string) => (value ? t(`profile.${value}` as MessageKey) : undefined);
  const tp = applicant.tenantProfile?.visibleToLandlords ? applicant.tenantProfile : undefined;
  const sharesAnything = Boolean(
    (p.profilePictureVisible && p.profilePictureUrl) ||
      (p.occupationVisible && p.occupation) ||
      (p.employmentStatusVisible && p.employmentStatus) ||
      (p.genderVisible && p.gender) ||
      (p.stateOfOriginVisible && p.stateOfOrigin) ||
      (p.maritalStatusVisible && p.maritalStatus) ||
      (p.religionVisible && p.religion) ||
      tp,
  );
  const displayName = sharesAnything ? (applicant.firstName ?? applicant.name.split(" ")[0]!) : t("app.applicant");
  const fields: Array<[string, string | undefined]> = [
    [t("profile.employmentStatus"), p.employmentStatusVisible && EMPLOYMENT[p.employmentStatus ?? ""] ? t(EMPLOYMENT[p.employmentStatus ?? ""]!) : undefined],
    [t("profile.occupation"), p.occupationVisible ? p.occupation : undefined],
    [t("profile.gender"), p.genderVisible ? choice(p.gender) : undefined],
    [t("profile.stateOfOrigin"), p.stateOfOriginVisible ? p.stateOfOrigin : undefined],
    [t("profile.maritalStatus"), p.maritalStatusVisible ? choice(p.maritalStatus) : undefined],
    [t("profile.religion"), p.religionVisible ? p.religion : undefined],
    [t("app.employer"), tp?.employer],
    [t("app.monthlyIncome"), tp?.monthlyIncomeNGN !== undefined ? `₦${tp.monthlyIncomeNGN.toLocaleString()}` : undefined],
    [t("app.householdSize"), tp?.householdSize !== undefined ? String(tp.householdSize) : undefined],
    [t("app.pets"), tp?.hasPets === undefined ? undefined : t(tp.hasPets ? "common.yes" : "common.no")],
  ];
  return {
    displayName,
    pictureUrl: p.profilePictureVisible ? p.profilePictureUrl : undefined,
    verified: Boolean(applicant.verifiedBadge),
    ratingAverage: applicant.ratingAverage,
    ratingCount: applicant.ratingCount ?? 0,
    fields: fields.filter((field): field is [string, string] => Boolean(field[1])).map(([label, value]) => [label, redactContactInfo(value)] as [string, string]),
    aboutMe: tp?.aboutMe ? redactContactInfo(tp.aboutMe) : undefined,
  };
}

// One application as its listing's owner (or an admin, for a Reallow-owned listing) sees it.
// Null when the viewer may not see it.
export async function loadApplicationForOwner(id: string, viewer: { id: string; role?: string }) {
  if (!ObjectId.isValid(id)) return null;
  const { tickets, properties, users, meetings, agreements } = await getCollections();
  const ticket = await tickets.findOne({ _id: new ObjectId(id) });
  if (!ticket?.listingId) return null;
  const listing = await properties.findOne({ _id: ticket.listingId });
  if (!listing || !(await canActAsLandlord(listing.landlordId, viewer))) return null;

  const [applicant, pastMeetings, latestRequest] = await Promise.all([
    users.findOne({ _id: ticket.userId }),
    // Meetings with this applicant that have happened — so the owner sees who they've met.
    meetings
      .find({ ticketId: ticket._id, status: { $in: ["confirmed", "completed"] }, scheduledFor: { $lte: new Date() } })
      .sort({ scheduledFor: -1 })
      .limit(1)
      .toArray(),
    agreements.find({ listingId: listing._id, tenantId: ticket.userId }).sort({ createdAt: -1 }).limit(1).next(),
  ]);
  if (!applicant) return null;
  return {
    ticket,
    listing,
    applicant,
    decision: decisionOf(ticket),
    // An admin reviewing on behalf of Reallow (the listing's owner), not the landlord themselves.
    onBehalfOfReallow: listing.landlordId.toString() !== viewer.id,
    lastMetAt: pastMeetings[0]?.scheduledFor,
    latestRequest,
  };
}
