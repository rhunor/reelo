import { NextResponse } from "next/server";
import { z } from "zod";
import { checkCredentials } from "@/lib/credentials";
import { startMobileSession } from "@/lib/mobile-tokens";

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  // The emailed one-time code (from /api/mobile/v1/auth/login-code) — or, straight after
  // registering, the one-use signup token the register call handed back.
  code: z.string().optional(),
  signupToken: z.string().optional(),
  device: z.object({ platform: z.string().max(20).optional(), name: z.string().max(80).optional() }).optional(),
});

// Step 2 of signing in on the app: the same checks as the website's sign-in
// (lib/credentials.ts), answered with an access + refresh token pair instead of a cookie.
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (!parsed.data.code && !parsed.data.signupToken)) {
    return NextResponse.json({ error: "invalid", code: "invalid" }, { status: 400 });
  }

  const result = await checkCredentials(parsed.data);
  if (!result.ok) {
    const status = result.reason === "account_blocked" ? 403 : 401;
    return NextResponse.json({ error: result.reason, code: result.reason }, { status });
  }

  const { user } = result;
  // Admin and support work from the website's dashboards — the app shows them a pointer there
  // instead of signing them in.
  if (user.role === "admin" || user.role === "support") {
    return NextResponse.json({ error: "web_only", code: "web_only", role: user.role }, { status: 403 });
  }

  const tokens = await startMobileSession(
    { sub: user.id, role: user.role, verifiedBadge: user.verifiedBadge, email: user.email, name: user.name },
    parsed.data.device,
  );
  return NextResponse.json({ ...tokens, user }, { headers: { "Cache-Control": "no-store" } });
}
