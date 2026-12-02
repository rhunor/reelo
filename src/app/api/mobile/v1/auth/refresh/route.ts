import { NextResponse } from "next/server";
import { z } from "zod";
import { accountSnapshot } from "@/auth";
import { getCollections } from "@/lib/db";
import { revokeRefreshToken, rotateRefreshToken, signAccessToken } from "@/lib/mobile-tokens";
import type { UserRole } from "@/types/models";

const schema = z.object({ refreshToken: z.string().min(32) });

// Swaps a refresh token for a fresh access + refresh pair. A blocked (or deleted) account
// gets 401 here, which signs the app out.
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid", code: "invalid" }, { status: 400 });

  const rotated = await rotateRefreshToken(parsed.data.refreshToken);
  if (!rotated) return NextResponse.json({ error: "expired", code: "session_expired" }, { status: 401 });

  const snapshot = await accountSnapshot(rotated.userId.toString());
  const { users } = await getCollections();
  const user = await users.findOne({ _id: rotated.userId }, { projection: { name: 1, email: 1 } });
  if (snapshot.missing || snapshot.banned || !user) {
    await revokeRefreshToken(rotated.refreshToken);
    return NextResponse.json(
      { error: "blocked", code: snapshot.banned ? "account_blocked" : "session_expired" },
      { status: 401 },
    );
  }

  const access = await signAccessToken({
    sub: rotated.userId.toString(),
    role: snapshot.role as UserRole,
    verifiedBadge: snapshot.verifiedBadge,
    email: user.email,
    name: user.name,
  });
  return NextResponse.json(
    {
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt.toISOString(),
      refreshToken: rotated.refreshToken,
      refreshTokenExpiresAt: rotated.refreshTokenExpiresAt.toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
