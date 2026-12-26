export const CLINIC_IMAGES: Record<string, string> = {
  hero: '/src/assets/images/hero_modern_clinic_1797559899139.jpg',
  bengaluru: '/src/assets/images/clinic_card_bengaluru_1797559900013.jpg',
  mumbai: '/src/assets/images/clinic_card_mumbai_1797559901088.jpg',
};

export interface DoctorPortraitOption {
  key: string;
  label: string;
  category: 'portrait' | 'avatar3d';
  src: string;
}

export const DOCTOR_PORTRAIT_OPTIONS: DoctorPortraitOption[] = [
  {
    key: 'ananya',
    label: 'Female Physician',
    category: 'portrait',
    src: '/src/assets/images/doctor_portrait_ananya_1797559899292.jpg',
  },
  {
    key: 'rohan',
    label: 'Male Specialist',
    category: 'portrait',
    src: '/src/assets/images/doctor_portrait_rohan_1797559900427.jpg',
  },
  {
    key: 'meera',
    label: 'Pediatrician',
    category: 'portrait',
    src: '/src/assets/images/doctor_portrait_meera_1797559901187.jpg',
  },
  {
    key: 'arjun',
    label: 'Senior Cardiologist',
    category: 'portrait',
    src: '/src/assets/images/doctor_portrait_arjun_1797656383347.jpg',
  },
  {
    key: 'priya',
    label: 'Female Specialist',
    category: 'portrait',
    src: '/src/assets/images/doctor_portrait_priya_1797656381711.jpg',
  },
  {
    key: 'vikram',
    label: 'Family Physician',
    category: 'portrait',
    src: '/src/assets/images/doctor_portrait_vikram_1797656385505.jpg',
  },
  {
    key: 'avatar_female_3d',
    label: '3D Female Avatar',
    category: 'avatar3d',
    src: '/src/assets/images/doctor_avatar_female_3d_1797656384787.jpg',
  },
  {
    key: 'avatar_male_3d',
    label: '3D Male Avatar',
    category: 'avatar3d',
    src: '/src/assets/images/doctor_avatar_male_3d_1797656384635.jpg',
  },
];

export const DOCTOR_IMAGES: Record<string, string> = Object.fromEntries(
  DOCTOR_PORTRAIT_OPTIONS.map((o) => [o.key, o.src])
);

export interface InitialsAvatarStyle {
  key: string;
  label: string;
  bgClass: string;
  textClass: string;
}

export const INITIALS_AVATAR_STYLES: InitialsAvatarStyle[] = [
  { key: 'initials:teal', label: 'Teal', bgClass: 'bg-teal-700', textClass: 'text-white' },
  { key: 'initials:ink', label: 'Botanical Ink', bgClass: 'bg-ink', textClass: 'text-ink-foreground' },
  { key: 'initials:amber', label: 'Warm Amber', bgClass: 'bg-amber-600', textClass: 'text-white' },
  { key: 'initials:sage', label: 'Soft Sage', bgClass: 'bg-emerald-100', textClass: 'text-emerald-900' },
  { key: 'initials:slate', label: 'Calm Slate', bgClass: 'bg-slate-700', textClass: 'text-white' },
  { key: 'initials:rose', label: 'Muted Rose', bgClass: 'bg-rose-700', textClass: 'text-white' },
];

export function isInitialsAvatarKey(key?: string): boolean {
  return Boolean(key && key.startsWith('initials:'));
}

export function getInitialsAvatarStyle(key?: string): InitialsAvatarStyle {
  return (
    INITIALS_AVATAR_STYLES.find((s) => s.key === key) || INITIALS_AVATAR_STYLES[0]
  );
}

export function getDoctorInitials(name?: string): string {
  const cleaned = (name || 'DR')
    .replace(/^\s*dr\.?\s+/i, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export interface ClinicImagePreset {
  key: string;
  label: string;
  src: string;
}

export const CLINIC_IMAGE_PRESETS: ClinicImagePreset[] = [
  { key: 'bengaluru', label: 'Modern Reception', src: CLINIC_IMAGES.bengaluru },
  { key: 'mumbai', label: 'Warm Consultation', src: CLINIC_IMAGES.mumbai },
  { key: 'hero', label: 'Bright Outpatient', src: CLINIC_IMAGES.hero },
];

export function isGoogleImageKey(key?: string): boolean {
  if (!key) return false;
  return key === 'google' || /^google:\d+$/.test(key);
}

export function getGooglePhotoStartIndex(key?: string): number {
  if (!key || !key.startsWith('google:')) return 0;
  const n = Number(key.slice('google:'.length));
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

export function isCustomImageKey(key?: string): boolean {
  if (!key) return false;
  return key.startsWith('data:image/') || /^https?:\/\//i.test(key);
}

export function getClinicImage(key?: string): string {
  if (key && isCustomImageKey(key)) return key;
  if (key && CLINIC_IMAGES[key]) return CLINIC_IMAGES[key];
  return CLINIC_IMAGES.bengaluru;
}

export function getDoctorImage(key?: string, photoUrl?: string): string {
  if (photoUrl && (photoUrl.startsWith('data:image/') || /^https?:\/\//i.test(photoUrl))) {
    return photoUrl;
  }
  if (key && DOCTOR_IMAGES[key]) return DOCTOR_IMAGES[key];
  return DOCTOR_IMAGES.ananya;
}
