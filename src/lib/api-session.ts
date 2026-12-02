import { headers } from "next/headers";
import type { Session } from "next-auth";
import { auth, accountSnapshot } from "@/auth";
import { verifyAccessToken } from "@/lib/mobile-tokens";
import type { UserRole } from "@/types/models";

// The signed-in user for an API route. The website's requests carry the Auth.js session
// cookie and get exactly what auth() returns. The mobile app sends
// `Authorization: Bearer <access token>` instead (see lib/mobile-tokens.ts); that token is
// checked here, together with the same block/role re-check the website session does
// (accountSnapshot in src/auth.ts), so a blocked account stops working in the app too.
// Browsers never send a Bearer header to these routes, so the website is unaffected.
export async function getApiSession(): Promise<Session | null> {
  const authorization = (await headers()).get("authorization");
  if (!authorization?.startsWith("Bearer ")) return auth();

  // A Bearer header that doesn't check out is a signed-out request — never fall back to a cookie.
  const claims = await verifyAccessToken(authorization.slice("Bearer ".length).trim());
  if (!claims) return null;
  try {
    const current = await accountSnapshot(claims.sub);
    if (current.missing || current.banned) return null;
    return {
      user: {
        id: claims.sub,
        role: (current.role ?? claims.role) as UserRole,
        verifiedBadge: current.verifiedBadge,
        email: claims.email,
        name: claims.name,
      },
      expires: new Date(Date.now() + 60_000).toISOString(),
    };
  } catch {
    return null;
  }
}
