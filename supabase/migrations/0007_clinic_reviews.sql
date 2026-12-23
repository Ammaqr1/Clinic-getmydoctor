-- GetMyDoctor: In-app patient reviews for clinics (separate from live Google Reviews).

create table if not exists public.clinic_reviews (
  id text primary key,
  clinic_id text not null references public.clinics(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null check (char_length(author_name) between 1 and 120),
  rating int not null check (rating between 1 and 5),
  title text not null default '' check (char_length(title) <= 120),
  comment text not null check (char_length(comment) between 1 and 1500),
  is_verified_visit boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (clinic_id, user_id)
);

create index if not exists clinic_reviews_clinic_created_idx
  on public.clinic_reviews (clinic_id, created_at desc);

create index if not exists clinic_reviews_user_idx
  on public.clinic_reviews (user_id);

-- Automatically flag reviews as Verified Visit when the author has a completed appointment here.
create or replace function public.clinic_reviews_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.id := coalesce(nullif(new.id, ''), public.make_id('rev'));
    new.user_id := auth.uid();
    new.created_at := now();
  else
    new.clinic_id := old.clinic_id;
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  end if;

  new.author_name := left(coalesce(nullif(btrim(new.author_name), ''), 'Patient'), 120);
  new.title := left(coalesce(btrim(new.title), ''), 120);
  new.comment := left(btrim(new.comment), 1500);
  new.is_verified_visit := exists (
    select 1 from public.appointments a
     where a.clinic_id = new.clinic_id
       and a.patient_user_id = new.user_id
       and a.status = 'completed'
  );
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_clinic_reviews_before_write on public.clinic_reviews;
create trigger trg_clinic_reviews_before_write
  before insert or update on public.clinic_reviews
  for each row execute function public.clinic_reviews_before_write();

alter table public.clinic_reviews enable row level security;

drop policy if exists clinic_reviews_read on public.clinic_reviews;
create policy clinic_reviews_read on public.clinic_reviews
  for select to anon, authenticated
  using (
    public.clinic_is_public(clinic_id)
    or user_id = auth.uid()
    or public.has_clinic_role(clinic_id, array['owner','admin','receptionist','doctor'])
    or public.is_platform_admin()
  );

drop policy if exists clinic_reviews_insert on public.clinic_reviews;
create policy clinic_reviews_insert on public.clinic_reviews
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and (public.clinic_is_public(clinic_id) or public.is_platform_admin())
  );

drop policy if exists clinic_reviews_update on public.clinic_reviews;
create policy clinic_reviews_update on public.clinic_reviews
  for update to authenticated
  using (user_id = auth.uid() or public.is_platform_admin())
  with check (user_id = auth.uid() or public.is_platform_admin());

drop policy if exists clinic_reviews_delete on public.clinic_reviews;
create policy clinic_reviews_delete on public.clinic_reviews
  for delete to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());
