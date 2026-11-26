import { promises as dns } from "node:dns";
import { suggestEmailFix } from "@/lib/email-typos";

// Whether an email address's domain is set up to receive email at all (has MX records).
// "yahh.com" and "gmail.con" don't, so a verification email sent there could never arrive.
//
// Only a definite "no" blocks: if DNS is slow or failing, the address is allowed rather
// than turning a network hiccup into a failed signup.
export async function emailDomainAcceptsMail(email: string): Promise<boolean> {
  const domain = email.trim().split("@").pop()?.toLowerCase();
  if (!domain) return false;
  try {
    const records = await Promise.race([
      dns.resolveMx(domain),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 4000)),
    ]);
    // A single "." MX (RFC 7505) means the domain explicitly accepts no email.
    return records.some((record) => record.exchange && record.exchange !== ".");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // ENOTFOUND: the domain doesn't exist. ENODATA: it exists but has no mail servers.
    if (code === "ENOTFOUND" || code === "ENODATA") return false;
    return true;
  }
}

export type EmailProblem =
  | { code: "email_typo"; error: string; suggestion: string }
  | { code: "email_undeliverable"; error: string };

// The server-side gate for an address being saved to an account (signup, changing email).
// A likely typo needs the person to confirm it ("No, my email is correct" on the form);
// a domain that can't receive email is always refused.
export async function checkEmailAddress(email: string, typoConfirmed: boolean): Promise<EmailProblem | null> {
  const suggestion = suggestEmailFix(email);
  if (suggestion && !typoConfirmed) {
    return { code: "email_typo", error: `Did you mean ${suggestion}? Check your email address.`, suggestion };
  }
  if (!(await emailDomainAcceptsMail(email))) {
    return { code: "email_undeliverable", error: "This email address can't receive emails — check it for typos." };
  }
  return null;
}
