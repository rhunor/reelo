import type { User } from "@/types/models";

type IdType = "nin" | "bvn" | "drivers_licence";

// Where the account's ID verification stands — the same reading of the stored results as
// /dashboard/verify-identity. A BVN only counts when it was checked with the person's
// consent (the current form records consentAt); a driver's licence verified before BVN
// replaced it still counts, but new ones aren't collected.
function identityStatus(user: User) {
  const bvnCounts = Boolean(user.bvn?.consentAt);
  const verifiedWith: IdType | null =
    user.nin.status === "verified"
      ? "nin"
      : bvnCounts && user.bvn?.status === "verified"
        ? "bvn"
        : user.driversLicence?.status === "verified"
          ? "drivers_licence"
          : null;
  const pendingWith: IdType | null =
    user.nin.status === "pending" ? "nin" : user.bvn?.status === "pending" ? "bvn" : null;
  return {
    verifiedWith,
    pendingWith,
    lastFailed: user.nin.status === "failed" || (bvnCounts && user.bvn?.status === "failed"),
    // Which choice the verify form starts on, as on the website.
    suggested: (bvnCounts && user.bvn?.status === "failed" && user.nin.status !== "failed" ? "bvn" : "nin") as IdType,
  };
}

// The signed-in user's own account, as the mobile app sees it. Never includes password or
// code hashes, ID numbers (nin.value etc.), admin notes or ban details.
export function ownAccountDto(user: User) {
  const profile = user.profile ?? {};
  return {
    id: user._id!.toString(),
    role: user.role === "tenant" || user.role === "landlord" ? "user" : user.role,
    name: user.name,
    firstName: user.firstName ?? user.name.split(" ")[0] ?? "",
    lastName: user.lastName ?? "",
    otherNames: user.otherNames ?? "",
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    phone: user.phone ?? "",
    alternatePhone: user.alternatePhone ?? "",
    intents: user.intents ?? [],
    verifiedBadge: user.verifiedBadge,
    identity: identityStatus(user),
    profile: {
      dateOfBirth: profile.dateOfBirth ?? null,
      occupation: profile.occupation ?? "",
      maritalStatus: profile.maritalStatus ?? "",
      religion: profile.religion ?? "",
      employmentStatus: profile.employmentStatus ?? null,
      gender: profile.gender ?? "",
      stateOfOrigin: profile.stateOfOrigin ?? "",
      presentAddress: profile.presentAddress ?? "",
      profilePictureUrl: profile.profilePictureUrl ?? null,
      occupationVisible: Boolean(profile.occupationVisible),
      maritalStatusVisible: Boolean(profile.maritalStatusVisible),
      religionVisible: Boolean(profile.religionVisible),
      employmentStatusVisible: Boolean(profile.employmentStatusVisible),
      genderVisible: Boolean(profile.genderVisible),
      stateOfOriginVisible: Boolean(profile.stateOfOriginVisible),
      profilePictureVisible: Boolean(profile.profilePictureVisible),
    },
    // Same rule as the dashboard's "Complete your profile" prompt (a picture is optional).
    profileIncomplete: !profile.dateOfBirth,
    // The bank account Paystack verified for payouts (Settings → Payout account). Replaces the
    // old free-text bank details. The Paystack subaccount code stays on the server.
    payoutAccount: user.payoutAccount
      ? {
          bankName: user.payoutAccount.bankName,
          accountNumber: user.payoutAccount.accountNumber,
          accountName: user.payoutAccount.accountName,
        }
      : null,
    tenantProfile: user.tenantProfile ?? { visibleToLandlords: false },
    walletBalanceNGN: user.walletBalanceNGN ?? 0,
    referralCode: user.referralCode ?? null,
    ratingAverage: user.ratingAverage ?? null,
    ratingCount: user.ratingCount ?? 0,
    staffBase: user.staffBase ?? null,
    savedListingIds: (user.savedListingIds ?? []).map((id) => id.toString()),
    createdAt: user.createdAt,
  };
}
