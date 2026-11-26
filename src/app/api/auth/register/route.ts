import { NextResponse } from "next/server";
import { isStrongPassword, PASSWORD_POLICY_MESSAGE } from "@/lib/password-policy";
import { HEARD_ABOUT_OPTIONS, type HeardAboutSource } from "@/lib/acquisition";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { getCollections } from "@/lib/db";
import { generateEmailVerificationToken, sendVerificationEmail } from "@/lib/email";
import { generateReferralCode } from "@/lib/referrals";
import { notifyAdmins, notifyWelcome } from "@/lib/notifications";
import { issueSignupLogin } from "@/lib/login-codes";
import { checkEmailAddress } from "@/lib/email-domain";
import { looksLikeName } from "@/lib/email-typos";

// No human fills out this form in under 3 seconds — a submission that fast is almost
// certainly a bot that never actually rendered the page. Paired with the `website`
// honeypot check below; neither needs a third-party CAPTCHA key.
const MIN_SUBMIT_MS = 3000;

const NAME_MESSAGE = "Names can only contain letters — put your email address in the email box.";

const registerSchema = z
  .object({
    // An "@" or digits in a name is almost always an email typed into the wrong box.
    firstName: z.string().trim().min(1).refine(looksLikeName, NAME_MESSAGE),
    lastName: z.string().trim().min(1).refine(looksLikeName, NAME_MESSAGE),
    otherNames: z.string().trim().refine(looksLikeName, NAME_MESSAGE).optional(),
    email: z.string().trim().email(),
    // Set when the form flagged a likely typo and the person chose "No, my email is correct".
    emailTypoConfirmed: z.boolean().optional(),
    phone: z.string().min(7),
    password: z.string().refine(isStrongPassword, PASSWORD_POLICY_MESSAGE),
    confirmPassword: z.string().min(8),
    intents: z
      .array(z.enum(["renting_out", "selling", "renting", "buying", "prefer_not_to_say"]))
      .min(1)
      // "Prefer not to say" can't be combined with real answers.
      .refine((list) => !list.includes("prefer_not_to_say") || list.length === 1, "Choose \"Prefer not to say\" on its own"),
    termsAccepted: z.union([z.literal("true"), z.literal(true)]),
    newsletterOptIn: z.union([z.literal("true"), z.literal(true), z.literal("false"), z.literal(false)]).optional(),
    website: z.string().optional(),
    formRenderedAt: z.number().optional(),
    ref: z.string().optional(),
    heardAbout: z.enum(HEARD_ABOUT_OPTIONS.map((o) => o.value) as [HeardAboutSource, ...HeardAboutSource[]], {
      message: "Tell us how you heard about Reallow",
    }),
    heardAboutDetail: z.string().trim().max(120).optional(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  });

export async function POST(request: Request) {
  const body = await request.json();
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }

  // Honeypot tripped, or submitted faster than a human could — reject with the same
  // generic error a real validation failure would give, so a bot learns nothing.
  if (parsed.data.website || (parsed.data.formRenderedAt && Date.now() - parsed.data.formRenderedAt < MIN_SUBMIT_MS)) {
    return NextResponse.json({ error: "Registration failed" }, { status: 400 });
  }

  const { firstName, lastName, otherNames, email, phone, password, intents, newsletterOptIn, ref, heardAbout, heardAboutDetail } = parsed.data;

  // A mistyped address ("yahh.com") would never receive the verification email.
  const emailProblem = await checkEmailAddress(email, parsed.data.emailTypoConfirmed === true);
  if (emailProblem) return NextResponse.json(emailProblem, { status: 400 });
  // Every new account is a plain "user" — intents are kept for personalisation only.
  const role = "user" as const;
  const name = [firstName, otherNames, lastName].filter(Boolean).join(" ");
  const { users } = await getCollections();

  const existing = await users.findOne({ email: email.toLowerCase() });
  if (existing) {
    return NextResponse.json({ error: "Email already registered" }, { status: 409 });
  }
  const existingPhone = await users.findOne({ phone });
  if (existingPhone) {
    return NextResponse.json({ error: "Phone number already registered" }, { status: 409 });
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const now = new Date();
  const { token, expiresAt } = generateEmailVerificationToken();
  const referralCode = await generateReferralCode(firstName);

  // A code typed (or carried in from an invite link) must exist, so a typo doesn't quietly
  // cost the referrer their credit — the form asks the person to fix it or clear it.
  const refCode = ref?.trim().toUpperCase();
  const referrer = refCode ? await users.findOne({ referralCode: refCode }) : null;
  if (refCode && !referrer) {
    return NextResponse.json({ error: "That referral code doesn't exist", code: "invalid_ref" }, { status: 400 });
  }

  const { insertedId } = await users.insertOne({
    role,
    intents,
    name,
    firstName,
    lastName,
    otherNames,
    email: email.toLowerCase(),
    phone,
    passwordHash,
    nin: { status: "unverified" },
    verifiedBadge: false,
    termsAcceptedAt: now,
    termsVersion: "2026-10-17",
    newsletterOptIn: newsletterOptIn === "false" || newsletterOptIn === false ? false : true,
    emailVerified: false,
    emailVerificationToken: token,
    emailVerificationTokenExpiresAt: expiresAt,
    referralCode,
    heardAbout: { source: heardAbout, ...(heardAboutDetail ? { detail: heardAboutDetail } : {}) },
    ...(referrer ? { referredBy: referrer._id } : {}),
    walletBalanceNGN: 0,
    createdAt: now,
    updatedAt: now,
  });

  await notifyWelcome(insertedId, firstName);
  await notifyAdmins("New sign-up", `${name} just created a Reallow account${referrer ? " (referred)" : ""}.`, `/dashboard/admin/users/${insertedId}`);
  await sendVerificationEmail(email.toLowerCase(), token);

  // Lets the page sign the new account straight in, once, without an emailed code.
  const signupToken = await issueSignupLogin(insertedId);
  return NextResponse.json({ success: true, signupToken });
}
