import { NextResponse, after } from "next/server";
import { ObjectId } from "mongodb";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { forgetAccount } from "@/auth";
import { getApiSession } from "@/lib/api-session";
import { getCollections } from "@/lib/db";
import { deleteAccount, deletionBlockerCodes } from "@/lib/account-deletion";
import { notifyAdmins } from "@/lib/notifications";

// Deleting your own account from the app (Apple and Google require apps that let people
// sign up to let them delete the account inside the app too). It's the same deletion an
// admin does from the website — see lib/account-deletion.ts for what goes and what's kept —
// with the same rule: not while Reallow still holds money for or from the person.
//
// Field staff accounts are made and closed by an admin, so they can't delete themselves.

async function currentUser() {
  const session = await getApiSession();
  if (!session?.user) return null;
  const { users } = await getCollections();
  return users.findOne({ _id: new ObjectId(session.user.id) });
}

function selfServe(role: string) {
  return role === "user" || role === "tenant" || role === "landlord";
}

// What the app shows before asking for confirmation.
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { codes, walletBalanceNGN } = await deletionBlockerCodes(user._id!);
  return NextResponse.json(
    {
      allowed: selfServe(user.role) && codes.length === 0,
      staffAccount: !selfServe(user.role),
      blockers: codes,
      walletBalanceNGN,
      needsPassword: Boolean(user.passwordHash),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

const schema = z.object({
  password: z.string().optional(),
  confirm: z.literal("DELETE"),
});

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Type DELETE to confirm", code: "invalid" }, { status: 400 });

  if (!selfServe(user.role)) {
    return NextResponse.json({ error: "Ask a Reallow admin to close a staff account.", code: "staff_account" }, { status: 403 });
  }
  if (user.passwordHash && !(await bcrypt.compare(parsed.data.password ?? "", user.passwordHash))) {
    return NextResponse.json({ error: "Your password is incorrect", code: "wrong_password" }, { status: 400 });
  }
  const { codes } = await deletionBlockerCodes(user._id!);
  if (codes.length) {
    return NextResponse.json({ error: "Your account can't be deleted yet", code: "blocked", blockers: codes }, { status: 409 });
  }

  await deleteAccount(user._id!, user._id!);
  forgetAccount(user._id!.toString());
  after(() =>
    notifyAdmins(
      "Account deleted",
      `${user.name} (${user.email}) deleted their own account from the mobile app.`,
      "/dashboard/admin/users",
    ),
  );
  return NextResponse.json({ success: true });
}
