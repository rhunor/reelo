import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getApiSession } from "@/lib/api-session";
import { getCollections } from "@/lib/db";
import { ticketDto } from "@/lib/mobile-dto";

// Your conversations with Reallow, newest first (the website's /dashboard/tenant/tickets).
// Messages are left out here; GET /tickets/:id has the thread.
export async function GET() {
  const session = await getApiSession();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { tickets, properties } = await getCollections();
  const mine = await tickets.find({ userId: new ObjectId(session.user.id) }).sort({ updatedAt: -1 }).limit(200).toArray();
  const listingIds = mine.flatMap((t) => (t.listingId ? [t.listingId] : []));
  const titles = new Map(
    (listingIds.length ? await properties.find({ _id: { $in: listingIds } }, { projection: { title: 1 } }).toArray() : []).map((l) => [
      l._id!.toString(),
      l.title,
    ]),
  );
  return NextResponse.json(
    {
      tickets: mine.map((t) => {
        const { messages, ...rest } = ticketDto(t, session.user.id, t.listingId ? titles.get(t.listingId.toString()) : null);
        return { ...rest, lastMessage: messages.at(-1) ?? null };
      }),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

// Message Reallow (the website's signed-in contact form).
export { POST } from "@/app/api/tickets/route";
