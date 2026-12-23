-- Helpers used by the clinic workspace (reception, doctor desk, schedules).

-- UI-triggered audit entries (e.g. "doctor updated"). Caller must belong to the organization.
create or replace function public.write_audit(
  p_org text, p_action text, p_entity text, p_entity_id text, p_summary text
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not (public.has_org_role(p_org, array['owner','admin','receptionist','doctor'])
          or public.is_platform_admin()) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  perform public.log_audit(p_org, left(p_action, 64), left(p_entity, 64), p_entity_id, p_summary);
end $$;

-- Call one specific patient into the room: finishes whoever is inside, starts the chosen one.
create or replace function public.call_token(p_session_id text, p_appointment_id text)
returns public.appointments
language plpgsql security definer set search_path = public as $$
declare s public.sessions; a public.appointments;
begin
  select * into s from public.sessions where id = p_session_id for update;
  if not found or s.status <> 'open' then
    raise exception 'Open session not found' using errcode = 'P0002';
  end if;
  if not public.has_clinic_role(s.clinic_id, array['owner','admin','receptionist','doctor']) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  select * into a from public.appointments
   where id = p_appointment_id and session_id = s.id for update;
  if not found then raise exception 'Appointment not found in this session' using errcode = 'P0002'; end if;
  if a.status not in ('booked', 'checked_in') then
    raise exception 'Appointment is already %', a.status using errcode = '55000';
  end if;

  update public.appointments set status = 'completed'
   where session_id = s.id and status = 'in_consultation' and id <> a.id;
  update public.appointments set status = 'in_consultation' where id = a.id returning * into a;
  update public.sessions set current_token_no = a.token_no where id = s.id;
  return a;
end $$;

-- After weekly hours / exceptions change: drop future empty sessions and regenerate them.
-- Sessions that already have any appointment (even cancelled) are kept.
create or replace function public.sync_future_sessions(p_doctor_clinic_id text, p_days_ahead int default 14)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.doctor_clinics; v_replaced int; v_created int;
begin
  select * into d from public.doctor_clinics where id = p_doctor_clinic_id;
  if not found then raise exception 'Doctor not found' using errcode = 'P0002'; end if;
  if not public.has_clinic_role(d.clinic_id, array['owner','admin','receptionist']) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  delete from public.sessions s
   where s.doctor_clinic_id = d.id
     and s.date >= public.today_ist()
     and s.status = 'open'
     and s.booked_count = 0
     and not exists (select 1 from public.appointments a where a.session_id = s.id);
  get diagnostics v_replaced = row_count;

  v_created := public.generate_sessions(d.id, p_days_ahead);
  return jsonb_build_object('created', v_created, 'replaced', v_replaced);
end $$;

revoke execute on function public.write_audit(text, text, text, text, text) from public, anon;
revoke execute on function public.call_token(text, text) from public, anon;
revoke execute on function public.sync_future_sessions(text, int) from public, anon;
grant execute on function public.write_audit(text, text, text, text, text) to authenticated;
grant execute on function public.call_token(text, text) to authenticated;
grant execute on function public.sync_future_sessions(text, int) to authenticated;
