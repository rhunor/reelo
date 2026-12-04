import { NextResponse } from "next/server";
import type { Session } from "next-auth";
import { getApiSession } from "@/lib/api-session";

// The field team's endpoints in the mobile app: staff (and admins) only, as on the website.
export async function requireStaffApi(): Promise<{ session: Session } | { response: NextResponse }> {
  const session = await getApiSession();
  if (!session?.user || (session.user.role !== "staff" && session.user.role !== "admin")) {
    return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  return { session };
}

// A thrown tool error ("Listing not found", "Pick a valid date and time"…) as a response.
export function toolError(error: unknown) {
  const message = (error as Error).message || "Something went wrong";
  return NextResponse.json({ error: message }, { status: message.includes("not found") ? 404 : 400 });
}
