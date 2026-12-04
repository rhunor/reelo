import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getApiSession } from "@/lib/api-session";
import { getCollections } from "@/lib/db";

const schema = z.object({
  token: z.string().min(20).max(4096),
  platform: z.enum(["android", "ios"]),
  locale: z.string().max(8).optional(),
});

// The app registers its push token after signing in (and whenever FCM rotates it). A token
// belongs to one phone, so it moves to whoever signed in on that phone last.
export async function POST(request: Request) {
  const session = await getApiSession();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid token" }, { status: 400 });
  const { pushDevices } = await getCollections();
  const now = new Date();
  await pushDevices.updateOne(
    { token: parsed.data.token },
    {
      $set: { userId: new ObjectId(session.user.id), platform: parsed.data.platform, locale: parsed.data.locale, updatedAt: now },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true },
  );
  return NextResponse.json({ success: true });
}

// Signing out of the app: this phone stops getting that account's notifications.
export async function DELETE(request: Request) {
  const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
  if (typeof body?.token !== "string") return NextResponse.json({ error: "Invalid token" }, { status: 400 });
  const { pushDevices } = await getCollections();
  await pushDevices.deleteOne({ token: body.token });
  return NextResponse.json({ success: true });
}
