-- GetMyDoctor: Unclaimed clinic listings, ownership claim requests, and patient edit reports.
-- Clinics created by an organization owner/admin default to is_claimed = true.
-- Scraped/seeded public listings should be inserted with is_claimed = false.

alter table public.clinics
  add column if not exists is_claimed boolean not null default true;

comment on column public.clinics.is_claimed is
  'true when owned/managed by a registered organization owner; false for public/scraped unclaimed listings.';

-- Only platform admins (via RPC/SQL) should flip is_claimed; keep column out of regular authenticated update grant.
grant select (is_claimed) on public.clinics to anon, authenticated;

-- ---------------------------------------------------------------- clinic_claims
create table if not exists public.clinic_claims (
  id text primary key,
  clinic_id text not null references public.clinics(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  requester_name text not null check (char_length(requester_name) between 1 and 120),
  requester_email text not null default '' check (char_length(requester_email) <= 200),
  requester_phone text not null check (char_length(requester_phone) between 5 and 30),
  role_at_clinic text not null default 'Owner / Doctor' check (char_length(role_at_clinic) between 1 and 80),
  notes text not null default '' check (char_length(notes) <= 1000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null
);

create index if not exists clinic_claims_clinic_idx on public.clinic_claims (clinic_id, created_at desc);
create index if not exists clinic_claims_status_idx on public.clinic_claims (status, created_at desc);
create index if not exists clinic_claims_user_idx on public.clinic_claims (user_id);

-- Enforce one active pending claim per user per clinic
create unique index if not exists clinic_claims_unique_pending_idx
  on public.clinic_claims (clinic_id, user_id)
  where status = 'pending';

create or replace function public.clinic_claims_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.id := coalesce(nullif(new.id, ''), public.make_id('clm'));
  new.user_id := auth.uid();
  new.status := 'pending';
  new.created_at := now();
  new.reviewed_at := null;
  new.reviewed_by := null;
  new.requester_name := left(btrim(new.requester_name), 120);
  new.requester_email := left(coalesce(btrim(new.requester_email), ''), 200);
  new.requester_phone := left(btrim(new.requester_phone), 30);
  new.role_at_clinic := left(coalesce(nullif(btrim(new.role_at_clinic), ''), 'Owner / Doctor'), 80);
  new.notes := left(coalesce(btrim(new.notes), ''), 1000);
  return new;
end $$;

drop trigger if exists trg_clinic_claims_before_insert on public.clinic_claims;
create trigger trg_clinic_claims_before_insert
  before insert on public.clinic_claims
  for each row execute function public.clinic_claims_before_insert();

alter table public.clinic_claims enable row level security;

drop policy if exists clinic_claims_select on public.clinic_claims;
create policy clinic_claims_select on public.clinic_claims
  for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());

drop policy if exists clinic_claims_insert on public.clinic_claims;
create policy clinic_claims_insert on public.clinic_claims
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.clinics c
      where c.id = clinic_id
        and c.is_claimed = false
        and c.is_published = true
    )
  );

-- ---------------------------------------------------------------- clinic_reports
create table if not exists public.clinic_reports (
  id text primary key,
  clinic_id text not null references public.clinics(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  reporter_name text not null default '' check (char_length(reporter_name) <= 120),
  reporter_contact text not null default '' check (char_length(reporter_contact) <= 160),
  issue_type text not null check (issue_type in ('wrong_phone','wrong_hours','wrong_address','wrong_doctors','closed','other')),
  details text not null check (char_length(details) between 5 and 1500),
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null
);

create index if not exists clinic_reports_clinic_idx on public.clinic_reports (clinic_id, created_at desc);
create index if not exists clinic_reports_status_idx on public.clinic_reports (status, created_at desc);

create or replace function public.clinic_reports_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.id := coalesce(nullif(new.id, ''), public.make_id('rpt'));
  new.user_id := auth.uid();
  new.status := 'open';
  new.created_at := now();
  new.resolved_at := null;
  new.resolved_by := null;
  new.reporter_name := left(coalesce(btrim(new.reporter_name), ''), 120);
  new.reporter_contact := left(coalesce(btrim(new.reporter_contact), ''), 160);
  new.details := left(btrim(new.details), 1500);
  return new;
end $$;

drop trigger if exists trg_clinic_reports_before_insert on public.clinic_reports;
create trigger trg_clinic_reports_before_insert
  before insert on public.clinic_reports
  for each row execute function public.clinic_reports_before_insert();

alter table public.clinic_reports enable row level security;

drop policy if exists clinic_reports_select on public.clinic_reports;
create policy clinic_reports_select on public.clinic_reports
  for select to authenticated
  using (
    public.is_platform_admin()
    or public.has_clinic_role(clinic_id, array['owner','admin'])
  );

drop policy if exists clinic_reports_insert on public.clinic_reports;
create policy clinic_reports_insert on public.clinic_reports
  for insert to anon, authenticated
  with check (
    public.clinic_is_public(clinic_id) or public.is_platform_admin()
  );

-- ---------------------------------------------------------------- grants
grant select, insert on public.clinic_claims to authenticated;
grant select, insert on public.clinic_reports to authenticated;
grant insert on public.clinic_reports to anon;

-- ---------------------------------------------------------------- admin RPCs
create or replace function public.admin_set_clinic_claimed(p_clinic text, p_claimed boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_org text;
begin
  if not public.is_platform_admin() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  update public.clinics
     set is_claimed = p_claimed,
         updated_at = now()
   where id = p_clinic
  returning org_id into v_org;
  if v_org is not null then
    perform public.log_audit(
      v_org,
      case when p_claimed then 'clinic_claimed' else 'clinic_unclaimed' end,
      'clinic',
      p_clinic,
      case when p_claimed then 'Clinic marked as claimed' else 'Clinic marked as unclaimed public listing' end
    );
  end if;
end $$;

create or replace function public.admin_review_clinic_claim(p_claim text, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_claim public.clinic_claims;
  v_clinic public.clinics;
  v_org_id text;
  v_slug text;
  v_email text;
  v_name text;
begin
  if not public.is_platform_admin() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_status not in ('approved','rejected') then
    raise exception 'Invalid status';
  end if;

  select * into v_claim from public.clinic_claims where id = p_claim for update;
  if not found then
    raise exception 'Claim request not found';
  end if;
  if v_claim.status <> 'pending' then
    raise exception 'Claim request already reviewed';
  end if;

  update public.clinic_claims
     set status = p_status,
         reviewed_at = now(),
         reviewed_by = auth.uid()
   where id = p_claim;

  if p_status = 'approved' then
    select * into v_clinic from public.clinics where id = v_claim.clinic_id for update;
    if found then
      -- Reuse claimant's existing owned organization if one exists; otherwise create one for them.
      select om.org_id into v_org_id
        from public.org_members om
       where om.user_id = v_claim.user_id
         and om.role = 'owner'
         and om.is_active = true
       order by om.created_at asc
       limit 1;

      if v_org_id is null then
        v_org_id := public.make_id('org');
        v_slug := regexp_replace(lower(v_clinic.name), '[^a-z0-9]+', '-', 'g');
        v_slug := trim(both '-' from v_slug);
        if v_slug = '' then v_slug := 'clinic-org'; end if;
        while exists (select 1 from public.organizations where slug = v_slug) loop
          v_slug := v_slug || '-' || right(public.make_id('x'), 4);
        end loop;

        insert into public.organizations (id, owner_id, name, slug, status)
        values (v_org_id, v_claim.user_id, v_clinic.name, v_slug, 'active');

        select email, full_name into v_email, v_name
          from public.profiles where id = v_claim.user_id;

        insert into public.org_members (id, org_id, user_id, email, full_name, role)
        values (
          public.make_id('mem'),
          v_org_id,
          v_claim.user_id,
          coalesce(nullif(v_claim.requester_email, ''), v_email, ''),
          coalesce(nullif(v_claim.requester_name, ''), v_name, 'Clinic Owner'),
          'owner'
        );
      end if;

      update public.clinics
         set org_id = v_org_id,
             owner_id = v_claim.user_id,
             is_claimed = true,
             verification_status = 'verified',
             updated_at = now()
       where id = v_clinic.id;

      -- Close any other pending claims for the same clinic
      update public.clinic_claims
         set status = 'rejected',
             reviewed_at = now(),
             reviewed_by = auth.uid()
       where clinic_id = v_clinic.id
         and id <> p_claim
         and status = 'pending';

      perform public.log_audit(v_org_id, 'claim_approved', 'clinic', v_clinic.id,
        'Ownership claim approved for ' || v_clinic.name);
    end if;
  end if;
end $$;

create or replace function public.admin_resolve_clinic_report(p_report text, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_status not in ('resolved','dismissed','open') then
    raise exception 'Invalid status';
  end if;
  update public.clinic_reports
     set status = p_status,
         resolved_at = case when p_status = 'open' then null else now() end,
         resolved_by = case when p_status = 'open' then null else auth.uid() end
   where id = p_report;
end $$;

grant execute on function
  public.admin_set_clinic_claimed(text, boolean),
  public.admin_review_clinic_claim(text, text),
  public.admin_resolve_clinic_report(text, text)
  to authenticated;
