import { NextResponse } from "next/server";
import { DISTRICTS_BY_STATE, SUPPORTED_STATES } from "@/lib/locations";
import { COMPLETION_STATUSES, PROPERTY_TYPES, dimensionsRequired, propertyTypeFields, propertyTypeKey } from "@/lib/property-types";
import { CAUTION_FEE_CAP_RATE, MEETING_FEE_NGN, SERVICE_CHARGE_RATE, VAT_RATE, vatOn } from "@/lib/fees";
import { MINIMUM_LEASE_TERM_MONTHS } from "@/lib/listing-verification";
import { HEARD_ABOUT_OPTIONS } from "@/lib/acquisition";
import { INTENTS } from "@/lib/intents";
import { PASSWORD_RULES } from "@/lib/password-policy";
import { FAQ_TOPICS, topicLabel } from "@/lib/faqs";
import { FEEDBACK_TAGS, STAFF_FEEDBACK_TAGS } from "@/lib/feedback";
import { LOCALES } from "@/lib/i18n/locales";
import { SUPPORT_EMAIL, SUPPORT_PHONES } from "@/lib/contact-info";

// Everything fixed the app's forms and filters need, straight from the same src/lib constants
// the website uses — so a new district, property type or fee change reaches the app without
// an app update. No secrets: the MapTiler key is the website's public browser key.
export async function GET() {
  return NextResponse.json({
    states: SUPPORTED_STATES.map((s) => ({
      value: s.value,
      label: s.label,
      districts: DISTRICTS_BY_STATE[s.value].map((d) => ({ value: d.value, label: d.label, lng: d.coordinates[0], lat: d.coordinates[1] })),
    })),
    propertyTypes: PROPERTY_TYPES.map((type) => ({
      value: type,
      labelKey: propertyTypeKey(type),
      fields: propertyTypeFields(type),
      dimensionsRequired: { rent: dimensionsRequired(type, "rent"), sale: dimensionsRequired(type, "sale") },
    })),
    completionStatuses: COMPLETION_STATUSES,
    furnishing: ["furnished", "semi_furnished", "unfurnished"],
    fees: {
      serviceChargeRate: SERVICE_CHARGE_RATE,
      cautionFeeCapRate: CAUTION_FEE_CAP_RATE,
      meetingFeeNGN: MEETING_FEE_NGN,
      // VAT on Reallow's own fees (the service charge and the inspection fee) only.
      vatRate: VAT_RATE,
      meetingVatNGN: vatOn(MEETING_FEE_NGN),
      minimumLeaseTermMonths: MINIMUM_LEASE_TERM_MONTHS,
      withdrawalMinimumNGN: 3000,
    },
    // The two IDs the verify form offers (Youverify), as on /dashboard/verify-identity.
    idTypes: ["nin", "bvn"],
    heardAbout: HEARD_ABOUT_OPTIONS.map((o) => o.value),
    intents: INTENTS.map((i) => i.value),
    passwordRules: PASSWORD_RULES.map((r) => r.id),
    // englishLabel is the default subject of a message to Reallow (its team reads English).
    faqTopics: FAQ_TOPICS.map((topic) => ({ ...topic, englishLabel: topicLabel(topic.id) })),
    feedbackTags: { customer: FEEDBACK_TAGS, staff: STAFF_FEEDBACK_TAGS },
    locales: LOCALES.map((l) => ({ code: l.code, label: l.label })),
    support: { email: SUPPORT_EMAIL, phones: SUPPORT_PHONES },
    mapTilerKey: process.env.NEXT_PUBLIC_MAPTILER_KEY ?? null,
    webUrl: process.env.NEXT_PUBLIC_APP_URL ?? null,
    // Raise to force older app builds to update when the API changes incompatibly.
    minimumAppBuild: 1,
  });
}
