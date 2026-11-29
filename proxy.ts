import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

/* Root "/" has no page: every route lives under /[lang]. A permanent redirect
   to the English homepage consolidates link equity on /en (canonical there),
   which is also the x-default target declared in every hreflang set. */
export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === "/") return NextResponse.redirect(new URL("/en", request.url), 308);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next({ request });
  // Do NOT refresh the session on non-GET requests. Every /portal mutation here is
  // a Server Action (POST), and on those the middleware's refreshed Set-Cookie never
  // reaches the browser — so rotating the refresh token here would strand the
  // browser with the old, now-consumed token and sign the user out on the next
  // request. The action runs its own getUser() whose cookie writes DO reach the
  // browser, so let it own the refresh.
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next({ request });
  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      },
    },
  });
  await supabase.auth.getUser();
  return response;
}

export const config = {
  matcher: ["/", "/:lang/portal/:path*"],
};
