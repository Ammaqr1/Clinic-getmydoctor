-- Sample data: 1 organization, 10 verified clinics, 14 doctors, 14 days of sessions.
-- Usage: psql "$DATABASE_URL" -v owner_email=you@example.com -f supabase/seed/sample_clinics.sql
-- The owner must have signed in once (so a profile exists). Safe to re-run.
\set ON_ERROR_STOP on
begin;

select id as owner_id from public.profiles where lower(email) = lower(:'owner_email') \gset
\if :{?owner_id}
\else
  \echo 'No profile for that email. Sign in once first.'
  \quit
\endif

insert into public.organizations (id, owner_id, name, legal_name, slug, status, plan, invoice_counter_year)
values ('org_sample_network', :'owner_id', 'GetMyDoctor Sample Network', 'GetMyDoctor Sample Network Pvt Ltd',
        'getmydoctor-sample-network', 'verified', 'growth', extract(year from now())::int)
on conflict (id) do nothing;

insert into public.org_members (id, org_id, user_id, email, full_name, role)
select 'org_sample_network_' || p.id::text, 'org_sample_network', p.id, p.email, p.full_name, 'owner'
from public.profiles p where p.id = :'owner_id'
on conflict (id) do nothing;

-- clinics: id, name, slug, address, city, area, phone, lat, lng, specialties, languages, hours, image
insert into public.clinics (id, org_id, owner_id, name, slug, address, city, area, phone, latitude, longitude,
  specialties, languages, opening_hours, image_key, is_published, verification_status)
select v.id, 'org_sample_network', :'owner_id', v.name, v.slug, v.address, v.city, v.area, v.phone, v.lat, v.lng,
  v.specialties, v.languages, v.hours, v.img, true, 'verified'
from (values
 ('seed_clinic_01','Lakeshore Family Clinic','lakeshore-family-clinic-kochi','12, Marine Drive Road','Kochi','Marine Drive','+91 90000 00001',9.9816,76.2999,
   array['General Medicine','Family Medicine','Pediatrics'],array['English','Malayalam','Hindi'],'Mon–Sat 9:00 AM – 7:00 PM','bengaluru'),
 ('seed_clinic_02','Indiranagar Care Centre','indiranagar-care-centre-bengaluru','100 Feet Road, 2nd Stage','Bengaluru','Indiranagar','+91 90000 00002',12.9784,77.6408,
   array['General Medicine','Dermatology','Diabetology'],array['English','Kannada','Hindi','Tamil'],'Mon–Sat 8:30 AM – 8:00 PM','bengaluru'),
 ('seed_clinic_03','Bandra Wellness Clinic','bandra-wellness-clinic-mumbai','Hill Road, Bandra West','Mumbai','Bandra West','+91 90000 00003',19.0596,72.8295,
   array['Cardiology','Internal Medicine','Nutrition & Dietetics'],array['English','Hindi','Marathi'],'Mon–Sat 9:00 AM – 6:00 PM','mumbai'),
 ('seed_clinic_04','Saket Health Hub','saket-health-hub-delhi','Press Enclave Road, Saket','Delhi','Saket','+91 90000 00004',28.5245,77.2066,
   array['General Medicine','Gynecology & Obstetrics','Pediatrics'],array['English','Hindi','Punjabi'],'Mon–Sun 8:00 AM – 9:00 PM','mumbai'),
 ('seed_clinic_05','Adyar Medical Centre','adyar-medical-centre-chennai','Lattice Bridge Road, Adyar','Chennai','Adyar','+91 90000 00005',13.0067,80.2570,
   array['Internal Medicine','Endocrinology','Ophthalmology'],array['English','Tamil','Telugu'],'Mon–Sat 9:00 AM – 7:30 PM','bengaluru'),
 ('seed_clinic_06','Jubilee Hills Polyclinic','jubilee-hills-polyclinic-hyderabad','Road No. 36, Jubilee Hills','Hyderabad','Jubilee Hills','+91 90000 00006',17.4326,78.4071,
   array['Orthopedics','Physiotherapy','General Surgery'],array['English','Telugu','Hindi','Urdu'],'Mon–Sat 10:00 AM – 8:00 PM','mumbai'),
 ('seed_clinic_07','Koregaon Park Clinic','koregaon-park-clinic-pune','North Main Road, Koregaon Park','Pune','Koregaon Park','+91 90000 00007',18.5362,73.8940,
   array['ENT (Otolaryngology)','Dentistry','General Medicine'],array['English','Hindi','Marathi'],'Mon–Sat 9:30 AM – 7:00 PM','bengaluru'),
 ('seed_clinic_08','Salt Lake Health Point','salt-lake-health-point-kolkata','Sector V, Salt Lake City','Kolkata','Salt Lake','+91 90000 00008',22.5726,88.4338,
   array['Gastroenterology','General Medicine','Psychiatry'],array['English','Bengali','Hindi'],'Mon–Sat 9:00 AM – 6:30 PM','mumbai'),
 ('seed_clinic_09','Kowdiar Care Clinic','kowdiar-care-clinic-thiruvananthapuram','Kowdiar Palace Road','Thiruvananthapuram','Kowdiar','+91 90000 00009',8.5241,76.9560,
   array['Family Medicine','Dermatology','Ayurveda'],array['English','Malayalam'],'Mon–Sat 8:00 AM – 6:00 PM','bengaluru'),
 ('seed_clinic_10','Mavoor Road Medical Centre','mavoor-road-medical-centre-kozhikode','Mavoor Road, Arayidathupalam','Kozhikode','Mavoor Road','+91 90000 00010',11.2588,75.7804,
   array['General Medicine','Neurology','Pulmonology'],array['English','Malayalam','Hindi'],'Mon–Sat 9:00 AM – 7:00 PM','mumbai')
) as v(id,name,slug,address,city,area,phone,lat,lng,specialties,languages,hours,img)
on conflict (id) do nothing;

-- doctors: id, clinic, name, quals, specialty, exp, fee, mode, slot, tokens, photo
insert into public.doctor_clinics (id, org_id, clinic_id, doctor_name, qualifications, specialty, experience_years,
  languages, bio, photo_key, fee, followup_fee, booking_mode, slot_minutes, max_tokens, avg_consult_minutes,
  walkin_reserve_pct, weekly_schedules)
select v.id, 'org_sample_network', v.clinic, v.name, v.quals, v.spec, v.exp, v.langs, v.bio, v.photo, v.fee,
  (v.fee * 2 / 3)::int, v.mode, 15, 20, 10, 20,
  (select jsonb_agg(jsonb_build_object('weekday', d, 'startTime', v.st, 'endTime', v.en)) from unnest(array[1,2,3,4,5,6]) d)
from (values
 ('seed_doc_01','seed_clinic_01','Dr. Anitha Menon','MBBS, MD','General Medicine',14,array['English','Malayalam'],'General physician focused on preventive care and chronic disease follow-ups.','ananya',500,'token','09:30','13:00'),
 ('seed_doc_02','seed_clinic_01','Dr. Rahul Nair','MBBS, DCH','Pediatrics',9,array['English','Malayalam','Hindi'],'Child health, vaccinations and growth monitoring.','rohan',600,'slot','16:00','19:00'),
 ('seed_doc_03','seed_clinic_02','Dr. Kavya Rao','MBBS, MD','Dermatology',11,array['English','Kannada'],'Skin, hair and cosmetic dermatology.','meera',800,'slot','10:00','14:00'),
 ('seed_doc_04','seed_clinic_02','Dr. Suresh Gowda','MBBS, MD','Diabetology',16,array['English','Kannada','Hindi'],'Diabetes and metabolic disorders.','arjun',700,'token','17:00','20:00'),
 ('seed_doc_05','seed_clinic_03','Dr. Neha Kulkarni','MBBS, DM','Cardiology',13,array['English','Hindi','Marathi'],'Preventive cardiology and heart failure care.','priya',1200,'slot','10:00','13:30'),
 ('seed_doc_06','seed_clinic_04','Dr. Pooja Malhotra','MBBS, MS','Gynecology & Obstetrics',15,array['English','Hindi'],'Antenatal care and women''s health.','meera',900,'slot','10:00','14:00'),
 ('seed_doc_07','seed_clinic_04','Dr. Amit Sharma','MBBS, MD','General Medicine',10,array['English','Hindi','Punjabi'],'Family physician for adults.','vikram',600,'token','09:00','13:00'),
 ('seed_doc_08','seed_clinic_05','Dr. Lakshmi Iyer','MBBS, DNB','Endocrinology',12,array['English','Tamil'],'Thyroid, diabetes and hormonal disorders.','ananya',900,'slot','16:00','19:30'),
 ('seed_doc_09','seed_clinic_06','Dr. Imran Qureshi','MBBS, MS Ortho','Orthopedics',17,array['English','Telugu','Urdu'],'Joint, sports injury and fracture care.','vikram',1000,'token','11:00','15:00'),
 ('seed_doc_10','seed_clinic_07','Dr. Sneha Joshi','BDS, MDS','Dentistry',8,array['English','Hindi','Marathi'],'General and cosmetic dentistry.','priya',500,'slot','10:00','17:00'),
 ('seed_doc_11','seed_clinic_08','Dr. Arnab Chatterjee','MBBS, DM','Gastroenterology',14,array['English','Bengali'],'Digestive and liver disorders.','arjun',1000,'slot','10:00','13:30'),
 ('seed_doc_12','seed_clinic_09','Dr. Divya Pillai','MBBS, DDVL','Dermatology',7,array['English','Malayalam'],'Skin allergies and acne care.','rohan',600,'token','09:00','13:00'),
 ('seed_doc_13','seed_clinic_10','Dr. Faisal Rahman','MBBS, DM','Neurology',13,array['English','Malayalam'],'Headache, epilepsy and stroke follow-up.','avatar_male_3d',1100,'slot','10:00','14:00'),
 ('seed_doc_14','seed_clinic_10','Dr. Shahana Basheer','MBBS, MD','Pulmonology',10,array['English','Malayalam','Hindi'],'Asthma, COPD and sleep disorders.','avatar_female_3d',900,'token','16:00','19:00')
) as v(id,clinic,name,quals,spec,exp,langs,bio,photo,fee,mode,st,en)
on conflict (id) do nothing;

-- publish 14 days of sessions, acting as the owner
select set_config('request.jwt.claims', json_build_object('sub', :'owner_id', 'role', 'authenticated')::text, true);
select d.id, public.generate_sessions(d.id, 14) as sessions_created
from public.doctor_clinics d where d.org_id = 'org_sample_network' order by d.id;

commit;
select (select count(*) from public.clinics where org_id='org_sample_network') as clinics,
       (select count(*) from public.doctor_clinics where org_id='org_sample_network') as doctors,
       (select count(*) from public.sessions where org_id='org_sample_network') as sessions;
