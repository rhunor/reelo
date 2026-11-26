// Catches mistyped email providers ("yahh.com", "gmial.com", "gmail.con") before an account
// is created with an address that can never receive its verification email. Typo domains
// are often real, squatted websites — some even accept mail — so checking the domain
// exists isn't enough on its own (see emailDomainAcceptsMail in email-domain.ts).
//
// Used by the forms (to suggest the fix as the person types) and by the API routes (so a
// typo can't get through without the person confirming their address is right).

// Providers most Reallow users are on. An address on one of these exactly is never flagged.
const PROVIDERS = [
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.uk",
  "ymail.com",
  "rocketmail.com",
  "outlook.com",
  "hotmail.com",
  "hotmail.co.uk",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "protonmail.com",
  "proton.me",
  "mail.com",
  "gmx.com",
  "zoho.com",
  "yandex.com",
];

// Edit distance counting a swap of two neighbouring letters as one edit ("gmial" → "gmail").
function distance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
      }
    }
  }
  return d[a.length]![b.length]!;
}

// The corrected address when the domain is one or two keystrokes away from a common
// provider, e.g. "chimos65@yahh.com" → "chimos65@yahoo.com". Null when it looks fine.
export function suggestEmailFix(email: string): string | null {
  const value = email.trim();
  const at = value.lastIndexOf("@");
  if (at < 1) return null;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1).toLowerCase();
  if (!domain || PROVIDERS.includes(domain)) return null;

  let best: string | null = null;
  let bestDistance = Infinity;
  for (const provider of PROVIDERS) {
    const dist = distance(domain, provider);
    if (dist < bestDistance) {
      best = provider;
      bestDistance = dist;
    }
  }
  // Two edits is a typo for a long domain; for a short one it could be a different real
  // provider, so only one edit counts there.
  const limit = domain.length >= 8 ? 2 : 1;
  return best && bestDistance <= limit ? `${local}@${best}` : null;
}

// Names are letters (plus spaces, hyphens and apostrophes) — an "@" or digits means
// something else, usually an email address, was typed into a name field.
export function looksLikeName(value: string): boolean {
  return !/[@\d]/.test(value);
}
