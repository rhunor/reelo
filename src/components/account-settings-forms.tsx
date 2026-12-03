"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { PasswordInput } from "@/components/password-input";
import { PasswordStrength } from "@/components/password-strength";
import { useI18n } from "@/components/i18n-provider";
import { EmailTypoHint, emailNeedsCheck } from "@/components/email-typo-hint";

const inputClass = "w-full rounded-lg border border-line bg-transparent px-3 py-2";

function useJsonSubmit(endpoint: string) {
  const { t } = useI18n();
  const fallbackError = t("common.somethingWrong");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(payload: unknown) {
    setError(null);
    setMessage(null);
    setLoading(true);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    setLoading(false);
    if (!res.ok) {
      setError(
        data?.code === "email_typo"
          ? t("auth.emailTypo", { suggestion: data.suggestion })
          : data?.code === "email_undeliverable"
            ? t("auth.emailUndeliverable")
            : (data?.error ?? fallbackError),
      );
      return null;
    }
    return data;
  }

  return { submit, error, message, setMessage, loading };
}

// The verification link expires after 24 hours, so an unverified person needs a way to
// get a fresh one (see POST /api/auth/resend-verification).
function ResendVerificationButton() {
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function resend() {
    setState("sending");
    setError(null);
    const res = await fetch("/api/auth/resend-verification", { method: "POST" }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!res?.ok) {
      setError(data?.error ?? t("common.somethingWrong"));
      setState("error");
      return;
    }
    setState("sent");
  }

  if (state === "sent") return <p className="mt-1 text-xs text-verified">{t("settings.verificationSent")}</p>;
  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={resend}
        disabled={state === "sending"}
        className="text-xs font-medium text-clay hover:underline disabled:opacity-50"
      >
        {state === "sending" ? t("common.pleaseWait") : t("settings.resendVerification")}
      </button>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

// Locked once their NIN or BVN is verified (see lib/account-name.ts).
export function NameSettingsForm({
  name,
  firstName,
  lastName,
  otherNames,
  locked,
}: {
  name: string;
  firstName?: string;
  lastName?: string;
  otherNames?: string;
  locked: boolean;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const { submit, error, message, setMessage, loading } = useJsonSubmit("/api/account/name");

  if (locked) {
    return (
      <div>
        <p className="mb-1 text-sm">{t("settings.name")}</p>
        <p className="font-medium">{name}</p>
        <p className="mt-1 text-xs text-foreground/50">{t("settings.nameLocked")}</p>
      </div>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const data = await submit({
      firstName: formData.get("firstName"),
      lastName: formData.get("lastName"),
      otherNames: formData.get("otherNames") || undefined,
    });
    if (!data) return;
    setMessage(t("settings.nameSaved"));
    router.refresh();
  }

  // Older accounts only have a full name.
  const words = name.split(" ");
  const fields = [
    { id: "firstName", label: t("auth.firstName"), value: firstName ?? words[0], required: true },
    { id: "lastName", label: t("auth.lastName"), value: lastName ?? words.slice(1).join(" "), required: true },
    { id: "otherNames", label: t("auth.otherNames"), value: otherNames, required: false },
  ];
  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {fields.map((field) => (
          <div key={field.id}>
            <label htmlFor={`name-${field.id}`} className="mb-1 block text-sm">
              {field.label}
            </label>
            <input
              id={`name-${field.id}`}
              name={field.id}
              required={field.required}
              maxLength={60}
              defaultValue={field.value}
              className={inputClass}
            />
          </div>
        ))}
      </div>
      <p className="-mt-2 text-xs text-foreground/50">{t("settings.nameHint")}</p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {message && <p className="text-sm text-verified">{message}</p>}
      <button
        type="submit"
        disabled={loading}
        className="h-10 self-start rounded-full bg-clay px-5 text-sm font-medium text-white disabled:opacity-50"
      >
        {loading ? t("common.saving") : t("settings.saveName")}
      </button>
    </form>
  );
}

export function ContactSettingsForm({
  email,
  phone,
  alternatePhone,
  emailVerified,
}: {
  email: string;
  phone?: string;
  alternatePhone?: string;
  emailVerified?: boolean;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const [emailValue, setEmailValue] = useState(email);
  const { submit, error, message, setMessage, loading } = useJsonSubmit("/api/account/contact");
  const emailChanging = emailValue.trim().toLowerCase() !== email;
  const [emailConfirmedFor, setEmailConfirmedFor] = useState<string | null>(null);
  const [typoError, setTypoError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTypoError(null);
    if (emailChanging && emailNeedsCheck(emailValue, emailConfirmedFor)) {
      setTypoError(t("auth.emailTypoCheck"));
      return;
    }
    const formData = new FormData(event.currentTarget);
    const data = await submit({
      email: emailValue,
      emailTypoConfirmed: emailConfirmedFor === emailValue.trim(),
      phone: formData.get("phone"),
      alternatePhone: formData.get("alternatePhone") || undefined,
      currentPassword: formData.get("currentPassword") || undefined,
    });
    if (!data) return;
    if (data.emailChanged) {
      // The session still carries the old email — log in again with the new one.
      setMessage(t("settings.emailUpdated"));
      setTimeout(() => signOut({ redirectTo: "/login" }), 2500);
      return;
    }
    setMessage(t("settings.contactSaved"));
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div>
        <label className="mb-1 block text-sm">{t("auth.email")}</label>
        <input
          type="email"
          required
          value={emailValue}
          onChange={(event) => setEmailValue(event.target.value)}
          className={inputClass}
        />
        <p className="mt-1 text-xs text-foreground/50">
          {t(emailVerified ? "settings.emailVerified" : "settings.emailNotVerified")} {t("settings.emailChangeNote")}
        </p>
        {!emailVerified && !emailChanging && <ResendVerificationButton />}
        {emailChanging && (
          <div className="mt-2">
            <EmailTypoHint
              email={emailValue}
              confirmed={emailConfirmedFor === emailValue.trim()}
              onUse={(fixed) => setEmailValue(fixed)}
              onConfirm={() => setEmailConfirmedFor(emailValue.trim())}
            />
          </div>
        )}
        {typoError && <p className="mt-1 text-sm text-red-600">{typoError}</p>}
      </div>
      {emailChanging && (
        <div>
          <label className="mb-1 block text-sm">{t("settings.currentPassword")}</label>
          <PasswordInput name="currentPassword" required className={inputClass + " pr-10"} />
          <p className="mt-1 text-xs text-foreground/50">{t("settings.passwordNeeded")}</p>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-sm">{t("auth.phone")}</label>
          <input name="phone" type="tel" required minLength={7} defaultValue={phone} className={inputClass} />
        </div>
        <div>
          <label className="mb-1 block text-sm">{t("settings.altPhone")}</label>
          <input name="alternatePhone" type="tel" defaultValue={alternatePhone} className={inputClass} />
        </div>
      </div>
      <p className="-mt-2 text-xs text-foreground/50">
        {t("settings.numbersPrivate")}
      </p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {message && <p className="text-sm text-verified">{message}</p>}
      <button
        type="submit"
        disabled={loading}
        className="h-10 self-start rounded-full bg-clay px-5 text-sm font-medium text-white disabled:opacity-50"
      >
        {loading ? t("common.saving") : t("settings.saveContact")}
      </button>
    </form>
  );
}

export function ChangePasswordForm() {
  const { t } = useI18n();
  const { submit, error, message, setMessage, loading } = useJsonSubmit("/api/account/password");
  const [newPassword, setNewPassword] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const data = await submit({
      currentPassword: formData.get("currentPassword"),
      newPassword: formData.get("newPassword"),
      confirmPassword: formData.get("confirmPassword"),
    });
    if (!data) return;
    form.reset();
    setNewPassword("");
    setMessage(t("settings.passwordChanged"));
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div>
        <label className="mb-1 block text-sm">{t("settings.currentPassword")}</label>
        <PasswordInput name="currentPassword" required className={inputClass + " pr-10"} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-sm">{t("settings.newPassword")}</label>
          <PasswordInput
            name="newPassword"
            required
            minLength={8}
            autoComplete="new-password"
            onValueChange={setNewPassword}
            className={inputClass + " pr-10"}
          />
        </div>
        <div>
          <label className="mb-1 block text-sm">{t("settings.confirmNewPassword")}</label>
          <PasswordInput name="confirmPassword" required minLength={8} className={inputClass + " pr-10"} />
        </div>
      </div>
      <PasswordStrength password={newPassword} />
      {error && <p className="text-sm text-red-600">{error}</p>}
      {message && <p className="text-sm text-verified">{message}</p>}
      <button
        type="submit"
        disabled={loading}
        className="h-10 self-start rounded-full bg-clay px-5 text-sm font-medium text-white disabled:opacity-50"
      >
        {loading ? t("common.saving") : t("settings.changePassword")}
      </button>
    </form>
  );
}
