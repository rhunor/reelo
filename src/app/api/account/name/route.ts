import { NextResponse, after } from "next/server";
import { ObjectId } from "mongodb";
import { getApiSession } from "@/lib/api-session";
import { changeName, nameSchema } from "@/lib/account-name";
import { getCollections } from "@/lib/db";
import { getT } from "@/lib/i18n/server";
import { notifyAdmins } from "@/lib/notifications";

export async function POST(request: Request) {
  const session = await getApiSession();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = nameSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }

  const userId = new ObjectId(session.user.id);
  const { users } = await getCollections();
  const before = await users.findOne({ _id: userId }, { projection: { name: 1 } });
  if (!(await changeName(userId, parsed.data))) {
    return NextResponse.json({ error: (await getT())("settings.nameLocked") }, { status: 409 });
  }
  const name = [parsed.data.firstName, parsed.data.otherNames, parsed.data.lastName].filter(Boolean).join(" ");
  if (before && before.name !== name) {
    after(() => notifyAdmins("Name changed", `${before.name} changed their name to ${name}.`, `/dashboard/admin/users/${userId}`));
  }
  return NextResponse.json({ success: true });
}
