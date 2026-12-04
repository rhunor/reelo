import { NextResponse } from "next/server";
import { requireStaffApi, toolError } from "@/lib/mobile-staff";
import { completeInspectionVisit } from "@/lib/staff-tools";

// "Mark inspection completed" for a paid tenant inspection the agent attended.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireStaffApi();
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const body = await request.json().catch(() => null);
  try {
    await completeInspectionVisit(id, body?.source === "meeting" ? "meeting" : "booking");
    return NextResponse.json({ success: true });
  } catch (error) {
    return toolError(error);
  }
}
