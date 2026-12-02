import bcrypt from "bcryptjs";
import { getCollections } from "@/lib/db";
import { consumeSignupLogin, verifyLoginCode } from "@/lib/login-codes";
import type { UserRole } from "@/types/models";

// The one sign-in check, shared by the website (the Auth.js Credentials provider in
// src/auth.ts) and the mobile app (POST /api/mobile/v1/auth/token): email + password, then
// the emailed one-time code — or, straight after registering, the one-use signup token.
export type CredentialsResult =
  | { ok: true; user: { id: string; name: string; email: string; role: UserRole; verifiedBadge: boolean } }
  | { ok: false; reason: "invalid" | "account_blocked" | "invalid_code" };

export async function checkCredentials(input: {
  email?: string;
  password?: string;
  code?: string;
  signupToken?: string;
}): Promise<CredentialsResult> {
  const { email, password, code, signupToken } = input;
  if (!email || !password || (!code && !signupToken)) return { ok: false, reason: "invalid" };

  const { users } = await getCollections();
  const user = await users.findOne({ email: email.toLowerCase() });
  if (!user?.passwordHash) return { ok: false, reason: "invalid" };

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return { ok: false, reason: "invalid" };
  if (user.status === "banned") return { ok: false, reason: "account_blocked" };

  // Second factor: the code we emailed, or the new account's one-time signup token.
  const secondFactorOk = signupToken
    ? await consumeSignupLogin(user._id!, signupToken)
    : await verifyLoginCode(user._id!, code!.trim());
  if (!secondFactorOk) return { ok: false, reason: "invalid_code" };

  return {
    ok: true,
    user: {
      id: user._id!.toString(),
      name: user.name,
      email: user.email,
      // Legacy "tenant"/"landlord" accounts are plain users now.
      role: user.role === "tenant" || user.role === "landlord" ? "user" : user.role,
      verifiedBadge: user.verifiedBadge,
    },
  };
}
