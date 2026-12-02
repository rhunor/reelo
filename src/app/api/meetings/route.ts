import { NextResponse } from "next/server";
import { canActAsLandlord } from "@/lib/reallow-landlord";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getApiSession } from "@/lib/api-session";
import { getCollections } from "@/lib/db";
import { getInspectionFee, MEETING_FEE_NGN, meetingAmountDue, vatOn } from "@/lib/fees";
import { notifyMeetingProposed } from "@/lib/notifications";
import { isStaffRole } from "@/lib/roles";
import { parseLagosDateTimeLocal } from "@/lib/time";
import type { Meeting } from "@/types/models";

const schema = z.object({
  ticketId: z.string(),
  kind: z.enum(["inspection", "meeting"]),
  proposedTime: z.string().min(1),
});

// Either side of an accepted application books a meeting from the dashboard's Meetings
// window. Nothing is confirmed here — the other side accepts, declines, or suggests another
// time (see ./[id]/respond).
//
// Every meeting carries the applicant's inspection fee (MEETING_FEE_NGN). When the
// applicant proposes, the request waits as "awaiting_payment" and only reaches the landlord
// once they've paid (./[id]/pay). When the landlord proposes, the applicant pays to accept.
export async function POST(request: Request) {
  const session = await getApiSession();
  if (!session?.user || (isStaffRole(session.user.role) && session.user.role !== "admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success || !ObjectId.isValid(parsed.data.ticketId)) {
    return NextResponse.json({ error: "Pick a day and time" }, { status: 400 });
  }

  const proposedTime = parseLagosDateTimeLocal(parsed.data.proposedTime);
  if (Number.isNaN(proposedTime.getTime()) || proposedTime.getTime() < Date.now()) {
    return NextResponse.json({ error: "Pick a time in the future" }, { status: 400 });
  }

  const { tickets, properties, meetings, users } = await getCollections();
  const ticket = await tickets.findOne({ _id: new ObjectId(parsed.data.ticketId) });
  if (ticket?.withdrawnAt) {
    return NextResponse.json({ error: "This application was withdrawn" }, { status: 409 });
  }
  if (!ticket?.listingId) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }
  const listing = await properties.findOne({ _id: ticket.listingId });
  if (!listing) {
    return NextResponse.json({ error: "Listing not found" }, { status: 404 });
  }
  if (listing.status !== "published") {
    return NextResponse.json({ error: "This property isn't available any more" }, { status: 409 });
  }

  const side =
    ticket.userId.toString() === session.user.id
      ? "tenant"
      : (await canActAsLandlord(listing.landlordId, session.user))
        ? "landlord"
        : null;
  if (!side) {
    return NextResponse.json({ error: "This isn't your application" }, { status: 403 });
  }
  const decision = ticket.landlordDecision ?? (ticket.landlordPreferred ? "approved" : undefined);
  if (decision !== "approved") {
    return NextResponse.json({ error: "The application hasn't been accepted yet" }, { status: 409 });
  }

  // Same rule as before: only a verified applicant can have a (paid) inspection.
  if (parsed.data.kind === "inspection") {
    const applicant = await users.findOne({ _id: ticket.userId });
    if (!applicant?.verifiedBadge) {
      return NextResponse.json(
        {
          error:
            side === "tenant"
              ? "Verify your identity before booking an inspection"
              : "The applicant needs to verify their identity before an inspection can be booked",
        },
        { status: 403 },
      );
    }
  }

  const feeNGN =
    parsed.data.kind === "inspection" ? getInspectionFee(listing.location.city) : MEETING_FEE_NGN;

  // An unpaid proposal of the applicant's own is reused (new time) rather than duplicated —
  // they're simply sent back to pay for it.
  const unpaid = await meetings.findOne({ ticketId: ticket._id, kind: parsed.data.kind, status: "awaiting_payment" });
  if (unpaid && side === "tenant") {
    await meetings.updateOne({ _id: unpaid._id }, { $set: { proposedTime, updatedAt: new Date() } });
    return NextResponse.json({ success: true, id: unpaid._id!.toString(), needsPayment: true, amountNGN: meetingAmountDue(unpaid), feeNGN: unpaid.feeNGN, vatNGN: unpaid.vatNGN });
  }

  const open = await meetings.findOne({
    ticketId: ticket._id,
    kind: parsed.data.kind,
    status: "pending",
  });
  if (open) {
    return NextResponse.json(
      { error: `There's already a pending ${parsed.data.kind} request for this application — respond to it in Meetings` },
      { status: 409 },
    );
  }

  const now = new Date();
  const newId = new ObjectId();
  // Rescheduling after a decline: the fee the applicant already paid carries over, so
  // they're never charged twice for the same application. Claimed atomically so one paid
  // fee can only ever cover one new meeting.
  const carried =
    parsed.data.kind === "meeting"
      ? await meetings.findOneAndUpdate(
          {
            ticketId: ticket._id,
            kind: "meeting",
            status: "declined",
            paidAt: { $exists: true },
            refundedAt: { $exists: false },
            feeCarriedTo: { $exists: false },
          },
          { $set: { feeCarriedTo: newId, updatedAt: now } },
          { sort: { paidAt: -1 } },
        )
      : null;

  // The older inspection kind is paid after the time is agreed; meetings are paid up front
  // when the applicant is the one proposing (unless a fee carried over).
  const awaitingPayment = parsed.data.kind === "meeting" && side === "tenant" && !carried;
  const meeting: Meeting = {
    _id: newId,
    ticketId: ticket._id!,
    listingId: listing._id!,
    landlordId: listing.landlordId,
    tenantId: ticket.userId,
    kind: parsed.data.kind,
    status: awaitingPayment ? "awaiting_payment" : "pending",
    proposedTime,
    proposedBy: side,
    feeNGN: carried?.feeNGN ?? feeNGN,
    // A carried-over fee keeps whatever VAT was paid with it.
    ...(carried ? (carried.vatNGN ? { vatNGN: carried.vatNGN } : {}) : { vatNGN: vatOn(feeNGN) }),
    ...(carried
      ? { paidAt: carried.paidAt, paymentMethod: carried.paymentMethod, transactionId: carried.transactionId }
      : {}),
    createdAt: now,
    updatedAt: now,
  };
  const { insertedId } = await meetings.insertOne(meeting);

  if (awaitingPayment) {
    return NextResponse.json({ success: true, id: insertedId.toString(), needsPayment: true, amountNGN: meetingAmountDue(meeting), feeNGN: meeting.feeNGN, vatNGN: meeting.vatNGN });
  }

  await notifyMeetingProposed(
    { ...meeting, _id: insertedId },
    side === "tenant" ? listing.landlordId : ticket.userId,
    false,
  );

  return NextResponse.json({ success: true, id: insertedId.toString() });
}
