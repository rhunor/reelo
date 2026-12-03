"use server";
import { isStrongPassword, PASSWORD_POLICY_MESSAGE } from "@/lib/password-policy";

import { ObjectId } from "mongodb";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { deleteAccount, deletionBlockers } from "@/lib/account-deletion";
import { debitWallet } from "@/lib/wallet";
import { after } from "next/server";
import bcrypt from "bcryptjs";
import { auth, forgetAccount } from "@/auth";
import { getCollections } from "@/lib/db";
import {
  notifySavedSearchMatches,
  notifyAdmins,
  notifyListingReviewed,
  notifyVerificationInspectionScheduled,
  notifyVerificationVisitDeclined,
  notifyListingStatusChanged,
  notifyRoleChanged,
  notifyIdentityVerified,
} from "@/lib/notifications";
import { isCustomerRole } from "@/lib/roles";
import { SUPPORTED_STATES } from "@/lib/locations";

function isStaffBase(value: unknown): value is NonNullable<User["staffBase"]> {
  return SUPPORTED_STATES.some((s) => s.value === value);
}
import { distanceMeters, CHECK_IN_DISTANCE_WARNING_METERS } from "@/lib/geo";
import { recomputeVerifiedBadge, runPendingIdCheck } from "@/lib/kyc";
import { generateReferralCode } from "@/lib/referrals";
import { z } from "zod";
import { changeName, isNameLocked, nameSchema } from "@/lib/account-name";
import { checkEmailAddress } from "@/lib/email-domain";
import { generateEmailVerificationToken, sendVerificationEmail } from "@/lib/email";
import { parseLagosDateTimeLocal } from "@/lib/time";
import type { ListingStatus, User } from "@/types/models";

async function requireAdmin() {
  const session = await auth();
  if (!session?.user || session.user.role !== "admin") {
    throw new Error("Unauthorized");
  }
  return session.user;
}

// checkInAtListing is the one admin action a field agent also legitimately needs — it's
// literally their own action, not an admin decision.
async function requireAdminOrStaff() {
  const session = await auth();
  if (!session?.user || (session.user.role !== "admin" && session.user.role !== "staff")) {
    throw new Error("Unauthorized");
  }
  return session.user;
}

// Field agents set this too, from their own dashboard, after calling the landlord to agree a
// time — it's their arrangement to record, not an admin-only decision.
export async function scheduleInspection(formData: FormData) {
  await requireAdminOrStaff();
  const listingId = formData.get("listingId") as string;
  const scheduledFor = formData.get("scheduledFor") as string;
  if (!scheduledFor || Number.isNaN(parseLagosDateTimeLocal(scheduledFor).getTime())) {
    throw new Error("Pick a valid date and time");
  }

  const { properties, users } = await getCollections();
  const listing = await properties.findOne({ _id: new ObjectId(listingId) });
  if (!listing) throw new Error("Listing not found");

  const landlord = await users.findOne({ _id: listing.landlordId });
  if (!landlord?.verifiedBadge) {
    throw new Error("This listing's landlord hasn't verified their identity yet");
  }

  const now = new Date();
  const scheduledDate = parseLagosDateTimeLocal(scheduledFor);

  // Only acts when the time actually changes. The filter makes this atomic, so a
  // double-click or re-saving the same time can't notify the landlord twice.
  const result = await properties.updateOne(
    { _id: new ObjectId(listingId), "verification.scheduledFor": { $ne: scheduledDate } },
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

  if (result.modifiedCount === 0) return;

  after(() => notifyVerificationInspectionScheduled(listing, scheduledDate));

  revalidatePath("/dashboard/admin");
  revalidatePath("/dashboard/staff");
  revalidatePath("/dashboard");
}

export async function approveListing(formData: FormData) {
  const admin = await requireAdmin();
  const listingId = formData.get("listingId") as string;

  const { properties, users } = await getCollections();
  const listing = await properties.findOne({ _id: new ObjectId(listingId) });
  if (!listing) throw new Error("Listing not found");

  const landlord = await users.findOne({ _id: listing.landlordId });
  if (!landlord?.verifiedBadge) {
    throw new Error("This listing's landlord hasn't verified their identity yet");
  }

  const now = new Date();
  // Optional extra photos/videos Reallow adds at approval, on top of the landlord's and
  // the field agent's. Only our own Cloudinary uploads are accepted.
  const cloudinaryPrefix = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/`;
  const extra = (field: string, max: number) =>
    [...new Set(formData.getAll(field).map(String))].filter((url) => url.startsWith(cloudinaryPrefix)).slice(0, max);
  const extraPhotoUrls = extra("extraPhotoUrls", 30);
  const extraVideoUrls = extra("extraVideoUrls", 10);

  // Filtered on status so approving twice (double-click) doesn't notify twice.
  const result = await properties.updateOne(
    { _id: new ObjectId(listingId), status: { $ne: "published" } },
    {
      $set: {
        status: "published",
        "verification.reviewedBy": new ObjectId(admin.id),
        "verification.reviewedAt": now,
        updatedAt: now,
      },
      $addToSet: { photoUrls: { $each: extraPhotoUrls }, videoUrls: { $each: extraVideoUrls } },
    },
  );

  if (result.modifiedCount > 0) {
    // Notifications and emails go out after the response so the admin isn't kept waiting.
    after(async () => {
      await notifyListingReviewed(listing, "approved");
      await notifySavedSearchMatches(listing);
    });
  }

  revalidatePath("/dashboard/admin");
}

export async function checkInAtListing(formData: FormData) {
  const staff = await requireAdminOrStaff();
  const listingId = formData.get("listingId") as string;
  const lat = Number(formData.get("lat"));
  const lng = Number(formData.get("lng"));

  const { properties } = await getCollections();
  const listing = await properties.findOne({ _id: new ObjectId(listingId) });
  if (!listing) throw new Error("Listing not found");

  const now = new Date();
  let flagged = false;

  if (listing.location.coordinates) {
    const distance = distanceMeters(
      { lat, lng },
      { lat: listing.location.coordinates[1], lng: listing.location.coordinates[0] },
    );
    flagged = distance > CHECK_IN_DISTANCE_WARNING_METERS;
  }

  await properties.updateOne(
    { _id: listing._id },
    {
      $set: {
        "verification.checkedInAt": now,
        "verification.checkedInBy": new ObjectId(staff.id),
        "verification.checkedInLocation": { lat, lng },
        updatedAt: now,
      },
    },
  );

  revalidatePath("/dashboard/admin");
  revalidatePath("/dashboard/staff");
  return { flagged };
}

// Legacy only: payments made before split payments landed in Reallow's account, and this
// records that staff have since sent the owner's share on by bank transfer. Payments now
// settle straight to the owner's Paystack subaccount and never reach this state.
export async function markAgreementPaidOut(formData: FormData) {
  const staff = await requireAdmin();
  const agreementId = formData.get("agreementId") as string;

  const { agreements } = await getCollections();
  const agreement = await agreements.findOne({ _id: new ObjectId(agreementId) });
  if (!agreement) throw new Error("Agreement not found");
  if (agreement.payment.status !== "paid_to_reallow") {
    throw new Error("This agreement isn't awaiting payout");
  }

  const now = new Date();
  await agreements.updateOne(
    { _id: agreement._id },
    {
      $set: {
        "payment.status": "paid_out_to_landlord",
        "payment.payoutAt": now,
        "payment.payoutBy": new ObjectId(staff.id),
        updatedAt: now,
      },
    },
  );

  revalidatePath(`/agreements/${agreementId}`);
  revalidatePath("/dashboard/admin/agreements");
}

export async function rejectListing(formData: FormData) {
  const admin = await requireAdmin();
  const listingId = formData.get("listingId") as string;
  const reason = (formData.get("reason") as string) || "Did not pass verification inspection";

  const { properties } = await getCollections();
  const now = new Date();
  const listing = await properties.findOne({ _id: new ObjectId(listingId) });
  if (!listing) throw new Error("Listing not found");

  const result = await properties.updateOne(
    { _id: listing._id, status: { $ne: "rejected" } },
    {
      $set: {
        status: "rejected",
        "verification.reviewedBy": new ObjectId(admin.id),
        "verification.reviewedAt": now,
        "verification.rejectionReason": reason,
        updatedAt: now,
      },
    },
  );
  if (result.modifiedCount > 0) after(() => notifyListingReviewed(listing, "rejected", reason));

  revalidatePath("/dashboard/admin");
}

// Ban/unban and archive-listing enforcement — the practical teeth behind the "Reallow may
// suspend any account or remove any listing for misconduct" Terms clause, and what the new
// report review queue (src/app/dashboard/admin/reports/page.tsx) actually acts on.
export async function banUser(formData: FormData) {
  const admin = await requireAdmin();
  const userId = new ObjectId(formData.get("userId") as string);
  const reason = ((formData.get("reason") as string) || "").trim().slice(0, 300) || undefined;
  if (userId.equals(new ObjectId(admin.id))) throw new Error("You can't block your own account");

  const { users, properties } = await getCollections();
  const target = await users.findOne({ _id: userId });
  if (!target || target.role === "admin") throw new Error("This account can't be blocked here");

  const now = new Date();
  await users.updateOne(
    { _id: userId },
    { $set: { status: "banned", bannedAt: now, bannedBy: new ObjectId(admin.id), bannedReason: reason, updatedAt: now } },
  );
  // A blocked owner's live listings come down with them (and go back up on unblock).
  await properties.updateMany({ landlordId: userId, status: "published" }, [
    {
      $set: {
        takenDown: { at: now, by: new ObjectId(admin.id), reason: "owner_blocked", previousStatus: "$status" },
        status: "archived",
        updatedAt: now,
      },
    },
  ]);

  forgetAccount(userId.toString());
  revalidateModeration();
}

export async function unbanUser(formData: FormData) {
  await requireAdmin();
  const userId = new ObjectId(formData.get("userId") as string);

  const { users, properties } = await getCollections();
  const now = new Date();
  await users.updateOne(
    { _id: userId },
    { $set: { status: "active", updatedAt: now }, $unset: { bannedAt: "", bannedBy: "", bannedReason: "" } },
  );
  await properties.updateMany({ landlordId: userId, "takenDown.reason": "owner_blocked" }, [
    { $set: { status: "$takenDown.previousStatus", updatedAt: now } },
    { $unset: "takenDown" },
  ]);

  forgetAccount(userId.toString());
  revalidateModeration();
}

// Permanent: see lib/account-deletion.ts for what goes and what's kept. Refused while the
// person still has money with Reallow, and for admins (demote first) and yourself.
export async function deleteUser(formData: FormData) {
  const admin = await requireAdmin();
  const userId = new ObjectId(formData.get("userId") as string);
  if (userId.equals(new ObjectId(admin.id))) throw new Error("You can't delete your own account");
  if (formData.get("confirm") !== "DELETE") throw new Error("Type DELETE to confirm");

  const { users } = await getCollections();
  const target = await users.findOne({ _id: userId });
  if (!target || target.status === "deleted") throw new Error("This account no longer exists");
  if (target.role === "admin") throw new Error("Change this admin's role before deleting the account");
  const blockers = await deletionBlockers(userId);
  if (blockers.length) throw new Error(blockers.join(" "));

  await deleteAccount(userId, new ObjectId(admin.id));
  forgetAccount(userId.toString());
  after(() =>
    notifyAdmins("User deleted", `${admin.name ?? "An admin"} deleted the account of ${target.name} (${target.email}).`, "/dashboard/admin/users"),
  );
  revalidateModeration();
  redirect("/dashboard/admin/users?deleted=1");
}

function revalidateModeration() {
  revalidatePath("/dashboard/admin/users/[id]", "page");
  revalidatePath("/dashboard/admin/reports");
  revalidatePath("/dashboard/admin/users");
  revalidatePath("/dashboard/admin/listings");
  revalidatePath("/listings");
}

const LISTING_ACTIONS = ["hide", "show", "rented", "sold"] as const;
type ListingAction = (typeof LISTING_ACTIONS)[number];

// Reallow's controls over any listing: take it off the site (optionally with a note to
// the owner), put it back, or mark it rented/sold. Rented and sold listings drop out of
// search but their page stays up saying so.
export async function setListingVisibility(formData: FormData) {
  const admin = await requireAdmin();
  const listingId = new ObjectId(formData.get("listingId") as string);
  const action = formData.get("action") as ListingAction;
  const note = ((formData.get("note") as string) || "").trim().slice(0, 500) || undefined;
  if (!LISTING_ACTIONS.includes(action)) throw new Error("Invalid action");

  const { properties, users } = await getCollections();
  const listing = await properties.findOne({ _id: listingId });
  if (!listing) throw new Error("Listing not found");
  const now = new Date();

  if (action === "hide") {
    if (listing.status === "archived") return;
    await properties.updateOne(
      { _id: listingId },
      {
        $set: {
          status: "archived",
          takenDown: { at: now, by: new ObjectId(admin.id), reason: "admin", note, previousStatus: listing.status },
          updatedAt: now,
        },
      },
    );
  } else if (action === "show") {
    const owner = await users.findOne({ _id: listing.landlordId }, { projection: { status: 1 } });
    if (owner?.status === "banned") throw new Error("Unblock the owner first");
    if (owner?.status === "deleted") throw new Error("The owner's account was deleted");
    // A taken-down listing goes back to whatever it was; a rented/sold one goes back to live.
    const previous = listing.takenDown?.previousStatus;
    const restoreTo: ListingStatus =
      listing.status === "archived" && previous && previous !== "archived" ? previous : "published";
    // Never let this skip in-person verification.
    const everLive =
      Boolean(listing.verification.reviewedAt) || ["published", "rented", "sold"].includes(previous ?? listing.status);
    if (restoreTo === "published" && !everLive) throw new Error("This listing hasn't been verified yet");
    await properties.updateOne(
      { _id: listingId },
      { $set: { status: restoreTo, updatedAt: now }, $unset: { takenDown: "" } },
    );
  } else {
    await properties.updateOne(
      { _id: listingId },
      { $set: { status: action, updatedAt: now }, $unset: { takenDown: "" } },
    );
  }

  after(() => notifyListingStatusChanged(listing, action, note));
  revalidateModeration();
  revalidatePath(`/listings/${listingId}`);
}

// Kept for the reports queue's "Remove listing" button.
export async function archiveListing(formData: FormData) {
  formData.set("action", "hide");
  await setListingVisibility(formData);
}

export async function updateReportStatus(formData: FormData) {
  const admin = await requireAdmin();
  const reportId = formData.get("reportId") as string;
  const status = formData.get("status") as "reviewing" | "resolved" | "dismissed";
  if (!["reviewing", "resolved", "dismissed"].includes(status)) throw new Error("Invalid status");
  const note = ((formData.get("adminNote") as string) || "").trim().slice(0, 1000);
  const isFinal = status === "resolved" || status === "dismissed";

  const { reports } = await getCollections();
  await reports.updateOne(
    { _id: new ObjectId(reportId) },
    {
      $set: {
        status,
        ...(note ? { adminNote: note } : {}),
        ...(isFinal ? { resolvedAt: new Date(), resolvedBy: new ObjectId(admin.id) } : {}),
      },
    },
  );

  revalidatePath("/dashboard/admin/reports");
  revalidatePath("/dashboard/admin");
}

// The landlord's own confirmation that the date/time Reallow set after calling them is
// correct — a deliberate extra in-app step, not just relying on the phone call alone.
async function requireOwnScheduledListing(formData: FormData) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");

  const listingId = formData.get("listingId") as string;
  const { properties } = await getCollections();
  const listing = await properties.findOne({ _id: new ObjectId(listingId) });
  if (!listing) throw new Error("Listing not found");
  if (listing.landlordId.toString() !== session.user.id) throw new Error("Unauthorized");
  if (!listing.verification.scheduledFor) throw new Error("No visit has been scheduled yet");
  return listing;
}

export async function confirmVerificationInspection(formData: FormData) {
  const listing = await requireOwnScheduledListing(formData);
  const { properties } = await getCollections();
  const now = new Date();

  await properties.updateOne(
    { _id: listing._id },
    {
      $set: {
        "verification.landlordConfirmed": true,
        "verification.landlordResponse": "confirmed",
        "verification.landlordRespondedAt": now,
        updatedAt: now,
      },
    },
  );

  after(() => notifyAdmins("Verification visit confirmed", `The owner of ${listing.title} confirmed their verification visit.`, "/dashboard/staff"));
  revalidatePath("/dashboard");
  revalidatePath(`/dashboard/landlord/listings/${listing._id}/verification`);
  revalidatePath("/dashboard/staff");
}

// "This time doesn't work" — the scheduled time stays on record so staff can see what was
// declined, and every admin/agent is notified to call the landlord and set a new one.
export async function declineVerificationInspection(formData: FormData) {
  const listing = await requireOwnScheduledListing(formData);
  const { properties } = await getCollections();
  const now = new Date();

  await properties.updateOne(
    { _id: listing._id },
    {
      $set: {
        "verification.landlordConfirmed": false,
        "verification.landlordResponse": "declined",
        "verification.landlordRespondedAt": now,
        updatedAt: now,
      },
    },
  );
  after(() => notifyVerificationVisitDeclined(listing));

  revalidatePath("/dashboard");
  revalidatePath(`/dashboard/landlord/listings/${listing._id}/verification`);
  revalidatePath("/dashboard/staff");
  revalidatePath("/dashboard/admin");
}

// Testing-only bypass for the real Youverify ID check — lets an admin verify an account manually
// so the verified-user flows (applying for a listing, booking inspections) can be exercised
// without a live lookup. Marks the submitted NIN or BVN verified, which is enough for the badge.
export async function adminVerifyUser(formData: FormData) {
  await requireAdmin();
  const userId = formData.get("userId") as string;

  const { users } = await getCollections();
  const now = new Date();
  const user = await users.findOne({ _id: new ObjectId(userId) }, { projection: { bvn: 1, nin: 1 } });
  // Confirm whichever ID they submitted for review (NIN by default).
  const field = user?.bvn?.status === "pending" && user.nin.status !== "pending" ? "bvn" : "nin";

  await users.updateOne(
    { _id: new ObjectId(userId) },
    // A pending BVN was submitted through the form, so it already carries the consent time.
    { $set: { [`${field}.status`]: "verified", [`${field}.verifiedAt`]: now, updatedAt: now } },
  );

  await recomputeVerifiedBadge(new ObjectId(userId));
  forgetAccount(userId);
  after(() => notifyIdentityVerified(new ObjectId(userId)));
  revalidatePath(`/dashboard/admin/users/${userId}`);

  revalidatePath("/dashboard/admin/users");
}

// Runs the real Youverify check on an ID that was held for review while no Youverify key was
// set (see runPendingIdCheck). The result is shown on the person's page.
export async function adminRunIdCheck(formData: FormData) {
  await requireAdmin();
  const userId = formData.get("userId") as string;
  if (!ObjectId.isValid(userId)) throw new Error("Invalid user");
  const { outcome, message } = await runPendingIdCheck(new ObjectId(userId));
  revalidatePath("/dashboard/admin/users");
  redirect(`/dashboard/admin/users/${userId}?idcheck=${outcome}&idmsg=${encodeURIComponent(message)}`);
}

// The same check for everyone whose ID is still waiting, oldest first. Run in small batches
// (each check takes a few seconds); press again to carry on with the rest.
const ID_CHECK_BATCH = 10;
export async function adminRunAllIdChecks() {
  await requireAdmin();
  const { users } = await getCollections();
  const waiting = await users
    .find(
      {
        status: { $ne: "deleted" },
        $or: [
          { "nin.status": "pending", "nin.consentAt": { $exists: true } },
          { "bvn.status": "pending", "bvn.consentAt": { $exists: true } },
        ],
      },
      { projection: { _id: 1 } },
    )
    .sort({ updatedAt: 1 })
    .limit(ID_CHECK_BATCH)
    .toArray();
  const counts: Record<string, number> = {};
  for (const { _id } of waiting) {
    const { outcome } = await runPendingIdCheck(_id!);
    counts[outcome] = (counts[outcome] ?? 0) + 1;
    if (outcome === "not_configured") break;
  }
  revalidatePath("/dashboard/admin/users");
  const summary = new URLSearchParams(Object.entries(counts).map(([k, v]) => [k, String(v)]));
  redirect(`/dashboard/admin/users?idchecks=1&${summary.toString()}`);
}

// Approving is the actual credit event — nothing lands in a referrer's wallet until an
// admin has looked at it. Deliberate fraud gate, not a formality.
export async function approveReferralCommission(formData: FormData) {
  const admin = await requireAdmin();
  const commissionId = formData.get("commissionId") as string;

  const { referralCommissions, users } = await getCollections();
  const commission = await referralCommissions.findOne({ _id: new ObjectId(commissionId) });
  if (!commission) throw new Error("Commission not found");
  if (commission.status !== "pending") throw new Error("This commission has already been decided");

  const now = new Date();
  await users.updateOne(
    { _id: commission.referrerId },
    { $inc: { walletBalanceNGN: commission.amountNGN }, $set: { updatedAt: now } },
  );
  await referralCommissions.updateOne(
    { _id: commission._id },
    { $set: { status: "approved", approvedAt: now, approvedBy: new ObjectId(admin.id) } },
  );

  revalidatePath("/dashboard/admin/referrals");
}

export async function rejectReferralCommission(formData: FormData) {
  const admin = await requireAdmin();
  const commissionId = formData.get("commissionId") as string;

  const { referralCommissions } = await getCollections();
  await referralCommissions.updateOne(
    { _id: new ObjectId(commissionId) },
    { $set: { status: "rejected", approvedAt: new Date(), approvedBy: new ObjectId(admin.id) } },
  );

  revalidatePath("/dashboard/admin/referrals");
}

// Same manual, admin-marks-it-paid pattern as markAgreementPaidOut — the
// actual bank transfer happens out-of-band; this only records that it did.
export async function markWithdrawalPaid(formData: FormData) {
  const admin = await requireAdmin();
  const requestId = formData.get("requestId") as string;

  const { withdrawalRequests } = await getCollections();
  const request = await withdrawalRequests.findOne({ _id: new ObjectId(requestId) });
  if (!request) throw new Error("Withdrawal request not found");
  if (request.status !== "pending") throw new Error("This request has already been decided");

  // The request was checked against approved referral earnings when it was made; the
  // wallet must still hold the amount now (it may have been spent on Reallow since), and the
  // balance check and the deduction happen in one step so it can never go negative.
  if (!(await debitWallet(request.userId, request.amountNGN))) {
    throw new Error("Their wallet no longer holds this amount — reject the request instead");
  }
  const now = new Date();
  await withdrawalRequests.updateOne(
    { _id: request._id },
    { $set: { status: "paid", paidAt: now, paidBy: new ObjectId(admin.id) } },
  );

  revalidatePath("/dashboard/admin/referrals");
}

export async function rejectWithdrawal(formData: FormData) {
  await requireAdmin();
  const requestId = formData.get("requestId") as string;

  const { withdrawalRequests } = await getCollections();
  await withdrawalRequests.updateOne(
    { _id: new ObjectId(requestId) },
    { $set: { status: "rejected" } },
  );

  revalidatePath("/dashboard/admin/referrals");
}

// The in-app equivalent of `npm run create-staff-account` — there's still no self-service
// signup path for a "staff" (field agent) account, by design, but admin no longer needs
// CLI/database access to create one.
export type StaffAccountFormState = { status: "idle" | "success" | "error"; message?: string };

// Used with useActionState (see components/create-staff-account-form.tsx): problems come
// back as a message on the form rather than a thrown error, which would replace the whole
// page with the error screen — and a double-submitted form (the bcrypt hash makes this
// take about a second) would otherwise always "fail" on its second request.
export async function createStaffAccount(
  _previous: StaffAccountFormState,
  formData: FormData,
): Promise<StaffAccountFormState> {
  await requireAdmin();
  const email = ((formData.get("email") as string) ?? "").toLowerCase().trim();
  const password = (formData.get("password") as string) ?? "";
  const name = ((formData.get("name") as string) ?? "").trim();
  const staffBase = formData.get("staffBase") as string;

  if (!isStaffBase(staffBase)) {
    return { status: "error", message: "Choose the city this staff member works from." };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { status: "error", message: "Enter a valid email address." };
  }
  if (!isStrongPassword(password)) {
    return { status: "error", message: PASSWORD_POLICY_MESSAGE };
  }

  const { users } = await getCollections();
  if (await users.findOne({ email }, { projection: { _id: 1 } })) {
    return { status: "error", message: `An account with ${email} already exists.` };
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const now = new Date();
  const referralCode = await generateReferralCode(name.split(" ")[0] || "STAFF");

  // Atomic "insert only if this email is still free", so two simultaneous submissions can
  // never create two accounts (there's no unique index on email to lean on).
  const result = await users.updateOne(
    { email },
    {
      $setOnInsert: {
        role: "staff",
        name: name || "Reallow Staff",
        email,
        passwordHash,
        nin: { status: "verified" },
        verifiedBadge: true,
        referralCode,
        walletBalanceNGN: 0,
        staffBase,
        createdAt: now,
        updatedAt: now,
      } as User,
    },
    { upsert: true },
  );
  if (result.upsertedCount === 0) {
    return { status: "error", message: `An account with ${email} already exists.` };
  }

  revalidatePath("/dashboard/admin/users");
  return { status: "success", message: `Staff account created for ${email}. They can log in now.` };
}

export type RoleFormState = { status: "idle" | "success" | "error"; message?: string };
const ASSIGNABLE_ROLES = ["customer", "staff", "support", "admin", "admin_field"] as const;

// Promote anyone to staff/support/admin, or move them back to an ordinary customer account.
// "admin_field" is an admin who also does field visits: role admin plus fieldStaff and a
// base city, so they keep every admin power and also work the field dashboard.
// Their session picks the new role up within a minute (see the account re-check in
// src/auth.ts), so they land on the matching dashboard without logging out.
export async function changeUserRole(_previous: RoleFormState, formData: FormData): Promise<RoleFormState> {
  const admin = await requireAdmin();
  const userIdRaw = formData.get("userId") as string;
  const target = formData.get("role") as (typeof ASSIGNABLE_ROLES)[number];
  if (!ObjectId.isValid(userIdRaw) || !ASSIGNABLE_ROLES.includes(target)) {
    return { status: "error", message: "Choose a valid role." };
  }
  const userId = new ObjectId(userIdRaw);
  if (userId.equals(new ObjectId(admin.id))) {
    return { status: "error", message: "You can't change your own role." };
  }

  const { users } = await getCollections();
  const user = await users.findOne({ _id: userId });
  if (!user) return { status: "error", message: "User not found." };

  const nextRole: User["role"] = target === "customer" ? "user" : target === "admin_field" ? "admin" : target;
  const nextFieldStaff = target === "admin_field";
  const staffBase = formData.get("staffBase") as string;
  const needsBase = nextRole === "staff" || nextRole === "support" || nextFieldStaff;
  if (needsBase && !isStaffBase(staffBase)) {
    return { status: "error", message: "Choose the city they work from." };
  }
  const roleUnchanged = nextRole === user.role || (target === "customer" && isCustomerRole(user.role));
  const fieldUnchanged = nextFieldStaff === Boolean(user.role === "admin" && user.fieldStaff);
  const baseUnchanged = !needsBase || staffBase === user.staffBase;
  if (roleUnchanged && fieldUnchanged && baseUnchanged) return { status: "idle" };

  if (user.role === "admin" && nextRole !== "admin" && (await users.countDocuments({ role: "admin" })) <= 1) {
    return { status: "error", message: "There must always be at least one admin." };
  }

  const now = new Date();
  const label = nextFieldStaff ? "an admin and field staff" : ROLE_LABEL[nextRole];
  if (roleUnchanged && fieldUnchanged) {
    await users.updateOne({ _id: userId }, { $set: { staffBase: staffBase as User["staffBase"], updatedAt: now } });
    revalidatePath("/dashboard/admin/users");
    return { status: "success", message: `${user.name} is now based in ${staffBase}.` };
  }
  await users.updateOne(
    { _id: userId },
    nextFieldStaff
      ? { $set: { role: nextRole, staffBase: staffBase as User["staffBase"], fieldStaff: true, updatedAt: now } }
      : needsBase
        ? { $set: { role: nextRole, staffBase: staffBase as User["staffBase"], updatedAt: now }, $unset: { fieldStaff: "" } }
        : { $set: { role: nextRole, updatedAt: now }, $unset: { staffBase: "", fieldStaff: "" } },
  );
  forgetAccount(userId.toString());
  if (!roleUnchanged) after(() => notifyRoleChanged(userId, isCustomerRole(nextRole) ? "customer" : nextRole));

  revalidatePath("/dashboard/admin/users");
  return {
    status: "success",
    message: `${user.name} is now ${label}${needsBase ? ` (${staffBase})` : ""}.`,
  };
}

const ROLE_LABEL: Record<User["role"], string> = {
  user: "a regular user",
  tenant: "a regular user",
  landlord: "a regular user",
  staff: "field staff",
  support: "support",
  admin: "an admin",
};

const correctionSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  phone: z.union([z.literal(""), z.string().trim().min(7, "Enter a valid phone number").max(20)]),
});

// Corrects a customer's details, e.g. someone who signed up with a mistyped email: sign-in
// codes go to that address, so they can't get in to fix it themselves. What changed is kept
// in the account's notes. Names stay locked once a NIN or BVN is verified.
export async function correctUserDetails(formData: FormData) {
  const admin = await requireAdmin();
  const id = formData.get("userId") as string;
  if (!ObjectId.isValid(id)) throw new Error("Invalid user");
  const userId = new ObjectId(id);
  const back = (ok: boolean, message: string): never =>
    redirect(`/dashboard/admin/users/${id}?edit=${ok ? "saved" : "error"}&editmsg=${encodeURIComponent(message)}`);

  const { users } = await getCollections();
  const user = await users.findOne({ _id: userId });
  if (!user || user.status === "deleted") return back(false, "This account no longer exists.");
  if (!isCustomerRole(user.role)) return back(false, "Only customer accounts can be corrected here.");

  const contact = correctionSchema.safeParse({ email: formData.get("email"), phone: formData.get("phone") ?? "" });
  if (!contact.success) return back(false, contact.error.issues[0]?.message ?? "Check the details.");
  const { email, phone } = contact.data;
  const emailChanged = email !== user.email;
  const phoneChanged = phone !== "" && phone !== user.phone;
  if (emailChanged) {
    if (await users.findOne({ email, _id: { $ne: userId } })) return back(false, "That email is already registered.");
    const problem = await checkEmailAddress(email, false);
    if (problem) return back(false, problem.error);
  }
  if (phoneChanged && (await users.findOne({ phone, _id: { $ne: userId } }))) {
    return back(false, "That phone number is already registered.");
  }

  const changes: string[] = [];
  if (!isNameLocked(user)) {
    const name = nameSchema.safeParse({
      firstName: formData.get("firstName"),
      lastName: formData.get("lastName"),
      otherNames: formData.get("otherNames") || undefined,
    });
    if (!name.success) return back(false, name.error.issues[0]?.message ?? "Check the name.");
    const full = [name.data.firstName, name.data.otherNames, name.data.lastName].filter(Boolean).join(" ");
    if (full !== user.name || name.data.firstName !== user.firstName || name.data.lastName !== user.lastName) {
      if (!(await changeName(userId, name.data))) return back(false, "Their ID has just been verified, so their name can't be changed.");
      changes.push(`name from "${user.name}" to "${full}"`);
    }
  }

  const { token, expiresAt } = generateEmailVerificationToken();
  if (emailChanged) changes.push(`email from ${user.email} to ${email}`);
  if (phoneChanged) changes.push(`phone from ${user.phone ?? "none"} to ${phone}`);
  if (changes.length === 0) return back(true, "Nothing was changed.");

  const me = await users.findOne({ _id: new ObjectId(admin.id) }, { projection: { name: 1 } });
  await users.updateOne(
    { _id: userId },
    {
      $set: {
        ...(phoneChanged ? { phone } : {}),
        ...(emailChanged
          ? { email, emailVerified: false, emailVerificationToken: token, emailVerificationTokenExpiresAt: expiresAt }
          : {}),
        updatedAt: new Date(),
      },
      // Codes and reset links already sent to the old address stop working.
      ...(emailChanged ? { $unset: { loginCode: "", passwordReset: "" } } : {}),
      $push: { adminNotes: { body: `Corrected ${changes.join("; ")}.`, by: new ObjectId(admin.id), byName: me?.name, at: new Date() } },
    },
  );
  if (emailChanged) await sendVerificationEmail(email, token);
  forgetAccount(id);
  revalidatePath("/dashboard/admin/users");
  return back(true, `Saved.${emailChanged ? ` A verification email was sent to ${email}.` : ""}`);
}

// Internal remarks on an account — appended, never edited, so there's a trail.
export async function addUserNote(formData: FormData) {
  const admin = await requireAdmin();
  const userId = formData.get("userId") as string;
  const body = ((formData.get("body") as string) ?? "").trim().slice(0, 2000);
  if (!body || !ObjectId.isValid(userId)) return;

  const { users } = await getCollections();
  const me = await users.findOne({ _id: new ObjectId(admin.id) }, { projection: { name: 1 } });
  await users.updateOne(
    { _id: new ObjectId(userId) },
    { $push: { adminNotes: { body, by: new ObjectId(admin.id), byName: me?.name, at: new Date() } } },
  );
  revalidatePath(`/dashboard/admin/users/${userId}`);
}

const REQUEST_STATUSES = ["new", "in_progress", "matched", "closed"] as const;

// Move a "find me a property" request along and keep a note of what was done.
export async function updatePropertyRequest(formData: FormData) {
  const admin = await requireAdmin();
  const id = formData.get("requestId") as string;
  const status = formData.get("status") as (typeof REQUEST_STATUSES)[number];
  const note = ((formData.get("note") as string) ?? "").trim().slice(0, 1000);
  if (!ObjectId.isValid(id) || !REQUEST_STATUSES.includes(status)) throw new Error("Invalid request");

  const { propertyRequests } = await getCollections();
  await propertyRequests.updateOne(
    { _id: new ObjectId(id) },
    {
      $set: { status, adminNote: note || undefined, handledBy: new ObjectId(admin.id), updatedAt: new Date() },
    },
  );
  revalidatePath("/dashboard/admin/requests");
  revalidatePath("/dashboard/admin");
}

// Attach (or replace / remove) the agreement document Reallow uses for a property. Every
// payment requested on the property afterwards shows this document for the tenant or buyer
// to read and sign; requests already sent keep the version they were sent with.
export async function setListingAgreementDocument(listingId: string, document: { url: string; name: string } | null) {
  const admin = await requireAdmin();
  if (!ObjectId.isValid(listingId)) throw new Error("Invalid listing");
  const { properties } = await getCollections();
  if (document) {
    const prefix = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/`;
    if (!document.url.startsWith(prefix)) throw new Error("Upload the document through Reallow");
    await properties.updateOne(
      { _id: new ObjectId(listingId) },
      {
        $set: {
          agreementDocument: {
            url: document.url,
            name: document.name.slice(0, 120) || "Agreement",
            uploadedAt: new Date(),
            uploadedBy: new ObjectId(admin.id),
          },
          updatedAt: new Date(),
        },
      },
    );
  } else {
    await properties.updateOne({ _id: new ObjectId(listingId) }, { $unset: { agreementDocument: "" }, $set: { updatedAt: new Date() } });
  }
  revalidatePath("/dashboard/admin/listings");
}
