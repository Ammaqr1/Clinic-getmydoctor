-- Invoices keep a snapshot of the issuing clinic (tax invoices must not change retroactively),
-- and patients cannot read organizations, so they need the GSTIN on the invoice itself.
alter table public.invoices
  add column clinic_name text,
  add column clinic_address text,
  add column clinic_gstin text;

update public.invoices i
   set clinic_name = c.name,
       clinic_address = concat_ws(', ', c.address, c.area, c.city),
       clinic_gstin = o.gstin
  from public.clinics c, public.organizations o
 where c.id = i.clinic_id and o.id = i.org_id;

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
  c public.clinics;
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
  select * into c from public.clinics where id = a.clinic_id;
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
    status, payments, clinic_name, clinic_address, clinic_gstin)
  values (public.make_id('inv'), a.org_id, a.clinic_id, a.id, a.patient_user_id, a.patient_name,
    a.patient_phone, format('CLQ-%s-%s', v_year, lpad(v_no::text, 6, '0')), v_items, v_subtotal,
    p_discount, p_tax_rate, v_tax, v_total, v_paid, v_status, v_payments, c.name,
    concat_ws(', ', c.address, c.area, c.city), o.gstin)
  returning * into inv;

  update public.appointments set invoice_id = inv.id where id = a.id;
  perform public.log_audit(a.org_id, 'create', 'invoice', inv.id, 'Invoice ' || inv.invoice_no || ' created');
  return inv;
end $$;

