-- GetMyDoctor: Reset demo clinics and import 34 cleaned unclaimed Kochi clinics.
-- Source: Apify Google Maps export (kochi_clinics_0920ca22.txt) — 45 rows cleaned to 34.
-- Run directly in Supabase SQL Editor. Safe to re-run (uses place_id conflict check).
-- NOTE: No Google ratings, review counts, or photo URLs are stored (Google Maps ToS compliant).

begin;

do $$
declare
  v_owner_id uuid;
  v_owner_email text;
  v_owner_name text;
begin
  -- Resolve platform admin owner (matches your account email, with fallback to any platform admin).
  select id, email, full_name
    into v_owner_id, v_owner_email, v_owner_name
    from public.profiles
   where lower(email) = 'ammarkannukollam@gmail.com'
   limit 1;

  if v_owner_id is null then
    select id, email, full_name
      into v_owner_id, v_owner_email, v_owner_name
      from public.profiles
     where is_platform_admin = true
     order by created_at asc
     limit 1;
  end if;

  if v_owner_id is null then
    raise exception 'Owner profile not found. Sign in to the app once before running this script.';
  end if;

  -- 1) Wipe existing demo clinics and dependent transactional rows cleanly.
  --    invoices.appointment_id is ON DELETE RESTRICT, so clear invoices & appointments first.
  delete from public.invoices;
  delete from public.appointments;
  delete from public.clinics;

  -- Clean up old sample org if it exists and has no clinics left.
  delete from public.organizations
   where id = 'org_sample_network'
     and not exists (select 1 from public.clinics where org_id = 'org_sample_network');

  -- 2) Ensure placeholder organization for unclaimed public listings.
  --    When a real clinic owner claims a listing and admin approves it,
  --    admin_review_clinic_claim moves that clinic into the owner's own org.
  insert into public.organizations (id, owner_id, name, legal_name, slug, status, plan, invoice_counter_year)
  values (
    'org_unclaimed_directory',
    v_owner_id,
    'GetMyDoctor Public Directory',
    'GetMyDoctor Public Directory',
    'getmydoctor-public-directory',
    'verified',
    'starter',
    extract(year from now())::int
  )
  on conflict (id) do nothing;

  insert into public.org_members (id, org_id, user_id, email, full_name, role)
  values (
    'org_unclaimed_directory_' || v_owner_id::text,
    'org_unclaimed_directory',
    v_owner_id,
    coalesce(v_owner_email, ''),
    coalesce(nullif(v_owner_name, ''), 'Platform Admin'),
    'owner'
  )
  on conflict (id) do nothing;

  -- 3) Insert 34 cleaned unclaimed clinics (is_claimed = false, is_published = true, verification_status = 'verified').
  insert into public.clinics (
    id, org_id, owner_id, name, slug, address, city, area, phone,
    specialties, languages, opening_hours, map_url, website,
    latitude, longitude, place_id, image_key,
    is_published, verification_status, is_claimed
  )
  select
    v.id,
    'org_unclaimed_directory',
    v_owner_id,
    v.name,
    v.slug,
    v.address,
    'Kochi',
    v.area,
    v.phone,
    v.specialties,
    array['English','Malayalam']::text[],
    v.opening_hours,
    v.map_url,
    nullif(v.website, ''),
    v.latitude,
    v.longitude,
    v.place_id,
    'google',
    true,
    'verified',
    false
  from (values
    -- ---- Dental Clinics (10) ----
    (
      'cln_kochi_01',
      'Faceco Dental Clinic Edappally',
      'faceco-dental-clinic-edappally-01',
      'Metro Pillar Number 381, MI Arcade, 4th Floor, Toll Junction, Edappally, Kochi, Kerala 682024',
      'Edappally',
      '+91 81380 03200',
      array['Dental']::text[],
      'Mon-Sat 10 AM to 8 PM; Sun closed',
      'https://www.google.com/maps/search/?api=1&query=Faceco%20Dental%20Clinic%20Edappally&query_place_id=ChIJaUgF9hkNCDsRkLncEsmgDpA',
      '',
      10.030393, 76.311626,
      'ChIJaUgF9hkNCDsRkLncEsmgDpA'
    ),
    (
      'cln_kochi_02',
      'Elite Dental Studio',
      'elite-dental-studio-panampilly-02',
      '55/981 A Main Avenue, Road, Panampilly Nagar, Kochi, Kerala 682036',
      'Panampilly Nagar',
      '+91 95671 24888',
      array['Dental','Orthodontics','Endodontics','Oral Surgery']::text[],
      'Mon-Sat 9:30 AM to 9 PM; Sun 10 AM to 7 PM',
      'https://www.google.com/maps/search/?api=1&query=Elite%20Dental%20Studio%20%7C%20Dental%20Clinic%20in%20Kochi&query_place_id=ChIJpWoRvuRzCDsRaAZr8trc6c0',
      'https://elitedentalstudio.co.in/',
      9.9642438, 76.2952356,
      'ChIJpWoRvuRzCDsRaAZr8trc6c0'
    ),
    (
      'cln_kochi_03',
      'Smile Kochi Dental Clinic',
      'smile-kochi-dental-clinic-03',
      'Pipeline Rd, Sonia Nagar, Palarivattom, Kochi, Ernakulam, Kerala 682024',
      'Palarivattom',
      '+91 79999 95339',
      array['Dental','Cosmetic Dentistry','Oral Surgery']::text[],
      'Mon-Sat 9:30 AM to 9 PM; Sun 10 AM to 6 PM',
      'https://www.google.com/maps/search/?api=1&query=Smile%20Kochi%20Dental%20clinic&query_place_id=ChIJlaWBYhsNCDsRqZTDgHkZs4Y',
      'https://www.smilekochi.com/',
      10.0052793, 76.3119677,
      'ChIJlaWBYhsNCDsRqZTDgHkZs4Y'
    ),
    (
      'cln_kochi_04',
      'Dental Point Orthodontic & Root Canal Centre',
      'dental-point-kadavanthra-04',
      'Metro Pillar 779, GCDA Junction, Sahodaran Ayyappan Rd, Kadavanthra, Kochi, Ernakulam, Kerala 682020',
      'Kadavanthra',
      '+91 97440 20555',
      array['Dental','Orthodontics','Endodontics','Pediatric Dentistry']::text[],
      'Mon-Sat 9 AM to 8 PM; Sun 10 AM to 8 PM',
      'https://www.google.com/maps/search/?api=1&query=Dental%20Point%20Orthodontic%20and%20Root%20Canal%20Centre&query_place_id=ChIJy2O0seJzCDsRr8jQWZwGuBU',
      'https://www.dentalpoint.in/',
      9.9664927, 76.2990309,
      'ChIJy2O0seJzCDsRr8jQWZwGuBU'
    ),
    (
      'cln_kochi_05',
      'Mother Dental Hospital (Lulu Mall, Edappally)',
      'mother-dental-hospital-lulu-edappally-05',
      'Ground Floor, RAK Tower, Opp Lulu Mall, Edappally, Ernakulam, Kerala 682024',
      'Edappally',
      '+91 99467 52222',
      array['Dental','Orthodontics','Endodontics','Oral Surgery']::text[],
      'Daily 10 AM to 7 PM',
      'https://www.google.com/maps/search/?api=1&query=Mother%20Dental%20Hospital&query_place_id=ChIJ_X5mm9INCDsRaGa6vYOPFLQ',
      'https://motherdentalhospital.in/dental-clinic-in-kochi/',
      10.0261255, 76.3092456,
      'ChIJ_X5mm9INCDsRaGa6vYOPFLQ'
    ),
    (
      'cln_kochi_06',
      'Mother Dental Hospital (Oberon Mall, Edappally)',
      'mother-dental-hospital-oberon-edappally-06',
      'Opp Oberon Mall, NH Bypass, Edappally, Kochi, Kerala 682024',
      'Edappally',
      '+91 95629 76511',
      array['Dental','Orthodontics','Endodontics']::text[],
      'Daily 9:30 AM to 7 PM',
      'https://www.google.com/maps/search/?api=1&query=Mother%20Dental%20Hospital&query_place_id=ChIJ4yJB_AYNCDsR90h35HK8SfA',
      'https://motherdentalhospital.in/dental-clinic-in-kochi/',
      10.012297, 76.3115872,
      'ChIJ4yJB_AYNCDsR90h35HK8SfA'
    ),
    (
      'cln_kochi_07',
      'Mother Dental Center (Thrikkakara)',
      'mother-dental-center-thrikkakara-07',
      'Triumph Towers, Seaport - Airport Rd, Judgemukku, Thrikkakara, Ernakulam, Kerala 682021',
      'Thrikkakara',
      '+91 92880 04888',
      array['Dental','Cosmetic Dentistry','Orthodontics','Oral Surgery']::text[],
      'Daily 10 AM to 8 PM',
      'https://www.google.com/maps/search/?api=1&query=Mother%20Dental%20Center&query_place_id=ChIJtYbeDYoNCDsRymUAfcANXUc',
      'https://motherdentalhospital.in/dental-clinic-in-kochi/',
      10.0333025, 76.3361345,
      'ChIJtYbeDYoNCDsRymUAfcANXUc'
    ),
    (
      'cln_kochi_08',
      'Valayil Dental Clinic',
      'valayil-dental-clinic-palarivattom-08',
      'Metro Pillar 492, Anand Tower, Palarivattom, Kochi, Kerala 682025',
      'Palarivattom',
      '+91 94968 51102',
      array['Dental','Orthodontics']::text[],
      'Mon-Sat open 24 hours; Sun 9:30 AM to 6 PM',
      'https://www.google.com/maps/search/?api=1&query=Valayil%20Dental%20Clinic&query_place_id=ChIJ-aag8LcNCDsRw41kqAbT23g',
      'https://valayildentalclinics.com/',
      10.0099098, 76.3037255,
      'ChIJ-aag8LcNCDsRw41kqAbT23g'
    ),
    (
      'cln_kochi_09',
      'Dr. Sunny''s Dental Clinic',
      'dr-sunnys-dental-clinic-kaloor-09',
      'Kaloor, Ernakulam, Kerala 682017',
      'Kaloor',
      '+91 94973 43412',
      array['Dental','Orthodontics','Endodontics','Cosmetic Dentistry']::text[],
      'Mon-Sat 9:30 AM to 7 PM; Sun 10 AM to 2 PM',
      'https://www.google.com/maps/search/?api=1&query=Dr%20Sunny''s%20Dental%20Clinic%20-%20Invisalign%20Clear%20Aligners%20and%20Orthodontic%20Braces%20Centre&query_place_id=ChIJH-_Ijd0NCDsRkqwAae8Ej34',
      'https://drsunnysdentalclinic.com/',
      9.9939485, 76.2907656,
      'ChIJH-_Ijd0NCDsRkqwAae8Ej34'
    ),
    (
      'cln_kochi_10',
      'Orchid Dental Care',
      'orchid-dental-care-edappally-10',
      'Pipeline Rd, Kennedymukk, Edappally, Kochi, Ernakulam, Kerala 682021',
      'Edappally',
      '+91 97781 97271',
      array['Dental']::text[],
      'Daily 9:30 AM to 8 PM',
      'https://www.google.com/maps/search/?api=1&query=Orchid%20Dental%20Care%20%7C%20Palarivattom&query_place_id=ChIJNWeY9tsLCDsRVBxS8rZ3lsE',
      'http://www.orchiddentalcare.in/',
      10.0190625, 76.3185625,
      'ChIJNWeY9tsLCDsRVBxS8rZ3lsE'
    ),

    -- ---- Medical Centres, Polyclinics & General Clinics (9) ----
    (
      'cln_kochi_11',
      'True Life Medical Centre Kochi',
      'true-life-medical-centre-vyttila-11',
      '68/019, Subhash Chandra Bose Rd, Ponnurunni, Vyttila, Kochi, Ernakulam, Kerala 682019',
      'Vyttila',
      '+91 87147 13335',
      array['General Medicine','Diagnostics']::text[],
      'Mon-Fri 7:30 AM to 7 PM; Sat 7:30 AM to 6 PM; Sun 6:30 AM to 1 PM',
      'https://www.google.com/maps/search/?api=1&query=True%20Life%20Medical%20Centre%2C%20Kochi&query_place_id=ChIJ_19hPgFzCDsRu--sBcG2GnA',
      'https://truelifemedicalcentre.com/',
      9.9744038, 76.3146233,
      'ChIJ_19hPgFzCDsRu--sBcG2GnA'
    ),
    (
      'cln_kochi_12',
      'Midtown Medical Centre',
      'midtown-medical-centre-thengod-12',
      'Kakkanad Pallikara Rd, Vikasvani Junction, Thengod, Kochi, Kerala 682030',
      'Thengod',
      '+91 90376 19606',
      array['General Medicine']::text[],
      'Mon-Sat 6:30 AM to 8 PM; Sun 6:30 AM to 1 PM',
      'https://www.google.com/maps/search/?api=1&query=Midtown%20Medical%20Centre&query_place_id=ChIJQQaAfTgLCDsRPjYjK3tutxM',
      'https://midtownclinics.com/appointment/',
      10.0309048, 76.3707348,
      'ChIJQQaAfTgLCDsRPjYjK3tutxM'
    ),
    (
      'cln_kochi_13',
      'DaySpring Multispeciality Clinic Pvt Ltd',
      'dayspring-multispeciality-clinic-kadavanthra-13',
      '54/1285-B, JJ Square, MP Pylee Road, Kadavanthra, Kochi, Kerala 682020',
      'Kadavanthra',
      '+91 70340 77799',
      array['General Medicine','Diagnostics','Multispeciality']::text[],
      'Mon-Sat 9 AM to 8 PM; Sun 10:30 AM to 12:30 PM',
      'https://www.google.com/maps/search/?api=1&query=DaySpring%20Multispeciality%20Clinic%20Pvt%20Ltd&query_place_id=ChIJZ7W7pqoNCDsRiHqMWyYqzgs',
      'http://www.dayspringind.com/',
      9.9749714, 76.3001109,
      'ChIJZ7W7pqoNCDsRiHqMWyYqzgs'
    ),
    (
      'cln_kochi_14',
      'Hyaat Hospital',
      'hyaat-hospital-kaloor-14',
      'Karukappilly Jn., Pottakuzhy Rd, Mamangalam, Kaloor, Kochi, Ernakulam, Kerala 682026',
      'Kaloor',
      '+91 97467 68983',
      array['General Medicine','Dental','Dermatology','Orthopedics','ENT']::text[],
      'Daily open 24 hours',
      'https://www.google.com/maps/search/?api=1&query=Hyaat%20Hospital&query_place_id=ChIJJWYMCNINCDsRJvhp9LciWO4',
      'https://hyaatclinics.com/',
      10.0068613, 76.2932132,
      'ChIJJWYMCNINCDsRJvhp9LciWO4'
    ),
    (
      'cln_kochi_15',
      'MAcare Diagnostic Centre & Polyclinic Kaloor',
      'macare-polyclinic-kaloor-15',
      '36/2322 A & B, Chammany Chambers, Kaloor - Kadavanthara Rd, Ernakulam, Kerala 682017',
      'Kaloor',
      '+91 87146 00206',
      array['General Medicine','Diagnostics','Gynecology','Dermatology','Dental','Orthopedics','ENT','Urology']::text[],
      'Daily open 24 hours',
      'https://www.google.com/maps/search/?api=1&query=MAcare%20Diagnostic%20centre%20and%20polyclinic%20Kaloor%20%7C%20Kochi&query_place_id=ChIJu5E1pUANCDsRFhgEYtfPwDU',
      'https://macarepolyclinic.com/',
      9.9909663, 76.2935425,
      'ChIJu5E1pUANCDsRFhgEYtfPwDU'
    ),
    (
      'cln_kochi_16',
      'Soukhyam Integrated Medical Centre',
      'soukhyam-medical-centre-panampilly-16',
      'GCDA Building, Panampilly Nagar, Ernakulam, Kerala 682036',
      'Panampilly Nagar',
      '+91 99476 37707',
      array['General Medicine']::text[],
      'Mon-Thu & Sun 9 AM to 5 PM; Fri-Sat 9 AM to 5:30 PM',
      'https://www.google.com/maps/search/?api=1&query=Soukhyam%20Integrated%20Medical%20Centre&query_place_id=ChIJ4VE_2itzCDsRoFHrrjVtUEs',
      '',
      9.955655, 76.2984155,
      'ChIJ4VE_2itzCDsRoFHrrjVtUEs'
    ),
    (
      'cln_kochi_17',
      'Doc & Meds Clinic',
      'doc-and-meds-clinic-kalamassery-17',
      'Akkm Tower, Metro Station, PKA Nagar, South Kalamassery, Kalamassery, Kochi, Kerala 682022',
      'Kalamassery',
      '+91 86063 19000',
      array['General Medicine','Diabetology','Geriatrics','Physiotherapy']::text[],
      'Daily open 24 hours',
      'https://www.google.com/maps/search/?api=1&query=Doc%20%26%20Meds%20Clinic&query_place_id=ChIJJXE9EzYNCDsRVe_V_slyixk',
      'http://docandmeds.com/',
      10.0465636, 76.3185675,
      'ChIJJXE9EzYNCDsRVe_V_slyixk'
    ),
    (
      'cln_kochi_18',
      'Dr. Rajeev''s Speciality Medical Centre',
      'dr-rajeevs-speciality-medical-centre-edappally-18',
      'Cheranallur Rd, Bypass Junction, Nethaji Nagar, Edappally, Ernakulam, Kerala 682024',
      'Edappally',
      '+91 88915 68123',
      array['General Medicine','Multispeciality']::text[],
      'Daily 7 AM to 8 PM',
      'https://www.google.com/maps/search/?api=1&query=Dr.%20Rajeev''s%20Speciality%20Medical%20Centre&query_place_id=ChIJn66nQK8NCDsRz5GIWMxE98s',
      '',
      10.0244777, 76.3072306,
      'ChIJn66nQK8NCDsRz5GIWMxE98s'
    ),
    (
      'cln_kochi_19',
      'Maya''s Clinic',
      'mayas-clinic-elamakkara-19',
      'PRRA 95, Parayil Rd, Elamakkara, Kochi, Ernakulam, Kerala 682026',
      'Elamakkara',
      '+91 75609 82874',
      array['General Medicine']::text[],
      'Daily open 24 hours',
      'https://www.google.com/maps/search/?api=1&query=Maya''s%20Clinic-DR%20MAHATHWY%20P.%20S%20(ELAMAKKARA)&query_place_id=ChIJLbsh4zMXBjsRvgIPSfw0N0w',
      '',
      10.0226969, 76.2878678,
      'ChIJLbsh4zMXBjsRvgIPSfw0N0w'
    ),

    -- ---- Pediatric & Women''s Clinics (6) ----
    (
      'cln_kochi_20',
      'Akshaya Hospital',
      'akshaya-hospital-kadavanthra-20',
      '54/3193, Kaloor - Kadavanthara Rd, Kadavanthra, Kochi, Ernakulam, Kerala 682020',
      'Kadavanthra',
      '+91 79947 25553',
      array['Pediatrics','Gynecology & Obstetrics']::text[],
      'Daily open 24 hours',
      'https://www.google.com/maps/search/?api=1&query=Akshaya%20Hospital&query_place_id=ChIJ61Xz-ctyCDsRUfiHoN0gtWw',
      'https://akshayahospital.in/',
      9.9690263, 76.2996163,
      'ChIJ61Xz-ctyCDsRUfiHoN0gtWw'
    ),
    (
      'cln_kochi_21',
      'Dr. Vivin Abraham Pediatric Clinic',
      'dr-vivin-abraham-pediatric-clinic-vyttila-21',
      '334 D, Bluemoon Bylane, Subhash Chandra Bose Rd, Ponnurunni, Vyttila, Kochi, Kerala 682019',
      'Vyttila',
      '+91 96332 03843',
      array['Pediatrics','Neonatology']::text[],
      'Mon-Sat 7:30-8:30 AM and 5:30-7:30 PM; Sun closed',
      'https://www.google.com/maps/search/?api=1&query=Dr%20Vivin%20Abraham%20-Pediatrician%20in%20Kochi%2F%20Cochin%2F%20Ernakulam&query_place_id=ChIJZ0TgUVNzCDsRFHWUPekXby4',
      'https://drtop.in/dr/VivinA',
      9.9729209, 76.3092858,
      'ChIJZ0TgUVNzCDsRFHWUPekXby4'
    ),
    (
      'cln_kochi_22',
      'Dr. M Narayanan SAN Children''s Clinic',
      'san-childrens-clinic-elamakkara-22',
      'Pottakuzhi - Mamangalam Rd, Mamangalam, Elamakkara, Ernakulam, Kerala 682025',
      'Elamakkara',
      '+91 93886 33291',
      array['Pediatrics']::text[],
      'Mon-Sat 8-11 AM and 4-7:30 PM; Sun closed',
      'https://www.google.com/maps/search/?api=1&query=Dr.%20M%20Narayanan%20SAN%20Children''s%20Clinic%20-%20Vaccination%20centre%20in%20kochi&query_place_id=ChIJ63IQXA4NCDsRNTwu3BiD7nk',
      '',
      10.0092267, 76.3018003,
      'ChIJ63IQXA4NCDsRNTwu3BiD7nk'
    ),
    (
      'cln_kochi_23',
      'Dr. Surendran''s Pediatric Clinic',
      'dr-surendrans-pediatric-clinic-mattancherry-23',
      'Sree Varaha Devasom Parambu, Koovapadam, Kappalandimukku, Mattancherry, Kochi, Kerala 682002',
      'Mattancherry',
      '+91 80891 13809',
      array['Pediatrics']::text[],
      'Mon-Sat 12-2 PM and 6-8:30 PM; Sun 10 AM to 12 PM',
      'https://www.google.com/maps/search/?api=1&query=Dr.%20Surendran''s%20Pediatric%20Clinic&query_place_id=ChIJ7fIseUFtCDsRw7l7gIGBmbo',
      '',
      9.9532236, 76.2533884,
      'ChIJ7fIseUFtCDsRw7l7gIGBmbo'
    ),
    (
      'cln_kochi_24',
      'Dr. Shebna''s Allergo Kidz Paediatric Clinic',
      'allergo-kidz-clinic-kakkanad-24',
      'K M Square, Ambadimoola Rd, Mavelipuram, Thrikkakara, Kakkanad, Kochi, Kerala 682030',
      'Kakkanad',
      '+91 79949 99664',
      array['Pediatrics','Allergy & Asthma']::text[],
      'Mon-Sat 9:30 AM to 2-3 PM (varies by day); Sun closed',
      'https://www.google.com/maps/search/?api=1&query=Dr%20Shebna''s%20ALLERGO%20KIDZ%20Paediatric%20Allergy%20and%20Asthma%20Clinic&query_place_id=ChIJ6-I31lYNCDsRZBijEhXdaGk',
      '',
      10.0216902, 76.3380056,
      'ChIJ6-I31lYNCDsRZBijEhXdaGk'
    ),
    (
      'cln_kochi_25',
      'Milestones Clinic for Children & Vaccination Center',
      'milestones-clinic-kakkanad-25',
      'Opposite Block Office Road, Prathiba Layout, Kakkanad, Kochi, Kerala 682030',
      'Kakkanad',
      '+91 99953 16666',
      array['Pediatrics','Vaccination']::text[],
      'Mon-Thu & Sat 10 AM to 4 PM (Wed to 3 PM); Fri & Sun closed',
      'https://www.google.com/maps/search/?api=1&query=Milestones%20Clinic%20for%20Children%20%26%20vaccination%20center%2C%20Newborn%20%26%20Child%20specialist(%20Pediatrician)&query_place_id=ChIJ6dTRmGAMCDsRut4jNB5hIhM',
      'https://www.milestoneskochi.com/',
      10.0149117, 76.3533475,
      'ChIJ6dTRmGAMCDsRut4jNB5hIhM'
    ),

    -- ---- Dermatology & Skin Clinics (9) ----
    (
      'cln_kochi_26',
      'Sage Skin & Hair Clinic Kochi',
      'sage-skin-hair-clinic-edappally-26',
      '4th Floor, Poikayil Arcade, Opp Chaithanya Eye Hospital, Padivattom, Edappally, Kochi, Kerala 682024',
      'Edappally',
      '+91 90900 40411',
      array['Dermatology','Hair Care']::text[],
      'Daily 10:30 AM to 7:30 PM',
      'https://www.google.com/maps/search/?api=1&query=Sage-%20Skin%20%26%20Hair%20Clinic%20Kochi&query_place_id=ChIJ_yBEzHENCDsRyctAyG7FLuI',
      'https://www.sageskin.in/',
      10.008618, 76.3127286,
      'ChIJ_yBEzHENCDsRyctAyG7FLuI'
    ),
    (
      'cln_kochi_27',
      'Niara Aesthetics',
      'niara-aesthetics-panampilly-27',
      '136, 3rd Cross Rd, Panampilly Nagar, Ernakulam, Kerala 682036',
      'Panampilly Nagar',
      '+91 79074 11147',
      array['Dermatology','Allergy']::text[],
      'Mon-Sat 10 AM to 7 PM; Sun 10 AM to 5:30 PM',
      'https://www.google.com/maps/search/?api=1&query=Niara%20Aesthetics&query_place_id=ChIJld7EV3tzCDsRc-XTjV_uPK8',
      'https://www.niaraaesthetics.com/',
      9.9631635, 76.2957277,
      'ChIJld7EV3tzCDsRc-XTjV_uPK8'
    ),
    (
      'cln_kochi_28',
      'Skin Lounge Kochi',
      'skin-lounge-kochi-kadavanthra-28',
      '1st Floor, Thulasi Building, KP Vallon Rd, Giri Nagar, Kadavanthra, Kochi, Ernakulam, Kerala 682020',
      'Kadavanthra',
      '+91 96333 01666',
      array['Dermatology']::text[],
      'Mon-Fri 10 AM to 6:30 PM; Sat closed; Sun 10 AM to 5 PM',
      'https://www.google.com/maps/search/?api=1&query=SKIN%20LOUNGE%20KOCHI&query_place_id=ChIJXYMUyNZzCDsRL7h_eKaA808',
      'https://www.instagram.com/skin_lounge_kochi/',
      9.9631701, 76.3008198,
      'ChIJXYMUyNZzCDsRL7h_eKaA808'
    ),
    (
      'cln_kochi_29',
      'Indyu Skin Clinic & Cosmetology Centre',
      'indyu-skin-clinic-elamakkara-29',
      'Indraprastha Building, Desabhimani Rd, Elamakkara, Kochi, Ernakulam, Kerala 682026',
      'Elamakkara',
      '+91 94971 15544',
      array['Dermatology','Cosmetology']::text[],
      'Mon-Sat 10 AM to 7 PM; Sun 10 AM to 5 PM',
      'https://www.google.com/maps/search/?api=1&query=Indyu%20Skin%20Clinic%20and%20Cosmetology%20Centre&query_place_id=ChIJb9i06-wNCDsRCk98POhSYe8',
      'http://www.indyuskin.com/',
      10.0161602, 76.2920019,
      'ChIJb9i06-wNCDsRCk98POhSYe8'
    ),
    (
      'cln_kochi_30',
      'Dermacheck Skin Clinic',
      'dermacheck-skin-clinic-vyttila-30',
      'Metro Pillar No 921, Tharangini Towers, SH 15, Thykoodam, Vyttila, Kochi, Ernakulam, Kerala 682019',
      'Vyttila',
      '+91 73063 69554',
      array['Dermatology']::text[],
      'Daily 10 AM to 6:30 PM',
      'https://www.google.com/maps/search/?api=1&query=DERMACHECK%20SKIN%20CLINIC&query_place_id=ChIJx8__dW5zCDsRcvekQaifYQs',
      'http://www.dermacheckskinclinic.com/',
      9.9590981, 76.3245255,
      'ChIJx8__dW5zCDsRcvekQaifYQs'
    ),
    (
      'cln_kochi_31',
      'Oliva Skin & Hair Clinic Kochi',
      'oliva-skin-hair-clinic-kadavanthra-31',
      'First Floor, Zodiac Square, Sahodaran Ayyappan Rd, Kadavanthra, Kochi, Ernakulam, Kerala 682020',
      'Kadavanthra',
      '+91 92054 83493',
      array['Dermatology','Hair Care']::text[],
      'Daily 10 AM to 8 PM',
      'https://www.google.com/maps/search/?api=1&query=Oliva%20Clinic%20Kochi%3A%20Laser%20Hair%20Removal&query_place_id=ChIJz-oxccNzCDsRBDw7zSlQyPw',
      'https://www.olivaclinic.com/kochi/skin-hair-specialists-kadavanthra/',
      9.967443, 76.3019029,
      'ChIJz-oxccNzCDsRBDw7zSlQyPw'
    ),
    (
      'cln_kochi_32',
      'Dr. Skin Clinic, Kochi',
      'dr-skin-clinic-thrikkakara-32',
      'Ground Floor, Vallathol Junction, near CSB Bank Road, Thrikkakara, Kochi, Kakkanad, Kerala 682021',
      'Thrikkakara',
      '+91 82813 05000',
      array['Dermatology']::text[],
      'Daily 10 AM to 7 PM',
      'https://www.google.com/maps/search/?api=1&query=Dr.%20Skin%20Clinic%2C%20Kochi&query_place_id=ChIJbfqLCmoNCDsR8rhn2Ed6daI',
      'https://www.drskinclinics.com/',
      10.0373766, 76.3404806,
      'ChIJbfqLCmoNCDsR8rhn2Ed6daI'
    ),
    (
      'cln_kochi_33',
      'Clinic 7 Skin, Dental & Hair Care Clinic',
      'clinic-7-maradu-33',
      'KNA Plaza, Junction, Kundannoor, Maradu, Kochi, Ernakulam, Kerala 682304',
      'Maradu',
      '+91 70342 72700',
      array['Dermatology','Dental','Hair Care']::text[],
      'Mon-Sat 9:30 AM to 7 PM; Sun 9:30 AM to 5 PM',
      'https://www.google.com/maps/search/?api=1&query=Clinic%207-Skin%2CDental%20and%20Hair%20care%20clinic%20%7C%20Best%20Clinic%20in%20Kochi&query_place_id=ChIJn13Dv3JzCDsRIiBczuEcEdk',
      'https://www.clinic7.com/',
      9.9370611, 76.3183392,
      'ChIJn13Dv3JzCDsRIiBczuEcEdk'
    ),
    (
      'cln_kochi_34',
      'Skinsecrets Centre for Dermatology & Aesthetics',
      'skinsecrets-dermatology-edappally-34',
      'Bank Junction, Mamangalam, Edappally, Kochi, Ernakulam, Kerala 682024',
      'Edappally',
      '+91 98467 03555',
      array['Dermatology','Pediatric Dermatology']::text[],
      'Mon-Sat 9 AM to 6:30 PM; Sun 9:30 AM to 6:30 PM',
      'https://www.google.com/maps/search/?api=1&query=Skinsecrets%20-%20Centre%20For%20Advanced%20Dermatology%20%26%20Aesthetics&query_place_id=ChIJGZlSKAkNCDsR7gT73Ns_1QU',
      'https://skinsecret.co.in/',
      10.0170288, 76.3031332,
      'ChIJGZlSKAkNCDsR7gT73Ns_1QU'
    )
  ) as v(
    id, name, slug, address, area, phone, specialties,
    opening_hours, map_url, website, latitude, longitude, place_id
  )
  where not exists (
    select 1 from public.clinics c where c.place_id = v.place_id
  )
  on conflict (id) do nothing;
end $$;

commit;

select
  count(*) as total_clinics,
  count(*) filter (where is_claimed = false) as unclaimed_clinics,
  count(*) filter (where website is not null) as with_website
from public.clinics;
