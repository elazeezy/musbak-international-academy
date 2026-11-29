import "server-only";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

type LocalParts = { year: number; month: number; day: number; hour: number; minute: number; weekday: number };

function partsAt(timestamp: number, timezone: string): LocalParts {
  const values = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(timestamp);
  const part = (type: Intl.DateTimeFormatPartTypes) => values.find((item) => item.type === type)?.value ?? "0";
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { year: Number(part("year")), month: Number(part("month")), day: Number(part("day")), hour: Number(part("hour")), minute: Number(part("minute")), weekday: weekdays[part("weekday")] ?? 0 };
}

function localTimeToEpoch(date: string, localTime: string, timezone: string): number | null {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = localTime.slice(0, 5).split(":").map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let candidate = target;
  for (let count = 0; count < 4; count += 1) {
    const actual = partsAt(candidate, timezone);
    const actualAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
    const difference = target - actualAsUtc;
    if (difference === 0) break;
    candidate += difference;
  }
  const verify = partsAt(candidate, timezone);
  return verify.year === year && verify.month === month && verify.day === day && verify.hour === hour && verify.minute === minute ? candidate : null;
}

/*
 * Materialize concrete class_sessions from the recurring `schedules` rows so
 * attendance has something to record against. Sessions are created ahead of time
 * for the next `days` days. This runs from three places so attendance always works:
 *   - the daily cron (keeps a rolling window of upcoming sessions)
 *   - right after an admin creates a class + schedule (so sessions exist at once)
 *   - lazily when a teacher opens their attendance page (safety net without cron)
 *
 * Upserts are idempotent on (class_group_id, starts_at), so calling it repeatedly
 * never duplicates a session. Returns the number of session slots computed.
 */
export async function generateUpcomingSessions(admin: AdminClient, options: { groupIds?: string[]; days?: number } = {}): Promise<number> {
  const days = options.days ?? 14;
  const now = new Date();

  let scheduleQuery = admin.from("schedules").select("id,class_group_id,weekday,local_start,duration_minutes,timezone,starts_on,ends_on").eq("active", true);
  if (options.groupIds) {
    if (options.groupIds.length === 0) return 0;
    scheduleQuery = scheduleQuery.in("class_group_id", options.groupIds);
  }
  const { data: schedules, error: schedulesError } = await scheduleQuery;
  if (schedulesError || !schedules?.length) return 0;

  const groupIds = [...new Set(schedules.map((schedule) => schedule.class_group_id))];
  const { data: groups } = await admin.from("class_groups").select("id").eq("status", "active").in("id", groupIds);
  const activeGroups = new Set((groups ?? []).map((group) => group.id));

  const generatedByTime = new Map<string, { class_group_id: string; starts_at: string; ends_at: string }>();
  for (const schedule of schedules) {
    if (!activeGroups.has(schedule.class_group_id)) continue;
    let localToday: LocalParts;
    try { localToday = partsAt(now.getTime(), schedule.timezone); } catch { continue; }
    const base = Date.UTC(localToday.year, localToday.month - 1, localToday.day);
    for (let offset = 0; offset < days; offset += 1) {
      const date = new Date(base + offset * 86400000);
      const dateString = date.toISOString().slice(0, 10);
      const weekday = date.getUTCDay();
      if (weekday !== schedule.weekday || dateString < schedule.starts_on || (schedule.ends_on && dateString > schedule.ends_on)) continue;
      const timestamp = localTimeToEpoch(dateString, schedule.local_start, schedule.timezone);
      if (timestamp === null || timestamp <= now.getTime()) continue;
      const startsAt = new Date(timestamp).toISOString();
      generatedByTime.set(`${schedule.class_group_id}:${startsAt}`, { class_group_id: schedule.class_group_id, starts_at: startsAt, ends_at: new Date(timestamp + schedule.duration_minutes * 60000).toISOString() });
    }
  }

  const generated = [...generatedByTime.values()];
  for (let start = 0; start < generated.length; start += 500) {
    await admin.from("class_sessions").upsert(generated.slice(start, start + 500), { onConflict: "class_group_id,starts_at", ignoreDuplicates: true });
  }
  return generated.length;
}
