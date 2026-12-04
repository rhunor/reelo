import { ObjectId } from "mongodb";
import { after } from "next/server";
import { getCollections } from "@/lib/db";
import { notifyAdmins, notifyVerificationVisitDeclined } from "@/lib/notifications";

// The owner's answer to the verification visit time Reallow proposed — from the website's
// dashboard (server actions) or the mobile app. "declined" keeps the time on record so staff
// can see what didn't work, and every admin/agent is told to call the owner and set a new one.
export async function respondToVerificationVisit(userId: string, listingId: string, response: "confirmed" | "declined") {
  if (!ObjectId.isValid(listingId)) throw new Error("Listing not found");
  const { properties } = await getCollections();
  const listing = await properties.findOne({ _id: new ObjectId(listingId) });
  if (!listing) throw new Error("Listing not found");
  if (listing.landlordId.toString() !== userId) throw new Error("Unauthorized");
  if (!listing.verification.scheduledFor) throw new Error("No visit has been scheduled yet");

  const now = new Date();
  await properties.updateOne(
    { _id: listing._id },
    {
      $set: {
        "verification.landlordConfirmed": response === "confirmed",
        "verification.landlordResponse": response,
        "verification.landlordRespondedAt": now,
        updatedAt: now,
      },
    },
  );

  if (response === "confirmed") {
    after(() => notifyAdmins("Verification visit confirmed", `The owner of ${listing.title} confirmed their verification visit.`, "/dashboard/staff"));
  } else {
    after(() => notifyVerificationVisitDeclined(listing));
  }
  return listing;
}
