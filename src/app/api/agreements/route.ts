import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getApiSession } from "@/lib/api-session";
import { getCollections } from "@/lib/db";
import { MINIMUM_LEASE_TERM_MONTHS } from "@/lib/listing-verification";
import { capCautionFee, getServiceChargeRate, VAT_RATE } from "@/lib/fees";
import { isStaffRole } from "@/lib/roles";

const schema = z.object({
  listingId: z.string(),
  tenantEmail: z.string().email(),
  rentNGN: z.coerce.number().positive(),
  depositNGN: z.coerce.number().nonnegative(),
  estateChargeNGN: z.coerce.number().positive().optional(),
  leaseStart: z.string(),
  leaseTermMonths: z.coerce.number().int().positive(),
  // Optional now — the generated document's standard clauses cover the defaults; this is
  // only for anything specific to this deal on top of them.
  responsibilities: z.string().max(3000).optional(),
  // Entered by Reallow when drafting the agreement (one rule per line) — landlords no longer
  // set rules on the listing itself.
  houseRules: z.string().max(3000).optional(),
});

// Reallow organizes everything between landlord and tenant, so admin — not the landlord —
// creates the agreement, referencing the tenant by the email Reallow already has on file
// from coordinating the deal.
export async function POST(request: Request) {
  const session = await getApiSession();
  if (!session?.user || session.user.role !== "admin") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  if (!ObjectId.isValid(parsed.data.listingId)) {
    return NextResponse.json({ error: "Invalid listing" }, { status: 400 });
  }

  const { properties, users, agreements } = await getCollections();

  const listing = await properties.findOne({ _id: new ObjectId(parsed.data.listingId) });
  if (!listing) {
    return NextResponse.json({ error: "Listing not found" }, { status: 404 });
  }

  const tenant = await users.findOne({ email: parsed.data.tenantEmail.toLowerCase() });
  if (!tenant || isStaffRole(tenant.role)) {
    return NextResponse.json({ error: "No tenant found with that email" }, { status: 404 });
  }
  if (tenant._id!.toString() === listing.landlordId.toString()) {
    return NextResponse.json({ error: "The tenant can't be this listing's own landlord" }, { status: 400 });
  }

  // Validated against this specific listing's own terms, not just the platform floor —
  // a landlord can require a longer minimum tenancy than the platform floor, and the
  // caution fee is capped relative to whatever rent is actually being agreed here.
  const requiredMinimumMonths = listing.minimumTermMonths ?? MINIMUM_LEASE_TERM_MONTHS;
  if (parsed.data.leaseTermMonths < requiredMinimumMonths) {
    return NextResponse.json(
      { error: `This listing requires a minimum tenancy of ${requiredMinimumMonths} months` },
      { status: 400 },
    );
  }
  if (!capCautionFee(parsed.data.depositNGN, parsed.data.rentNGN)) {
    return NextResponse.json({ error: "Caution fee can't exceed 12% of annual rent" }, { status: 400 });
  }

  const landlord = await users.findOne({ _id: listing.landlordId });
  const district = [listing.location.area, listing.location.city, listing.location.state]
    .filter(Boolean)
    .join(", ");
  const propertyDescription = [
    listing.bedrooms ? `${listing.bedrooms}-bedroom` : null,
    listing.propertyType,
  ]
    .filter(Boolean)
    .join(" ");

  const now = new Date();
  const { insertedId } = await agreements.insertOne({
    listingId: listing._id!,
    landlordId: listing.landlordId,
    tenantId: tenant._id!,
    templateVersion: "v2",
    terms: {
      rentNGN: parsed.data.rentNGN,
      depositNGN: parsed.data.depositNGN,
      estateChargeNGN: parsed.data.estateChargeNGN,
      state: listing.location.state,
      serviceChargeRate: getServiceChargeRate("rent"),
      vatRate: VAT_RATE,
      leaseStart: new Date(parsed.data.leaseStart),
      leaseEndOrTermMonths: parsed.data.leaseTermMonths,
      responsibilities: parsed.data.responsibilities?.trim() ?? "",
      houseRules: (parsed.data.houseRules ?? "")
        .split("\n")
        .map((rule) => rule.trim())
        .filter(Boolean),
      propertyAddress: listing.fullAddress?.trim() || district,
      propertyDescription,
      landlordName: landlord?.name,
      tenantName: tenant.name,
    },
    status: "sent",
    signatures: [],
    payment: { status: "unpaid" },
    createdAt: now,
    updatedAt: now,
  });

  return NextResponse.json({ success: true, id: insertedId.toString() });
}
