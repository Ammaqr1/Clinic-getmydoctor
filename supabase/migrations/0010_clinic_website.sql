-- GetMyDoctor: Optional website column on clinics.
-- Allows clinics and scraped public listings to store an optional website link.

alter table public.clinics
  add column if not exists website text;

comment on column public.clinics.website is
  'Optional public website URL for the clinic (http/https).';

-- Keep explicit column-level grants in sync with 0002_security_and_functions.sql
grant select (website) on public.clinics to anon, authenticated;
grant update (website) on public.clinics to authenticated;
