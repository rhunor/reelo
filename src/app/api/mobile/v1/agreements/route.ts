import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getApiSession } from "@/lib/api-session";
import { getCollections } from "@/lib/db";

// Your agreements, as either side (the website's /dashboard/agreements).
export async function GET() {
  const session = await getApiSession();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = new ObjectId(session.user.id);
  const { agreements, properties } = await getCollections();
  const mine = await agreements.find({ $or: [{ landlordId: userId }, { tenantId: userId }] }).sort({ createdAt: -1 }).toArray();
  const listings = mine.length
    ? await properties.find({ _id: { $in: mine.map((a) => a.listingId) } }, { projection: { title: 1 } }).toArray()
    : [];
  const titleById = new Map(listings.map((l) => [l._id!.toString(), l.title]));
  return NextResponse.json(
    {
      agreements: mine.map((a) => ({
        id: a._id!.toString(),
        listingTitle: titleById.get(a.listingId.toString()) ?? null,
        side: a.landlordId.equals(userId) ? "landlord" : "tenant",
        isSale: a.kind === "sale",
        priceNGN: a.terms.rentNGN,
        status: a.status,
        ended: Boolean(a.terminatedByLandlord && a.terminatedByTenant),
        paymentStatus: a.payment.status,
        createdAt: a.createdAt,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
