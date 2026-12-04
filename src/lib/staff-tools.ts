import { ObjectId } from "mongodb";
import { after } from "next/server";
import { getCollections } from "@/lib/db";
import { distanceMeters, CHECK_IN_DISTANCE_WARNING_METERS } from "@/lib/geo";
import { notifyVerificationInspectionScheduled } from "@/lib/notifications";
import { parseLagosDateTimeLocal } from "@/lib/time";

// What field agents do on a visit — used by the website's staff dashboard (server actions)
// and the mobile app, so both record visits the same way. Callers check the agent's role.

export const TASK_KEYS = ["videoOfProperty", "videoOfRoad", "photos"] as const;
export type TaskKey = (typeof TASK_KEYS)[number];

export type ToolResult = { status: "success" | "error"; message: string };

// Sets the verification visit time agreed with the landlord on the phone. Only acts when the
// time actually changes (atomic, so a double tap can't notify the landlord twice), and the
// landlord has to confirm it again in the app/website.
export async function scheduleVerificationVisit(listingId: string, lagosDateTime: string): Promise<{ changed: boolean }> {
  if (!lagosDateTime || Number.isNaN(parseLagosDateTimeLocal(lagosDateTime).getTime())) {
    throw new Error("Pick a valid date and time");
  }
  if (!ObjectId.isValid(listingId)) throw new Error("Listing not found");
  const { properties, users } = await getCollections();
  const listing = await properties.findOne({ _id: new ObjectId(listingId) });
  if (!listing) throw new Error("Listing not found");

  const landlord = await users.findOne({ _id: listing.landlordId });
  if (!landlord?.verifiedBadge) {
    throw new Error("This listing's landlord hasn't verified their identity yet");
  }

  const now = new Date();
  const scheduledDate = parseLagosDateTimeLocal(lagosDateTime);
  const result = await properties.updateOne(
    { _id: listing._id, "verification.scheduledFor": { $ne: scheduledDate } },
    {
      $set: {
        "verification.scheduledFor": scheduledDate,
        // Re-confirmation is required any time the date changes, including the first time
        // it's set — a phone call alone shouldn't be the only record of the agreed time.
        "verification.landlordConfirmed": false,
        updatedAt: now,
      },
      $unset: { "verification.landlordResponse": "", "verification.landlordRespondedAt": "" },
    },
  );
  if (result.modifiedCount === 0) return { changed: false };
  after(() => notifyVerificationInspectionScheduled(listing, scheduledDate));
  return { changed: true };
}

export async function toggleVerificationTask(listingId: string, task: TaskKey) {
  if (!TASK_KEYS.includes(task)) throw new Error("Invalid task");
  if (!ObjectId.isValid(listingId)) throw new Error("Listing not found");
  const { properties } = await getCollections();
  const listing = await properties.findOne({ _id: new ObjectId(listingId) });
  if (!listing) throw new Error("Listing not found");
  const current = Boolean(listing.verification.tasks?.[task]);
  await properties.updateOne({ _id: listing._id }, { $set: { [`verification.tasks.${task}`]: !current, updatedAt: new Date() } });
}

// The agent arrives: their location is recorded and compared with the listing's — a light
// fraud check (flagged when they're far away).
export async function checkInAtListing(agentId: string, listingId: string, lat: number, lng: number): Promise<{ flagged: boolean }> {
  if (!ObjectId.isValid(listingId)) throw new Error("Listing not found");
  const { properties } = await getCollections();
  const listing = await properties.findOne({ _id: new ObjectId(listingId) });
  if (!listing) throw new Error("Listing not found");

  const now = new Date();
  let flagged = false;
  if (listing.location.coordinates) {
    const distance = distanceMeters({ lat, lng }, { lat: listing.location.coordinates[1], lng: listing.location.coordinates[0] });
    flagged = distance > CHECK_IN_DISTANCE_WARNING_METERS;
  }
  await properties.updateOne(
    { _id: listing._id },
    {
      $set: {
        "verification.checkedInAt": now,
        "verification.checkedInBy": new ObjectId(agentId),
        "verification.checkedInLocation": { lat, lng },
        updatedAt: now,
      },
    },
  );
  return { flagged };
}

export async function completeInspectionVisit(id: string, source: "meeting" | "booking") {
  if (!ObjectId.isValid(id)) throw new Error("Inspection not found");
  const { inspectionBookings, meetings } = await getCollections();
  if (source === "meeting") {
    await meetings.updateOne({ _id: new ObjectId(id) }, { $set: { status: "completed", updatedAt: new Date() } });
  } else {
    await inspectionBookings.updateOne({ _id: new ObjectId(id) }, { $set: { status: "completed" } });
  }
}

// Only Reallow's own Cloudinary uploads are accepted as report media.
function ownUploads(urls: string[], max: number): string[] {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  return [...new Set(urls.map(String))].filter((url) => url.startsWith(`https://res.cloudinary.com/${cloudName}/`)).slice(0, max);
}

// The agent's report on a tenant inspection they attended: a 1–5 rating, notes, and
// supporting photos. Kept with the other visit ratings (meetingFeedback) so admin sees it
// on the feedback page; saving again updates it.
export async function submitInspectionReport(
  agentId: string,
  input: { targetType: unknown; targetId: string; rating: number; notes: string; photoUrls: string[] },
): Promise<ToolResult> {
  const { targetType } = input;
  const notes = (input.notes ?? "").trim().slice(0, 2000);
  const photoUrls = ownUploads(input.photoUrls, 20);
  const rating = input.rating;

  if ((targetType !== "meeting" && targetType !== "inspection_booking") || !ObjectId.isValid(input.targetId)) {
    return { status: "error", message: "Inspection not found." };
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { status: "error", message: "Give the inspection a star rating (1–5)." };
  if (photoUrls.length === 0) return { status: "error", message: "Add at least one photo from the inspection." };

  const targetId = new ObjectId(input.targetId);
  const { meetings, inspectionBookings, meetingFeedback } = await getCollections();
  const visit =
    targetType === "meeting"
      ? await meetings.findOne({ _id: targetId, paidAt: { $exists: true }, status: { $in: ["confirmed", "completed"] } })
      : await inspectionBookings.findOne({ _id: targetId, status: { $in: ["confirmed", "completed"] } });
  if (!visit) return { status: "error", message: "Inspection not found." };
  if (!visit.scheduledFor || new Date(visit.scheduledFor).getTime() > Date.now()) {
    return { status: "error", message: "You can file the report once the inspection time has come." };
  }

  const now = new Date();
  await meetingFeedback.updateOne(
    { userId: new ObjectId(agentId), targetType, targetId },
    {
      $set: { rating, comment: notes || undefined, photoUrls, listingId: visit.listingId, updatedAt: now },
      $setOnInsert: { tags: [], createdAt: now },
    },
    { upsert: true },
  );
  return { status: "success", message: "Report saved — Reallow admin can see it." };
}

export const CONDITIONS = ["matches", "minor_differences", "does_not_match"] as const;

// The agent's report once a verification visit is done: how the property compares with
// the listing, a 1–5 rating and comment, an optional narration, and photos/videos of the
// property and of the road to it. Saving again replaces the previous report.
export async function submitVisitReport(
  agentId: string,
  input: {
    listingId: string;
    condition: string;
    rating: number;
    comments: string;
    narration: string;
    photoUrls: string[];
    videoUrls: string[];
    roadPhotoUrls: string[];
    roadVideoUrls: string[];
  },
): Promise<ToolResult> {
  const condition = input.condition as (typeof CONDITIONS)[number];
  const rating = input.rating;
  const comments = (input.comments ?? "").trim().slice(0, 2000);
  const narration = (input.narration ?? "").trim().slice(0, 8000);
  const photoUrls = ownUploads(input.photoUrls, 40);
  const videoUrls = ownUploads(input.videoUrls, 10);
  const roadPhotoUrls = ownUploads(input.roadPhotoUrls, 20);
  const roadVideoUrls = ownUploads(input.roadVideoUrls, 10);

  if (!ObjectId.isValid(input.listingId)) return { status: "error", message: "Listing not found." };
  if (!CONDITIONS.includes(condition)) return { status: "error", message: "Say how the property compares with the listing." };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { status: "error", message: "Give the visit a star rating (1–5)." };
  if (photoUrls.length === 0) return { status: "error", message: "Add at least one photo of the property." };
  if (roadPhotoUrls.length === 0) return { status: "error", message: "Add at least one photo of the road to the property." };

  const { properties, users, meetingFeedback } = await getCollections();
  const listing = await properties.findOne({ _id: new ObjectId(input.listingId) }, { projection: { verification: 1 } });
  if (!listing) return { status: "error", message: "Listing not found." };
  const visited =
    Boolean(listing.verification.checkedInAt) ||
    Boolean(listing.verification.scheduledFor && new Date(listing.verification.scheduledFor).getTime() <= Date.now());
  if (!visited) return { status: "error", message: "Check in at the property (or wait for the visit time) before filing a report." };

  const me = await users.findOne({ _id: new ObjectId(agentId) }, { projection: { name: 1 } });
  await properties.updateOne(
    { _id: listing._id },
    {
      $set: {
        "verification.agentReport": {
          condition,
          rating,
          comments,
          narration,
          photoUrls,
          videoUrls,
          roadPhotoUrls,
          roadVideoUrls,
          submittedAt: new Date(),
          submittedBy: new ObjectId(agentId),
          submittedByName: me?.name,
        },
        // The checklist follows what was actually captured.
        "verification.tasks.photos": true,
        "verification.tasks.videoOfProperty": videoUrls.length > 0,
        "verification.tasks.videoOfRoad": roadVideoUrls.length > 0,
        updatedAt: new Date(),
      },
      // Property photos and videos become the listing's own verification media (road
      // media stays in the report only). $addToSet so re-saving doesn't duplicate them.
      $addToSet: { photoUrls: { $each: photoUrls }, videoUrls: { $each: videoUrls } },
    },
  );

  // The rating also goes in with the other visit ratings admin reviews; re-saving the
  // report updates it rather than adding another.
  await meetingFeedback.updateOne(
    { userId: new ObjectId(agentId), targetType: "verification", targetId: listing._id },
    {
      $set: { rating, comment: comments || undefined, tags: [], listingId: listing._id },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true },
  );
  return { status: "success", message: "Report saved — Reallow admin can now review it." };
}
