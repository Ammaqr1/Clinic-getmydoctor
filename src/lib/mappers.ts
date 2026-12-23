import type { Appointment, Invoice } from '../types/clinicq';

// Postgres rows are snake_case; the app's types are camelCase.
function camelKey(key: string): string {
  return key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

export function camelize<T = unknown>(value: unknown): T {
  if (Array.isArray(value)) return value.map((v) => camelize(v)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[camelKey(k)] = camelize(v);
    }
    return out as T;
  }
  return value as T;
}

export function snakeKey(key: string): string {
  return key.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
}

export function snakeize<T = Record<string, unknown>>(obj: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[snakeKey(k)] = v;
  }
  return out as T;
}

// ---- Appointments & invoices (rows fetched with embedded joins) -----------------------------


/** Select string that brings the clinic/doctor names and (shared) visit notes along. */
export const APPOINTMENT_SELECT =
  '*, clinics(name), doctor_clinics(doctor_name), visit_notes(doctor_notes, prescription_text, shared_with_patient)';

type JoinedRow = Record<string, unknown> & {
  clinics?: { name?: string } | null;
  doctor_clinics?: { doctor_name?: string } | null;
  visit_notes?:
    | { doctor_notes?: string | null; prescription_text?: string | null; shared_with_patient?: boolean }
    | { doctor_notes?: string | null; prescription_text?: string | null; shared_with_patient?: boolean }[]
    | null;
};

export function mapAppointment(row: JoinedRow): Appointment {
  const { clinics, doctor_clinics, visit_notes, ...rest } = row;
  const notes = Array.isArray(visit_notes) ? visit_notes[0] : visit_notes;
  const base = camelize<Appointment>(rest);
  return {
    ...base,
    clinicName: clinics?.name,
    doctorName: doctor_clinics?.doctor_name,
    doctorNotes: notes?.doctor_notes ?? undefined,
    prescriptionText: notes?.prescription_text ?? undefined,
    sharedWithPatient: Boolean(notes?.shared_with_patient),
    // Null columns become undefined so optional-field checks behave like before.
    slotTime: base.slotTime ?? undefined,
    patientEmail: base.patientEmail ?? undefined,
    invoiceId: base.invoiceId ?? undefined,
    reason: base.reason ?? undefined,
    cancelReason: base.cancelReason ?? undefined,
  };
}

export function mapInvoice(row: Record<string, unknown>): Invoice {
  const inv = camelize<Invoice & { clinicAddress?: string | null; clinicGstin?: string | null }>(row);
  return {
    ...inv,
    clinicName: inv.clinicName ?? undefined,
    clinicAddress: inv.clinicAddress ?? undefined,
    clinicGstin: inv.clinicGstin ?? undefined,
    patientPhone: inv.patientPhone ?? undefined,
  };
}
