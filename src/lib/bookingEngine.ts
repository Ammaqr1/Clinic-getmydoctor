import type {
  Appointment,
  AppointmentChannel,
  AppointmentStatus,
  DoctorClinic,
  InvoiceItem,
  PaymentMethod,
  ScheduleException,
  Session,
} from '../types/clinicq';
import { supabase } from './supabase';

export function makeSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'clinic'
  );
}

export function makeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export const IST_TIMEZONE = 'Asia/Kolkata';

export function todayISTDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** Minutes since midnight, India time. */
export function nowISTMinutes(): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const h = Number(parts.find((x) => x.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((x) => x.type === 'minute')?.value ?? 0);
  return h * 60 + m;
}

export function currentISTYear(): number {
  return Number(todayISTDate().slice(0, 4));
}

function toValidDate(input: unknown): Date | null {
  if (!input) return null;
  if (input instanceof Date) return Number.isNaN(input.getTime()) ? null : input;
  if (typeof input === 'string' || typeof input === 'number') {
    const dt = new Date(input);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  if (typeof input === 'object' && input !== null) {
    const maybe = input as { toDate?: () => Date; seconds?: number };
    if (typeof maybe.toDate === 'function') {
      const dt = maybe.toDate();
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
    if (typeof maybe.seconds === 'number') {
      const dt = new Date(maybe.seconds * 1000);
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
  }
  return null;
}

export function formatDateTimeIST(input: unknown): string {
  const dt = toValidDate(input);
  if (!dt) return '';
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(dt);
  return `${formatted.replace(/\bam\b/gi, 'AM').replace(/\bpm\b/gi, 'PM')} IST`;
}

export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToHHMM(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function format12h(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatDateLabel(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const dt = new Date(`${dateStr}T12:00:00+05:30`);
  return dt.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: IST_TIMEZONE,
  });
}

export function computeSlotsForSession(session: Pick<Session, 'startTime' | 'endTime' | 'slotMinutes'>): string[] {
  const start = parseTimeToMinutes(session.startTime);
  const end = parseTimeToMinutes(session.endTime);
  const step = Math.max(5, session.slotMinutes || 15);
  const slots: string[] = [];
  for (let t = start; t + step <= end; t += step) {
    slots.push(minutesToHHMM(t));
  }
  return slots;
}

export function getOnlineCapacityLimit(session: Pick<Session, 'capacity' | 'walkinReservePct'>): number {
  const reserve = Math.max(0, Math.min(80, session.walkinReservePct || 0));
  return Math.max(0, Math.floor(session.capacity * (1 - reserve / 100)));
}

export function computeEstimatedTime(
  session: Pick<Session, 'startTime' | 'avgConsultMinutes'>,
  tokenOffset: number
): string {
  const startMin = parseTimeToMinutes(session.startTime);
  const consult = Math.max(2, session.avgConsultMinutes || 10);
  const etaMin = startMin + Math.max(0, tokenOffset) * consult;
  return format12h(minutesToHHMM(etaMin));
}

export function cleanOptional<T extends Record<string, unknown>>(obj: T): T {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      result[k] = v;
    }
  }
  return result as T;
}

/** Best-effort audit entry; never blocks the action it describes. */
export async function logAuditEvent(params: {
  orgId: string;
  action: string;
  entity: string;
  entityId?: string;
  summary: string;
}): Promise<void> {
  try {
    const { error } = await supabase.rpc('write_audit', {
      p_org: params.orgId,
      p_action: params.action,
      p_entity: params.entity,
      p_entity_id: params.entityId || null,
      p_summary: params.summary.slice(0, 290),
    });
    if (error) throw error;
  } catch (err) {
    console.warn('Audit log write skipped:', err);
  }
}

export interface BookAppointmentInput {
  sessionId: string;
  patientUserId?: string;
  patientProfileId?: string;
  patientName: string;
  patientPhone?: string;
  patientEmail?: string;
  patientRelation?: string;
  channel: AppointmentChannel;
  slotTime?: string;
  reason?: string;
}

/**
 * Booking is a single Postgres function (book_appointment) that locks the session row,
 * enforces the walk-in reserve and slot uniqueness, and allocates the token atomically.
 * Used by both the patient web app and reception walk-ins; the database checks who is calling.
 */
export async function bookAppointmentTransactional(
  input: BookAppointmentInput
): Promise<{ appointmentId: string; tokenNo: number; slotTime?: string }> {
  const { data, error } = await supabase.rpc('book_appointment', {
    p_session_id: input.sessionId,
    p_patient_name: input.patientName,
    p_channel: input.channel,
    p_patient_phone: input.patientPhone || null,
    p_patient_relation: input.patientRelation || 'self',
    p_patient_profile_id: input.patientProfileId || null,
    p_slot_time: input.slotTime || null,
    p_reason: input.reason || null,
    p_patient_email: input.patientEmail || null,
  });
  if (error) throw new Error(error.message);
  const appt = data as { id: string; token_no: number; slot_time: string | null };
  return {
    appointmentId: appt.id,
    tokenNo: appt.token_no,
    slotTime: appt.slot_time || undefined,
  };
}

export async function cancelAppointmentTransactional(
  appointmentId: string,
  cancelReason: string
): Promise<void> {
  const { error } = await supabase.rpc('cancel_appointment', {
    p_appointment_id: appointmentId,
    p_reason: cancelReason,
  });
  if (error) throw new Error(error.message);
}

export async function rescheduleAppointmentTransactional(params: {
  oldAppointmentId: string;
  newSessionId: string;
  newSlotTime?: string;
}): Promise<{ appointmentId: string; tokenNo: number; slotTime?: string }> {
  const { data, error } = await supabase.rpc('reschedule_appointment', {
    p_appointment_id: params.oldAppointmentId,
    p_new_session_id: params.newSessionId,
    p_new_slot_time: params.newSlotTime || null,
  });
  if (error) throw new Error(error.message);
  const appt = data as { id: string; token_no: number; slot_time: string | null };
  return { appointmentId: appt.id, tokenNo: appt.token_no, slotTime: appt.slot_time || undefined };
}

export async function callNextTokenTransactional(params: {
  sessionId: string;
  activeAppointmentId?: string;
  nextAppointmentId: string;
  nextTokenNo: number;
}): Promise<void> {
  // The database finishes whoever is currently inside and starts the chosen patient.
  const { error } = await supabase.rpc('call_token', {
    p_session_id: params.sessionId,
    p_appointment_id: params.nextAppointmentId,
  });
  if (error) throw new Error(error.message);
}

export async function skipAppointmentTokenTransactional(params: {
  sessionId: string;
  appointmentId: string;
}): Promise<number> {
  const { data, error } = await supabase.rpc('skip_token', {
    p_appointment_id: params.appointmentId,
  });
  if (error) throw new Error(error.message);
  return (data as { token_no: number }).token_no;
}

/**
 * Publishes missing sessions for the next `daysAhead` days. The database reads the doctor's
 * weekly hours and saved exceptions itself, so save any new exception before calling this.
 */
export async function generateSessionsForDoctorClinic(
  doctorClinic: DoctorClinic,
  _exceptions: ScheduleException[],
  daysAhead = 14
): Promise<number> {
  const { data, error } = await supabase.rpc('generate_sessions', {
    p_doctor_clinic_id: doctorClinic.id,
    p_days_ahead: daysAhead,
  });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

/**
 * Refreshes future open sessions with zero bookings after a doctor's weekly hours
 * or booking rules are updated, preserving any session that already has appointments.
 */
export async function syncFutureSessionsForDoctorClinic(
  doctorClinic: DoctorClinic,
  _exceptions: ScheduleException[],
  daysAhead = 14
): Promise<{ created: number; replaced: number }> {
  const { data, error } = await supabase.rpc('sync_future_sessions', {
    p_doctor_clinic_id: doctorClinic.id,
    p_days_ahead: daysAhead,
  });
  if (error) throw new Error(error.message);
  const res = (data ?? {}) as { created?: number; replaced?: number };
  return { created: Number(res.created ?? 0), replaced: Number(res.replaced ?? 0) };
}

/** Cancels a session and every booked / checked-in appointment in it. Returns how many were cancelled. */
export async function cancelSessionAndNotifyAppointments(
  sessionId: string,
  _orgId: string,
  _reason: string
): Promise<number> {
  const { count, error: countErr } = await supabase
    .from('appointments')
    .select('id', { count: 'exact', head: true })
    .eq('session_id', sessionId)
    .in('status', ['booked', 'checked_in']);
  if (countErr) throw new Error(countErr.message);

  const { error } = await supabase.rpc('set_session_status', {
    p_session_id: sessionId,
    p_status: 'cancelled',
  });
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function createInvoiceTransactional(params: {
  orgId: string;
  clinicId: string;
  clinicName: string;
  clinicAddress: string;
  clinicGstin?: string;
  appointment: Appointment;
  items: InvoiceItem[];
  discount: number;
  taxRate: number;
  paymentMethod?: PaymentMethod;
  paidAmount?: number;
  paymentRef?: string;
}): Promise<{ invoiceId: string; invoiceNo: string }> {
  // Totals, tax, the running invoice number and the clinic snapshot are all computed in the database.
  const { data, error } = await supabase.rpc('create_invoice', {
    p_appointment_id: params.appointment.id,
    p_items: params.items.map((i) => ({
      description: i.description,
      qty: i.qty,
      unitPrice: i.unitPrice,
    })),
    p_discount: params.discount,
    p_tax_rate: params.taxRate,
    p_paid_amount: params.paidAmount || 0,
    p_payment_method: params.paymentMethod || null,
    p_payment_reference: params.paymentRef || null,
  });
  if (error) throw new Error(error.message);
  const inv = data as { id: string; invoice_no: string };
  return { invoiceId: inv.id, invoiceNo: inv.invoice_no };
}
