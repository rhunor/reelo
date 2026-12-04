import { ObjectId } from "mongodb";
import type { Session } from "next-auth";
import { getCollections } from "@/lib/db";
import { isStaffRole } from "@/lib/roles";

// A listing and everything about it that depends on who's looking — used by the website's
// listing page and the mobile app's property screen, so the two always agree on who may see
// it and what they can do next. Returns null when the viewer may not see it.
export async function loadListingForViewer(id: string, session: Session | null) {
  if (!ObjectId.isValid(id)) return null;

  const { properties, users, tickets, inspectionBookings } = await getCollections();
  const listing = await properties.findOne({ _id: new ObjectId(id) });
  if (!listing) return null;

  const landlord = await users.findOne({ _id: listing.landlordId });
  const currentUser = session?.user ? await users.findOne({ _id: new ObjectId(session.user.id) }) : null;

  const isVerified = Boolean(currentUser?.verifiedBadge);
  const isOwnListing = session?.user?.id === listing.landlordId.toString();
  const isStaffViewer = isStaffRole(session?.user?.role);
  // Only live listings are public. Rented/sold pages stay up (saying so) for anyone with the
  // link; drafts, unverified, rejected, and taken-down listings are owner/staff only.
  const isClosed = listing.status === "rented" || listing.status === "sold";
  if (listing.status !== "published" && !isClosed && !isOwnListing && !isStaffViewer) return null;
  const canApply = Boolean(session?.user) && !isStaffRole(session?.user?.role) && !isOwnListing;

  // A given user only ever has (at most) one inquiry ticket per listing — used both to
  // avoid showing the "apply" form again and to gate the paid inspection-booking step on
  // the landlord's decision. Not role-gated: anyone (other than this listing's own
  // landlord, or staff) can apply now.
  // A withdrawn application counts as none — they can apply again.
  const existingTicket = canApply
    ? await tickets.findOne({ userId: new ObjectId(session!.user.id), listingId: listing._id, withdrawnAt: { $exists: false } })
    : null;
  const decision =
    existingTicket?.landlordDecision ?? (existingTicket?.landlordPreferred ? "approved" : undefined);
  const existingBooking = existingTicket
    ? await inspectionBookings.findOne({ ticketId: existingTicket._id })
    : null;

  return {
    listing,
    landlord,
    currentUser,
    isVerified,
    isOwnListing,
    isStaffViewer,
    isClosed,
    canApply,
    existingTicket,
    decision,
    existingBooking,
  };
}
