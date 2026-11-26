"use client";

import { useI18n } from "@/components/i18n-provider";
import { suggestEmailFix } from "@/lib/email-typos";

// "Did you mean chimos65@yahoo.com?" under an email field when the provider looks mistyped.
// The person either takes the fix or confirms their address is right; until they do, the
// form won't submit (and the API refuses it too — see checkEmailAddress).
export function EmailTypoHint({
  email,
  confirmed,
  onUse,
  onConfirm,
}: {
  email: string;
  confirmed: boolean;
  onUse: (fixed: string) => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  const suggestion = suggestEmailFix(email);
  if (!suggestion || confirmed) return null;
  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
      <p>{t("auth.emailTypo", { suggestion })}</p>
      <div className="mt-1.5 flex flex-wrap gap-3">
        <button type="button" onClick={() => onUse(suggestion)} className="font-medium text-clay hover:underline">
          {t("auth.emailTypoUse")}
        </button>
        <button type="button" onClick={onConfirm} className="text-foreground/70 hover:underline">
          {t("auth.emailTypoKeep")}
        </button>
      </div>
    </div>
  );
}

// Whether a typed address still needs the person's attention before it can be submitted.
export function emailNeedsCheck(email: string, confirmedFor: string | null): boolean {
  return Boolean(suggestEmailFix(email)) && confirmedFor !== email.trim();
}
