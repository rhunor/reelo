import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffApi, toolError } from "@/lib/mobile-staff";
import { checkInAtListing } from "@/lib/staff-tools";

const schema = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

// "I've arrived" — records where the agent is, and flags it when they're far from the listing.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireStaffApi();
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "We couldn't read your location" }, { status: 400 });
  try {
    return NextResponse.json({ success: true, ...(await checkInAtListing(auth.session.user.id, id, parsed.data.lat, parsed.data.lng)) });
  } catch (error) {
    return toolError(error);
  }
}
