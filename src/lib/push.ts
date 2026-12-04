import { ObjectId } from "mongodb";
import { SignJWT, importPKCS8 } from "jose";
import { getCollections } from "@/lib/db";
import { notificationHref, notificationText } from "@/lib/notification-links";
import { translator, type Locale } from "@/lib/i18n/dictionaries";
import { LOCALES } from "@/lib/i18n/locales";
import type { Notification, UserRole } from "@/types/models";

// Push notifications to the Reallow app through Firebase Cloud Messaging (HTTP v1). Every
// notification the website saves is pushed to the recipient's signed-in phones, in the
// language their app uses, with the link the in-app list would open. Does nothing until
// FIREBASE_SERVICE_ACCOUNT (the service account JSON from Firebase → Project settings →
// Service accounts) is set on the server. Never throws.

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

function serviceAccount(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8")) as ServiceAccount;
    return parsed.project_id && parsed.client_email && parsed.private_key ? parsed : null;
  } catch {
    return null;
  }
}

let cachedToken: { value: string; expiresAt: number } | null = null;

// A short-lived Google OAuth token for FCM, from the service account (cached ~55 minutes).
async function accessToken(account: ServiceAccount): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const key = await importPKCS8(account.private_key, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/firebase.messaging" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(account.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!res.ok) throw new Error(`FCM auth failed (${res.status})`);
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  return data.access_token;
}

const isLocale = (value?: string): value is Locale => LOCALES.some((l) => l.code === value);

export async function pushNotifications(docs: Array<Omit<Notification, "_id"> | Notification>): Promise<void> {
  const account = serviceAccount();
  if (!account || docs.length === 0) return;
  try {
    const { pushDevices, users, tickets } = await getCollections();
    const userIds = [...new Map(docs.map((d) => [d.userId.toString(), d.userId])).values()];
    const devices = await pushDevices.find({ userId: { $in: userIds } }).toArray();
    if (devices.length === 0) return;

    const people = await users.find({ _id: { $in: userIds } }, { projection: { role: 1, status: 1 } }).toArray();
    const personById = new Map(people.map((u) => [u._id!.toString(), u]));
    const ticketIds = docs.flatMap((d) => (d.ticketId && !d.href ? [d.ticketId] : []));
    const ticketById = new Map(
      (ticketIds.length ? await tickets.find({ _id: { $in: ticketIds } }).toArray() : []).map((t) => [t._id!.toString(), t]),
    );
    const token = await accessToken(account);
    const gone: ObjectId[] = [];

    for (const doc of docs) {
      const person = personById.get(doc.userId.toString());
      if (!person || person.status === "banned" || person.status === "deleted") continue;
      const href = notificationHref(doc as Notification, { id: doc.userId.toString(), role: person.role as UserRole }, ticketById);
      for (const device of devices.filter((d) => d.userId.equals(doc.userId))) {
        const { title, body } = notificationText(doc as Notification, translator(isLocale(device.locale) ? device.locale : "en"));
        const res = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            message: {
              token: device.token,
              notification: { title, body },
              data: { href },
              android: { priority: "high" },
              apns: { payload: { aps: { sound: "default" } } },
            },
          }),
        });
        // The app was uninstalled or the token replaced — forget this phone.
        if (res.status === 404 || res.status === 400) {
          const detail = await res.text();
          if (/UNREGISTERED|registration-token-not-registered|INVALID_ARGUMENT.*token/i.test(detail)) gone.push(device._id!);
        }
      }
    }
    if (gone.length) await pushDevices.deleteMany({ _id: { $in: gone } });
  } catch (error) {
    console.error("[push] sending failed:", (error as Error).message);
  }
}
