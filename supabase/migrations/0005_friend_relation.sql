-- Allow "friend" as a relation for family_members.
alter table public.family_members drop constraint family_members_relation_check;
alter table public.family_members
  add constraint family_members_relation_check
  check (relation in ('self','spouse','child','parent','friend','other'));
