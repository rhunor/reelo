import { ObjectId } from "mongodb";
import { getCollections } from "@/lib/db";
import { computeAgreementTotal } from "@/lib/fees";

// An agreement and everything the agreement page shows about it, for whoever is looking —
// used by the website's /agreements/[id] and the mobile app. Null when the viewer isn't a
// party (or Reallow staff).
export async function loadAgreementForViewer(id: string, viewer: { id: string; role?: string }) {
  if (!ObjectId.isValid(id)) return null;
  const { agreements, properties, reviews, users } = await getCollections();
  const agreement = await agreements.findOne({ _id: new ObjectId(id) });
  if (!agreement) return null;

  const isStaff = viewer.role === "admin" || viewer.role === "support";
  const isLandlordParty = agreement.landlordId.toString() === viewer.id;
  const isTenantParty = agreement.tenantId.toString() === viewer.id;
  if (!isStaff && !isLandlordParty && !isTenantParty) return null;

  const listing = await properties.findOne({ _id: agreement.listingId });
  const tenant = isLandlordParty || isStaff ? await users.findOne({ _id: agreement.tenantId }) : null;

  // Snapshotted values win; agreements created before snapshots existed fall back to
  // live lookups so they still render a complete document.
  const needsLiveNames = !agreement.terms.landlordName || !agreement.terms.tenantName;
  const [liveLandlord, liveTenant] = needsLiveNames
    ? await Promise.all([users.findOne({ _id: agreement.landlordId }), users.findOne({ _id: agreement.tenantId })])
    : [null, null];
  const documentLandlordName = agreement.terms.landlordName ?? liveLandlord?.name ?? "The Landlord";
  const documentTenantName = agreement.terms.tenantName ?? liveTenant?.name ?? "The Tenant";
  const documentAddress =
    agreement.terms.propertyAddress ??
    (listing
      ? listing.fullAddress || [listing.location.area, listing.location.city, listing.location.state].filter(Boolean).join(", ")
      : "the property");
  const documentHouseRules = agreement.terms.houseRules ?? listing?.dealBreakers ?? [];
  const showTenantProfile = Boolean(tenant?.tenantProfile?.visibleToLandlords && (isLandlordParty || isStaff));

  const myReview =
    isLandlordParty || isTenantParty
      ? await reviews.findOne({ agreementId: agreement._id, fromUserId: new ObjectId(viewer.id) })
      : null;
  const party: "landlord" | "tenant" | null = isLandlordParty ? "landlord" : isTenantParty ? "tenant" : null;
  const hasSignedAsParty = party ? agreement.signatures.some((s) => s.party === party) : false;
  const isSale = agreement.kind === "sale";
  const closed = agreement.status === "superseded" || agreement.status === "cancelled";

  return {
    agreement,
    listing,
    tenant,
    isStaff,
    isLandlordParty,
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
    breakdown: computeAgreementTotal(agreement.terms),
  };
}
