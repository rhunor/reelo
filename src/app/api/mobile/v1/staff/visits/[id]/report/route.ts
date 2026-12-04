import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/mobile-staff";
import { submitInspectionReport } from "@/lib/staff-tools";

// The agent's report on a tenant inspection: rating, notes and photos.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireStaffApi();
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const body = (await request.json().catch(() => null)) ?? {};
  const result = await submitInspectionReport(auth.session.user.id, {
    targetType: body.targetType,
    targetId: id,
    rating: Number(body.rating),
    notes: String(body.notes ?? ""),
    photoUrls: Array.isArray(body.photoUrls) ? body.photoUrls.map(String) : [],
  });
  return result.status === "success"
    ? NextResponse.json({ success: true, message: result.message })
    : NextResponse.json({ error: result.message }, { status: 400 });
}
