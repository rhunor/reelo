import { NextResponse } from "next/server";
import { getApiSession } from "@/lib/api-session";
import { getCollections } from "@/lib/db";
import { ObjectId } from "mongodb";
import { EMAIL_VERIFICATION_TTL_MS, generateEmailVerificationToken, sendVerificationEmail } from "@/lib/email";
import { getT } from "@/lib/i18n/server";

export async function POST() {
  const session = await getApiSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { users } = await getCollections();
  const user = await users.findOne({ _id: new ObjectId(session.user.id) });
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }
  if (user.emailVerified) {
    return NextResponse.json({ success: true, alreadyVerified: true });
  }

  // One email a minute at most, so the button can't be used to flood an inbox. A link is
  // valid for 24 hours, so its expiry tells when it was sent.
  const sentAt = user.emailVerificationTokenExpiresAt
    ? user.emailVerificationTokenExpiresAt.getTime() - EMAIL_VERIFICATION_TTL_MS
    : 0;
  if (Date.now() - sentAt < 60_000) {
    return NextResponse.json({ error: (await getT())("settings.resendWait") }, { status: 429 });
  }

  const { token, expiresAt } = generateEmailVerificationToken();
  await users.updateOne(
    { _id: user._id },
    { $set: { emailVerificationToken: token, emailVerificationTokenExpiresAt: expiresAt, updatedAt: new Date() } },
  );

  await sendVerificationEmail(user.email, token);

  return NextResponse.json({ success: true });
}
