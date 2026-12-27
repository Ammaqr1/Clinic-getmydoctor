-- GetMyDoctor: Track patient demand / interest in booking online at unclaimed clinics.
-- Allows platform admins to prioritize which Kochi clinics to contact and onboard first.
-- Regular users can submit interest (even anonymously) and see aggregate counts only — never other users' contacts.

create table if not exists public.clinic_booking_interest (
  id text primary key,
  clinic_id text not null references public.clinics(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  patient_name text not null default '' check (char_length(patient_name) <= 120),
  patient_contact text not null default '' check (char_length(patient_contact) <= 160),
  preferred_note text not null default '' check (char_length(preferred_note) <= 500),
  source text not null default 'detail_page' check (source in ('detail_page', 'directory_card')),
  created_at timestamptz not null default now()
);

create index if not exists clinic_booking_interest_clinic_idx
  on public.clinic_booking_interest (clinic_id, created_at desc);

create index if not exists clinic_booking_interest_created_idx
  on public.clinic_booking_interest (created_at desc);

create unique index if not exists clinic_booking_interest_unique_user_idx
  on public.clinic_booking_interest (clinic_id, user_id)
  where user_id is not null;

create or replace function public.clinic_booking_interest_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.id := coalesce(nullif(new.id, ''), public.make_id('int'));
  new.user_id := auth.uid();
  new.created_at := now();
  new.patient_name := left(coalesce(btrim(new.patient_name), ''), 120);
  new.patient_contact := left(coalesce(btrim(new.patient_contact), ''), 160);
  new.preferred_note := left(coalesce(btrim(new.preferred_note), ''), 500);
  if new.source not in ('detail_page', 'directory_card') then
    new.source := 'detail_page';
  end if;
  return new;
end $$;

drop trigger if exists trg_clinic_booking_interest_before_insert on public.clinic_booking_interest;
create trigger trg_clinic_booking_interest_before_insert
  before insert on public.clinic_booking_interest
  for each row execute function public.clinic_booking_interest_before_insert();

alter table public.clinic_booking_interest enable row level security;

-- Signed-in users can check their own row; platform admins and clinic owners/admins can view all rows for their clinics.
drop policy if exists clinic_booking_interest_select on public.clinic_booking_interest;
create policy clinic_booking_interest_select on public.clinic_booking_interest
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_platform_admin()
    or public.has_clinic_role(clinic_id, array['owner', 'admin'])
  );

-- Visitors (anon or signed-in) can register interest only on public, unclaimed clinics.
drop policy if exists clinic_booking_interest_insert on public.clinic_booking_interest;
create policy clinic_booking_interest_insert on public.clinic_booking_interest
  for insert to anon, authenticated
  with check (
    public.is_platform_admin()
    or exists (
      select 1 from public.clinics c
      where c.id = clinic_id
        and c.is_claimed = false
        and c.is_published = true
        and c.verification_status = 'verified'
    )
  );

-- Aggregate count helper so visitors see social proof ("12 people interested") without exposing personal data.
create or replace function public.get_clinic_booking_interest_counts(p_clinic_ids text[])
returns table (clinic_id text, interest_count bigint)
language sql stable security definer set search_path = public as $$
  select i.clinic_id, count(*)::bigint as interest_count
    from public.clinic_booking_interest i
   where i.clinic_id = any(p_clinic_ids)
   group by i.clinic_id;
$$;

grant select, insert on public.clinic_booking_interest to authenticated;
grant insert on public.clinic_booking_interest to anon;
grant execute on function public.get_clinic_booking_interest_counts(text[]) to anon, authenticated;
