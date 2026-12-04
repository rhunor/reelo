import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/mobile-staff";
import { submitVisitReport } from "@/lib/staff-tools";

const list = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);

// The verification visit report (condition, rating, notes, photos and videos of the property
// and of the road to it). Saving again replaces it.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireStaffApi();
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const body = (await request.json().catch(() => null)) ?? {};
  const result = await submitVisitReport(auth.session.user.id, {
    listingId: id,
    condition: String(body.condition ?? ""),
    rating: Number(body.rating),
    comments: String(body.comments ?? ""),
    narration: String(body.narration ?? ""),
    photoUrls: list(body.photoUrls),
    videoUrls: list(body.videoUrls),
    roadPhotoUrls: list(body.roadPhotoUrls),
    roadVideoUrls: list(body.roadVideoUrls),
  });
  return result.status === "success"
    ? NextResponse.json({ success: true, message: result.message })
    : NextResponse.json({ error: result.message }, { status: 400 });
}
