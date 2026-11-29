"use client";

import { createContext, useContext, useState } from "react";
import { useRouter } from "next/navigation";

/*
 * Submits a form to a Route Handler with fetch() (JSON), then navigates with the
 * router on the { redirectTo } it returns. This deliberately avoids Server
 * Actions: a Server Action makes Next re-render the current route as part of its
 * response, and that render receives an empty cookie store, so the admin page's
 * auth check bounces the user to /login. A fetch + router navigation keeps the
 * session (every normal request carries the cookie) and lands on the target.
 */

const PendingContext = createContext(false);
export const useApiPending = () => useContext(PendingContext);

export function ApiForm({
  endpoint,
  op,
  className,
  children,
}: {
  endpoint: string;
  op: string;
  className?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const fd = new FormData(form);
    const payload: Record<string, string | string[]> = { op };
    for (const key of new Set(Array.from(fd.keys()))) {
      const all = fd.getAll(key).filter((v): v is string => typeof v === "string");
      // Repeated fields (e.g. class weekday checkboxes) become arrays; single
      // fields stay scalar so the endpoint's zod schemas parse them directly.
      payload[key] = all.length > 1 ? all : all[0];
    }
    setPending(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as { redirectTo?: string } | null;
      if (data?.redirectTo) {
        // router.push ONLY — no router.refresh(). The push navigates to the new
        // URL (?imported=N / ?created=1), a fresh server fetch that already
        // reflects the mutation (the handler revalidated the path). Adding
        // router.refresh() on top was triggering a second render/prefetch cycle
        // that bounced to /login after the successful landing, and a hard
        // window.location navigation made the landing itself 307 to /login — so
        // a single router.push is the one that lands and stays.
        router.push(data.redirectTo);
        // Soft navigation keeps this component mounted, so clear the pending
        // state ourselves — otherwise the button is stuck showing its spinner
        // even though the request already finished and the page has moved on.
        setPending(false);
      } else {
        setPending(false);
      }
    } catch {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className={className} aria-busy={pending}>
      <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>
    </form>
  );
}
