import { NextResponse } from "next/server";
import { requireStaffApi, toolError } from "@/lib/mobile-staff";
import { toggleVerificationTask, type TaskKey } from "@/lib/staff-tools";

// Tick or untick an item on the visit checklist.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireStaffApi();
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const body = await request.json().catch(() => null);
  try {
    await toggleVerificationTask(id, body?.task as TaskKey);
    return NextResponse.json({ success: true });
  } catch (error) {
    return toolError(error);
  }
}
