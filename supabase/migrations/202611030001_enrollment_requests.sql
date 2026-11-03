-- Public enrollment / registration requests ("enquiries").
-- Submitted from the public website by prospective students or parents.
-- Rows are written by the server using the service-role key (anon/authenticated
-- cannot insert); the academy admin reads and triages them in the portal.

create table public.enrollment_requests (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text not null,
  phone text,
  country text,
  timezone text,
  student_type text not null default 'self' check (student_type in ('self', 'child', 'other')),
  age_group text,
  course_ids text[] not null default '{}',
  course_labels text not null default '',
  preferred_days smallint[] not null default '{}',
  preferred_time text,
  message text,
  locale text not null default 'en' check (locale in ('en', 'ar', 'fr')),
  status text not null default 'new' check (status in ('new', 'contacted', 'enrolled', 'archived')),
  created_at timestamptz not null default now(),
  handled_by uuid references auth.users(id) on delete set null,
  handled_at timestamptz
);
create index enrollment_requests_status_idx on public.enrollment_requests(status, created_at desc);

alter table public.enrollment_requests enable row level security;

-- Only the academy admin can read or triage requests through the portal.
create policy enrollment_requests_admin on public.enrollment_requests
  for all using (private.has_role('admin')) with check (private.has_role('admin'));

-- New tables are not covered by the base migration's blanket grants, so grant
-- explicitly. Inserts happen server-side with the service role; the public
-- (anon/authenticated) never writes directly.
grant select, insert, update, delete on public.enrollment_requests to service_role;
grant select, update on public.enrollment_requests to authenticated;
revoke all on public.enrollment_requests from anon;
