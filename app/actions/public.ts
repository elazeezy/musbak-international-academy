"use server";

import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { COURSE_IDS, isLang, type Lang } from "@/lib/dictionaries";
import { getCourse } from "@/lib/courses";
import { site } from "@/lib/config";
import { academyEmailTo, escapeHtml, sendEmail } from "@/lib/email";

export type EnrollmentRequestResult = { ok: true } | { ok: false; reason: "invalid" | "failed" };

const WEEKDAYS: Record<Lang, string[]> = {
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  ar: ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
  fr: ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"],
};

const schema = z.object({
  full_name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  country: z.string().trim().max(80).optional().or(z.literal("")),
  timezone: z.string().trim().max(80).optional().or(z.literal("")),
  student_type: z.enum(["self", "child", "other"]).default("self"),
  age_group: z.string().trim().max(40).optional().or(z.literal("")),
  preferred_time: z.string().trim().max(60).optional().or(z.literal("")),
  message: z.string().trim().max(2000).optional().or(z.literal("")),
  locale: z.enum(["en", "ar", "fr"]).default("en"),
});

function clean(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export async function submitEnrollmentRequestAction(formData: FormData): Promise<EnrollmentRequestResult> {
  // Public, unauthenticated entry point: treat everything as untrusted.
  // Simple honeypot — real users never fill a hidden field.
  if (String(formData.get("company") ?? "").trim() !== "") return { ok: true };

  const localeRaw = String(formData.get("locale") ?? "en");
  const locale: Lang = isLang(localeRaw) ? localeRaw : "en";

  const parsed = schema.safeParse({
    full_name: formData.get("full_name"),
    email: formData.get("email"),
    phone: formData.get("phone") ?? "",
    country: formData.get("country") ?? "",
    timezone: formData.get("timezone") ?? "",
    student_type: formData.get("student_type") ?? "self",
    age_group: formData.get("age_group") ?? "",
    preferred_time: formData.get("preferred_time") ?? "",
    message: formData.get("message") ?? "",
    locale,
  });
  if (!parsed.success) return { ok: false, reason: "invalid" };

  const courseIds = [...new Set(formData.getAll("course_ids").map(String))].filter(
    (id): id is (typeof COURSE_IDS)[number] => (COURSE_IDS as readonly string[]).includes(id)
  );
  if (courseIds.length === 0) return { ok: false, reason: "invalid" };

  const preferredDays = [...new Set(formData.getAll("preferred_days").map((value) => Number(value)))]
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    .sort((a, b) => a - b);

  const courseLabels = courseIds.map((id) => getCourse(id, locale).name);

  const admin = createSupabaseAdminClient();
  const { error } = await admin.from("enrollment_requests").insert({
    full_name: parsed.data.full_name,
    email: parsed.data.email,
    phone: clean(parsed.data.phone),
    country: clean(parsed.data.country),
    timezone: clean(parsed.data.timezone),
    student_type: parsed.data.student_type,
    age_group: clean(parsed.data.age_group),
    course_ids: courseIds,
    course_labels: courseLabels.join(", "),
    preferred_days: preferredDays,
    preferred_time: clean(parsed.data.preferred_time),
    message: clean(parsed.data.message),
    locale,
    status: "new",
  });
  if (error) return { ok: false, reason: "failed" };

  // In-app notification for every academy admin so it surfaces in their portal.
  const { data: admins } = await admin.from("user_roles").select("user_id").eq("role", "admin").is("revoked_at", null);
  const adminIds = [...new Set((admins ?? []).map((row) => row.user_id))];
  if (adminIds.length) {
    const sourceKey = crypto.randomUUID();
    await admin.from("notifications").insert(
      adminIds.map((user_id) => ({
        user_id,
        event_type: "ENROLLMENT_REQUEST",
        source_key: sourceKey,
        title: `New registration: ${parsed.data.full_name}`,
        body: `${courseLabels.join(", ")} · ${parsed.data.email}`,
        href: `/en/portal/admin/enquiries`,
      }))
    );
  }

  // Email the academy inbox. No-op (returns false) when email isn't configured;
  // the request is already saved either way, so submission still succeeds.
  const days = preferredDays.map((day) => WEEKDAYS[locale][day]).join(", ") || "—";
  const rows: [string, string][] = [
    ["Name", parsed.data.full_name],
    ["Email", parsed.data.email],
    ["Phone", clean(parsed.data.phone) ?? "—"],
    ["Country", clean(parsed.data.country) ?? "—"],
    ["Time zone", clean(parsed.data.timezone) ?? "—"],
    ["Student type", parsed.data.student_type],
    ["Age / level", clean(parsed.data.age_group) ?? "—"],
    ["Courses", courseLabels.join(", ")],
    ["Preferred days", days],
    ["Preferred time", clean(parsed.data.preferred_time) ?? "—"],
    ["Message", clean(parsed.data.message) ?? "—"],
    ["Language", locale.toUpperCase()],
  ];
  const html = `
    <h2>New registration request — ${site.name}</h2>
    <table cellpadding="6" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">
      ${rows
        .map(
          ([label, value]) =>
            `<tr><td style="color:#667;vertical-align:top"><strong>${escapeHtml(label)}</strong></td><td>${escapeHtml(value)}</td></tr>`
        )
        .join("")}
    </table>
    <p style="font-family:Arial,sans-serif;font-size:13px;color:#889">Reply to this email to reach the applicant directly.</p>
  `;
  await sendEmail({
    to: academyEmailTo(),
    replyTo: parsed.data.email,
    subject: `New registration: ${parsed.data.full_name} — ${courseLabels.join(", ")}`,
    html,
  });

  return { ok: true };
}
