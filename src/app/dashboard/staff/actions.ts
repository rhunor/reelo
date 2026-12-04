"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import * as tools from "@/lib/staff-tools";

// The staff dashboard's form actions. The work itself is in lib/staff-tools.ts, shared with
// the mobile app.

async function requireStaff() {
  const session = await auth();
  if (!session?.user || (session.user.role !== "staff" && session.user.role !== "admin")) {
    throw new Error("Unauthorized");
  }
  return session.user;
}

export async function toggleVerificationTask(formData: FormData) {
  await requireStaff();
  await tools.toggleVerificationTask(formData.get("listingId") as string, formData.get("task") as tools.TaskKey);
  revalidatePath("/dashboard/staff");
}

export async function completeInspectionVisit(formData: FormData) {
  await requireStaff();
  await tools.completeInspectionVisit(formData.get("bookingId") as string, formData.get("source") === "meeting" ? "meeting" : "booking");
  revalidatePath("/dashboard/staff");
}

export type InspectionReportFormState = { status: "idle" | "success" | "error"; message?: string };

export async function submitInspectionReport(
  _previous: InspectionReportFormState,
  formData: FormData,
): Promise<InspectionReportFormState> {
  const agent = await requireStaff();
  const result = await tools.submitInspectionReport(agent.id, {
    targetType: formData.get("targetType"),
    targetId: formData.get("targetId") as string,
    rating: Number(formData.get("rating")),
    notes: (formData.get("notes") as string) ?? "",
    photoUrls: formData.getAll("photoUrls").map(String),
  });
  if (result.status === "success") {
    revalidatePath("/dashboard/staff");
    revalidatePath("/dashboard/admin/feedback");
  }
  return result;
}

export type VisitReportFormState = { status: "idle" | "success" | "error"; message?: string };

export async function submitVisitReport(
  _previous: VisitReportFormState,
  formData: FormData,
): Promise<VisitReportFormState> {
  const agent = await requireStaff();
  const result = await tools.submitVisitReport(agent.id, {
    listingId: formData.get("listingId") as string,
    condition: formData.get("condition") as string,
    rating: Number(formData.get("rating")),
    comments: (formData.get("comments") as string) ?? "",
    narration: (formData.get("narration") as string) ?? "",
    photoUrls: formData.getAll("photoUrls").map(String),
    videoUrls: formData.getAll("videoUrls").map(String),
    roadPhotoUrls: formData.getAll("roadPhotoUrls").map(String),
    roadVideoUrls: formData.getAll("roadVideoUrls").map(String),
  });
  if (result.status === "success") {
    revalidatePath("/dashboard/staff");
    revalidatePath("/dashboard/admin");
  }
  return result;
}
