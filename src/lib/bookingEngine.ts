import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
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
import { auth, db, handleFirestoreError, OperationType } from './firebase';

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

export async function logAuditEvent(params: {
  orgId: string;
  action: string;
  entity: string;
  entityId?: string;
  summary: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const logId = makeId('log');
  try {
    await setDoc(
      doc(db, 'audit_logs', logId),
      cleanOptional({
        orgId: params.orgId,
        actorUid: user.uid,
        actorEmail: user.email || '',
        action: params.action,
        entity: params.entity,
        entityId: params.entityId || '',
        summary: params.summary.slice(0, 290),
        createdAt: serverTimestamp(),
      })
    );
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
  patientRelation?: string;
  channel: AppointmentChannel;
  slotTime?: string;
  reason?: string;
}

/**
 * Shared Booking Engine (Rule 7.1):
 * Single source of truth used by both Patient Web App and Clinic Reception Walk-ins.
 * Enforces walk-in reserve limits for online bookings, atomic token allocation,
 * and conflict detection for fixed-slot bookings.
 */
export async function bookAppointmentTransactional(
  input: BookAppointmentInput
): Promise<{ appointmentId: string; tokenNo: number; slotTime?: string }> {
  const appointmentId = makeId('appt');
  const sessionRef = doc(db, 'sessions', input.sessionId);
  const apptRef = doc(db, 'appointments', appointmentId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(sessionRef);
      if (!snap.exists()) {
        throw new Error('Selected session was not found.');
      }
      const session = { id: snap.id, ...snap.data() } as Session;

      if (session.status !== 'open') {
        throw new Error('This session is no longer open for bookings.');
      }

      const isOnline = input.channel === 'web' || input.channel === 'whatsapp';
      const maxAllowed = isOnline ? getOnlineCapacityLimit(session) : session.capacity;

      if (session.bookedCount >= maxAllowed) {
        if (isOnline && session.bookedCount < session.capacity) {
          throw new Error(
            'Online quota for this session is full. Remaining slots are reserved for clinic walk-ins.'
          );
        }
        throw new Error('This session has reached full capacity.');
      }

      let chosenSlot = input.slotTime || '';
      const updatedTakenSlots = [...(session.takenSlots || [])];

      if (session.mode === 'slot') {
        const allSlots = computeSlotsForSession(session);
        if (!chosenSlot) {
          const freeSlot = allSlots.find((s) => !updatedTakenSlots.includes(s));
          if (!freeSlot) {
            throw new Error('No free time slots remain in this session.');
          }
          chosenSlot = freeSlot;
        }
        if (!allSlots.includes(chosenSlot)) {
          throw new Error('Invalid time slot selected for this session.');
        }
        if (updatedTakenSlots.includes(chosenSlot)) {
          throw new Error(
            `Slot ${format12h(chosenSlot)} was just taken. Please pick another available slot.`
          );
        }
        updatedTakenSlots.push(chosenSlot);
      }

      const assignedTokenNo = session.nextTokenNo;

      tx.update(sessionRef, {
        nextTokenNo: assignedTokenNo + 1,
        bookedCount: session.bookedCount + 1,
        takenSlots: updatedTakenSlots,
        updatedAt: serverTimestamp(),
      });

      const apptPayload = cleanOptional({
        orgId: session.orgId,
        clinicId: session.clinicId,
        clinicName: session.clinicName || '',
        sessionId: session.id,
        doctorClinicId: session.doctorClinicId,
        doctorName: session.doctorName || '',
        patientUserId: input.patientUserId || '',
        patientProfileId: input.patientProfileId || '',
        patientName: input.patientName.trim().slice(0, 120),
        patientPhone: (input.patientPhone || '').trim().slice(0, 20),
        patientRelation: input.patientRelation || 'self',
        channel: input.channel,
        date: session.date,
        startTime: session.startTime,
        mode: session.mode,
        slotTime: chosenSlot,
        tokenNo: assignedTokenNo,
        status: 'booked' as AppointmentStatus,
        reason: (input.reason || '').trim().slice(0, 300),
        cancelReason: '',
        doctorNotes: '',
        prescriptionText: '',
        sharedWithPatient: false,
        invoiceId: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(apptRef, apptPayload);

      return {
        appointmentId,
        tokenNo: assignedTokenNo,
        slotTime: chosenSlot || undefined,
      };
    });

    return result;
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.WRITE, `appointments/${appointmentId}`);
    }
    throw error;
  }
}

export async function cancelAppointmentTransactional(
  appointmentId: string,
  cancelReason: string
): Promise<void> {
  const apptRef = doc(db, 'appointments', appointmentId);
  try {
    await runTransaction(db, async (tx) => {
      const apptSnap = await tx.get(apptRef);
      if (!apptSnap.exists()) throw new Error('Appointment not found.');
      const appt = { id: apptSnap.id, ...apptSnap.data() } as Appointment;

      if (['completed', 'no_show', 'cancelled'].includes(appt.status)) {
        throw new Error(`Cannot cancel an appointment that is already ${appt.status}.`);
      }

      const sessionRef = doc(db, 'sessions', appt.sessionId);
      const sessionSnap = await tx.get(sessionRef);

      tx.update(apptRef, {
        status: 'cancelled',
        cancelReason: cancelReason.trim().slice(0, 300) || 'Cancelled',
        updatedAt: serverTimestamp(),
      });

      // Rule 7.1: Tokens are never renumbered; cancelled slot is freed in slot mode.
      if (sessionSnap.exists()) {
        const session = sessionSnap.data() as Session;
        if (session.status === 'open') {
          const updatedTakenSlots =
            appt.mode === 'slot' && appt.slotTime
              ? (session.takenSlots || []).filter((s) => s !== appt.slotTime)
              : session.takenSlots || [];
          tx.update(sessionRef, {
            bookedCount: Math.max(0, session.bookedCount - 1),
            takenSlots: updatedTakenSlots,
            updatedAt: serverTimestamp(),
          });
        }
      }
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.UPDATE, `appointments/${appointmentId}`);
    }
    throw error;
  }
}

export async function rescheduleAppointmentTransactional(params: {
  oldAppointmentId: string;
  newSessionId: string;
  newSlotTime?: string;
}): Promise<{ appointmentId: string; tokenNo: number; slotTime?: string }> {
  const newApptId = makeId('appt');
  const oldApptRef = doc(db, 'appointments', params.oldAppointmentId);
  const newSessionRef = doc(db, 'sessions', params.newSessionId);
  const newApptRef = doc(db, 'appointments', newApptId);

  try {
    return await runTransaction(db, async (tx) => {
      const oldApptSnap = await tx.get(oldApptRef);
      if (!oldApptSnap.exists()) throw new Error('Original appointment not found.');
      const oldAppt = { id: oldApptSnap.id, ...oldApptSnap.data() } as Appointment;

      if (['completed', 'no_show', 'cancelled'].includes(oldAppt.status)) {
        throw new Error('Cannot reschedule a completed or cancelled appointment.');
      }

      const oldSessionRef = doc(db, 'sessions', oldAppt.sessionId);
      const oldSessionSnap = await tx.get(oldSessionRef);
      const newSessionSnap =
        params.newSessionId === oldAppt.sessionId ? oldSessionSnap : await tx.get(newSessionRef);

      if (!newSessionSnap.exists()) throw new Error('Target session not found.');
      const targetSession = { id: newSessionSnap.id, ...newSessionSnap.data() } as Session;
      if (targetSession.status !== 'open') {
        throw new Error('Target session is not open for bookings.');
      }

      const isSameSession = params.newSessionId === oldAppt.sessionId;
      const effectiveBookedCount = isSameSession
        ? Math.max(0, targetSession.bookedCount - 1)
        : targetSession.bookedCount;
      const maxAllowed = getOnlineCapacityLimit(targetSession);
      if (effectiveBookedCount >= maxAllowed) {
        throw new Error('Target session has reached online booking capacity.');
      }

      let updatedOldTakenSlots = oldSessionSnap.exists()
        ? [...((oldSessionSnap.data() as Session).takenSlots || [])]
        : [];
      if (oldAppt.mode === 'slot' && oldAppt.slotTime) {
        updatedOldTakenSlots = updatedOldTakenSlots.filter((s) => s !== oldAppt.slotTime);
      }

      let chosenSlot = params.newSlotTime || '';
      const updatedTargetTakenSlots = isSameSession
        ? [...updatedOldTakenSlots]
        : [...(targetSession.takenSlots || [])];

      if (targetSession.mode === 'slot') {
        const allSlots = computeSlotsForSession(targetSession);
        if (!chosenSlot) {
          const freeSlot = allSlots.find((s) => !updatedTargetTakenSlots.includes(s));
          if (!freeSlot) throw new Error('No free slots left in target session.');
          chosenSlot = freeSlot;
        }
        if (updatedTargetTakenSlots.includes(chosenSlot)) {
          throw new Error(`Slot ${format12h(chosenSlot)} was just taken. Please pick another slot.`);
        }
        updatedTargetTakenSlots.push(chosenSlot);
      }

      const assignedTokenNo = targetSession.nextTokenNo;

      tx.update(oldApptRef, {
        status: 'cancelled',
        cancelReason: 'Rescheduled to another session',
        updatedAt: serverTimestamp(),
      });

      if (!isSameSession && oldSessionSnap.exists()) {
        const oldSess = oldSessionSnap.data() as Session;
        if (oldSess.status === 'open') {
          tx.update(oldSessionRef, {
            bookedCount: Math.max(0, oldSess.bookedCount - 1),
            takenSlots: updatedOldTakenSlots,
            updatedAt: serverTimestamp(),
          });
        }
      }

      tx.update(newSessionRef, {
        nextTokenNo: assignedTokenNo + 1,
        bookedCount: effectiveBookedCount + 1,
        takenSlots: updatedTargetTakenSlots,
        updatedAt: serverTimestamp(),
      });

      tx.set(
        newApptRef,
        cleanOptional({
          orgId: targetSession.orgId,
          clinicId: targetSession.clinicId,
          clinicName: targetSession.clinicName || oldAppt.clinicName || '',
          sessionId: targetSession.id,
          doctorClinicId: targetSession.doctorClinicId,
          doctorName: targetSession.doctorName || oldAppt.doctorName || '',
          patientUserId: oldAppt.patientUserId || '',
          patientProfileId: oldAppt.patientProfileId || '',
          patientName: oldAppt.patientName,
          patientPhone: oldAppt.patientPhone || '',
          patientRelation: oldAppt.patientRelation || 'self',
          channel: oldAppt.channel,
          date: targetSession.date,
          startTime: targetSession.startTime,
          mode: targetSession.mode,
          slotTime: chosenSlot,
          tokenNo: assignedTokenNo,
          status: 'booked',
          reason: oldAppt.reason || '',
          cancelReason: '',
          doctorNotes: '',
          prescriptionText: '',
          sharedWithPatient: false,
          invoiceId: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );

      return { appointmentId: newApptId, tokenNo: assignedTokenNo, slotTime: chosenSlot || undefined };
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.WRITE, `appointments/${newApptId}`);
    }
    throw error;
  }
}

export async function callNextTokenTransactional(params: {
  sessionId: string;
  activeAppointmentId?: string;
  nextAppointmentId: string;
  nextTokenNo: number;
}): Promise<void> {
  const sessionRef = doc(db, 'sessions', params.sessionId);
  const nextRef = doc(db, 'appointments', params.nextAppointmentId);
  const activeRef = params.activeAppointmentId
    ? doc(db, 'appointments', params.activeAppointmentId)
    : null;

  try {
    await runTransaction(db, async (tx) => {
      if (activeRef) {
        tx.update(activeRef, {
          status: 'completed',
          updatedAt: serverTimestamp(),
        });
      }
      tx.update(nextRef, {
        status: 'in_consultation',
        updatedAt: serverTimestamp(),
      });
      tx.update(sessionRef, {
        currentTokenNo: params.nextTokenNo,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.UPDATE, `sessions/${params.sessionId}`);
    }
    throw error;
  }
}

export async function skipAppointmentTokenTransactional(params: {
  sessionId: string;
  appointmentId: string;
}): Promise<number> {
  const sessionRef = doc(db, 'sessions', params.sessionId);
  const apptRef = doc(db, 'appointments', params.appointmentId);

  try {
    return await runTransaction(db, async (tx) => {
      const sessSnap = await tx.get(sessionRef);
      if (!sessSnap.exists()) throw new Error('Session not found.');
      const sess = sessSnap.data() as Session;
      const newToken = sess.nextTokenNo;

      tx.update(sessionRef, {
        nextTokenNo: newToken + 1,
        updatedAt: serverTimestamp(),
      });
      tx.update(apptRef, {
        tokenNo: newToken,
        status: 'checked_in',
        updatedAt: serverTimestamp(),
      });
      return newToken;
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.UPDATE, `appointments/${params.appointmentId}`);
    }
    throw error;
  }
}

export async function generateSessionsForDoctorClinic(
  doctorClinic: DoctorClinic,
  exceptions: ScheduleException[],
  daysAhead = 14
): Promise<number> {
  const startDate = todayISTDate();
  const existingQ = query(
    collection(db, 'sessions'),
    where('orgId', '==', doctorClinic.orgId),
    where('doctorClinicId', '==', doctorClinic.id),
    limit(60)
  );
  const existingSnap = await getDocs(existingQ);
  const existingIds = new Set(existingSnap.docs.map((d) => d.id));

  const batch = writeBatch(db);
  let createdCount = 0;

  for (let offset = 0; offset < daysAhead; offset++) {
    const dateStr = addDays(startDate, offset);
    const [y, m, d] = dateStr.split('-').map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();

    const dayExceptions = exceptions.filter((e) => e.date === dateStr);
    const hasLeave = dayExceptions.some((e) => e.type === 'leave');
    if (hasLeave) continue;

    const customHours = dayExceptions.filter((e) => e.type === 'custom_hours' || e.type === 'extra');
    const windows =
      customHours.length > 0
        ? customHours.map((e) => ({
            startTime: e.startTime || '10:00',
            endTime: e.endTime || '13:00',
          }))
        : (doctorClinic.weeklySchedules || []).filter((w) => w.weekday === weekday);

    for (const win of windows) {
      const compactStart = win.startTime.replace(':', '');
      const sessionId = `${doctorClinic.id}_${dateStr}_${compactStart}`;
      if (existingIds.has(sessionId)) continue;

      const slotCap =
        doctorClinic.bookingMode === 'slot'
          ? Math.max(
              1,
              Math.floor(
                (parseTimeToMinutes(win.endTime) - parseTimeToMinutes(win.startTime)) /
                  Math.max(5, doctorClinic.slotMinutes || 15)
              )
            )
          : doctorClinic.maxTokens;

      batch.set(doc(db, 'sessions', sessionId), {
        orgId: doctorClinic.orgId,
        clinicId: doctorClinic.clinicId,
        clinicName: doctorClinic.clinicName || '',
        doctorClinicId: doctorClinic.id,
        doctorName: doctorClinic.doctorName,
        date: dateStr,
        startTime: win.startTime,
        endTime: win.endTime,
        mode: doctorClinic.bookingMode,
        capacity: Math.min(200, Math.max(1, slotCap)),
        walkinReservePct: doctorClinic.walkinReservePct,
        avgConsultMinutes: doctorClinic.avgConsultMinutes,
        slotMinutes: doctorClinic.slotMinutes,
        nextTokenNo: 1,
        currentTokenNo: 0,
        bookedCount: 0,
        takenSlots: [],
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      createdCount++;
    }
  }

  if (createdCount > 0) {
    await batch.commit();
  }
  return createdCount;
}

/**
 * Refreshes future open sessions with zero bookings after a doctor's weekly hours
 * or booking rules are updated, preserving any session that already has appointments.
 */
export async function syncFutureSessionsForDoctorClinic(
  doctorClinic: DoctorClinic,
  exceptions: ScheduleException[],
  daysAhead = 14
): Promise<{ created: number; replaced: number }> {
  const today = todayISTDate();
  const existingQ = query(
    collection(db, 'sessions'),
    where('orgId', '==', doctorClinic.orgId),
    where('doctorClinicId', '==', doctorClinic.id),
    limit(80)
  );
  const existingSnap = await getDocs(existingQ);

  const deleteBatch = writeBatch(db);
  let replaced = 0;

  for (const d of existingSnap.docs) {
    const sess = d.data() as Session;
    if (sess.date >= today && sess.status === 'open' && sess.bookedCount === 0) {
      deleteBatch.delete(d.ref);
      replaced++;
    }
  }

  if (replaced > 0) {
    await deleteBatch.commit();
  }

  const created = await generateSessionsForDoctorClinic(doctorClinic, exceptions, daysAhead);
  return { created, replaced };
}

export async function cancelSessionAndNotifyAppointments(
  sessionId: string,
  orgId: string,
  reason: string
): Promise<number> {
  try {
    await updateDoc(doc(db, 'sessions', sessionId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
    const apptsSnap = await getDocs(
      query(
        collection(db, 'appointments'),
        where('orgId', '==', orgId),
        where('sessionId', '==', sessionId),
        limit(150)
      )
    );
    const batch = writeBatch(db);
    let affected = 0;
    for (const d of apptsSnap.docs) {
      const data = d.data() as Appointment;
      if (['booked', 'checked_in'].includes(data.status)) {
        batch.update(d.ref, {
          status: 'cancelled',
          cancelReason: reason || 'Clinic cancelled this session',
          updatedAt: serverTimestamp(),
        });
        affected++;
      }
    }
    if (affected > 0) {
      await batch.commit();
    }
    return affected;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sessions/${sessionId}`);
  }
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
  const invoiceId = makeId('inv');
  const orgRef = doc(db, 'organizations', params.orgId);
  const invRef = doc(db, 'invoices', invoiceId);
  const apptRef = doc(db, 'appointments', params.appointment.id);

  try {
    const res = await runTransaction(db, async (tx) => {
      const orgSnap = await tx.get(orgRef);
      if (!orgSnap.exists()) throw new Error('Organization not found.');
      const orgData = orgSnap.data();

      const currentYear = currentISTYear();
      const lastNo =
        orgData.invoiceCounterYear === currentYear ? Number(orgData.invoiceCounterLastNo || 0) : 0;
      const nextNo = lastNo + 1;
      const invoiceNo = `CLQ-${currentYear}-${String(nextNo).padStart(6, '0')}`;

      const subtotal = params.items.reduce((acc, item) => acc + item.amount, 0);
      const taxable = Math.max(0, subtotal - params.discount);
      const taxAmount = Math.round((taxable * params.taxRate) / 100);
      const total = taxable + taxAmount;
      const paid = Math.max(0, Math.min(total, params.paidAmount || 0));
      const status = paid >= total ? 'paid' : paid > 0 ? 'partial' : 'unpaid';

      const payments =
        paid > 0 && params.paymentMethod
          ? [
              {
                amount: paid,
                method: params.paymentMethod,
                reference: params.paymentRef || '',
                paidAt: new Date().toISOString(),
              },
            ]
          : [];

      tx.update(orgRef, {
        invoiceCounterYear: currentYear,
        invoiceCounterLastNo: nextNo,
        updatedAt: serverTimestamp(),
      });

      tx.set(invRef, {
        orgId: params.orgId,
        clinicId: params.clinicId,
        clinicName: params.clinicName,
        clinicAddress: params.clinicAddress,
        clinicGstin: params.clinicGstin || '',
        appointmentId: params.appointment.id,
        patientUserId: params.appointment.patientUserId || '',
        patientName: params.appointment.patientName,
        patientPhone: params.appointment.patientPhone || '',
        invoiceNo,
        items: params.items,
        subtotal,
        discount: params.discount,
        taxRate: params.taxRate,
        taxAmount,
        total,
        paidAmount: paid,
        status,
        payments,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(apptRef, {
        invoiceId,
        updatedAt: serverTimestamp(),
      });

      return { invoiceId, invoiceNo };
    });
    return res;
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.WRITE, `invoices/${invoiceId}`);
    }
    throw error;
  }
}
