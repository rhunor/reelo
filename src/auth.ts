import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { CredentialsSignin } from "next-auth";
import { ObjectId } from "mongodb";
import { authConfig } from "@/auth.config";
import { getCollections } from "@/lib/db";
import { checkCredentials } from "@/lib/credentials";

// Lets the login page tell a blocked account apart from a wrong password.
class AccountBlockedError extends CredentialsSignin {
  code = "account_blocked";
}

// Right password, wrong / expired one-time code.
class InvalidCodeError extends CredentialsSignin {
  code = "invalid_code";
}

// How often a signed-in session re-checks the account in the database, so blocking someone
// logs them out everywhere straight away rather than whenever their JWT expires. (Server
// components can't rewrite the cookie, so after the first minute this is a cheap by-_id
// lookup per request until the token is next refreshed by a route handler.)
const ACCOUNT_RECHECK_MS = 60_000;

// The re-check result, remembered per server instance for the same minute. Without this,
// once a token is a minute old *every* auth() call — the proxy, the header and the page
// each make one per navigation — went back to the database, which is what made every page
// feel slow. Blocking someone still takes effect within a minute.
type AccountSnapshot = { at: number; banned: boolean; missing: boolean; role?: string; verifiedBadge: boolean; name?: string; email?: string };
const accountCache = new Map<string, AccountSnapshot>();

// Also used by the mobile app's bearer tokens (lib/api-session.ts), so blocking someone or
// changing their role reaches the app within the same minute.
export async function accountSnapshot(userId: string): Promise<AccountSnapshot> {
  const cached = accountCache.get(userId);
  if (cached && Date.now() - cached.at < ACCOUNT_RECHECK_MS) return cached;

  const { users } = await getCollections();
  const current = await users.findOne(
    { _id: new ObjectId(userId) },
    { projection: { status: 1, role: 1, verifiedBadge: 1, name: 1, email: 1 } },
  );
  const snapshot: AccountSnapshot = {
    at: Date.now(),
    // A deleted account is only a placeholder record — treated as gone.
    missing: !current || current.status === "deleted",
    banned: current?.status === "banned",
    // Legacy "tenant"/"landlord" accounts are plain users now.
    role: current ? (current.role === "tenant" || current.role === "landlord" ? "user" : current.role) : undefined,
    verifiedBadge: current?.verifiedBadge ?? false,
    name: current?.name,
    email: current?.email,
  };
  if (accountCache.size > 5000) accountCache.clear();
  accountCache.set(userId, snapshot);
  return snapshot;
}

// Called after an admin changes someone's role/status so it applies on this instance at once.
export function forgetAccount(userId: string) {
  accountCache.delete(userId);
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        email: {},
        password: {},
        // The emailed one-time code (see /api/auth/login-code) — required at every sign-in…
        code: {},
        // …except straight after registering, which hands back a one-use token instead.
        signupToken: {},
      },
      // The checks themselves live in lib/credentials.ts, shared with the mobile app's sign-in.
      authorize: async (credentials) => {
        const result = await checkCredentials({
          email: credentials?.email as string | undefined,
          password: credentials?.password as string | undefined,
          code: credentials?.code as string | undefined,
          signupToken: credentials?.signupToken as string | undefined,
        });
        if (result.ok) return result.user;
        if (result.reason === "account_blocked") throw new AccountBlockedError();
        if (result.reason === "invalid_code") throw new InvalidCodeError();
        return null;
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    jwt: async ({ token, user }) => {
      if (user) {
        token.role = user.role;
        token.verifiedBadge = user.verifiedBadge;
        token.checkedAt = Date.now();
        return token;
      }

      const checkedAt = typeof token.checkedAt === "number" ? token.checkedAt : 0;
      if (token.sub && ObjectId.isValid(token.sub) && Date.now() - checkedAt > ACCOUNT_RECHECK_MS) {
        try {
          const current = await accountSnapshot(token.sub);
          // Blocked or deleted: returning null ends the session.
          if (current.missing || current.banned) return null;
          token.role = current.role as typeof token.role;
          token.verifiedBadge = current.verifiedBadge;
          // Both can be corrected while someone is signed in.
          token.name = current.name;
          token.email = current.email;
          token.checkedAt = current.at;
        } catch {
          // A database hiccup shouldn't log everyone out — try again next request.
        }
      }
      return token;
    },
  },
});
