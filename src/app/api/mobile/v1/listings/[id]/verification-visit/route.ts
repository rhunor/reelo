import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiSession } from "@/lib/api-session";
import { respondToVerificationVisit } from "@/lib/verification-visit";

const schema = z.object({ response: z.enum(["confirmed", "declined"]) });

// The owner confirms the verification visit time Reallow proposed, or asks for another —
// the dashboard's "Confirm this time" / "I need a different time".
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getApiSession();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  try {
    await respondToVerificationVisit(session.user.id, id, parsed.data.response);
  } catch (error) {
    const message = (error as Error).message;
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 403 : message === "Listing not found" ? 404 : 409 });
  }
  return NextResponse.json({ success: true });
}
