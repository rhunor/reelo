import { NextResponse, after } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { CONTACT_INFO_ERROR, noContactInfo } from "@/lib/contact-guard";
import { getApiSession } from "@/lib/api-session";
import { getCollections } from "@/lib/db";
import { isStaffRole } from "@/lib/roles";
import { notifyAdmins } from "@/lib/notifications";

const schema = z.object({
  agreementId: z.string(),
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().max(1000).optional().refine(noContactInfo, CONTACT_INFO_ERROR),
});

export async function POST(request: Request) {
  const session = await getApiSession();
  if (!session?.user || isStaffRole(session.user.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success || !ObjectId.isValid(parsed.data.agreementId)) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const { agreements, reviews, users } = await getCollections();
  const agreement = await agreements.findOne({ _id: new ObjectId(parsed.data.agreementId) });
  if (!agreement) {
    return NextResponse.json({ error: "Agreement not found" }, { status: 404 });
  }
  if (agreement.payment.status === "unpaid") {
    return NextResponse.json(
      { error: "You can only review after rent & deposit have been paid" },
      { status: 409 },
    );
  }

  // Which party the reviewer is depends on this agreement's relationship, not their
  // account's global role — see the identical fix in agreements/[id]/sign/route.ts.
  const role: "landlord" | "tenant" | null =
    agreement.landlordId.toString() === session.user.id
      ? "landlord"
      : agreement.tenantId.toString() === session.user.id
        ? "tenant"
        : null;
  if (!role) {
    return NextResponse.json({ error: "You are not a party to this agreement" }, { status: 403 });
  }

  const toUserId = role === "landlord" ? agreement.tenantId : agreement.landlordId;

  const existing = await reviews.findOne({
    agreementId: agreement._id,
    fromUserId: new ObjectId(session.user.id),
  });
  if (existing) {
    return NextResponse.json({ error: "You already reviewed this tenancy" }, { status: 409 });
  }

  const now = new Date();
  await reviews.insertOne({
    listingId: agreement.listingId,
    agreementId: agreement._id!,
    fromUserId: new ObjectId(session.user.id),
    fromRole: role,
    toUserId,
    rating: parsed.data.rating,
    comment: parsed.data.comment,
    createdAt: now,
  });

  const stats = await reviews
    .aggregate<{ _id: null; average: number; count: number }>([
      { $match: { toUserId } },
      { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
    ])
    .toArray();

  await users.updateOne(
    { _id: toUserId },
    {
      $set: {
        ratingAverage: stats[0]?.average ?? parsed.data.rating,
        ratingCount: stats[0]?.count ?? 1,
        updatedAt: now,
      },
    },
  );

  after(() =>
    notifyAdmins("New review", `A ${parsed.data.rating}-star review was left on Reallow.`, `/dashboard/admin/users/${toUserId}`),
  );
  return NextResponse.json({ success: true });
}
