export const DOCTOR_SPECIALTIES = [
  'General Medicine',
  'Internal Medicine',
  'Family Medicine',
  'Pediatrics',
  'Cardiology',
  'Dermatology',
  'Diabetology',
  'Endocrinology',
  'ENT (Otolaryngology)',
  'Gastroenterology',
  'General Surgery',
  'Gynecology & Obstetrics',
  'Nephrology',
  'Neurology',
  'Neurosurgery',
  'Oncology',
  'Ophthalmology',
  'Orthopedics',
  'Psychiatry',
  'Pulmonology',
  'Radiology',
  'Rheumatology',
  'Urology',
  'Dentistry',
  'Physiotherapy',
  'Nutrition & Dietetics',
  'Vaccination',
  'Diagnostics',
  'Ayurveda',
  'Homeopathy',
  'Unani',
  'Emergency Medicine',
  'Anesthesiology',
] as const;

export const DOCTOR_QUALIFICATIONS = [
  'MBBS',
  'MBBS, MD',
  'MBBS, MD (Internal Medicine)',
  'MBBS, MD (General Medicine)',
  'MBBS, MD (Pediatrics)',
  'MBBS, MD (Dermatology)',
  'MBBS, MD (Gynecology & Obstetrics)',
  'MBBS, MD (Psychiatry)',
  'MBBS, MD (Pulmonary Medicine)',
  'MBBS, MD (Radiology)',
  'MBBS, MD (Anesthesiology)',
  'MBBS, MD, DM',
  'MBBS, MD, DM (Cardiology)',
  'MBBS, MD, DM (Neurology)',
  'MBBS, MD, DM (Gastroenterology)',
  'MBBS, MD, DM (Endocrinology)',
  'MBBS, MD, DM (Nephrology)',
  'MBBS, MD, DM (Oncology)',
  'MBBS, MD, DM (Rheumatology)',
  'MBBS, MS (General Surgery)',
  'MBBS, MS (Orthopedics)',
  'MBBS, MS (ENT)',
  'MBBS, MS (Ophthalmology)',
  'MBBS, MS (Gynecology & Obstetrics)',
  'MBBS, MS, MCh',
  'MBBS, MS, MCh (Neurosurgery)',
  'MBBS, MS, MCh (Urology)',
  'MBBS, MS, MCh (Plastic Surgery)',
  'MBBS, DNB',
  'MBBS, DCH',
  'MBBS, DCH, DNB (Pediatrics)',
  'MBBS, DGO',
  'MBBS, DLO',
  'MBBS, D.Ortho',
  'MBBS, DVD',
  'MBBS, DOMS',
  'MBBS, FCPS',
  'MBBS, MRCP',
  'MBBS, FRCS',
  'BDS',
  'BDS, MDS',
  'BAMS',
  'BAMS, MD (Ayurveda)',
  'BHMS',
  'BHMS, MD (Homeopathy)',
  'BUMS',
  'BPT',
  'BPT, MPT',
  'MSc (Nutrition & Dietetics)',
] as const;

export function getSpecialtyOptions(currentValue?: string): string[] {
  const trimmed = (currentValue || '').trim();
  const base: string[] = [...DOCTOR_SPECIALTIES];
  if (trimmed && !base.includes(trimmed)) {
    return [trimmed, ...base];
  }
  return base;
}

export function getQualificationOptions(currentValue?: string): string[] {
  const trimmed = (currentValue || '').trim();
  const base: string[] = [...DOCTOR_QUALIFICATIONS];
  if (trimmed && !base.includes(trimmed)) {
    return [trimmed, ...base];
  }
  return base;
}
