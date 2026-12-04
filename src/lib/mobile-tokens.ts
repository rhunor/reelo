import crypto from "crypto";
import { ObjectId } from "mongodb";
import { SignJWT, jwtVerify } from "jose";
import { getCollections } from "@/lib/db";
import type { UserRole } from "@/types/models";

// Sign-in for the Reallow mobile app. The website keeps its Auth.js session cookie; the app
// can't use cookies, so after the same email + password + emailed code check
// (lib/credentials.ts) it gets:
//  - a short-lived access token (a signed JWT) sent as `Authorization: Bearer …`, and
//  - a long-lived refresh token that's swapped for a new pair. Only its SHA-256 hash is
//    stored, it's replaced every time it's used, and signing out revokes it.
// Ban and role checks still happen on every request (see lib/api-session.ts).
export const ACCESS_TOKEN_SECONDS = 15 * 60;
export const REFRESH_TOKEN_DAYS = 30;
// A refresh token that was just replaced still works for this long, so a phone that lost its
// connection mid-refresh (and never saw the new pair) isn't signed out.
const ROTATION_GRACE_MS = 60_000;

const ISSUER = "reallow";
const AUDIENCE = "reallow-mobile";

function signingKey(): Uint8Array {
  const secret = process.env.MOBILE_JWT_SECRET || process.env.AUTH_SECRET;
  if (!secret) throw new Error("Missing MOBILE_JWT_SECRET / AUTH_SECRET");
  // Derived rather than AUTH_SECRET itself, so a mobile token can never pass as anything else.
  return crypto.createHash("sha256").update(`reallow-mobile-access:${secret}`).digest();
}

const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

export interface AccessClaims {
  sub: string;
  role: UserRole;
  verifiedBadge: boolean;
  email: string;
  name: string;
}

export interface TokenPair {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
}

export async function signAccessToken(claims: AccessClaims): Promise<{ token: string; expiresAt: Date }> {
  const expiresAt = new Date(Date.now() + ACCESS_TOKEN_SECONDS * 1000);
  const token = await new SignJWT({ role: claims.role, vb: claims.verifiedBadge, email: claims.email, name: claims.name })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(signingKey());
  return { token, expiresAt };
}

export async function verifyAccessToken(token: string): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, signingKey(), { issuer: ISSUER, audience: AUDIENCE, algorithms: ["HS256"] });
    if (!payload.sub || !ObjectId.isValid(payload.sub)) return null;
    return {
      sub: payload.sub,
      role: payload.role as UserRole,
      verifiedBadge: Boolean(payload.vb),
      email: String(payload.email ?? ""),
      name: String(payload.name ?? ""),
    };
  } catch {
    return null;
  }
}

// A brand-new mobile session, straight after a successful sign-in.
export async function startMobileSession(
  claims: AccessClaims,
  device?: { platform?: string; name?: string },
): Promise<TokenPair> {
  const { mobileSessions } = await getCollections();
  const refreshToken = crypto.randomBytes(32).toString("hex");
  const now = new Date();
  const refreshExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_DAYS * 24 * 3600 * 1000);
  await mobileSessions.insertOne({
    userId: new ObjectId(claims.sub),
    tokenHash: sha256(refreshToken),
    expiresAt: refreshExpiresAt,
    platform: device?.platform?.slice(0, 20),
    deviceName: device?.name?.slice(0, 80),
    createdAt: now,
    lastUsedAt: now,
  });
  const access = await signAccessToken(claims);
  return {
    accessToken: access.token,
    accessTokenExpiresAt: access.expiresAt.toISOString(),
    refreshToken,
    refreshTokenExpiresAt: refreshExpiresAt.toISOString(),
  };
}

// Swaps a refresh token for a new one. Returns the session's user id and the new token, or
// null when the token is unknown, expired or revoked. Presenting a token that was replaced
// more than a minute ago means it leaked — the whole session is revoked.
export async function rotateRefreshToken(
  refreshToken: string,
): Promise<{ userId: ObjectId; refreshToken: string; refreshTokenExpiresAt: Date } | null> {
  const { mobileSessions } = await getCollections();
  const hash = sha256(refreshToken);
  const now = new Date();
  const next = crypto.randomBytes(32).toString("hex");
  const live = { expiresAt: { $gt: now }, revokedAt: { $exists: false } };

  const rotated = await mobileSessions.findOneAndUpdate(
    {
      ...live,
      $or: [
        { tokenHash: hash },
        { previousHash: hash, rotatedAt: { $gt: new Date(now.getTime() - ROTATION_GRACE_MS) } },
      ],
    },
    { $set: { tokenHash: sha256(next), previousHash: hash, rotatedAt: now, lastUsedAt: now } },
    { returnDocument: "after" },
  );
  if (rotated) return { userId: rotated.userId, refreshToken: next, refreshTokenExpiresAt: rotated.expiresAt };

  // An old, already-replaced token outside the grace window: treat it as stolen.
  await mobileSessions.updateOne({ previousHash: hash, revokedAt: { $exists: false } }, { $set: { revokedAt: now } });
  return null;
}

export async function revokeRefreshToken(refreshToken: string): Promise<void> {
  const { mobileSessions } = await getCollections();
  const hash = sha256(refreshToken);
  await mobileSessions.updateOne(
    { $or: [{ tokenHash: hash }, { previousHash: hash }], revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date() } },
  );
}

// A short-lived link that lets the app open one agreement's full document in the phone's
// in-app browser (which can't send the Bearer header). It names one agreement and one person,
// and the agreement is checked again when the link is opened.
const DOCUMENT_AUDIENCE = "reallow-mobile-document";
const DOCUMENT_LINK_SECONDS = 10 * 60;

export async function signDocumentLink(agreementId: string, userId: string): Promise<string> {
  return new SignJWT({ agreementId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(DOCUMENT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + DOCUMENT_LINK_SECONDS)
    .sign(signingKey());
}

export async function verifyDocumentLink(token: string): Promise<{ agreementId: string; userId: string } | null> {
  try {
    const { payload } = await jwtVerify(token, signingKey(), { issuer: ISSUER, audience: DOCUMENT_AUDIENCE, algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || typeof payload.agreementId !== "string") return null;
    return { agreementId: payload.agreementId, userId: payload.sub };
  } catch {
    return null;
  }
}
