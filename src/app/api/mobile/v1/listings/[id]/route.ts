import { NextResponse } from "next/server";
import { getApiSession } from "@/lib/api-session";
import { loadListingForViewer } from "@/lib/listing-viewer";
import { listingDetailDto } from "@/lib/mobile-dto";

// One property, with what the viewer can do on it (save, apply, book a meeting…).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getApiSession();
  const viewer = await loadListingForViewer(id, session);
  if (!viewer) return NextResponse.json({ error: "This property isn't available" }, { status: 404 });
  return NextResponse.json({ listing: listingDetailDto(viewer, session) }, { headers: { "Cache-Control": "no-store" } });
}
