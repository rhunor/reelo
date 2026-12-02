import { cookies, headers } from "next/headers";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, translator, type Locale } from "@/lib/i18n/dictionaries";

// The mobile app has no cookie jar, so it names its language in this header instead.
// Browsers never send it (unlike Accept-Language), so the website still follows the cookie only.
export const LOCALE_HEADER = "x-reallow-locale";

export async function getLocale(): Promise<Locale> {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value ?? (await headers()).get(LOCALE_HEADER);
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

export async function getT() {
  return translator(await getLocale());
}
