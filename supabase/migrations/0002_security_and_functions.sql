-- Row Level Security + transactional booking functions.
-- All state-changing booking/queue/invoice logic lives in SECURITY DEFINER functions
-- that check the caller explicitly; clients get no direct write access to those tables.

-- ================================================================ helper functions
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_platform_admin from public.profiles where id = auth.uid()), false)
$$;

-- Active staff membership of the caller in an org, restricted to the given roles.
create or replace function public.has_org_role(p_org text, p_roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.org_members m
    where m.org_id = p_org and m.user_id = auth.uid() and m.is_active
      and m.role = any (p_roles)
  )
$$;

-- Owners/admins reach every clinic in their org; receptionists/doctors only assigned ones.
create or replace function public.has_clinic_role(p_clinic text, p_roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.clinics c
    join public.org_members m on m.org_id = c.org_id
    where c.id = p_clinic and m.user_id = auth.uid() and m.is_active
      and m.role = any (p_roles)
      and (m.role in ('owner','admin') or p_clinic = any (m.clinic_ids))
  )
$$;

create or replace function public.clinic_is_public(p_clinic text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.clinics c
    where c.id = p_clinic and c.is_published and c.verification_status = 'verified'
  )
$$;

create or replace function public.today_ist() returns date
language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function public.make_id(p_prefix text default 'id') returns text
language sql volatile as $$
  select p_prefix || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 14)
$$;

-- Link staff invites to the signed-in user (call after login; also done by triggers).
create or replace function public.claim_memberships() returns int
language plpgsql security definer set search_path = public as $$
declare n int; v_email text;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select email into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then return 0; end if;
  update public.org_members set user_id = auth.uid()
   where user_id is null and lower(email) = lower(v_email);
  get diagnostics n = row_count;
  return n;
end $$;

-- Clients may not choose org_members.user_id; admins may not hand out 'owner'.
-- Not SECURITY DEFINER on purpose: current_user is 'authenticated' for direct client writes
-- and the function owner when called from our RPCs. Named so it fires before the bind trigger.
create or replace function public.org_members_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and not public.is_platform_admin() then
    if tg_op = 'INSERT' then
      if new.role = 'owner' then
        raise exception 'Cannot create owner members' using errcode = '42501';
      end if;
      new.user_id := null;
    else
      if old.role = 'owner' or new.role = 'owner' then
        raise exception 'Owner membership cannot be changed' using errcode = '42501';
      end if;
      new.org_id := old.org_id; new.user_id := old.user_id; new.email := old.email;
    end if;
  end if;
  return new;
end $$;
create trigger org_members_a_guard before insert or update on public.org_members
  for each row execute function public.org_members_guard();

-- When staff are invited, bind to an existing profile with the same email.
create or replace function public.org_members_bind_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.email := lower(new.email);
  if new.user_id is null then
    select p.id into new.user_id from public.profiles p where lower(p.email) = new.email limit 1;
  end if;
  return new;
end $$;
create trigger org_members_b_bind_user before insert on public.org_members
  for each row execute function public.org_members_bind_user();

-- ================================================================ RLS
alter table public.profiles            enable row level security;
alter table public.family_members      enable row level security;
alter table public.consents            enable row level security;
alter table public.organizations       enable row level security;
alter table public.org_members         enable row level security;
alter table public.clinics             enable row level security;
alter table public.doctor_clinics      enable row level security;
alter table public.schedule_exceptions enable row level security;
alter table public.sessions            enable row level security;
alter table public.appointments        enable row level security;
alter table public.visit_notes         enable row level security;
alter table public.invoices            enable row level security;
alter table public.audit_logs          enable row level security;

-- profiles
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_platform_admin());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- family members / consents: owner only
create policy family_all on public.family_members for all to authenticated
  using (owner_user_id = auth.uid()) with check (owner_user_id = auth.uid());
create policy consents_all on public.consents for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- organizations (created via create_organization(); status changed via admin RPC)
create policy orgs_select on public.organizations for select to authenticated
  using (owner_id = auth.uid()
         or public.has_org_role(id, array['owner','admin','receptionist','doctor'])
         or public.is_platform_admin());
create policy orgs_update on public.organizations for update to authenticated
  using (public.has_org_role(id, array['owner','admin']))
  with check (public.has_org_role(id, array['owner','admin']));

-- org members
create policy members_select on public.org_members for select to authenticated
  using (user_id = auth.uid()
         or public.has_org_role(org_id, array['owner','admin'])
         or public.is_platform_admin());
create policy members_insert on public.org_members for insert to authenticated
  with check (public.has_org_role(org_id, array['owner','admin']));
create policy members_update on public.org_members for update to authenticated
  using (public.has_org_role(org_id, array['owner','admin']) and role <> 'owner')
  with check (public.has_org_role(org_id, array['owner','admin']));
create policy members_delete on public.org_members for delete to authenticated
  using (public.has_org_role(org_id, array['owner','admin']) and role <> 'owner');

-- clinics: public directory shows published + verified clinics
create policy clinics_select on public.clinics for select to anon, authenticated
  using ((is_published and verification_status = 'verified')
         or public.has_clinic_role(id, array['owner','admin','receptionist','doctor'])
         or public.is_platform_admin());
create policy clinics_insert on public.clinics for insert to authenticated
  with check (public.has_org_role(org_id, array['owner','admin'])
              and owner_id = auth.uid() and verification_status = 'pending');
create policy clinics_update on public.clinics for update to authenticated
  using (public.has_clinic_role(id, array['owner','admin']))
  with check (public.has_clinic_role(id, array['owner','admin']));
create policy clinics_delete on public.clinics for delete to authenticated
  using (public.has_clinic_role(id, array['owner']));

-- doctors
create policy doctors_select on public.doctor_clinics for select to anon, authenticated
  using ((is_active and public.clinic_is_public(clinic_id))
         or public.has_clinic_role(clinic_id, array['owner','admin','receptionist','doctor'])
         or public.is_platform_admin());
create policy doctors_write on public.doctor_clinics for all to authenticated
  using (public.has_clinic_role(clinic_id, array['owner','admin']))
  with check (public.has_clinic_role(clinic_id, array['owner','admin'])
              and org_id = (select c.org_id from public.clinics c where c.id = clinic_id));

-- schedule exceptions
create policy exceptions_select on public.schedule_exceptions for select to authenticated
  using (public.has_clinic_role(clinic_id, array['owner','admin','receptionist','doctor']));
create policy exceptions_write on public.schedule_exceptions for all to authenticated
  using (public.has_clinic_role(clinic_id, array['owner','admin','receptionist']))
  with check (public.has_clinic_role(clinic_id, array['owner','admin','receptionist'])
              and org_id = (select c.org_id from public.clinics c where c.id = clinic_id));

-- sessions: readable by the public for public clinics; written only by functions
create policy sessions_select on public.sessions for select to anon, authenticated
  using (public.clinic_is_public(clinic_id)
         or public.has_clinic_role(clinic_id, array['owner','admin','receptionist','doctor']));

-- appointments: patient sees own, clinic staff see their clinic's; writes only via functions
create policy appts_select on public.appointments for select to authenticated
  using (patient_user_id = auth.uid()
         or public.has_clinic_role(clinic_id, array['owner','admin','receptionist','doctor']));

-- visit notes: clinical staff full access; patient only once shared
create policy notes_staff on public.visit_notes for all to authenticated
  using (public.has_clinic_role(clinic_id, array['owner','admin','doctor']))
  with check (public.has_clinic_role(clinic_id, array['owner','admin','doctor'])
              and exists (select 1 from public.appointments a
                          where a.id = appointment_id and a.clinic_id = visit_notes.clinic_id));
create policy notes_patient on public.visit_notes for select to authenticated
  using (shared_with_patient
         and exists (select 1 from public.appointments a
                     where a.id = appointment_id and a.patient_user_id = auth.uid()));

-- invoices: patient sees own; billing staff see their clinic's; writes via functions
create policy invoices_select on public.invoices for select to authenticated
  using (patient_user_id = auth.uid()
         or public.has_clinic_role(clinic_id, array['owner','admin','receptionist']));

-- audit logs: owners/admins read; written by functions only
create policy audit_select on public.audit_logs for select to authenticated
  using (public.has_org_role(org_id, array['owner','admin']) or public.is_platform_admin());

-- ================================================================ grants (defence in depth)
revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to anon, authenticated;

grant select on public.clinics, public.doctor_clinics, public.sessions to anon;
grant select on public.profiles, public.family_members, public.consents, public.organizations,
  public.org_members, public.clinics, public.doctor_clinics, public.schedule_exceptions,
  public.sessions, public.appointments, public.visit_notes, public.invoices, public.audit_logs
  to authenticated;

grant update (full_name, phone, city, gender, dob) on public.profiles to authenticated;
grant insert, update, delete on public.family_members, public.consents to authenticated;
grant update (name, legal_name, gstin, license_no) on public.organizations to authenticated;
grant insert, delete on public.org_members to authenticated;
grant update (full_name, role, clinic_ids, is_active) on public.org_members to authenticated;
grant insert, delete on public.clinics to authenticated;
grant update (name, slug, address, city, area, phone, timezone, specialties, languages,
  opening_hours, map_url, latitude, longitude, place_id, booking_window_days, cutoff_minutes,
  walkin_reserve_pct, image_key, is_published) on public.clinics to authenticated;
grant insert, update, delete on public.doctor_clinics, public.schedule_exceptions,
  public.visit_notes to authenticated;

-- ================================================================ audit helper (internal)
create or replace function public.log_audit(
  p_org text, p_action text, p_entity text, p_entity_id text, p_summary text
) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_logs (id, org_id, actor_uid, actor_email, action, entity, entity_id, summary)
  values (public.make_id('log'), p_org, auth.uid(),
          (select email from public.profiles where id = auth.uid()),
          p_action, p_entity, p_entity_id, left(p_summary, 300));
end $$;
revoke execute on function public.log_audit(text,text,text,text,text) from public, anon, authenticated;

-- ================================================================ slot helpers
create or replace function public.hhmm_to_min(p text) returns int
language sql immutable as $$ select split_part(p, ':', 1)::int * 60 + split_part(p, ':', 2)::int $$;

create or replace function public.min_to_hhmm(p int) returns text
language sql immutable as $$ select lpad(((p % 1440) / 60)::text, 2, '0') || ':' || lpad((p % 60)::text, 2, '0') $$;

create or replace function public.session_slots(p_start text, p_end text, p_slot int) returns text[]
language sql immutable as $$
  select coalesce(array_agg(public.min_to_hhmm(m) order by m), '{}')
  from generate_series(public.hhmm_to_min(p_start), public.hhmm_to_min(p_end) - greatest(5, p_slot),
                       greatest(5, p_slot)) as m
$$;

create or replace function public.online_capacity_limit(p_capacity int, p_reserve int) returns int
language sql immutable as $$
  select greatest(0, floor(p_capacity * (1 - greatest(0, least(80, p_reserve)) / 100.0))::int)
$$;

-- ================================================================ create_organization
create or replace function public.create_organization(
  p_name text, p_legal_name text default null, p_gstin text default null, p_license_no text default null
) returns public.organizations
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_slug text;
  v_org public.organizations;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 then
    raise exception 'Organization name is required' using errcode = '22023';
  end if;
  select email, full_name into v_email, v_name from public.profiles where id = v_uid;

  v_slug := left(trim(both '-' from regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g')), 64);
  if v_slug = '' then v_slug := 'org'; end if;
  while exists (select 1 from public.organizations where slug = v_slug) loop
    v_slug := left(v_slug, 56) || '-' || substr(md5(random()::text), 1, 5);
  end loop;

  insert into public.organizations (id, owner_id, name, legal_name, gstin, license_no, slug,
                                    invoice_counter_year)
  values (public.make_id('org'), v_uid, trim(p_name), nullif(trim(p_legal_name), ''),
          nullif(trim(p_gstin), ''), nullif(trim(p_license_no), ''), v_slug,
          extract(year from public.today_ist())::int)
  returning * into v_org;

  insert into public.org_members (id, org_id, user_id, email, full_name, role)
  values (v_org.id || '_' || v_uid::text, v_org.id, v_uid, coalesce(v_email, ''),
          coalesce(v_name, ''), 'owner');

  perform public.log_audit(v_org.id, 'create', 'organization', v_org.id, 'Organization created');
  return v_org;
end $$;

-- ================================================================ platform admin actions
create or replace function public.admin_set_org_status(p_org text, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Forbidden' using errcode = '42501'; end if;
  if p_status not in ('pending','verified','suspended') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;
  update public.organizations set status = p_status where id = p_org;
  perform public.log_audit(p_org, 'status', 'organization', p_org, 'Status set to ' || p_status);
end $$;

create or replace function public.admin_set_clinic_verification(p_clinic text, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare v_org text;
begin
  if not public.is_platform_admin() then raise exception 'Forbidden' using errcode = '42501'; end if;
  if p_status not in ('pending','verified','rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;
  update public.clinics set verification_status = p_status where id = p_clinic returning org_id into v_org;
  if v_org is not null then
    perform public.log_audit(v_org, 'verify', 'clinic', p_clinic, 'Verification set to ' || p_status);
  end if;
end $$;

-- ================================================================ book_appointment
create or replace function public.book_appointment(
  p_session_id text,
  p_patient_name text,
  p_channel text default 'web',
  p_patient_phone text default null,
  p_patient_relation text default 'self',
  p_patient_profile_id text default null,
  p_slot_time text default null,
  p_reason text default null
) returns public.appointments
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  s public.sessions;
  c public.clinics;
  v_online boolean := p_channel in ('web');
  v_max int;
  v_slot text := nullif(trim(coalesce(p_slot_time, '')), '');
  v_all text[];
  v_token int;
  a public.appointments;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if p_channel not in ('web','walkin','phone','whatsapp') then
    raise exception 'Invalid channel' using errcode = '22023';
  end if;
  if char_length(trim(coalesce(p_patient_name, ''))) = 0 then
    raise exception 'Patient name is required' using errcode = '22023';
  end if;

  select * into s from public.sessions where id = p_session_id for update;
  if not found then raise exception 'Session not found' using errcode = 'P0002'; end if;
  select * into c from public.clinics where id = s.clinic_id;

  if v_online then
    if not (c.is_published and c.verification_status = 'verified') then
      raise exception 'Clinic is not accepting online bookings' using errcode = '42501';
    end if;
    if s.date < public.today_ist() or s.date > public.today_ist() + c.booking_window_days then
      raise exception 'Date is outside the booking window' using errcode = '22023';
    end if;
    if p_patient_profile_id is not null and p_patient_profile_id <> v_uid::text
       and not exists (select 1 from public.family_members f
                       where f.id = p_patient_profile_id and f.owner_user_id = v_uid) then
      raise exception 'Unknown patient profile' using errcode = '42501';
    end if;
  elsif not public.has_clinic_role(s.clinic_id, array['owner','admin','receptionist']) then
    raise exception 'Only clinic staff can book this channel' using errcode = '42501';
  end if;

  if s.status <> 'open' then
    raise exception 'This session is no longer open for bookings' using errcode = '55000';
  end if;

  v_max := case when v_online then public.online_capacity_limit(s.capacity, s.walkin_reserve_pct)
                else s.capacity end;
  if s.booked_count >= v_max then
    if v_online and s.booked_count < s.capacity then
      raise exception 'Online quota is full. Remaining slots are held for walk-ins' using errcode = '55000';
    end if;
    raise exception 'This session has reached full capacity' using errcode = '55000';
  end if;

  if s.mode = 'slot' then
    v_all := public.session_slots(s.start_time, s.end_time, s.slot_minutes);
    if v_slot is null then
      select x into v_slot from unnest(v_all) with ordinality t(x, i)
       where not (x = any (s.taken_slots)) order by i limit 1;
      if v_slot is null then raise exception 'No free time slots remain' using errcode = '55000'; end if;
    end if;
    if not (v_slot = any (v_all)) then
      raise exception 'Invalid slot time for this session' using errcode = '22023';
    end if;
    if v_slot = any (s.taken_slots) then
      raise exception 'Slot % is already booked', v_slot using errcode = '23505';
    end if;
  else
    v_slot := null;
  end if;

  v_token := s.next_token_no;
  update public.sessions
     set next_token_no = v_token + 1,
         booked_count = booked_count + 1,
         taken_slots = case when v_slot is not null then taken_slots || v_slot else taken_slots end
   where id = s.id;

  insert into public.appointments (
    id, org_id, clinic_id, session_id, doctor_clinic_id, patient_user_id, patient_profile_id,
    patient_name, patient_phone, patient_relation, channel, date, start_time, mode, slot_time,
    token_no, status, reason)
  values (
    public.make_id('appt'), s.org_id, s.clinic_id, s.id, s.doctor_clinic_id,
    case when v_online then v_uid else null end, p_patient_profile_id,
    left(trim(p_patient_name), 120), left(nullif(trim(coalesce(p_patient_phone, '')), ''), 24),
    coalesce(p_patient_relation, 'self'), p_channel, s.date, s.start_time, s.mode, v_slot,
    v_token, 'booked', left(nullif(trim(coalesce(p_reason, '')), ''), 300))
  returning * into a;
  return a;
end $$;

-- ================================================================ cancel_appointment
create or replace function public.cancel_appointment(p_appointment_id text, p_reason text default 'Cancelled')
returns public.appointments
language plpgsql security definer set search_path = public as $$
declare a public.appointments; s public.sessions;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into a from public.appointments where id = p_appointment_id for update;
  if not found then raise exception 'Appointment not found' using errcode = 'P0002'; end if;
  if not (a.patient_user_id = auth.uid()
          or public.has_clinic_role(a.clinic_id, array['owner','admin','receptionist'])) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if a.status in ('completed','no_show','cancelled') then
    raise exception 'Cannot cancel an appointment that is already %', a.status using errcode = '55000';
  end if;

  select * into s from public.sessions where id = a.session_id for update;
  update public.appointments
     set status = 'cancelled', cancel_reason = left(coalesce(nullif(trim(p_reason), ''), 'Cancelled'), 300)
   where id = a.id returning * into a;

  if found and s.status = 'open' then
    update public.sessions
       set booked_count = greatest(0, booked_count - 1),
           taken_slots = case when a.mode = 'slot' and a.slot_time is not null
                              then array_remove(taken_slots, a.slot_time) else taken_slots end
     where id = s.id;
  end if;
  return a;
end $$;

-- ================================================================ reschedule_appointment
create or replace function public.reschedule_appointment(
  p_appointment_id text, p_new_session_id text, p_new_slot_time text default null
) returns public.appointments
language plpgsql security definer set search_path = public as $$
declare
  old_a public.appointments;
  old_s public.sessions;
  t public.sessions;
  c public.clinics;
  v_same boolean;
  v_effective int;
  v_taken text[];
  v_slot text := nullif(trim(coalesce(p_new_slot_time, '')), '');
  v_all text[];
  v_token int;
  new_a public.appointments;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into old_a from public.appointments where id = p_appointment_id for update;
  if not found then raise exception 'Original appointment not found' using errcode = 'P0002'; end if;
  if not (old_a.patient_user_id = auth.uid()
          or public.has_clinic_role(old_a.clinic_id, array['owner','admin','receptionist'])) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if old_a.status in ('completed','no_show','cancelled') then
    raise exception 'Cannot reschedule a completed or cancelled appointment' using errcode = '55000';
  end if;

  -- lock sessions in a stable order to avoid deadlocks
  if p_new_session_id < old_a.session_id then
    select * into t from public.sessions where id = p_new_session_id for update;
    select * into old_s from public.sessions where id = old_a.session_id for update;
  else
    select * into old_s from public.sessions where id = old_a.session_id for update;
    select * into t from public.sessions where id = p_new_session_id for update;
  end if;
  if t.id is null or t.status <> 'open' then
    raise exception 'Target session is not open' using errcode = '55000';
  end if;
  if t.clinic_id <> old_a.clinic_id and old_a.patient_user_id = auth.uid()
     and not public.clinic_is_public(t.clinic_id) then
    raise exception 'Target clinic is unavailable' using errcode = '42501';
  end if;
  select * into c from public.clinics where id = t.clinic_id;
  if old_a.patient_user_id = auth.uid()
     and (t.date < public.today_ist() or t.date > public.today_ist() + c.booking_window_days) then
    raise exception 'Date is outside the booking window' using errcode = '22023';
  end if;

  v_same := t.id = old_a.session_id;
  v_effective := case when v_same then greatest(0, t.booked_count - 1) else t.booked_count end;
  if v_effective >= public.online_capacity_limit(t.capacity, t.walkin_reserve_pct) then
    raise exception 'Target session has reached online capacity' using errcode = '55000';
  end if;

  v_taken := case when v_same then t.taken_slots else t.taken_slots end;
  if v_same and old_a.mode = 'slot' and old_a.slot_time is not null then
    v_taken := array_remove(v_taken, old_a.slot_time);
  end if;

  if t.mode = 'slot' then
    v_all := public.session_slots(t.start_time, t.end_time, t.slot_minutes);
    if v_slot is null then
      select x into v_slot from unnest(v_all) with ordinality q(x, i)
       where not (x = any (v_taken)) order by i limit 1;
      if v_slot is null then raise exception 'No free slots left' using errcode = '55000'; end if;
    end if;
    if not (v_slot = any (v_all)) or v_slot = any (v_taken) then
      raise exception 'Selected slot is unavailable' using errcode = '23505';
    end if;
    v_taken := v_taken || v_slot;
  else
    v_slot := null;
  end if;

  -- free the old appointment first so the partial unique index is not tripped
  update public.appointments
     set status = 'cancelled', cancel_reason = 'Rescheduled to another session'
   where id = old_a.id;

  if not v_same and old_s.status = 'open' then
    update public.sessions
       set booked_count = greatest(0, booked_count - 1),
           taken_slots = case when old_a.mode = 'slot' and old_a.slot_time is not null
                              then array_remove(taken_slots, old_a.slot_time) else taken_slots end
     where id = old_s.id;
  end if;

  v_token := t.next_token_no;
  update public.sessions
     set next_token_no = v_token + 1,
         booked_count = v_effective + 1,
         taken_slots = v_taken
   where id = t.id;

  insert into public.appointments (
    id, org_id, clinic_id, session_id, doctor_clinic_id, patient_user_id, patient_profile_id,
    patient_name, patient_phone, patient_relation, channel, date, start_time, mode, slot_time,
    token_no, status, reason)
  values (
    public.make_id('appt'), t.org_id, t.clinic_id, t.id, t.doctor_clinic_id, old_a.patient_user_id,
    old_a.patient_profile_id, old_a.patient_name, old_a.patient_phone, old_a.patient_relation,
    old_a.channel, t.date, t.start_time, t.mode, v_slot, v_token, 'booked', old_a.reason)
  returning * into new_a;
  return new_a;
end $$;

-- ================================================================ queue actions
create or replace function public.call_next_token(p_session_id text) returns public.appointments
language plpgsql security definer set search_path = public as $$
declare s public.sessions; nxt public.appointments;
begin
  select * into s from public.sessions where id = p_session_id for update;
  if not found or s.status <> 'open' then
    raise exception 'Open session not found' using errcode = 'P0002';
  end if;
  if not public.has_clinic_role(s.clinic_id, array['owner','admin','receptionist','doctor']) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  update public.appointments set status = 'completed'
   where session_id = s.id and status = 'in_consultation';

  select * into nxt from public.appointments
   where session_id = s.id and status in ('checked_in','booked')
   order by (status = 'checked_in') desc, token_no asc
   limit 1 for update;
  if not found then
    raise exception 'No waiting or checked-in patients left' using errcode = '55000';
  end if;

  update public.appointments set status = 'in_consultation' where id = nxt.id returning * into nxt;
  update public.sessions set current_token_no = nxt.token_no where id = s.id;
  return nxt;
end $$;

create or replace function public.skip_token(p_appointment_id text) returns public.appointments
language plpgsql security definer set search_path = public as $$
declare a public.appointments; s public.sessions; v_new int;
begin
  select * into a from public.appointments where id = p_appointment_id for update;
  if not found then raise exception 'Appointment not found' using errcode = 'P0002'; end if;
  if not public.has_clinic_role(a.clinic_id, array['owner','admin','receptionist','doctor']) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if a.status in ('completed','no_show','cancelled') then
    raise exception 'Appointment is already %', a.status using errcode = '55000';
  end if;
  select * into s from public.sessions where id = a.session_id for update;
  v_new := s.next_token_no;
  update public.sessions set next_token_no = v_new + 1 where id = s.id;
  update public.appointments set token_no = v_new, status = 'checked_in'
   where id = a.id returning * into a;
  return a;
end $$;

-- check_in | in_consultation | completed | no_show with a legal-transition check
create or replace function public.set_appointment_status(p_appointment_id text, p_status text)
returns public.appointments
language plpgsql security definer set search_path = public as $$
declare a public.appointments; s public.sessions;
begin
  select * into a from public.appointments where id = p_appointment_id for update;
  if not found then raise exception 'Appointment not found' using errcode = 'P0002'; end if;
  if not public.has_clinic_role(a.clinic_id, array['owner','admin','receptionist','doctor']) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_status not in ('checked_in','in_consultation','completed','no_show') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;
  if a.status in ('completed','no_show','cancelled') then
    raise exception 'Appointment is already %', a.status using errcode = '55000';
  end if;
  -- only doctors/admins start or finish consultations
  if p_status in ('in_consultation','completed')
     and not public.has_clinic_role(a.clinic_id, array['owner','admin','doctor']) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select * into s from public.sessions where id = a.session_id for update;
  update public.appointments set status = p_status where id = a.id returning * into a;
  if p_status = 'in_consultation' then
    update public.sessions set current_token_no = a.token_no where id = s.id;
  end if;
  if p_status = 'no_show' and s.status = 'open' then
    update public.sessions
       set taken_slots = case when a.slot_time is not null then array_remove(taken_slots, a.slot_time)
                              else taken_slots end
     where id = s.id;
  end if;
  return a;
end $$;

create or replace function public.set_session_status(p_session_id text, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.sessions;
begin
  select * into s from public.sessions where id = p_session_id for update;
  if not found then raise exception 'Session not found' using errcode = 'P0002'; end if;
  if not public.has_clinic_role(s.clinic_id, array['owner','admin','receptionist']) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_status not in ('open','closed','cancelled') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;
  update public.sessions set status = p_status where id = s.id;
  if p_status = 'cancelled' then
    update public.appointments
       set status = 'cancelled', cancel_reason = 'Session cancelled by clinic'
     where session_id = s.id and status in ('booked','checked_in');
  end if;
  perform public.log_audit(s.org_id, 'session_' || p_status, 'session', s.id, 'Session set to ' || p_status);
end $$;

-- ================================================================ generate_sessions
create or replace function public.generate_sessions(p_doctor_clinic_id text, p_days_ahead int default 14)
returns int
language plpgsql security definer set search_path = public as $$
declare
  d public.doctor_clinics;
  v_day date;
  v_js_wd int;
  v_created int := 0;
  w record;
  v_cap int;
  v_sid text;
  v_has_leave boolean;
  v_has_custom boolean;
begin
  select * into d from public.doctor_clinics where id = p_doctor_clinic_id;
  if not found then raise exception 'Doctor not found' using errcode = 'P0002'; end if;
  if not public.has_clinic_role(d.clinic_id, array['owner','admin','receptionist']) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if not d.is_active then return 0; end if;

  for i in 0 .. greatest(1, least(p_days_ahead, 60)) - 1 loop
    v_day := public.today_ist() + i;
    v_js_wd := extract(dow from v_day)::int;  -- 0 = Sunday, matches app weekday

    select bool_or(type = 'leave'), bool_or(type in ('custom_hours','extra'))
      into v_has_leave, v_has_custom
      from public.schedule_exceptions where doctor_clinic_id = d.id and date = v_day;
    if coalesce(v_has_leave, false) then continue; end if;

    for w in
      select start_time, end_time from (
        select coalesce(e.start_time, '10:00') as start_time, coalesce(e.end_time, '13:00') as end_time
          from public.schedule_exceptions e
         where e.doctor_clinic_id = d.id and e.date = v_day and e.type in ('custom_hours','extra')
           and coalesce(v_has_custom, false)
        union all
        select x->>'startTime', x->>'endTime'
          from jsonb_array_elements(d.weekly_schedules) x
         where not coalesce(v_has_custom, false) and (x->>'weekday')::int = v_js_wd
      ) q
    loop
      v_sid := d.id || '_' || to_char(v_day, 'YYYY-MM-DD') || '_' || replace(w.start_time, ':', '');
      if d.booking_mode = 'slot' then
        v_cap := greatest(1, (public.hhmm_to_min(w.end_time) - public.hhmm_to_min(w.start_time))
                              / greatest(5, d.slot_minutes));
      else
        v_cap := d.max_tokens;
      end if;
      insert into public.sessions (id, org_id, clinic_id, doctor_clinic_id, date, start_time, end_time,
        mode, capacity, walkin_reserve_pct, avg_consult_minutes, slot_minutes)
      values (v_sid, d.org_id, d.clinic_id, d.id, v_day, w.start_time, w.end_time,
        d.booking_mode, least(200, greatest(1, v_cap)), d.walkin_reserve_pct,
        d.avg_consult_minutes, d.slot_minutes)
      on conflict do nothing;
      if found then v_created := v_created + 1; end if;
    end loop;
  end loop;
  return v_created;
end $$;

-- ================================================================ invoices
create or replace function public.create_invoice(
  p_appointment_id text,
  p_items jsonb,
  p_discount int default 0,
  p_tax_rate int default 0,
  p_paid_amount int default 0,
  p_payment_method text default null,
  p_payment_reference text default null
) returns public.invoices
language plpgsql security definer set search_path = public as $$
declare
  a public.appointments;
  o public.organizations;
  v_items jsonb;
  v_subtotal int; v_taxable int; v_tax int; v_total int; v_paid int;
  v_year int := extract(year from public.today_ist())::int;
  v_no int; v_status text; v_payments jsonb := '[]'::jsonb;
  inv public.invoices;
begin
  select * into a from public.appointments where id = p_appointment_id for update;
  if not found then raise exception 'Appointment not found' using errcode = 'P0002'; end if;
  if not public.has_clinic_role(a.clinic_id, array['owner','admin','receptionist']) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if a.invoice_id is not null then
    raise exception 'Invoice already exists for this visit' using errcode = '23505';
  end if;
  if p_discount < 0 or p_tax_rate < 0 or p_tax_rate > 100 then
    raise exception 'Invalid discount or tax rate' using errcode = '22023';
  end if;
  if p_paid_amount > 0 and p_payment_method not in ('cash','upi','card','online') then
    raise exception 'Payment method required' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'description', left(coalesce(x->>'description', ''), 200),
           'qty', (x->>'qty')::int,
           'unitPrice', (x->>'unitPrice')::int,
           'amount', (x->>'qty')::int * (x->>'unitPrice')::int)), '[]'::jsonb),
         coalesce(sum((x->>'qty')::int * (x->>'unitPrice')::int), 0)
    into v_items, v_subtotal
    from jsonb_array_elements(p_items) x
   where (x->>'qty')::int > 0 and (x->>'unitPrice')::int >= 0;
  if jsonb_array_length(v_items) = 0 then
    raise exception 'At least one line item is required' using errcode = '22023';
  end if;

  select * into o from public.organizations where id = a.org_id for update;
  v_no := (case when o.invoice_counter_year = v_year then o.invoice_counter_last_no else 0 end) + 1;
  update public.organizations set invoice_counter_year = v_year, invoice_counter_last_no = v_no
   where id = o.id;

  v_taxable := greatest(0, v_subtotal - p_discount);
  v_tax := round(v_taxable * p_tax_rate / 100.0)::int;
  v_total := v_taxable + v_tax;
  v_paid := greatest(0, least(v_total, p_paid_amount));
  v_status := case when v_paid >= v_total then 'paid' when v_paid > 0 then 'partial' else 'unpaid' end;
  if v_paid > 0 then
    v_payments := jsonb_build_array(jsonb_build_object(
      'amount', v_paid, 'method', p_payment_method,
      'reference', coalesce(p_payment_reference, ''), 'paidAt', now()));
  end if;

  insert into public.invoices (id, org_id, clinic_id, appointment_id, patient_user_id, patient_name,
    patient_phone, invoice_no, items, subtotal, discount, tax_rate, tax_amount, total, paid_amount,
    status, payments)
  values (public.make_id('inv'), a.org_id, a.clinic_id, a.id, a.patient_user_id, a.patient_name,
    a.patient_phone, format('CLQ-%s-%s', v_year, lpad(v_no::text, 6, '0')), v_items, v_subtotal,
    p_discount, p_tax_rate, v_tax, v_total, v_paid, v_status, v_payments)
  returning * into inv;

  update public.appointments set invoice_id = inv.id where id = a.id;
  perform public.log_audit(a.org_id, 'create', 'invoice', inv.id, 'Invoice ' || inv.invoice_no || ' created');
  return inv;
end $$;

create or replace function public.record_invoice_payment(
  p_invoice_id text, p_amount int, p_method text, p_reference text default null
) returns public.invoices
language plpgsql security definer set search_path = public as $$
declare inv public.invoices; v_new int;
begin
  select * into inv from public.invoices where id = p_invoice_id for update;
  if not found then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
  if not public.has_clinic_role(inv.clinic_id, array['owner','admin','receptionist']) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if inv.status = 'void' then raise exception 'Invoice is void' using errcode = '55000'; end if;
  if p_amount <= 0 or p_method not in ('cash','upi','card','online') then
    raise exception 'Invalid payment' using errcode = '22023';
  end if;
  v_new := least(inv.total, inv.paid_amount + p_amount);
  update public.invoices
     set paid_amount = v_new,
         status = case when v_new >= total then 'paid' when v_new > 0 then 'partial' else 'unpaid' end,
         payments = payments || jsonb_build_object('amount', v_new - inv.paid_amount, 'method', p_method,
                                                    'reference', coalesce(p_reference, ''), 'paidAt', now())
   where id = inv.id returning * into inv;
  perform public.log_audit(inv.org_id, 'payment', 'invoice', inv.id, 'Payment recorded on ' || inv.invoice_no);
  return inv;
end $$;

-- ================================================================ function grants
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.is_platform_admin(), public.has_org_role(text, text[]), public.has_clinic_role(text, text[]),
  public.clinic_is_public(text), public.today_ist(), public.make_id(text),
  public.claim_memberships(), public.create_organization(text, text, text, text),
  public.admin_set_org_status(text, text), public.admin_set_clinic_verification(text, text),
  public.book_appointment(text, text, text, text, text, text, text, text),
  public.cancel_appointment(text, text),
  public.reschedule_appointment(text, text, text),
  public.call_next_token(text), public.skip_token(text),
  public.set_appointment_status(text, text), public.set_session_status(text, text),
  public.generate_sessions(text, int),
  public.create_invoice(text, jsonb, int, int, int, text, text),
  public.record_invoice_payment(text, int, text, text)
to authenticated;
-- policies call these helpers for anon too (public directory)
grant execute on function public.clinic_is_public(text), public.has_clinic_role(text, text[]),
  public.has_org_role(text, text[]), public.is_platform_admin() to anon;

-- ================================================================ realtime
alter publication supabase_realtime add table public.sessions, public.appointments;
