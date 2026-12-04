import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getApiSession } from "@/lib/api-session";
import { getCollections } from "@/lib/db";
import { ticketDto } from "@/lib/mobile-dto";

// One conversation with Reallow. Opening it clears the "Reallow replied" badge, as on the
// website (/dashboard/tenant/tickets/[id]).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getApiSession();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ObjectId.isValid(id)) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });

  const { tickets, properties } = await getCollections();
  const ticket = await tickets.findOne({ _id: new ObjectId(id) });
  if (!ticket || ticket.userId.toString() !== session.user.id) {
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }
  if (ticket.unreadReplyForUser) {
    await tickets.updateOne({ _id: ticket._id }, { $set: { unreadReplyForUser: false } });
  }
  const listing = ticket.listingId
    ? await properties.findOne({ _id: ticket.listingId }, { projection: { title: 1, landlordId: 1 } })
    : null;
  return NextResponse.json(
    {
      ticket: {
        ...ticketDto(ticket, session.user.id, listing?.title),
        // For "Report this landlord" on an application.
        landlordId: listing?.landlordId.toString() ?? null,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
