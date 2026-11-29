import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabasePublicEnv } from "./env";
import type { Database } from "./database.types";

export async function createSupabaseServerClient() {
  const cookieStore = await cookies();
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY } = getSupabasePublicEnv();

  return createServerClient<Database>(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Server Components cannot write cookies; actions and route handlers can.
        }
      },
    },
  });
}

/*
 * Read-only variant for authorization checks (getCurrentActor), used by both
 * Server Components and Server Actions. Its setAll is a deliberate no-op so a
 * getUser() call here NEVER rewrites the browser's auth cookie.
 *
 * Why this matters: @supabase/ssr stores the session in chunked cookies and, on
 * token refresh, DELETES the old chunks before writing new ones. Inside a
 * Server Action cookie writes DO reach the browser, so a refresh triggered by an
 * auth check would rotate the cookie mid-request — and the redirect that follows
 * races into the window where the delete has applied but the new cookie has not,
 * producing a transient "Auth session missing" and bouncing the user to /login.
 * By never writing here, the browser keeps its existing cookie across the
 * redirect; the proxy (middleware, on GET requests where its Set-Cookie DOES
 * propagate) remains the single place that refreshes and persists the session.
 */
export async function createSupabaseServerClientReadOnly() {
  const cookieStore = await cookies();
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY } = getSupabasePublicEnv();

  return createServerClient<Database>(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll() {
        // Intentionally no-op: never mutate the browser's auth cookie from an
        // authorization read. The proxy owns session refresh.
      },
    },
  });
}
