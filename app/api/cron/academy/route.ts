import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { generateUpcomingSessions } from "@/lib/portal/sessions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!secret || !token) return false;
  const expected = Buffer.from(secret);
  const supplied = Buffer.from(token);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function localNotice(locale: string, type: "CLASS_REMINDER" | "ASSIGNMENT_DUE_SOON" | "ASSIGNMENT_MISSED", name: string) {
  const all = {
    CLASS_REMINDER: { en: ["Class reminder", `${name} has an upcoming class within 24 hours.`], ar: ["تذكير بحصة", `لدى ${name} حصة قادمة خلال 24 ساعة.`], fr: ["Rappel de cours", `${name} a un cours dans les prochaines 24 heures.`] },
    ASSIGNMENT_DUE_SOON: { en: ["Assignment due soon", `An assignment for ${name} is due within 24 hours.`], ar: ["موعد واجب قريب", `يحل موعد واجب ${name} خلال 24 ساعة.`], fr: ["Devoir bientôt à rendre", `Un devoir de ${name} est à rendre dans les prochaines 24 heures.`] },
    ASSIGNMENT_MISSED: { en: ["Missed assignment", `An assignment for ${name} is past due.`], ar: ["واجب متأخر", `انتهى موعد واجب ${name}.`], fr: ["Devoir en retard", `Un devoir de ${name} est en retard.`] },
  } as const;
  const lang = locale === "ar" || locale === "fr" ? locale : "en";
  return all[type][lang];
}

async function notifyLearners(admin: ReturnType<typeof createSupabaseAdminClient>, studentIds: string[], type: "CLASS_REMINDER" | "ASSIGNMENT_DUE_SOON" | "ASSIGNMENT_MISSED", sourceId: string, href: string) {
  if (!studentIds.length) return 0;
  const [{ data: students }, { data: guardians }] = await Promise.all([
    admin.from("students").select("id,auth_user_id,display_name").in("id", studentIds),
    admin.from("guardian_student_relationships").select("student_id,guardian_user_id").in("student_id", studentIds).eq("can_view_academic", true).is("revoked_at", null),
  ]);
  const recipients = new Map<string, { name: string; source: string }[]>();
  for (const student of students ?? []) {
    if (student.auth_user_id) recipients.set(student.auth_user_id, [...(recipients.get(student.auth_user_id) ?? []), { name: student.display_name, source: student.id }]);
  }
  for (const relation of guardians ?? []) {
    const student = (students ?? []).find((item) => item.id === relation.student_id);
    if (student) recipients.set(relation.guardian_user_id, [...(recipients.get(relation.guardian_user_id) ?? []), { name: student.display_name, source: student.id }]);
  }
  const recipientIds = [...recipients.keys()];
  if (!recipientIds.length) return 0;
  const { data: profiles } = await admin.from("profiles").select("id,preferred_language").in("id", recipientIds);
  const rows = (profiles ?? []).flatMap((profile) => recipients.get(profile.id)?.map((context) => {
    const [title, body] = localNotice(profile.preferred_language, type, context.name);
    return { user_id: profile.id, event_type: type, source_key: `${sourceId}:${context.source}`, title, body, href: `/${profile.preferred_language}${href}` };
  }) ?? []);
  if (!rows.length) return 0;
  let inserted = 0;
  for (let start = 0; start < rows.length; start += 500) {
    const { data, error } = await admin.from("notifications").upsert(rows.slice(start, start + 500), { onConflict: "user_id,event_type,source_key", ignoreDuplicates: true }).select("id");
    if (!error) inserted += data?.length ?? 0;
  }
  return inserted;
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = createSupabaseAdminClient();
  const now = new Date();
  const sessionsEnd = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const sessionsCreated = await generateUpcomingSessions(admin, { days: 14 });

  const { data: upcoming } = await admin.from("class_sessions").select("id,class_group_id").gte("starts_at", now.toISOString()).lte("starts_at", sessionsEnd.toISOString()).eq("status", "scheduled").limit(500);
  let reminders = 0;
  for (const session of upcoming ?? []) {
    const { data: enrollments } = await admin.from("enrollments").select("student_id").eq("class_group_id", session.class_group_id).eq("status", "active");
    reminders += await notifyLearners(admin, (enrollments ?? []).map((item) => item.student_id), "CLASS_REMINDER", session.id, "/portal/schedule");
  }

  const { data: dueSoon } = await admin.from("assignments").select("id,class_group_id").eq("status", "published").gte("due_at", now.toISOString()).lte("due_at", sessionsEnd.toISOString()).limit(500);
  for (const assignment of dueSoon ?? []) {
    const { data: enrollments } = await admin.from("enrollments").select("student_id").eq("class_group_id", assignment.class_group_id).eq("status", "active");
    reminders += await notifyLearners(admin, (enrollments ?? []).map((item) => item.student_id), "ASSIGNMENT_DUE_SOON", assignment.id, "/portal/assignments");
  }

  const missedEnd = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const { data: missed } = await admin.from("assignments").select("id,class_group_id").eq("status", "published").lt("due_at", missedEnd).limit(200);
  for (const assignment of missed ?? []) {
    const [{ data: enrollments }, { data: submissions }] = await Promise.all([
      admin.from("enrollments").select("student_id").eq("class_group_id", assignment.class_group_id).eq("status", "active"),
      admin.from("submissions").select("student_id").eq("assignment_id", assignment.id).not("submitted_at", "is", null),
    ]);
    const submitted = new Set((submissions ?? []).map((item) => item.student_id));
    reminders += await notifyLearners(admin, (enrollments ?? []).map((item) => item.student_id).filter((id) => !submitted.has(id)), "ASSIGNMENT_MISSED", assignment.id, "/portal/assignments");
  }
  return NextResponse.json({ sessionsCreated, remindersCreated: reminders });
}
