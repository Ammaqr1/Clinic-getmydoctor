-- GetMyDoctor / ClinicQ: Supabase schema (tables, indexes, triggers)
-- IDs for app entities stay text (client-generated prefixed ids) to ease the frontend port.
-- User ids are uuids that reference auth.users.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- helpers
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  full_name text not null default '',
  phone text,
  city text default 'Bengaluru',
  gender text check (gender in ('male','female','other','prefer_not_to_say','')),
  dob text,
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profiles_email_idx on public.profiles (lower(email));

create table public.family_members (
  id text primary key,
  owner_user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  phone text,
  gender text not null default 'other' check (gender in ('male','female','other')),
  dob text,
  relation text not null default 'self' check (relation in ('self','spouse','child','parent','other')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index family_members_owner_idx on public.family_members (owner_user_id);

create table public.consents (
  id text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('data_processing','whatsapp_optin','marketing')),
  granted boolean not null default true,
  granted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, type)
);

-- ---------------------------------------------------------------- organizations
create table public.organizations (
  id text primary key,
  owner_id uuid not null references public.profiles(id) on delete restrict,
  name text not null,
  legal_name text,
  gstin text,
  license_no text,
  slug text not null unique,
  status text not null default 'pending' check (status in ('pending','verified','suspended')),
  plan text not null default 'starter' check (plan in ('starter','growth','enterprise')),
  invoice_counter_year int not null default 2026,
  invoice_counter_last_no int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index organizations_owner_idx on public.organizations (owner_id);

create table public.org_members (
  id text primary key,
  org_id text not null references public.organizations(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  email text not null,
  full_name text not null default '',
  role text not null check (role in ('owner','admin','receptionist','doctor')),
  clinic_ids text[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, email)
);
create index org_members_user_idx on public.org_members (user_id) where is_active;
create index org_members_email_idx on public.org_members (lower(email));

-- ---------------------------------------------------------------- clinics & doctors
create table public.clinics (
  id text primary key,
  org_id text not null references public.organizations(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete restrict,
  name text not null,
  slug text not null unique,
  address text not null,
  city text not null,
  area text,
  phone text not null,
  timezone text not null default 'Asia/Kolkata',
  specialties text[] not null default '{}',
  languages text[] not null default '{}',
  opening_hours text,
  map_url text,
  latitude double precision,
  longitude double precision,
  place_id text,
  booking_window_days int not null default 14 check (booking_window_days between 1 and 90),
  cutoff_minutes int not null default 30 check (cutoff_minutes >= 0),
  walkin_reserve_pct int not null default 20 check (walkin_reserve_pct between 0 and 80),
  image_key text default 'bengaluru',
  is_published boolean not null default true,
  verification_status text not null default 'pending' check (verification_status in ('pending','verified','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index clinics_org_idx on public.clinics (org_id);
create index clinics_city_idx on public.clinics (city);

create table public.doctor_clinics (
  id text primary key,
  org_id text not null references public.organizations(id) on delete cascade,
  clinic_id text not null references public.clinics(id) on delete cascade,
  doctor_name text not null,
  qualifications text,
  specialty text not null,
  registration_no text,
  experience_years int default 8,
  languages text[] not null default '{}',
  bio text,
  photo_key text default 'ananya',
  photo_url text,
  fee int not null default 600 check (fee >= 0),
  followup_fee int default 400,
  followup_days int default 7,
  booking_mode text not null default 'token' check (booking_mode in ('token','slot')),
  slot_minutes int not null default 15 check (slot_minutes >= 5),
  max_tokens int not null default 20 check (max_tokens between 1 and 200),
  avg_consult_minutes int not null default 10,
  walkin_reserve_pct int not null default 20 check (walkin_reserve_pct between 0 and 80),
  -- [{weekday:0-6 (0=Sun), startTime:"10:00", endTime:"13:00"}]
  weekly_schedules jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index doctor_clinics_clinic_idx on public.doctor_clinics (clinic_id);
create index doctor_clinics_org_idx on public.doctor_clinics (org_id);

create table public.schedule_exceptions (
  id text primary key,
  org_id text not null references public.organizations(id) on delete cascade,
  clinic_id text not null references public.clinics(id) on delete cascade,
  doctor_clinic_id text not null references public.doctor_clinics(id) on delete cascade,
  date date not null,
  type text not null check (type in ('leave','custom_hours','extra')),
  start_time text,
  end_time text,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index schedule_exceptions_doctor_date_idx on public.schedule_exceptions (doctor_clinic_id, date);

-- ---------------------------------------------------------------- sessions & appointments
create table public.sessions (
  id text primary key,
  org_id text not null references public.organizations(id) on delete cascade,
  clinic_id text not null references public.clinics(id) on delete cascade,
  doctor_clinic_id text not null references public.doctor_clinics(id) on delete cascade,
  date date not null,
  start_time text not null,
  end_time text not null,
  mode text not null check (mode in ('token','slot')),
  capacity int not null check (capacity between 1 and 200),
  walkin_reserve_pct int not null default 20 check (walkin_reserve_pct between 0 and 80),
  avg_consult_minutes int not null default 10,
  slot_minutes int not null default 15,
  next_token_no int not null default 1,
  current_token_no int not null default 0,
  booked_count int not null default 0 check (booked_count >= 0),
  taken_slots text[] not null default '{}',
  status text not null default 'open' check (status in ('open','closed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (doctor_clinic_id, date, start_time)
);
create index sessions_clinic_date_idx on public.sessions (clinic_id, date);
create index sessions_doctor_date_idx on public.sessions (doctor_clinic_id, date);
create index sessions_org_idx on public.sessions (org_id);

create table public.appointments (
  id text primary key,
  org_id text not null references public.organizations(id) on delete cascade,
  clinic_id text not null references public.clinics(id) on delete cascade,
  session_id text not null references public.sessions(id) on delete cascade,
  doctor_clinic_id text not null references public.doctor_clinics(id) on delete cascade,
  patient_user_id uuid references public.profiles(id) on delete set null,
  patient_profile_id text,
  patient_name text not null check (char_length(patient_name) between 1 and 120),
  patient_phone text,
  patient_relation text default 'self',
  channel text not null default 'web' check (channel in ('web','walkin','phone','whatsapp')),
  date date not null,
  start_time text,
  mode text not null check (mode in ('token','slot')),
  slot_time text,
  token_no int not null,
  status text not null default 'booked'
    check (status in ('booked','checked_in','in_consultation','completed','no_show','cancelled')),
  reason text,
  cancel_reason text,
  invoice_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, token_no)
);
-- Double-booking guard: one active appointment per slot per session.
create unique index uq_appt_active_slot on public.appointments (session_id, slot_time)
  where slot_time is not null and slot_time <> '' and status <> 'cancelled';
create index appointments_session_idx on public.appointments (session_id);
create index appointments_patient_idx on public.appointments (patient_user_id);
create index appointments_clinic_date_idx on public.appointments (clinic_id, date);
create index appointments_org_idx on public.appointments (org_id);

-- Clinical notes live apart from appointments so RLS can hide them from patients
-- until the doctor shares them (RLS is row-level, not column-level).
create table public.visit_notes (
  appointment_id text primary key references public.appointments(id) on delete cascade,
  org_id text not null references public.organizations(id) on delete cascade,
  clinic_id text not null references public.clinics(id) on delete cascade,
  doctor_notes text,
  prescription_text text,
  shared_with_patient boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index visit_notes_clinic_idx on public.visit_notes (clinic_id);

create table public.invoices (
  id text primary key,
  org_id text not null references public.organizations(id) on delete cascade,
  clinic_id text not null references public.clinics(id) on delete cascade,
  appointment_id text not null unique references public.appointments(id) on delete restrict,
  patient_user_id uuid references public.profiles(id) on delete set null,
  patient_name text not null,
  patient_phone text,
  invoice_no text not null unique,
  items jsonb not null default '[]'::jsonb,
  subtotal int not null check (subtotal >= 0),
  discount int not null default 0 check (discount >= 0),
  tax_rate int not null default 0 check (tax_rate between 0 and 100),
  tax_amount int not null default 0,
  total int not null check (total >= 0),
  paid_amount int not null default 0 check (paid_amount >= 0),
  status text not null default 'unpaid' check (status in ('unpaid','partial','paid','void')),
  payments jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index invoices_org_idx on public.invoices (org_id, created_at desc);
create index invoices_patient_idx on public.invoices (patient_user_id);

create table public.audit_logs (
  id text primary key,
  org_id text not null references public.organizations(id) on delete cascade,
  actor_uid uuid,
  actor_email text,
  action text not null,
  entity text not null,
  entity_id text,
  summary text not null,
  created_at timestamptz not null default now()
);
create index audit_logs_org_idx on public.audit_logs (org_id, created_at desc);

-- ---------------------------------------------------------------- updated_at triggers
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','family_members','consents','organizations','org_members','clinics',
    'doctor_clinics','schedule_exceptions','sessions','appointments','visit_notes','invoices'
  ] loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      t || '_set_updated_at', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- new auth user -> profile + claim invites
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name',
             split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (id) do nothing;

  -- Link staff invites that were created by email before this person signed up.
  -- Only when the provider has verified the email.
  if new.email_confirmed_at is not null then
    update public.org_members
       set user_id = new.id
     where user_id is null and lower(email) = lower(new.email);
  end if;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Users must not be able to promote themselves or rewrite identity fields.
create or replace function public.protect_profile_fields() returns trigger
language plpgsql set search_path = public as $$
begin
  -- current_user is 'authenticated' for direct client writes, the function owner inside RPCs
  if current_user in ('authenticated', 'anon') then
    new.is_platform_admin := old.is_platform_admin;
    new.id := old.id;
    new.email := old.email;
  end if;
  return new;
end $$;

create trigger profiles_protect_fields
  before update on public.profiles
  for each row execute function public.protect_profile_fields();
