import type { ObjectId } from "mongodb";

// "staff" is Reallow's field agents — the people who physically visit a property to
// verify it, or meet a tenant for a paid inspection. Distinct from "admin" (decisions)
// and "support" (tickets). Like both of those, a "staff" account can't transact as a
// customer — see isStaffRole in src/lib/roles.ts.
// "user" is every ordinary account — one account can rent, buy, let and sell. "tenant" and
// "landlord" are legacy values from before that, still found on older records and treated
// exactly like "user" everywhere (see isCustomerRole in src/lib/roles.ts and
// scripts/migrate-roles-to-user.mjs, which converts them).
export type UserRole = "user" | "admin" | "support" | "staff" | "tenant" | "landlord";

export type VerificationStatus = "unverified" | "pending" | "verified" | "failed";

// Optional, tenant-controlled information a tenant can choose to surface to a landlord
// (via Reallow — never directly) to strengthen their case for a listing. Everything here
// is opt-in: `visibleToLandlords` is off by default, and nothing here should ever encode
// a protected characteristic — this is background/affordability context the tenant
// chooses to share, not a screening questionnaire Reallow imposes.
export interface TenantProfile {
  occupation?: string;
  employer?: string;
  monthlyIncomeNGN?: number;
  householdSize?: number;
  hasPets?: boolean;
  aboutMe?: string;
  visibleToLandlords: boolean;
}

// Who this user is, for KYC/payout purposes — deliberately separate from TenantProfile
// above, which is about what a tenant shares with a landlord for one specific listing
// candidacy. This is role-agnostic (landlords fill it in too) and feeds identity/payout
// matching, not landlord matching.
export interface UserProfile {
  // "YYYY-MM-DD". Never shown to other users.
  dateOfBirth?: string;
  occupation?: string;
  maritalStatus?: string;
  religion?: string;
  employmentStatus?: "student" | "self_employed" | "employed" | "prefer_not_to_say";
  gender?: string;
  stateOfOrigin?: string;
  // Never toggle-able to public — same treatment as bankDetails, collected for KYC/service
  // purposes only.
  presentAddress?: string;
  profilePictureUrl?: string;
  occupationVisible?: boolean;
  maritalStatusVisible?: boolean;
  religionVisible?: boolean;
  employmentStatusVisible?: boolean;
  genderVisible?: boolean;
  stateOfOriginVisible?: boolean;
  profilePictureVisible?: boolean;
}

export interface User {
  _id?: ObjectId;
  role: UserRole;
  // What the user said they're using Reallow for at signup (see src/lib/intents.ts) —
  // multi-select, purely for personalization/copy. `role` above (derived from this at
  // signup) remains the single field that actually gates dashboards/permissions.
  intents?: string[];
  name: string;
  firstName?: string;
  lastName?: string;
  otherNames?: string;
  email: string;
  phone?: string;
  // Optional second number Reallow can try if `phone` doesn't connect. Not unique.
  alternatePhone?: string;
  passwordHash?: string;
  // Sign-in one-time code (only its hash), emailed after the password is checked.
  loginCode?: { hash: string; expiresAt: Date; attempts: number; sentAt: Date };
  // Lets the brand-new account sign straight in after registering, without a code.
  signupLogin?: { hash: string; expiresAt: Date };
  // "Forgot password" link (only its hash).
  passwordReset?: { hash: string; expiresAt: Date; sentAt: Date };
  nin: {
    status: VerificationStatus;
    provider?: "youverify" | "prembly" | "smile_id" | "dojah";
    verifiedAt?: Date;
    // When the person agreed to the check (the verify form's consent box).
    consentAt?: Date;
    // The actual verified number — never stored before this, needed to enforce "no two
    // accounts share a NIN" (see the uniqueness check in api/kyc/verify-nin/route.ts).
    // Treated exactly like bankDetails: never exposed via any API response or visibility
    // toggle.
    value?: string;
  };
  // Optional so existing users predating BVN verification don't break — treated as
  // "unverified" wherever read. See src/lib/kyc.ts recomputeVerifiedBadge: verifiedBadge
  // requires NIN and BVN both verified, not NIN alone.
  // The other choice on the verify form, alongside NIN (see recomputeVerifiedBadge). Old
  // results without consentAt predate that and don't count towards the badge.
  bvn?: {
    status: VerificationStatus;
    provider?: "youverify" | "prembly" | "smile_id" | "dojah";
    verifiedAt?: Date;
    consentAt?: Date;
    value?: string;
  };
  // Legacy: was the alternative to NIN before BVN replaced it. Verified licences still count
  // for the badge; new ones aren't collected.
  driversLicence?: {
    status: VerificationStatus;
    provider?: "dojah" | "youverify";
    verifiedAt?: Date;
    consentAt?: Date;
    value?: string;
  };
  // Never exposed via any "public" visibility toggle — collected for KYC/payout name
  // matching only. Reallow won't pay out to a name that doesn't match across NIN/BVN/bank.
  bankDetails?: {
    accountName?: string;
    accountNumber?: string;
    bankName?: string;
  };
  verifiedBadge: boolean;
  // When this account's recent paid ID lookups (Youverify) were made — capped per day in
  // src/lib/kyc.ts so repeated attempts can't run up the bill. Only the latest few are kept.
  idLookups?: Date[];
  // Unset/"active" means active — only ever set to "banned" by an admin action (see
  // banUser in dashboard/admin/actions.ts), checked at login in src/auth.ts.
  status?: "active" | "banned" | "deleted";
  // Set when an admin deletes the account (see lib/account-deletion.ts) — the record is
  // then just a "Deleted user" placeholder so old agreements and payments still resolve.
  deletedAt?: Date;
  deletedBy?: ObjectId;
  bannedAt?: Date;
  bannedBy?: ObjectId;
  bannedReason?: string;
  // Answer to "How did you hear about us?" at signup (see src/lib/acquisition.ts).
  heardAbout?: { source: string; detail?: string };
  // Where a property owner's share of rent/sale payments settles: a bank account Paystack
  // confirmed belongs to them, registered as a Paystack subaccount. Required before anyone
  // can pay them through Reallow (see lib/payout-account.ts).
  payoutAccount?: {
    bankCode: string;
    bankName: string;
    accountNumber: string;
    accountName: string;
    subaccountCode: string;
    verifiedAt: Date;
  };
  // Field staff / support: the city they work from (one of SUPPORTED_STATES' values).
  // Also set for an admin who does field visits too (fieldStaff below).
  staffBase?: "Abuja" | "Port Harcourt" | "Warri";
  // An admin who also works as field staff — keeps every admin power, and is counted with
  // the field team (Field staff list, field dashboard for their city). Only meaningful on
  // role "admin"; a plain field-staff account is role "staff".
  fieldStaff?: boolean;
  // Internal remarks Reallow admins leave on an account — never shown to the user.
  adminNotes?: Array<{ body: string; by: ObjectId; byName?: string; at: Date }>;
  termsAcceptedAt?: Date;
  termsVersion?: string;
  newsletterOptIn?: boolean;
  emailVerified?: boolean;
  emailVerificationToken?: string;
  emailVerificationTokenExpiresAt?: Date;
  profile?: UserProfile;
  tenantProfile?: TenantProfile;
  ratingAverage?: number;
  ratingCount?: number;
  // Referral program (see src/lib/referrals.ts) — every account gets a code. walletBalanceNGN
  // goes up via an admin-approved ReferralCommission or a Paystack-confirmed wallet top-up,
  // and down via a paid WithdrawalRequest or a payment made from the wallet (see
  // src/lib/wallet.ts — always an atomic conditional decrement). The commission rate itself
  // is deliberately never exposed anywhere client-facing — see referrals.ts.
  referralCode?: string;
  referredBy?: ObjectId;
  walletBalanceNGN?: number;
  // "Save for later" on listings — see api/listings/[id]/save.
  savedListingIds?: ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

export type ListingType = "rent" | "sale";

// A listing only becomes publicly visible once an admin approves it, which can only
// happen after the landlord has paid for and Reallow has carried out the in-person
// verification inspection (see ListingVerification below).
export type ListingStatus =
  | "draft"
  | "pending_verification"
  | "published"
  | "rejected"
  | "rented"
  | "sold"
  | "archived";

export interface ListingVerification {
  feeNGN: number;
  paymentReference?: string;
  paidAt?: Date;
  scheduledFor?: Date;
  // Set when the Reallow inspector actually arrives on site to carry out the in-person
  // verification visit — captured via the browser Geolocation API, compared against the
  // listing's own coordinates as a lightweight fraud check (see lib/geo.ts).
  checkedInAt?: Date;
  checkedInBy?: ObjectId;
  checkedInLocation?: { lat: number; lng: number };
  reviewedBy?: ObjectId;
  reviewedAt?: Date;
  rejectionReason?: string;
  // Set once the landlord has confirmed (in-app) the inspection date/time Reallow set
  // after calling them — a deliberate extra step so nothing gets locked in from a phone
  // call alone. Reset to false whenever admin changes scheduledFor (see scheduleInspection).
  landlordConfirmed?: boolean;
  // The landlord's answer to the scheduled time — "declined" means they need a different
  // time and Reallow should call them back. Reset whenever scheduledFor changes.
  landlordResponse?: "confirmed" | "declined";
  landlordRespondedAt?: Date;
  // The field agent's checklist for this visit (see src/app/dashboard/staff/page.tsx) —
  // all default false/unset. The actual media they capture gets appended straight onto
  // Property.photoUrls/videoUrls, since that media *is* the listing's verification media.
  tasks?: {
    videoOfProperty: boolean;
    videoOfRoad: boolean;
    photos: boolean;
  };
  // The field agent's write-up after the visit — what admin reads before approving.
  // Internal only: never shown to the landlord or the public.
  agentReport?: VisitReport;
}

export interface VisitReport {
  condition: "matches" | "minor_differences" | "does_not_match";
  rating?: number; // 1–5, the agent's overall rating of the visit
  comments: string;
  narration: string;
  photoUrls: string[]; // the property
  videoUrls?: string[];
  roadPhotoUrls?: string[]; // the road / approach to the property
  roadVideoUrls?: string[];
  submittedAt: Date;
  submittedBy: ObjectId;
  submittedByName?: string;
}

export interface PropertyDimensions {
  length: number;
  width: number;
  unit: "ft" | "m";
}

export interface Property {
  _id?: ObjectId;
  landlordId: ObjectId;
  title: string;
  description?: string;
  listingType: ListingType;
  propertyType: string;
  priceNGN: number;
  // Internally still "depositNGN" to avoid a data migration — every UI surface labels this
  // "Caution fee": refundable, held by Reallow, capped at CAUTION_FEE_CAP_RATE (see
  // src/lib/fees.ts) of annual rent regardless of what a landlord tries to enter.
  depositNGN?: number;
  // New, optional, uncapped — an additional estate/service charge on top of rent.
  estateChargeNGN?: number;
  // Per-listing minimum tenancy length in months. Falls back to the platform floor
  // (MINIMUM_LEASE_TERM_MONTHS in src/lib/listing-verification.ts) when unset.
  minimumTermMonths?: number;
  // Legacy — landlords used to set rules on the listing. Reallow now enters house rules
  // itself when drafting the tenancy agreement (Agreement.terms.houseRules), so nothing
  // writes this anymore; only read as a fallback for older agreements.
  dealBreakers?: string[];
  // Collected for Reallow's own in-person verification visit only — never rendered on the
  // public listing page. Distinct from `location`, which is the closed-dropdown
  // district/coordinates every other feature (map, search, fees) actually relies on.
  fullAddress?: string;
  location: {
    state: string;
    city: string;
    area?: string;
    coordinates?: [number, number];
  };
  bedrooms?: number;
  bathrooms?: number;
  furnishing?: "furnished" | "semi_furnished" | "unfurnished";
  // A tenancy/sale agreement document Reallow uploaded for this property (admin → listings).
  // Used as the agreement for every payment requested on it from then on.
  agreementDocument?: { url: string; name: string; uploadedAt: Date; uploadedBy: ObjectId };
  // Plot/floor size. Required for land and for anything for sale; optional for rentals
  // (see dimensionsRequired in src/lib/property-types.ts).
  dimensions?: PropertyDimensions;
  // Sale listings of buildings only — see COMPLETION_STATUSES in src/lib/property-types.ts.
  completionStatus?: "completed" | "under_construction" | "carcass"; // "carcass": legacy, shown as under construction
  amenities: string[];
  photoUrls: string[];
  videoUrls: string[];
  // Free text the landlord writes describing who they're looking for (e.g. "working
  // professional, no pets, minimum 2-year stay"). Deliberately free-form rather than a
  // structured set of tenant attributes, so this can't become a checkbox list of
  // protected characteristics to filter on.
  tenantPreferences?: string;
  status: ListingStatus;
  // Set when Reallow takes a listing off the site (status "archived") — by hand, or because
  // the owner's account was blocked. previousStatus is what "Make visible" / unblocking
  // restores.
  // While one applicant is at Paystack checkout, nobody else can start paying for the
  // property — a split payment can't be clawed back from the owner, so two payments must
  // never both go through. Expires on its own if they abandon checkout.
  paymentLock?: { agreementId: ObjectId; until: Date };
  takenDown?: {
    at: Date;
    by?: ObjectId;
    // "owner_unlisted": the owner took it off the market themselves (they can relist it).
    // "owner_deleted": the owner's account was deleted — it never comes back.
    reason: "admin" | "owner_blocked" | "owner_unlisted" | "owner_deleted";
    note?: string;
    previousStatus: ListingStatus;
  };
  verification: ListingVerification;
  viewsCount: number;
  savesCount: number;
  inquiriesCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export type InspectionStatus = "requested" | "pending_response" | "confirmed" | "completed" | "cancelled";

export interface InspectionBooking {
  _id?: ObjectId;
  listingId: ObjectId;
  landlordId: ObjectId;
  tenantId: ObjectId;
  ticketId?: ObjectId;
  // Only set once a time is actually confirmed — before that, see `proposedTime` below.
  scheduledFor?: Date;
  // The time currently on the table and who put it there — either party can accept it
  // (→ status "confirmed", scheduledFor = proposedTime) or counter with a new one (updates
  // proposedTime, flips proposedBy to themselves, stays "pending_response"). Created by the
  // Paystack webhook on confirmed payment, seeded from the tenant's checkout-time pick.
  proposedTime?: Date;
  proposedBy?: "landlord" | "tenant";
  status: InspectionStatus;
  // Location-priced (src/lib/fees.ts) — covers Reallow's agent physically travelling to
  // the property. Only ever created by the Paystack webhook, on confirmed payment. Older
  // bookings created before this flow existed won't have these — treat as free/legacy.
  feeNGN?: number;
  transactionId?: ObjectId;
  createdAt: Date;
}

export type MeetingKind = "inspection" | "meeting";
// "awaiting_payment": the applicant proposed a time but hasn't paid the inspection fee yet,
// so the request hasn't been sent to the landlord.
export type MeetingStatus = "awaiting_payment" | "pending" | "confirmed" | "declined" | "cancelled" | "completed";

// A meeting between a landlord and an applicant they've approved (see
// SupportTicket.landlordDecision) — booked from the dashboard's Meetings window by either
// side. Whoever didn't propose the current time can accept it, decline, or suggest another
// (which flips proposedBy). An "inspection" is additionally attended by Reallow's agent and
// carries a location-priced fee the applicant pays once the time is agreed; it only goes
// ahead once paidAt is set. Separate from the older InspectionBooking (pay-first) records,
// which are still read for history.
export interface Meeting {
  _id?: ObjectId;
  ticketId: ObjectId;
  listingId: ObjectId;
  landlordId: ObjectId;
  tenantId: ObjectId;
  kind: MeetingKind;
  status: MeetingStatus;
  proposedTime: Date;
  proposedBy: "landlord" | "tenant";
  scheduledFor?: Date;
  feeNGN?: number;
  // VAT on feeNGN, set when the meeting is booked; the applicant pays feeNGN + vatNGN
  // (meetingAmountDue). Absent on meetings booked before VAT was added.
  vatNGN?: number;
  paidAt?: Date;
  paymentMethod?: "wallet" | "card";
  transactionId?: ObjectId;
  // The applicant is paying to accept the landlord's proposed time — confirm once paid.
  acceptOnPayment?: boolean;
  // Fee refunded because the meeting was cancelled — to their card through Paystack
  // ("card"), or, for a fee paid from an old wallet balance, back to that balance.
  refundedAt?: Date;
  refundedVia?: "card" | "wallet";
  refundFailed?: boolean;
  // A declined meeting's paid fee moved on to the rescheduled meeting (no second charge).
  feeCarriedTo?: ObjectId;
  cancelledBy?: "landlord" | "tenant" | "reallow";
  respondedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// What a user thought of a past calendar entry — a negotiated Meeting, an older
// InspectionBooking, or a landlord's listing-verification visit. One per user per entry.
// Read by Reallow on /dashboard/admin/feedback; never shown to the other party.
export type FeedbackTargetType = "meeting" | "inspection_booking" | "verification";

// One page view from a visitor who accepted analytics cookies. No IP address is stored —
// only the coarse location Vercel derives from it.
export interface AnalyticsEvent {
  _id?: ObjectId;
  visitorId: string;
  sessionId: string;
  newSession: boolean;
  userId?: ObjectId;
  path: string;
  // utm_source, else the referring site's host, else "Direct".
  source: string;
  referrer?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  device: "mobile" | "tablet" | "desktop";
  browser?: string;
  country?: string;
  region?: string;
  city?: string;
  language?: string;
  createdAt: Date;
}

// A visitor's answer to the cookie banner — counted (anonymously) on the analytics page.
export interface ConsentEvent {
  _id?: ObjectId;
  choice: "all" | "essential";
  device: "mobile" | "tablet" | "desktop";
  createdAt: Date;
}

// A mass email sent from Admin → Email users.
export type EmailAudience = "newsletter" | "all" | "owners" | "applicants" | "staff";

export interface EmailCampaign {
  _id?: ObjectId;
  subject: string;
  message: string;
  buttonLabel?: string;
  buttonUrl?: string;
  audience: EmailAudience;
  verifiedOnly: boolean;
  recipients: number;
  sent: number;
  failed: number;
  sentBy: ObjectId;
  sentByName?: string;
  createdAt: Date;
}

// "Not finding what you want?" — someone asks Reallow's agents to find them a property.
// Worked through on /dashboard/admin/requests.
export type PropertyRequestStatus = "new" | "in_progress" | "matched" | "closed";

export interface PropertyRequest {
  _id?: ObjectId;
  userId?: ObjectId; // signed-in requester; guests leave name/phone instead
  name: string;
  phone?: string;
  email?: string;
  listingType: "rent" | "sale";
  propertyType: string;
  state: string;
  city?: string; // district; empty = anywhere in the state
  maxBudgetNGN?: number;
  bedrooms?: number;
  details?: string;
  status: PropertyRequestStatus;
  adminNote?: string;
  handledBy?: ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface MeetingFeedback {
  _id?: ObjectId;
  userId: ObjectId;
  targetType: FeedbackTargetType;
  targetId: ObjectId;
  listingId?: ObjectId;
  rating: number;
  tags: string[];
  comment?: string;
  // Field staff's inspection report: supporting photos taken at the visit (the comment
  // holds their notes). Staff can update their report, so updatedAt is set on edits.
  photoUrls?: string[];
  createdAt: Date;
  updatedAt?: Date;
}

export type AgreementStatus =
  | "draft"
  | "sent"
  | "signed_by_landlord"
  | "signed_by_tenant"
  | "fully_signed"
  // Payment requests: another applicant for the same property paid first, or the
  // landlord withdrew the request.
  | "superseded"
  | "cancelled";

// Payments are split by Paystack at the point of payment (see lib/paystack.ts): the owner's
// share settles straight to their subaccount, so a completed payment goes directly to
// "paid_out_to_landlord" with settledVia "paystack_split".
// "paid_to_reallow": legacy — payments made before the split, which landed in Reallow's
// account and were transferred to the owner by hand ("Mark paid out" in admin).
// "refunded": paid at the same moment another applicant's payment completed — refunded to
// their card through Paystack. "refunded_to_wallet": the legacy version of that.
export type AgreementPaymentStatus =
  | "unpaid"
  | "paid_to_reallow"
  | "paid_out_to_landlord"
  | "refunded"
  | "refunded_to_wallet";

export interface AgreementPayment {
  status: AgreementPaymentStatus;
  amountNGN?: number;
  reference?: string;
  paidAt?: Date;
  payoutAt?: Date;
  payoutBy?: ObjectId;
  // "paystack_split": the owner's share settled straight to their Paystack subaccount.
  settledVia?: "paystack_split";
  // The owner's subaccount the payment was split to.
  subaccountCode?: string;
  // A refund sent back through Paystack, and whether Paystack accepted it ("failed" means an
  // admin has to sort it out — they're notified).
  cardRefund?: { status: "requested" | "failed"; at: Date; error?: string };
  // Legacy — from when Reallow held caution fees and refunded them itself. It no longer
  // does (the caution fee goes to the landlord with the rent), so nothing writes these
  // anymore; kept only so older agreement records still type-check.
  refundStatus?: "eligible" | "refunded";
  refundAmountNGN?: number;
  refundedAt?: Date;
  refundedBy?: ObjectId;
}

export interface Agreement {
  _id?: ObjectId;
  // "sale" agreements (a property for sale) carry the price in terms.rentNGN and no
  // caution fee/lease; missing = "tenancy" (every agreement before sales existed).
  kind?: "tenancy" | "sale";
  // Set when the landlord created this by requesting payment from an applicant.
  ticketId?: ObjectId;
  // An agreement document Reallow uploaded for this property (snapshotted from the listing
  // when payment was requested) — shown to the tenant in place of the generated text.
  document?: { url: string; name: string };
  paymentRequestedAt?: Date;
  listingId: ObjectId;
  landlordId: ObjectId;
  tenantId: ObjectId;
  templateVersion: string;
  terms: {
    rentNGN: number; // annual rent — or the sale price on a sale agreement
    depositNGN: number;
    listingType?: "rent" | "sale";
    estateChargeNGN?: number;
    // Captured from the source listing at creation. (Once used to pick a per-city fee rate;
    // the service charge is now flat, so this is informational.)
    state?: string;
    // Reallow's service-charge rate at creation time, so a later rate change never alters
    // an existing agreement. Older agreements fall back to the current rent rate.
    serviceChargeRate?: number;
    // VAT rate on the service charge at creation time (same reason as above).
    vatRate?: number;
    leaseStart: Date;
    leaseEndOrTermMonths: number | Date;
    // Free-text additional terms on top of the standard clauses in the generated document
    // (src/components/tenancy-agreement-document.tsx). May be empty.
    responsibilities: string;
    // Snapshotted from the listing/users at creation so a later listing edit or name change
    // can't silently alter what was signed. Optional: agreements created before these
    // existed fall back to live lookups.
    houseRules?: string[];
    propertyAddress?: string;
    propertyDescription?: string;
    landlordName?: string;
    tenantName?: string;
  };
  status: AgreementStatus;
  signatures: Array<{
    party: "landlord" | "tenant";
    signedAt: Date;
    signatureHash: string;
    ipAddress: string;
    // The name the party typed to sign. Optional: signatures from before this was stored
    // only have it folded into signatureHash.
    fullName?: string;
  }>;
  payment: AgreementPayment;
  // Either party can end the tenancy on their end at any time; the caution fee only
  // becomes refund-eligible once both have. Renewing/continuing past the lease term is
  // between the two of them — Reallow doesn't need to know unless one side terminates.
  terminatedByLandlord?: boolean;
  terminatedByLandlordAt?: Date;
  terminatedByTenant?: boolean;
  terminatedByTenantAt?: Date;
  pdfUrl?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type TransactionType =
  | "rent"
  | "deposit"
  | "estate_charge"
  | "platform_commission"
  | "vat"
  | "legal_fee"
  | "listing_verification"
  | "inspection_fee"
  | "caution_fee_refund"
  | "inspection_fee_refund"
  | "sale_price"
  | "payment_refund"
  | "wallet_funding";
export type TransactionStatus = "pending" | "success" | "failed" | "refunded";

export interface Transaction {
  _id?: ObjectId;
  type: TransactionType;
  amountNGN: number;
  commissionNGN?: number;
  payerId: ObjectId;
  payeeId?: ObjectId;
  listingId?: ObjectId;
  agreementId?: ObjectId;
  // "wallet" = paid from the user's Reallow wallet balance rather than a card.
  provider: "paystack" | "flutterwave" | "wallet";
  providerReference: string;
  meetingId?: ObjectId;
  status: TransactionStatus;
  createdAt: Date;
}

// A pending referral payout — created when a referred user's agreement payment
// completes (see the paystack webhook), but never credited to the referrer's wallet
// until an admin approves it (see approveReferralCommission in
// dashboard/admin/actions.ts). This manual gate is deliberate, not a formality.
export interface ReferralCommission {
  _id?: ObjectId;
  referrerId: ObjectId;
  referredUserId: ObjectId;
  agreementId: ObjectId;
  amountNGN: number;
  rateApplied: number;
  status: "pending" | "approved" | "rejected";
  createdAt: Date;
  approvedAt?: Date;
  approvedBy?: ObjectId;
}

// A user's request to move their wallet balance out to their bank account — same manual,
// admin-marks-it-paid pattern as markAgreementPaidOut/refundCautionFee; nothing here moves
// money itself, the transfer happens out-of-band.
export interface WithdrawalRequest {
  _id?: ObjectId;
  userId: ObjectId;
  amountNGN: number;
  status: "pending" | "paid" | "rejected";
  createdAt: Date;
  paidAt?: Date;
  paidBy?: ObjectId;
}

export interface ListingReview {
  _id?: ObjectId;
  listingId: ObjectId;
  // Reviews are gated on `Agreement.payment.status !== "unpaid"` (see api/reviews/route.ts) —
  // rent & deposit actually paid to Reallow, not just both signatures — since that's the real
  // "completed transaction" signal now that the payment lifecycle is built.
  agreementId: ObjectId;
  fromUserId: ObjectId;
  fromRole: "tenant" | "landlord";
  toUserId: ObjectId;
  rating: number;
  comment?: string;
  createdAt: Date;
}

export type TicketStatus = "open" | "in_progress" | "resolved";

// Landlords and tenants never contact each other directly — every inquiry, dispute, or
// coordination need (property questions, inspection scheduling, etc.) goes through a
// ticket addressed to Reallow's support/admin side. `listingId` is set when a ticket
// was opened from a specific listing (e.g. a tenant asking about it); omitted for
// general support requests.
export interface SupportTicket {
  _id?: ObjectId;
  userId: ObjectId;
  userRole: "user" | "tenant" | "landlord";
  listingId?: ObjectId;
  // The contact-form topic (see src/lib/faqs.ts) for general messages.
  topic?: string;
  subject: string;
  status: TicketStatus;
  // Set when Reallow replies and cleared when the user opens the conversation — drives the
  // unread badge on "Messages to Reallow".
  unreadReplyForUser?: boolean;
  assignedTo?: ObjectId;
  // A landlord-scoped listing inquiry doubles as a "candidate" — see
  // /dashboard/landlord/candidates. landlordPreferred/-At are kept for backward
  // compatibility with tickets created before landlordDecision existed — every new read
  // site treats `landlordPreferred: true` as `landlordDecision: "approved"`.
  landlordPreferred?: boolean;
  landlordPreferredAt?: Date;
  // The real approve/decline decision on a tenant's interest in this listing. Approving
  // unlocks booking a paid physical inspection (see InspectionBooking); declining ends it
  // there — still no direct landlord<->tenant contact either way.
  landlordDecision?: "approved" | "declined";
  landlordDecisionAt?: Date;
  // The applicant withdrew this application (they can apply again, which clears it).
  withdrawnAt?: Date;
  messages: Array<{
    senderId: ObjectId;
    senderRole: UserRole;
    body: string;
    createdAt: Date;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

// A tenant's search criteria, persisted whenever it returns zero listings — this is both
// the record used to alert them later if a match appears, and the raw signal of unmet
// demand (which locations/types people search for that Reallow has no supply in).
export interface SavedSearch {
  _id?: ObjectId;
  userId: ObjectId;
  query: {
    state?: string;
    city?: string;
    listingType?: ListingType;
    propertyType?: string;
    maxPriceNGN?: number;
  };
  resultCountAtSearch: number;
  notifiedListingIds: ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

export type NotificationType =
  | "saved_search_match"
  | "ticket_new"
  | "ticket_reply"
  | "landlord_decision"
  | "listing_received"
  | "meeting_refunded"
  | "admin_activity"
  | "application_withdrawn"
  | "listing_unlisted"
  | "payment_requested"
  | "payment_superseded"
  | "payout_account_needed"
  | "property_paid"
  | "property_request"
  | "listing_approved"
  | "listing_rejected"
  | "verification_inspection_scheduled"
  | "verification_inspection_declined"
  | "inspection_time_proposed"
  | "inspection_time_confirmed"
  | "welcome"
  | "complete_profile"
  | "new_application"
  | "meeting_proposed"
  | "meeting_confirmed"
  | "meeting_declined"
  | "meeting_paid"
  | "wallet_funded"
  | "report_new"
  | "listing_status_changed"
  | "role_changed"
  | "id_review";

export type ReportTargetType = "user" | "listing";
export type ReportStatus = "open" | "reviewing" | "resolved" | "dismissed";

// Any authenticated user can report another user or a listing for misconduct or suspected
// misconduct — see src/components/report-button.tsx and the admin review queue at
// src/app/dashboard/admin/reports/page.tsx. Kept as one generic collection rather than
// separate "report a user"/"report a listing" models since the review workflow (open →
// reviewing → resolved/dismissed) is identical either way.
export interface Report {
  _id?: ObjectId;
  reporterId: ObjectId;
  targetType: ReportTargetType;
  targetId: ObjectId;
  reason: string;
  details?: string;
  status: ReportStatus;
  createdAt: Date;
  resolvedAt?: Date;
  resolvedBy?: ObjectId;
  // Reallow's internal notes on the investigation — never shown to the reporter.
  adminNote?: string;
}

export interface Notification {
  _id?: ObjectId;
  userId: ObjectId;
  type: NotificationType;
  title: string;
  body: string;
  listingId?: ObjectId;
  ticketId?: ObjectId;
  // Translation keys (+ values) so the notification shows in the reader's language;
  // title/body above are the English fallback for older notifications and emails.
  i18n?: { title: string; body: string; vars?: Record<string, string | number> };
  // Where tapping the notification goes. Older notifications don't have one — see
  // notificationHref in src/lib/notification-links.ts for the fallback.
  href?: string;
  read: boolean;
  createdAt: Date;
}

// One signed-in copy of the Reallow mobile app (see src/lib/mobile-tokens.ts). Only hashes of
// the refresh token are kept: the current one, and the one it replaced (briefly still
// accepted, in case the phone lost signal mid-refresh). Signing out sets revokedAt.
export interface MobileSession {
  _id?: ObjectId;
  userId: ObjectId;
  tokenHash: string;
  previousHash?: string;
  rotatedAt?: Date;
  expiresAt: Date;
  revokedAt?: Date;
  platform?: string;
  deviceName?: string;
  createdAt: Date;
  lastUsedAt: Date;
}

// A phone signed in to the Reallow app that can receive push notifications (Firebase Cloud
// Messaging). One per FCM token; removed when the app signs out or FCM says it's gone.
export interface PushDevice {
  _id?: ObjectId;
  userId: ObjectId;
  token: string;
  platform: "android" | "ios";
  // The app's language, so pushes arrive in it like the in-app list.
  locale?: string;
  createdAt: Date;
  updatedAt: Date;
}
