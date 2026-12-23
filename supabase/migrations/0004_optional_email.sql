-- Optional email for family members, carried onto the appointment so the clinic can reach the patient.
alter table public.family_members
  add column email text
  check (email is null or (char_length(email) <= 254 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'));

alter table public.appointments add column patient_email text;

-- Replace book_appointment with the 9-argument version (new trailing p_patient_email).
drop function public.book_appointment(text, text, text, text, text, text, text, text);

create or replace function public.book_appointment(
  p_session_id text,
  p_patient_name text,
  p_channel text default 'web',
  p_patient_phone text default null,
  p_patient_relation text default 'self',
  p_patient_profile_id text default null,
  p_slot_time text default null,
  p_reason text default null,
  p_patient_email text default null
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
    patient_name, patient_phone, patient_email, patient_relation, channel, date, start_time, mode, slot_time,
    token_no, status, reason)
  values (
    public.make_id('appt'), s.org_id, s.clinic_id, s.id, s.doctor_clinic_id,
    case when v_online then v_uid else null end, p_patient_profile_id,
    left(trim(p_patient_name), 120), left(nullif(trim(coalesce(p_patient_phone, '')), ''), 24),
    left(nullif(lower(trim(coalesce(p_patient_email, ''))), ''), 254),
    coalesce(p_patient_relation, 'self'), p_channel, s.date, s.start_time, s.mode, v_slot,
    v_token, 'booked', left(nullif(trim(coalesce(p_reason, '')), ''), 300))
  returning * into a;
  return a;
end $$;

revoke execute on function public.book_appointment(text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.book_appointment(text, text, text, text, text, text, text, text, text) to authenticated;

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
    patient_name, patient_phone, patient_email, patient_relation, channel, date, start_time, mode, slot_time,
    token_no, status, reason)
  values (
    public.make_id('appt'), t.org_id, t.clinic_id, t.id, t.doctor_clinic_id, old_a.patient_user_id,
    old_a.patient_profile_id, old_a.patient_name, old_a.patient_phone, old_a.patient_email, old_a.patient_relation,
    old_a.channel, t.date, t.start_time, t.mode, v_slot, v_token, 'booked', old_a.reason)
  returning * into new_a;
  return new_a;
end $$;
