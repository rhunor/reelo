import type { Session } from "next-auth";
import type { Property, SupportTicket, User } from "@/types/models";
import type { loadListingForViewer } from "@/lib/listing-viewer";
import { computeListingCostBreakdown } from "@/lib/fees";
import { MINIMUM_LEASE_TERM_MONTHS } from "@/lib/listing-verification";
import { redactContactInfo } from "@/lib/contact-guard";
import { isNameLocked } from "@/lib/account-name";
import { displayCompletion, formatDimensions, propertyTypeFields } from "@/lib/property-types";

type IdType = "nin" | "bvn" | "drivers_licence";

// Where the account's ID verification stands — the same reading of the stored results as
// /dashboard/verify-identity. A BVN only counts when it was checked with the person's
// consent (the current form records consentAt); a driver's licence verified before BVN
// replaced it still counts, but new ones aren't collected.
function identityStatus(user: User) {
  const bvnCounts = Boolean(user.bvn?.consentAt);
  const verifiedWith: IdType | null =
    user.nin.status === "verified"
      ? "nin"
      : bvnCounts && user.bvn?.status === "verified"
        ? "bvn"
        : user.driversLicence?.status === "verified"
          ? "drivers_licence"
          : null;
  const pendingWith: IdType | null =
    user.nin.status === "pending" ? "nin" : user.bvn?.status === "pending" ? "bvn" : null;
  return {
    verifiedWith,
    pendingWith,
    lastFailed: user.nin.status === "failed" || (bvnCounts && user.bvn?.status === "failed"),
    // Which choice the verify form starts on, as on the website.
    suggested: (bvnCounts && user.bvn?.status === "failed" && user.nin.status !== "failed" ? "bvn" : "nin") as IdType,
  };
}

// The signed-in user's own account, as the mobile app sees it. Never includes password or
// code hashes, ID numbers (nin.value etc.), admin notes or ban details.
export function ownAccountDto(user: User) {
  const profile = user.profile ?? {};
  return {
    id: user._id!.toString(),
    role: user.role === "tenant" || user.role === "landlord" ? "user" : user.role,
    name: user.name,
    firstName: user.firstName ?? user.name.split(" ")[0] ?? "",
    lastName: user.lastName ?? "",
    otherNames: user.otherNames ?? "",
    // A verified NIN/BVN fixes the name to the one on the ID (lib/account-name.ts).
    nameLocked: isNameLocked(user),
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    phone: user.phone ?? "",
    alternatePhone: user.alternatePhone ?? "",
    intents: user.intents ?? [],
    verifiedBadge: user.verifiedBadge,
    identity: identityStatus(user),
    profile: {
      dateOfBirth: profile.dateOfBirth ?? null,
      occupation: profile.occupation ?? "",
      maritalStatus: profile.maritalStatus ?? "",
      religion: profile.religion ?? "",
      employmentStatus: profile.employmentStatus ?? null,
      gender: profile.gender ?? "",
      stateOfOrigin: profile.stateOfOrigin ?? "",
      presentAddress: profile.presentAddress ?? "",
      profilePictureUrl: profile.profilePictureUrl ?? null,
      occupationVisible: Boolean(profile.occupationVisible),
      maritalStatusVisible: Boolean(profile.maritalStatusVisible),
      religionVisible: Boolean(profile.religionVisible),
      employmentStatusVisible: Boolean(profile.employmentStatusVisible),
      genderVisible: Boolean(profile.genderVisible),
      stateOfOriginVisible: Boolean(profile.stateOfOriginVisible),
      profilePictureVisible: Boolean(profile.profilePictureVisible),
    },
    // Same rule as the dashboard's "Complete your profile" prompt (a picture is optional).
    profileIncomplete: !profile.dateOfBirth,
    // The bank account Paystack verified for payouts (Settings → Payout account). Replaces the
    // old free-text bank details. The Paystack subaccount code stays on the server.
    payoutAccount: user.payoutAccount
      ? {
          bankName: user.payoutAccount.bankName,
          accountNumber: user.payoutAccount.accountNumber,
          accountName: user.payoutAccount.accountName,
        }
      : null,
    tenantProfile: user.tenantProfile ?? { visibleToLandlords: false },
    walletBalanceNGN: user.walletBalanceNGN ?? 0,
    referralCode: user.referralCode ?? null,
    ratingAverage: user.ratingAverage ?? null,
    ratingCount: user.ratingCount ?? 0,
    staffBase: user.staffBase ?? null,
    savedListingIds: (user.savedListingIds ?? []).map((id) => id.toString()),
    createdAt: user.createdAt,
  };
}

// ---- Listings ------------------------------------------------------------------------

// A listing in a search result or a list — what the website's listing cards show.
export function listingCardDto(listing: Property) {
  return {
    id: listing._id!.toString(),
    title: listing.title,
    listingType: listing.listingType,
    propertyType: listing.propertyType,
    priceNGN: listing.priceNGN,
    status: listing.status,
    photoUrl: listing.photoUrls[0] ?? null,
    location: {
      state: listing.location.state,
      city: listing.location.city,
      area: listing.location.area ?? null,
      lat: listing.location.coordinates?.[1] ?? null,
      lng: listing.location.coordinates?.[0] ?? null,
    },
    bedrooms: propertyTypeFields(listing.propertyType).bedrooms ? (listing.bedrooms ?? null) : null,
  };
}

// The property page, for whoever is looking (see lib/listing-viewer.ts). Free text is
// redacted the same way the page redacts it; the full address and Reallow's verification
// notes are never included.
export function listingDetailDto(viewer: NonNullable<Awaited<ReturnType<typeof loadListingForViewer>>>, session: Session | null) {
  const { listing, landlord, currentUser, isVerified, isOwnListing, isStaffViewer, isClosed, canApply, existingTicket, decision, existingBooking } =
    viewer;
  const fields = propertyTypeFields(listing.propertyType);
  const isRent = listing.listingType === "rent";
  const cost = computeListingCostBreakdown({
    listingType: listing.listingType,
    priceNGN: listing.priceNGN,
    cautionFeeNGN: listing.depositNGN,
    estateChargeNGN: listing.estateChargeNGN,
  });

  // The banner the page shows above a listing that isn't live.
  const notice =
    listing.status === "published"
      ? null
      : isClosed
        ? listing.status === "sold"
          ? { kind: "sold" as const }
          : { kind: "rented" as const }
        : listing.status === "archived"
          ? {
              kind:
                listing.takenDown?.reason === "owner_blocked"
                  ? ("taken_down_blocked" as const)
                  : listing.takenDown?.reason === "owner_unlisted"
                    ? ("unlisted_by_owner" as const)
                    : ("taken_down" as const),
              note: listing.takenDown?.note ?? null,
            }
          : { kind: "not_public_yet" as const };

  return {
    ...listingCardDto(listing),
    photoUrls: listing.photoUrls,
    videoUrls: listing.videoUrls,
    description: redactContactInfo(listing.description) ?? null,
    tenantPreferences: redactContactInfo(listing.tenantPreferences) ?? null,
    fields,
    bedrooms: fields.bedrooms ? (listing.bedrooms ?? null) : null,
    bathrooms: fields.bathrooms ? (listing.bathrooms ?? null) : null,
    furnishing: fields.furnishing ? (listing.furnishing ?? null) : null,
    completion: !isRent && fields.completion ? (displayCompletion(listing.completionStatus) ?? null) : null,
    dimensions: listing.dimensions ? formatDimensions(listing.dimensions) : null,
    minimumTermMonths: isRent ? (listing.minimumTermMonths ?? MINIMUM_LEASE_TERM_MONTHS) : null,
    cost: {
      priceNGN: cost.priceNGN,
      cautionFeeNGN: cost.cautionFeeNGN,
      estateChargeNGN: cost.estateChargeNGN,
      serviceChargeRate: cost.serviceChargeRate,
      serviceChargeNGN: cost.serviceChargeNGN,
      vatRate: cost.vatRate,
      vatNGN: cost.vatNGN,
      totalNGN: cost.totalNGN,
    },
    notice,
    landlord: landlord
      ? {
          id: landlord._id!.toString(),
          name: landlord.name,
          verifiedBadge: Boolean(landlord.verifiedBadge),
          ratingAverage: landlord.ratingAverage ?? null,
          ratingCount: landlord.ratingCount ?? 0,
        }
      : null,
    viewer: {
      signedIn: Boolean(session?.user),
      isOwnListing,
      isStaff: isStaffViewer,
      isVerified,
      canSave: !isOwnListing && !isStaffViewer && listing.status === "published",
      saved: Boolean(currentUser?.savedListingIds?.some((saved) => saved.equals(listing._id!))),
      canApply: canApply && !existingTicket && listing.status === "published",
      application: existingTicket
        ? {
            id: existingTicket._id!.toString(),
            decision: decision ?? "pending",
            // Inspections booked the older way are answered on the website.
            legacyInspection: Boolean(existingBooking),
          }
        : null,
    },
  };
}

// One of the account's own listings, as the dashboard's "Your properties" list shows it.
export function ownListingDto(listing: Property) {
  const v = listing.verification;
  return {
    ...listingCardDto(listing),
    unlisted: listing.status === "archived" && listing.takenDown?.reason === "owner_unlisted",
    takenDownNote: listing.takenDown?.note ?? null,
    verification: {
      scheduledFor: v.scheduledFor ?? null,
      landlordResponse: v.landlordResponse ?? (v.landlordConfirmed ? "confirmed" : null),
      rejectionReason: v.rejectionReason ?? null,
    },
  };
}

// ---- Conversations with Reallow (support tickets and applications) -------------------

// A conversation as its creator sees it: Reallow's messages say "Reallow", theirs "You".
export function ticketDto(ticket: SupportTicket, viewerId: string, listingTitle?: string | null) {
  const decision = ticket.landlordDecision ?? (ticket.landlordPreferred ? "approved" : undefined);
  return {
    id: ticket._id!.toString(),
    subject: ticket.subject,
    topic: ticket.topic ?? null,
    status: ticket.status,
    listingId: ticket.listingId?.toString() ?? null,
    listingTitle: listingTitle ?? null,
    decision: ticket.listingId ? (decision ?? "pending") : null,
    withdrawn: Boolean(ticket.withdrawnAt),
    unreadReply: Boolean(ticket.unreadReplyForUser),
    updatedAt: ticket.updatedAt,
    createdAt: ticket.createdAt,
    messages: ticket.messages.map((m) => ({
      from: m.senderRole === "admin" || m.senderRole === "support" ? "reallow" : m.senderId.toString() === viewerId ? "you" : "them",
      body: m.body,
      at: m.createdAt,
    })),
  };
}
