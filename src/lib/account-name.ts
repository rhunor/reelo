import type { ObjectId } from "mongodb";
import { z } from "zod";
import { forgetAccount } from "@/auth";
import { getCollections } from "@/lib/db";
import { looksLikeName } from "@/lib/email-typos";
import type { User } from "@/types/models";

const NAME_MESSAGE = "Names can only contain letters.";
const part = z.string().trim().max(60).refine(looksLikeName, NAME_MESSAGE);

export const nameSchema = z.object({
  firstName: part.min(1, "Enter a first name"),
  lastName: part.min(1, "Enter a last name"),
  otherNames: part.optional(),
});

// Once a NIN or BVN is verified, the account's name is the name on that ID, so nobody can
// change it — not the person, and not an admin.
export function isNameLocked(user: Pick<User, "verifiedBadge" | "nin" | "bvn">): boolean {
  return user.verifiedBadge || user.nin.status === "verified" || user.bvn?.status === "verified";
}

// False when the name is locked. The lock is part of the update itself, so an ID verified at
// the same moment can't be followed by a name change.
export async function changeName(userId: ObjectId, input: z.infer<typeof nameSchema>): Promise<boolean> {
  const { users } = await getCollections();
  const { firstName, lastName, otherNames } = input;
  const result = await users.updateOne(
    { _id: userId, verifiedBadge: { $ne: true }, "nin.status": { $ne: "verified" }, "bvn.status": { $ne: "verified" } },
    {
      $set: {
        firstName,
        lastName,
        ...(otherNames ? { otherNames } : {}),
        name: [firstName, otherNames, lastName].filter(Boolean).join(" "),
        updatedAt: new Date(),
      },
      ...(otherNames ? {} : { $unset: { otherNames: "" } }),
    },
  );
  forgetAccount(userId.toString());
  return result.matchedCount === 1;
}
