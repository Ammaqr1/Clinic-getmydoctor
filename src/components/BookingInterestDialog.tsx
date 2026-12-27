const INTEREST_STORAGE_KEY = 'getmydoctor_interest_clinic_ids';

export function hasSubmittedBookingInterest(clinicId: string): boolean {
  try {
    const raw = localStorage.getItem(INTEREST_STORAGE_KEY);
    if (!raw) return false;
    const ids = JSON.parse(raw);
    return Array.isArray(ids) && ids.includes(clinicId);
  } catch {
    return false;
  }
}

export function markBookingInterestSubmitted(clinicId: string): void {
  try {
    const raw = localStorage.getItem(INTEREST_STORAGE_KEY);
    const ids: string[] = raw ? JSON.parse(raw) : [];
    const next = Array.isArray(ids) ? Array.from(new Set([...ids, clinicId])) : [clinicId];
    localStorage.setItem(INTEREST_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage failures
  }
}

export function isMissingInterestTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  return (
    e.code === '42P01' ||
    e.code === 'PGRST205' ||
    e.code === '42883' ||
    Boolean(
      e.message && /clinic_booking_interest|get_clinic_booking_interest_counts/.test(e.message)
    )
  );
}
