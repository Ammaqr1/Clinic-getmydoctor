export const CLINIC_IMAGES: Record<string, string> = {
  hero: '/src/assets/images/hero_modern_clinic_1797559899139.jpg',
  bengaluru: '/src/assets/images/clinic_card_bengaluru_1797559900013.jpg',
  mumbai: '/src/assets/images/clinic_card_mumbai_1797559901088.jpg',
};

export const DOCTOR_IMAGES: Record<string, string> = {
  ananya: '/src/assets/images/doctor_portrait_ananya_1797559899292.jpg',
  rohan: '/src/assets/images/doctor_portrait_rohan_1797559900427.jpg',
  meera: '/src/assets/images/doctor_portrait_meera_1797559901187.jpg',
};

export function getClinicImage(key?: string): string {
  if (key && CLINIC_IMAGES[key]) return CLINIC_IMAGES[key];
  return CLINIC_IMAGES.bengaluru;
}

export function getDoctorImage(key?: string): string {
  if (key && DOCTOR_IMAGES[key]) return DOCTOR_IMAGES[key];
  return DOCTOR_IMAGES.ananya;
}
