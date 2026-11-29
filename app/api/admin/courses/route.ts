import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentActor } from "@/lib/auth/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getCourse } from "@/lib/courses";
import { COURSE_IDS } from "@/lib/dictionaries";

/*
 * Course mutations run as a Route Handler (a plain POST endpoint), NOT as a
 * Server Action. Server Actions trigger Next's revalidation re-render of the
 * current route as part of the action response, and that render receives an
 * EMPTY cookie store — so the route's auth check (requireRole) sees no session
 * and bounces the admin to /login, then forward to the dashboard. (Verified in
 * the dev log: every real request had the session; only the action-triggered
 * render saw cookies=[].) A Route Handler reads cookies normally and does not
 * trigger that render. The client fetches it and then navigates with the router
 * (a normal cookie-carrying request), landing on the Courses page still signed
 * in. This endpoint sits OUTSIDE the /portal proxy matcher on purpose.
 */

const langSchema = z.enum(["en", "ar", "fr"]);
const createSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,30}$/),
  category: z.string().trim().min(2).max(60),
  name_en: z.string().trim().min(2).max(100),
  name_ar: z.string().trim().min(2).max(100),
  name_fr: z.string().trim().min(2).max(100),
});

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const lang = langSchema.safeParse(body.lang).data ?? "en";
  const base = `/${lang}/portal/admin/courses`;

  // Authorization — the endpoint reads cookies directly (not a Server Action render).
  const actor = await getCurrentActor();
  if (!actor) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  if (!actor.roles.includes("admin")) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const op = String(body.op ?? "");

  if (op === "import") {
    const admin = createSupabaseAdminClient();
    const catalog = COURSE_IDS.map((id) => ({
      code: id.toUpperCase().replace(/-/g, "_").slice(0, 30),
      category: getCourse(id, "en").group.slice(0, 60),
      en: getCourse(id, "en"),
      ar: getCourse(id, "ar"),
      fr: getCourse(id, "fr"),
    }));
    const { data: courses, error } = await admin
      .from("courses")
      .upsert(catalog.map((item) => ({ code: item.code, category: item.category })), { onConflict: "code" })
      .select("id,code");
    if (error || !courses) return NextResponse.json({ redirectTo: `${base}?error=import_failed` });
    const idByCode = new Map(courses.map((course) => [course.code, course.id]));
    const translations = catalog.flatMap((item) => {
      const courseId = idByCode.get(item.code);
      if (!courseId) return [];
      return [
        { course_id: courseId, locale: "en", name: item.en.name, description: item.en.description },
        { course_id: courseId, locale: "ar", name: item.ar.name, description: item.ar.description },
        { course_id: courseId, locale: "fr", name: item.fr.name, description: item.fr.description },
      ];
    });
    const { error: translationError } = await admin.from("course_translations").upsert(translations, { onConflict: "course_id,locale" });
    if (translationError) return NextResponse.json({ redirectTo: `${base}?error=import_failed` });
    revalidatePath(base);
    return NextResponse.json({ redirectTo: `${base}?imported=${courses.length}` });
  }

  if (op === "create") {
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ redirectTo: `${base}?error=invalid` });
    const supabase = await createSupabaseServerClient();
    const { data: course, error } = await supabase.from("courses").insert({ code: parsed.data.code, category: parsed.data.category }).select("id").single();
    if (error || !course) return NextResponse.json({ redirectTo: `${base}?error=create_failed` });
    const { error: translationError } = await supabase.from("course_translations").insert([
      { course_id: course.id, locale: "en", name: parsed.data.name_en },
      { course_id: course.id, locale: "ar", name: parsed.data.name_ar },
      { course_id: course.id, locale: "fr", name: parsed.data.name_fr },
    ]);
    if (translationError) {
      await supabase.from("courses").delete().eq("id", course.id);
      return NextResponse.json({ redirectTo: `${base}?error=translation_failed` });
    }
    revalidatePath(base);
    return NextResponse.json({ redirectTo: `${base}?created=1` });
  }

  if (op === "delete") {
    const parsed = z.object({ course_id: z.uuid() }).safeParse({ course_id: body.course_id });
    if (!parsed.success) return NextResponse.json({ redirectTo: `${base}?error=invalid` });
    const admin = createSupabaseAdminClient();
    // A course cannot be removed while classes still reference it (FK has no cascade).
    const { count } = await admin.from("class_groups").select("id", { count: "exact", head: true }).eq("course_id", parsed.data.course_id);
    if (count && count > 0) return NextResponse.json({ redirectTo: `${base}?error=course_in_use` });
    const { error } = await admin.from("courses").delete().eq("id", parsed.data.course_id);
    if (error) return NextResponse.json({ redirectTo: `${base}?error=delete_failed` });
    revalidatePath(base);
    return NextResponse.json({ redirectTo: `${base}?removed=1` });
  }

  return NextResponse.json({ error: "unknown_op" }, { status: 400 });
}
