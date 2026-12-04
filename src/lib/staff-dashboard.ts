import { ObjectId } from "mongodb";
import { getCollections } from "@/lib/db";
import { loadDashboardData } from "@/lib/dashboard-data";
import { ensureReferralCode } from "@/lib/referrals";
import type { Translator } from "@/lib/i18n/dictionaries";
import type { Property } from "@/types/models";

// Everything the field team's dashboard shows — used by the website's /dashboard/staff and
// the mobile app's staff screens.

// Visits that need a call first float to the top: never scheduled, or the landlord said
// the scheduled time doesn't work.
export function needsScheduling(listing: Property) {
  return !listing.verification.scheduledFor || listing.verification.landlordResponse === "declined";
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 3600 * 1000);
}

export function hasHappened(date?: Date): boolean {
  return Boolean(date && new Date(date).getTime() <= Date.now());
}

export const visitDone = (l: Property) => Boolean(l.verification.checkedInAt) || hasHappened(l.verification.scheduledFor);

// Returns null when the account no longer exists.
export async function loadStaffDashboard(agentId: string, all: string | undefined, t: Translator) {
  const { properties, users, inspectionBookings, meetings, meetingFeedback } = await getCollections();
  const thirtyDaysAgo = daysAgo(30);
  // Everything that doesn't depend on this user's city runs at once — one database round
  // trip instead of several in a row.
  const [found, money, legacyBookings, paidInspections, completedMeetings, completedBookings, myFeedback] =
    await Promise.all([
      users.findOne({ _id: new ObjectId(agentId) }),
      // Staff earn referral commissions too, so they get the same wallet and history windows.
      loadDashboardData(agentId, [], t),
      inspectionBookings.find({ status: "confirmed" }).toArray(),
      // Meetings (and older inspections) booked through the dashboard need an agent once
      // the time is agreed and the applicant has paid.
      meetings.find({ kind: { $in: ["inspection", "meeting"] }, status: "confirmed", paidAt: { $exists: true } }).toArray(),
      // Inspections finished in the last 30 days, for the agent to rate.
      meetings.find({ kind: { $in: ["inspection", "meeting"] }, status: "completed", paidAt: { $exists: true }, updatedAt: { $gte: thirtyDaysAgo } }).sort({ updatedAt: -1 }).toArray(),
      inspectionBookings.find({ status: "completed", scheduledFor: { $gte: thirtyDaysAgo } }).toArray(),
      meetingFeedback
        .find({ userId: new ObjectId(agentId), targetType: { $in: ["meeting", "inspection_booking"] } })
        .toArray(),
    ]);
  if (!found) return null;
  // Older accounts predate referral codes — give them one now.
  const me = await ensureReferralCode(found);
  // Staff see their own city by default; "Show all cities" lifts the filter.
  const base = me.staffBase;
  const cityFilter = base && all !== "1" ? { "location.state": base } : {};
  const allPending = await properties
    .find({ status: "pending_verification", ...cityFilter })
    .sort({ createdAt: 1 })
    .toArray();
  const confirmedBookings = [
    ...legacyBookings.map((b) => ({ ...b, source: "booking" as const })),
    ...paidInspections.map((m) => ({ ...m, source: "meeting" as const })),
  ].sort((a, b) => +new Date(a.scheduledFor ?? 0) - +new Date(b.scheduledFor ?? 0));
  const pendingListings = [
    ...allPending.filter(needsScheduling),
    ...allPending
      .filter((l) => !needsScheduling(l))
      .sort((a, b) => +new Date(a.verification.scheduledFor!) - +new Date(b.verification.scheduledFor!)),
  ];
  const toScheduleCount = allPending.filter(needsScheduling).length;
  const awaitingReportCount = allPending.filter((l) => visitDone(l) && !l.verification.agentReport).length;

  // This agent's inspection reports (rating, notes, photos), by the visit they're about.
  const reportById = new Map(
    myFeedback.map((f) => [f.targetId.toString(), { rating: f.rating, comment: f.comment, photoUrls: f.photoUrls }]),
  );
  const completed = [
    ...completedMeetings.map((m) => ({ id: m._id!.toString(), source: "meeting" as const, at: m.scheduledFor ?? m.updatedAt, listingId: m.listingId })),
    ...completedBookings.map((b) => ({ id: b._id!.toString(), source: "inspection_booking" as const, at: b.scheduledFor ?? b.createdAt, listingId: b.listingId })),
  ];
  const completedListings = completed.length
    ? await properties.find({ _id: { $in: completed.map((c) => c.listingId) } }, { projection: { title: 1, location: 1 } }).toArray()
    : [];
  const completedTitle = new Map(completedListings.map((l) => [l._id!.toString(), l.title]));

  const landlordIds = pendingListings.map((l) => l.landlordId);
  const tenantIds = confirmedBookings.map((b) => b.tenantId);
  const bookingLandlordIds = confirmedBookings.map((b) => b.landlordId);
  const bookingListingIds = confirmedBookings.map((b) => b.listingId);

  const [relatedUsers, bookingListings] = await Promise.all([
    users.find({ _id: { $in: [...landlordIds, ...tenantIds, ...bookingLandlordIds] } }).toArray(),
    bookingListingIds.length ? properties.find({ _id: { $in: bookingListingIds } }).toArray() : [],
  ]);
  const userById = new Map(relatedUsers.map((u) => [u._id!.toString(), u]));
  const listingById = new Map(
    [...pendingListings, ...bookingListings].map((l) => [l._id!.toString(), l]),
  );


  return {
    me,
    money,
    base,
    pendingListings,
    toScheduleCount,
    awaitingReportCount,
    confirmedBookings,
    completed,
    completedTitle,
    reportById,
    userById,
    listingById,
  };
}
