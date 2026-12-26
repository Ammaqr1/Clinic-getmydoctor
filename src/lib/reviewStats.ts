import { supabase } from './supabase';

export interface ClinicReviewSummary {
  avg: number;
  count: number;
}

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  return (
    e.code === '42P01' ||
    e.code === 'PGRST205' ||
    Boolean(e.message && e.message.includes('clinic_reviews'))
  );
}

/**
 * Loads aggregated GetMyDoctor patient rating & review count per clinic ID.
 * Gracefully returns an empty map if the clinic_reviews table has not been migrated yet.
 */
export async function fetchClinicReviewSummaries(
  clinicIds: string[]
): Promise<Record<string, ClinicReviewSummary>> {
  const uniqueIds = Array.from(new Set(clinicIds.filter(Boolean)));
  if (uniqueIds.length === 0) return {};

  try {
    const { data, error } = await supabase
      .from('clinic_reviews')
      .select('clinic_id, rating')
      .in('clinic_id', uniqueIds);

    if (error) {
      if (isMissingTableError(error)) return {};
      throw error;
    }

    const totals = new Map<string, { sum: number; count: number }>();
    for (const row of data ?? []) {
      const cid = String(row.clinic_id);
      const r = Number(row.rating);
      if (!Number.isFinite(r)) continue;
      const prev = totals.get(cid) ?? { sum: 0, count: 0 };
      prev.sum += r;
      prev.count += 1;
      totals.set(cid, prev);
    }

    const out: Record<string, ClinicReviewSummary> = {};
    for (const [cid, { sum, count }] of totals.entries()) {
      out[cid] = { avg: sum / count, count };
    }
    return out;
  } catch (err) {
    console.error('Failed to load clinic review summaries:', err);
    return {};
  }
}
