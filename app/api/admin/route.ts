import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentActor } from "@/lib/auth/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { generateUpcomingSessions } from "@/lib/portal/sessions";
import type { Json } from "@/lib/supabase/database.types";

/*
 * Consolidated admin mutations endpoint.
 *
 * These run as a Route Handler (not Server Actions) on purpose: a Server Action
 * that redirect()s into a protected route makes Next re-render that route as
 * part of the action response, and that render gets an EMPTY cookie store, so
 * the admin page's auth check bounces to /login then to the dashboard. A Route
 * Handler reads cookies normally; the client (components/portal/ApiForm.tsx)
 * fetches it and then router.push()es to the returned { redirectTo }, landing on
 * the page still signed in. This path sits OUTSIDE the /portal proxy matcher.
 *
 * Every branch returns { redirectTo } — success and validation/error alike —
 * so the existing ?created=1 / ?error=... banners on each section keep working.
 */

const langSchema = z.enum(["en", "ar", "fr"]);
const studentSchema = z.object({ legal_name: z.string().trim().min(2).max(160), display_name: z.string().trim().min(2).max(100), student_number: z.string().trim().max(40).optional(), date_of_birth: z.string().optional(), lang: langSchema });
const classSchema = z.object({ name: z.string().trim().min(2).max(120), course_id: z.uuid(), capacity: z.preprocess((v) => v === "" || v === undefined ? undefined : Number(v), z.number().int().positive().max(500).optional()), staff_member_id: z.string().uuid().optional().or(z.literal("")), local_start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional().or(z.literal("")), duration_minutes: z.preprocess((v) => v === "" || v === undefined ? undefined : Number(v), z.number().int().min(10).max(240).optional()), timezone: z.string().max(80).optional(), starts_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")), lang: langSchema });
const relationshipSchema = z.object({ guardian_user_id: z.uuid(), student_id: z.uuid(), can_view_academic: z.string().optional(), can_view_financial: z.string().optional(), lang: langSchema });
const enrollmentSchema = z.object({ student_id: z.uuid(), class_group_id: z.uuid(), lang: langSchema });
const invoiceSchema = z.object({ billed_to: z.uuid(), student_id: z.string().uuid().optional().or(z.literal("")), description: z.string().trim().min(2).max(160), amount: z.coerce.number().positive().max(10000000), currency: z.string().regex(/^[A-Z]{3}$/), due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")), lang: langSchema });

type Body = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? undefined : String(v));

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Body | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const lang = langSchema.safeParse(body.lang).data ?? "en";

  const actor = await getCurrentActor();
  if (!actor) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  if (!actor.roles.includes("admin")) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const action = String(body.action ?? "");
  const json = (redirectTo: string) => NextResponse.json({ redirectTo });

  // ---- Students -----------------------------------------------------------
  if (action === "createStudent") {
    const parsed = studentSchema.safeParse(body);
    if (!parsed.success) return json(`/${lang}/portal/admin/students?error=invalid`);
    const supabase = await createSupabaseServerClient();
    const { data: student, error } = await supabase.from("students").insert({ display_name: parsed.data.display_name, student_number: parsed.data.student_number || null }).select("id").single();
    if (error || !student) return json(`/${lang}/portal/admin/students?error=create_failed`);
    const { error: privateDetailsError } = await supabase.from("student_private_details").insert({ student_id: student.id, legal_name: parsed.data.legal_name, date_of_birth: parsed.data.date_of_birth || null });
    if (privateDetailsError) { await supabase.from("students").delete().eq("id", student.id); return json(`/${lang}/portal/admin/students?error=create_failed`); }
    const adultUserId = str(body.auth_user_id) ?? "";
    if (adultUserId) {
      const { data: adultRole } = await supabase.from("user_roles").select("user_id").eq("user_id", adultUserId).eq("role", "adult_student").is("revoked_at", null).maybeSingle();
      if (!adultRole) { await supabase.from("students").delete().eq("id", student.id); return json(`/${lang}/portal/admin/students?error=student_account_required`); }
      const { error: linkError } = await supabase.from("students").update({ auth_user_id: adultUserId }).eq("id", student.id);
      if (linkError) { await supabase.from("students").delete().eq("id", student.id); return json(`/${lang}/portal/admin/students?error=link_failed`); }
    }
    revalidatePath(`/${lang}/portal/admin/students`);
    return json(`/${lang}/portal/admin/students?created=1`);
  }

  if (action === "updateStudentProfile") {
    const parsed = z.object({ student_id: z.uuid(), display_name: z.string().trim().min(2).max(100), student_number: z.string().trim().max(40).optional(), preferred_language: langSchema, timezone: z.string().trim().min(1).max(80), status: z.enum(["active", "inactive", "archived"]) }).safeParse(body);
    if (!parsed.success) return json(`/${lang}/portal/admin/students?error=invalid`);
    try { new Intl.DateTimeFormat("en", { timeZone: parsed.data.timezone }); } catch { return json(`/${lang}/portal/admin/students/${parsed.data.student_id}?error=timezone_invalid`); }
    const db = await createSupabaseServerClient();
    const { error } = await db.from("students").update({ display_name: parsed.data.display_name, student_number: parsed.data.student_number || null, preferred_language: parsed.data.preferred_language, timezone: parsed.data.timezone, status: parsed.data.status, updated_at: new Date().toISOString() }).eq("id", parsed.data.student_id);
    if (error) return json(`/${lang}/portal/admin/students/${parsed.data.student_id}?error=save_failed`);
    revalidatePath(`/${lang}/portal/admin/students`);
    revalidatePath(`/${lang}/portal/admin/students/${parsed.data.student_id}`);
    return json(`/${lang}/portal/admin/students/${parsed.data.student_id}?saved=1`);
  }

  // ---- Classes ------------------------------------------------------------
  if (action === "createClass") {
    const parsed = classSchema.safeParse(body);
    if (!parsed.success) return json(`/${lang}/portal/admin/classes?error=invalid`);
    const rawWeekdays = Array.isArray(body.weekday) ? body.weekday : body.weekday != null ? [body.weekday] : [];
    const weekdays = [...new Set(rawWeekdays.map((item) => Number(item)))].filter((day) => Number.isInteger(day) && day >= 0 && day <= 6).sort((a, b) => a - b);
    const supabase = await createSupabaseServerClient();
    if (parsed.data.staff_member_id) {
      const { data: staff } = await supabase.from("staff_members").select("user_id,status").eq("id", parsed.data.staff_member_id).maybeSingle();
      const { data: teacherRole } = staff ? await supabase.from("user_roles").select("user_id").eq("user_id", staff.user_id).eq("role", "teacher").is("revoked_at", null).maybeSingle() : { data: null };
      if (!staff || staff.status !== "active" || !teacherRole) return json(`/${lang}/portal/admin/classes?error=teacher_invalid`);
    }
    const scheduleValues = [parsed.data.local_start, parsed.data.duration_minutes, parsed.data.timezone, parsed.data.starts_on];
    const hasSchedule = weekdays.length > 0 || scheduleValues.some((item) => item !== undefined && item !== "");
    if (hasSchedule && (!parsed.data.staff_member_id || weekdays.length === 0 || !parsed.data.local_start || !parsed.data.duration_minutes || !parsed.data.timezone || !parsed.data.starts_on)) return json(`/${lang}/portal/admin/classes?error=schedule_incomplete`);
    const { data: group, error } = await supabase.from("class_groups").insert({ name: parsed.data.name, course_id: parsed.data.course_id, capacity: parsed.data.capacity ?? null, status: hasSchedule ? "active" : "draft" }).select("id").single();
    if (error || !group) return json(`/${lang}/portal/admin/classes?error=create_failed`);
    if (parsed.data.staff_member_id) {
      const { error: assignmentError } = await supabase.from("teacher_assignments").insert({ class_group_id: group.id, staff_member_id: parsed.data.staff_member_id, starts_on: parsed.data.starts_on || new Date().toISOString().slice(0, 10) });
      if (assignmentError) { await supabase.from("class_groups").delete().eq("id", group.id); return json(`/${lang}/portal/admin/classes?error=teacher_assignment_failed`); }
    }
    if (hasSchedule) {
      const localStart = parsed.data.local_start;
      const duration = parsed.data.duration_minutes;
      const timezone = parsed.data.timezone;
      const startsOn = parsed.data.starts_on;
      if (weekdays.length === 0 || !localStart || duration === undefined || !timezone || !startsOn) { await supabase.from("class_groups").delete().eq("id", group.id); return json(`/${lang}/portal/admin/classes?error=schedule_incomplete`); }
      try { new Intl.DateTimeFormat("en", { timeZone: timezone }); } catch { await supabase.from("class_groups").delete().eq("id", group.id); return json(`/${lang}/portal/admin/classes?error=timezone_invalid`); }
      const scheduleRows = weekdays.map((weekday) => ({ class_group_id: group.id, weekday, local_start: localStart, duration_minutes: duration, timezone, starts_on: startsOn }));
      const { error: scheduleError } = await supabase.from("schedules").insert(scheduleRows);
      if (scheduleError) { await supabase.from("class_groups").delete().eq("id", group.id); return json(`/${lang}/portal/admin/classes?error=schedule_failed`); }
      try { await generateUpcomingSessions(createSupabaseAdminClient(), { groupIds: [group.id] }); } catch { /* sessions also backfill via cron */ }
    }
    revalidatePath(`/${lang}/portal/admin/classes`);
    return json(`/${lang}/portal/admin/classes?created=1`);
  }

  if (action === "createEnrollment") {
    const parsed = enrollmentSchema.safeParse(body);
    if (!parsed.success) return json(`/${lang}/portal/admin/classes?error=invalid`);
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.from("enrollments").upsert({ student_id: parsed.data.student_id, class_group_id: parsed.data.class_group_id, status: "active", ended_at: null }, { onConflict: "student_id,class_group_id" });
    if (error) return json(`/${lang}/portal/admin/classes?error=enrollment_failed`);
    revalidatePath(`/${lang}/portal/admin/classes`);
    return json(`/${lang}/portal/admin/classes?enrolled=1`);
  }

  // ---- Guardians ----------------------------------------------------------
  if (action === "createGuardianRelationship") {
    const parsed = relationshipSchema.safeParse(body);
    if (!parsed.success) return json(`/${lang}/portal/admin/guardians?error=invalid`);
    const supabase = await createSupabaseServerClient();
    const { data: parentRole } = await supabase.from("user_roles").select("user_id").eq("user_id", parsed.data.guardian_user_id).eq("role", "parent").is("revoked_at", null).maybeSingle();
    if (!parentRole) return json(`/${lang}/portal/admin/guardians?error=parent_account_required`);
    const { error } = await supabase.from("guardian_student_relationships").upsert({ guardian_user_id: parsed.data.guardian_user_id, student_id: parsed.data.student_id, can_view_academic: parsed.data.can_view_academic !== undefined, can_view_financial: Boolean(parsed.data.can_view_financial), created_by: actor.user.id, revoked_at: null }, { onConflict: "guardian_user_id,student_id" });
    if (error) return json(`/${lang}/portal/admin/guardians?error=relationship_failed`);
    revalidatePath(`/${lang}/portal/admin/guardians`);
    return json(`/${lang}/portal/admin/guardians?linked=1`);
  }

  if (action === "revokeGuardianRelationship") {
    const parsed = z.object({ relationship_id: z.uuid() }).safeParse(body);
    if (!parsed.success) return json(`/${lang}/portal/admin/guardians?error=invalid`);
    const db = await createSupabaseServerClient();
    const { data: relationship } = await db.from("guardian_student_relationships").select("id,student_id").eq("id", parsed.data.relationship_id).is("revoked_at", null).maybeSingle();
    if (!relationship) return json(`/${lang}/portal/admin/guardians?error=relationship_unavailable`);
    const { error } = await db.from("guardian_student_relationships").update({ revoked_at: new Date().toISOString() }).eq("id", relationship.id);
    if (error) return json(`/${lang}/portal/admin/guardians?error=revoke_failed`);
    revalidatePath(`/${lang}/portal/admin/guardians`);
    revalidatePath(`/${lang}/portal/admin/students/${relationship.student_id}`);
    return json(`/${lang}/portal/admin/guardians?revoked=1`);
  }

  // ---- Notifications ------------------------------------------------------
  if (action === "sendAnnouncement") {
    const parsed = z.object({ role: z.enum(["all", "teacher", "parent", "adult_student"]), title_en: z.string().trim().min(2).max(120), body_en: z.string().trim().min(2).max(2000), title_ar: z.string().trim().min(2).max(120), body_ar: z.string().trim().min(2).max(2000), title_fr: z.string().trim().min(2).max(120), body_fr: z.string().trim().min(2).max(2000) }).safeParse(body);
    if (!parsed.success) return json(`/${lang}/portal/admin/notifications?error=invalid`);
    const admin = createSupabaseAdminClient();
    let query = admin.from("user_roles").select("user_id,role").is("revoked_at", null);
    if (parsed.data.role !== "all") query = query.eq("role", parsed.data.role);
    const { data: assignments, error } = await query;
    if (error) return json(`/${lang}/portal/admin/notifications?error=audience_failed`);
    const userIds = [...new Set((assignments ?? []).map((a) => a.user_id).filter((id) => id !== actor.user.id))];
    if (!userIds.length) return json(`/${lang}/portal/admin/notifications?sent=0`);
    const { data: profiles } = await admin.from("profiles").select("id,preferred_language").in("id", userIds);
    const audienceText = { en: { title: parsed.data.title_en, body: parsed.data.body_en }, ar: { title: parsed.data.title_ar, body: parsed.data.body_ar }, fr: { title: parsed.data.title_fr, body: parsed.data.body_fr } } as const;
    const sourceKey = crypto.randomUUID();
    const rows = (profiles ?? []).map((profile) => { const locale = profile.preferred_language; const text = audienceText[locale]; return { user_id: profile.id, event_type: "ACADEMY_ANNOUNCEMENT", source_key: sourceKey, title: text.title, body: text.body, href: `/${locale}/portal/notifications` }; });
    for (let start = 0; start < rows.length; start += 500) {
      const { error: sendError } = await admin.from("notifications").insert(rows.slice(start, start + 500));
      if (sendError) return json(`/${lang}/portal/admin/notifications?error=send_failed`);
    }
    await admin.from("audit_logs").insert({ actor_id: actor.user.id, action: "announcement_sent", target_table: "notifications", target_id: sourceKey, safe_details: { audience_count: rows.length, target_role: parsed.data.role } });
    revalidatePath(`/${lang}/portal/admin/notifications`);
    return json(`/${lang}/portal/admin/notifications?sent=${rows.length}`);
  }

  // ---- Payments -----------------------------------------------------------
  if (action === "createInvoice") {
    const parsed = invoiceSchema.safeParse(body);
    if (!parsed.success) return json(`/${lang}/portal/admin/payments?error=invalid`);
    const db = await createSupabaseServerClient();
    const { data: billTo } = await db.from("user_roles").select("user_id").eq("user_id", parsed.data.billed_to).in("role", ["parent", "adult_student"]).is("revoked_at", null).limit(1).maybeSingle();
    if (!billTo) return json(`/${lang}/portal/admin/payments?error=recipient_invalid`);
    let decimals = 2;
    try { decimals = new Intl.NumberFormat("en", { style: "currency", currency: parsed.data.currency }).resolvedOptions().maximumFractionDigits ?? 2; } catch { return json(`/${lang}/portal/admin/payments?error=currency_invalid`); }
    const totalMinor = Math.round(parsed.data.amount * (10 ** decimals));
    const invoiceNumber = `MIA-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const { data: invoice, error } = await db.from("invoices").insert({ invoice_number: invoiceNumber, billed_to: parsed.data.billed_to, student_id: parsed.data.student_id || null, currency: parsed.data.currency, total_minor: totalMinor, status: "issued", due_at: parsed.data.due_on ? `${parsed.data.due_on}T23:59:59.000Z` : null }).select("id").single();
    if (error || !invoice) return json(`/${lang}/portal/admin/payments?error=invoice_failed`);
    const { error: lineError } = await db.from("invoice_items").insert({ invoice_id: invoice.id, description: parsed.data.description, quantity: 1, amount_minor: totalMinor });
    if (lineError) { await db.from("invoices").delete().eq("id", invoice.id); return json(`/${lang}/portal/admin/payments?error=invoice_failed`); }
    revalidatePath(`/${lang}/portal/admin/payments`);
    return json(`/${lang}/portal/admin/payments?created=1`);
  }

  if (action === "recordManualPayment") {
    const parsed = z.object({ invoice_id: z.uuid(), amount: z.coerce.number().positive().max(10000000), reference: z.string().trim().min(3).max(120) }).safeParse(body);
    if (!parsed.success) return json(`/${lang}/portal/admin/payments?error=payment_invalid`);
    const db = await createSupabaseServerClient();
    const { data: invoice } = await db.from("invoices").select("id,total_minor,currency,status").eq("id", parsed.data.invoice_id).maybeSingle();
    if (!invoice || ["draft", "void", "paid"].includes(invoice.status)) return json(`/${lang}/portal/admin/payments?error=invoice_unavailable`);
    const decimals = new Intl.NumberFormat("en", { style: "currency", currency: invoice.currency }).resolvedOptions().maximumFractionDigits ?? 2;
    const amountMinor = Math.round(parsed.data.amount * (10 ** decimals));
    const { data: previous } = await db.from("payments").select("amount_minor").eq("invoice_id", invoice.id).eq("status", "succeeded");
    const paid = (previous ?? []).reduce((total, item) => total + item.amount_minor, 0);
    if (amountMinor > invoice.total_minor - paid) return json(`/${lang}/portal/admin/payments?error=overpayment`);
    const { error } = await db.from("payments").insert({ invoice_id: invoice.id, provider: "manual", provider_reference: parsed.data.reference, amount_minor: amountMinor, currency: invoice.currency, status: "succeeded", paid_at: new Date().toISOString() });
    if (error) return json(`/${lang}/portal/admin/payments?error=payment_failed`);
    await db.from("audit_logs").insert({ actor_id: actor.user.id, action: "manual_payment_recorded", target_table: "invoices", target_id: invoice.id, safe_details: { provider: "manual", amount_minor: amountMinor } });
    revalidatePath(`/${lang}/portal/admin/payments`);
    return json(`/${lang}/portal/admin/payments?payment=recorded`);
  }

  // ---- Enquiries & Settings ----------------------------------------------
  if (action === "updateEnquiryStatus") {
    const parsed = z.object({ id: z.uuid(), status: z.enum(["new", "contacted", "enrolled", "archived"]) }).safeParse(body);
    if (!parsed.success) return json(`/${lang}/portal/admin/enquiries?error=invalid`);
    const db = await createSupabaseServerClient();
    const { error } = await db.from("enrollment_requests").update({ status: parsed.data.status, handled_by: actor.user.id, handled_at: new Date().toISOString() }).eq("id", parsed.data.id);
    if (error) return json(`/${lang}/portal/admin/enquiries?error=save_failed`);
    revalidatePath(`/${lang}/portal/admin/enquiries`);
    return json(`/${lang}/portal/admin/enquiries?saved=1`);
  }

  if (action === "saveSetting") {
    const parsed = z.object({ key: z.string().trim().regex(/^[a-z][a-z0-9_.-]{1,79}$/), value: z.string().trim().min(1).max(4000) }).safeParse(body);
    if (!parsed.success) return json(`/${lang}/portal/admin/settings?error=invalid`);
    let value: Json;
    try { value = z.json().parse(JSON.parse(parsed.data.value)); } catch { value = parsed.data.value; }
    const db = await createSupabaseServerClient();
    const { error } = await db.from("system_settings").upsert({ key: parsed.data.key, value, updated_by: actor.user.id }, { onConflict: "key" });
    if (error) return json(`/${lang}/portal/admin/settings?error=save_failed`);
    revalidatePath(`/${lang}/portal/admin/settings`);
    return json(`/${lang}/portal/admin/settings?saved=1`);
  }

  return NextResponse.json({ error: "unknown_action" }, { status: 400 });
}
