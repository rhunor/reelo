import { NextResponse } from "next/server";
import { requireStaffApi, toolError } from "@/lib/mobile-staff";
import { scheduleVerificationVisit } from "@/lib/staff-tools";

// Set the verification visit time agreed with the landlord on the phone ("YYYY-MM-DDTHH:mm",
// Lagos time). The landlord is notified to confirm it.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireStaffApi();
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const body = await request.json().catch(() => null);
  try {
    const { changed } = await scheduleVerificationVisit(id, String(body?.scheduledFor ?? ""));
    return NextResponse.json({ success: true, changed });
  } catch (error) {
    return toolError(error);
  }
}
