-- =====================================================================
-- AayuMarg: security hardening. Run ONCE in Supabase -> SQL Editor. Safe to re-run.
-- The app talks to Supabase ONLY from the server with the service-role key, so the browser-facing
-- roles (anon, authenticated) need no access at all. This is defence in depth on top of RLS.
-- =====================================================================

-- 1) Browser roles get nothing, now or for tables created later.
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

-- 2) RLS on every table (idempotent; no policies = only the service role can read/write).
alter table public.profiles      enable row level security;
alter table public.vitals        enable row level security;
alter table public.documents     enable row level security;
alter table public.doctors       enable row level security;
alter table public.bookings      enable row level security;
alter table public.prescriptions enable row level security;

-- 3) Private bucket with hard limits enforced by Storage itself (the API already checks them too).
update storage.buckets
   set public = false,
       file_size_limit = 4194304,
       allowed_mime_types = array['application/pdf','image/jpeg','image/png','image/webp']
 where id = 'medical-docs';

-- 4) Data-integrity guards (NOT VALID = existing rows are not re-checked, new/changed rows are).
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'bookings_status_check') then
    alter table public.bookings add constraint bookings_status_check
      check (status in ('Awaiting payment','Confirmed','Cancelled','Completed')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'prescriptions_rx_ref_check') then
    alter table public.prescriptions add constraint prescriptions_rx_ref_check
      check (rx_ref ~ '^[A-Za-z0-9_-]{3,60}$') not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'documents_size_check') then
    alter table public.documents add constraint documents_size_check
      check (size between 1 and 4194304) not valid;
  end if;
end $$;

-- 5) One uploaded file path can belong to only one document row.
create unique index if not exists documents_storage_path_unique on public.documents (storage_path);
