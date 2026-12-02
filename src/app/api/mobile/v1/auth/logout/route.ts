import { NextResponse } from "next/server";
import { z } from "zod";
import { revokeRefreshToken } from "@/lib/mobile-tokens";

const schema = z.object({ refreshToken: z.string().min(32) });

// Signing out on the app: the refresh token stops working straight away. (The short-lived
// access token simply runs out.) Always succeeds, so a retry after a dropped connection is harmless.
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (parsed.success) await revokeRefreshToken(parsed.data.refreshToken);
  return NextResponse.json({ success: true });
}
