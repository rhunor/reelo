import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getApiSession } from "@/lib/api-session";
import { verifyGovernmentId } from "@/lib/kyc";
import { getT } from "@/lib/i18n/server";

// consent: the person ticked "I agree to Reallow checking this ID" — Youverify only runs a
// check with the subject's consent.
const schema = z.object({ bvn: z.string().trim().regex(/^\d{11}$/), consent: z.literal(true) });

export async function POST(request: Request) {
  const session = await getApiSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  if (body?.consent !== true) {
    return NextResponse.json({ success: false, message: (await getT())("id.consentRequired") }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ success: false, message: "Your BVN is 11 digits." }, { status: 400 });
  }

  const result = await verifyGovernmentId(new ObjectId(session.user.id), "bvn", parsed.data.bvn, await getT());
  return NextResponse.json(result, { status: result.status });
}
