import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { FileText, RefreshCw } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import {
  cancelAppointmentTransactional,
  computeEstimatedTime,
  computeSlotsForSession,
  format12h,
  formatDateLabel,
  rescheduleAppointmentTransactional,
  todayISTDate,
} from '../lib/bookingEngine';
import { InvoiceModal } from '../components/InvoiceModal';
import type { Appointment, Invoice, Session } from '../types/clinicq';

export function PatientVisitsPage() {
  const { user, authReady, signInWithGoogle } = useAuth();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [sessionsMap, setSessionsMap] = useState<Record<string, Session>>({});
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);
  const [altSessions, setAltSessions] = useState<Session[]>([]);
  const [newSessionId, setNewSessionId] = useState<string>('');
  const [newSlot, setNewSlot] = useState<string>('');

  const [activeInvoice, setActiveInvoice] = useState<Invoice | null>(null);

  const loadVisits = async (uid: string) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const snap = await getDocs(
        query(collection(db, 'appointments'), where('patientUserId', '==', uid), limit(60))
      );
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as Appointment))
        .sort((a, b) => (b.date + (b.startTime || '')).localeCompare(a.date + (a.startTime || '')));
      setAppointments(list);

      const sessionIds = Array.from(new Set(list.map((a) => a.sessionId))).slice(0, 20);
      const sessDocs = await Promise.all(sessionIds.map((sid) => getDoc(doc(db, 'sessions', sid))));
      const map: Record<string, Session> = {};
      sessDocs.forEach((sd) => {
        if (sd.exists()) {
          map[sd.id] = { id: sd.id, ...sd.data() } as Session;
        }
      });
      setSessionsMap(map);
    } catch (error) {
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(error, OperationType.LIST, 'appointments');
      }
      setErrorMsg('Unable to load your visits right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!authReady || !user) return;
    loadVisits(user.uid);
  }, [authReady, user]);

  const handleCancel = async (apptId: string) => {
    setActionBusy(apptId);
    setErrorMsg('');
    try {
      await cancelAppointmentTransactional(apptId, 'Cancelled by patient');
      if (user) await loadVisits(user.uid);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Cancellation failed.');
    } finally {
      setActionBusy('');
    }
  };

  const openReschedule = async (appt: Appointment) => {
    setRescheduleTarget(appt);
    setNewSessionId('');
    setNewSlot('');
    try {
      const snap = await getDocs(
        query(
          collection(db, 'sessions'),
          where('doctorClinicId', '==', appt.doctorClinicId),
          where('status', '==', 'open'),
          limit(30)
        )
      );
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as Session))
        .filter((s) => s.date >= todayISTDate() && s.bookedCount < s.capacity)
        .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
      setAltSessions(list);
      if (list.length > 0) setNewSessionId(list[0].id);
    } catch (err) {
      console.error('Error loading sessions for reschedule:', err);
    }
  };

  const handleConfirmReschedule = async () => {
    if (!rescheduleTarget || !newSessionId) return;
    setActionBusy(rescheduleTarget.id);
    setErrorMsg('');
    try {
      await rescheduleAppointmentTransactional({
        oldAppointmentId: rescheduleTarget.id,
        newSessionId,
        newSlotTime: newSlot || undefined,
      });
      setRescheduleTarget(null);
      if (user) await loadVisits(user.uid);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Reschedule failed.');
    } finally {
      setActionBusy('');
    }
  };

  const openInvoice = async (invoiceId: string) => {
    try {
      const snap = await getDoc(doc(db, 'invoices', invoiceId));
      if (snap.exists()) {
        setActiveInvoice({ id: snap.id, ...snap.data() } as Invoice);
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(error, OperationType.GET, `invoices/${invoiceId}`);
      }
    }
  };

  if (!authReady) return null;

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-card border border-border rounded-3xl p-8 shadow-soft">
          <h1 className="font-display text-2xl font-bold text-foreground mb-2">Patient Portal</h1>
          <p className="text-sm text-muted-foreground mb-6">
            Sign in to track live token queues, reschedule visits, manage family profiles, and view
            prescriptions and GST invoices.
          </p>
          <button
            type="button"
            onClick={() => signInWithGoogle({ portalMode: 'patient' })}
            className="px-5 py-2.5 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer"
          >
            Sign In with Google
          </button>
        </div>
      </div>
    );
  }

  const upcomingList = appointments.filter((a) =>
    ['booked', 'checked_in', 'in_consultation'].includes(a.status)
  );
  const pastList = appointments.filter((a) =>
    ['completed', 'no_show', 'cancelled'].includes(a.status)
  );
  const displayed = tab === 'upcoming' ? upcomingList : pastList;
  const selectedRescheduleSess = altSessions.find((s) => s.id === newSessionId) || null;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary mb-1">
            Patient Portal
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
            My Visits
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Track live queue status, prescriptions, and clinic receipts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/app/family"
            className="px-3.5 py-2 text-xs font-medium text-foreground bg-card border border-border rounded-xl hover:bg-muted whitespace-nowrap"
          >
            Family Profiles
          </Link>
          <Link
            to="/app/invoices"
            className="px-3.5 py-2 text-xs font-medium text-foreground bg-card border border-border rounded-xl hover:bg-muted whitespace-nowrap"
          >
            My Invoices
          </Link>
          <Link
            to="/clinics"
            className="px-4 py-2 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 whitespace-nowrap shadow-soft"
          >
            Book Visit
          </Link>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4">
        <div className="inline-flex p-1 bg-muted border border-border rounded-xl">
          <button
            type="button"
            onClick={() => setTab('upcoming')}
            className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              tab === 'upcoming'
                ? 'bg-card text-foreground shadow-soft'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Upcoming ({upcomingList.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('past')}
            className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              tab === 'past'
                ? 'bg-card text-foreground shadow-soft'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Past & Cancelled ({pastList.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => loadVisits(user.uid)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Queue
        </button>
      </div>

      {errorMsg && (
        <p className="text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-xl p-3">
          {errorMsg}
        </p>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-32 bg-card border border-border rounded-2xl animate-pulse"
            />
          ))}
        </div>
      ) : displayed.length === 0 ? (
        <div className="bg-card border border-border rounded-2xl p-10 text-center shadow-soft">
          <p className="font-display text-base font-semibold text-foreground mb-1">
            {tab === 'upcoming' ? 'No upcoming appointments' : 'No past visits yet'}
          </p>
          <p className="text-xs text-muted-foreground mb-5">
            Find a verified outpatient clinic and reserve a token or fixed slot.
          </p>
          <Link
            to="/clinics"
            className="inline-block px-4 py-2.5 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90"
          >
            Browse Clinics
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {displayed.map((appt) => {
            const sess = sessionsMap[appt.sessionId];
            const ahead = sess ? Math.max(0, appt.tokenNo - (sess.currentTokenNo || 0) - 1) : 0;
            const liveEta = sess
              ? appt.slotTime
                ? format12h(appt.slotTime)
                : computeEstimatedTime(sess, appt.tokenNo - 1)
              : appt.startTime
              ? format12h(appt.startTime)
              : '';

            return (
              <div
                key={appt.id}
                className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-soft flex flex-col lg:flex-row lg:items-center justify-between gap-6"
              >
                <div className="space-y-2 flex-1">
                  <p className="text-xs text-muted-foreground font-mono tabular-nums">
                    {formatDateLabel(appt.date)} · {appt.clinicName || 'Clinic'} ·{' '}
                    <span
                      className={
                        appt.status === 'completed'
                          ? 'text-success font-semibold'
                          : appt.status === 'in_consultation'
                          ? 'text-primary font-semibold'
                          : appt.status === 'cancelled' || appt.status === 'no_show'
                          ? 'text-destructive font-semibold'
                          : 'text-warning font-semibold'
                      }
                    >
                      {appt.status.replace('_', ' ').toUpperCase()}
                    </span>
                  </p>
                  <h2 className="font-display text-lg font-bold text-foreground">
                    {appt.doctorName || 'Doctor'} — {appt.patientName} (
                    {appt.patientRelation || 'self'})
                  </h2>
                  {appt.reason && (
                    <p className="text-xs text-muted-foreground">Visit reason: {appt.reason}</p>
                  )}

                  {appt.sharedWithPatient && (appt.doctorNotes || appt.prescriptionText) && (
                    <div className="mt-3 pt-3 border-t border-border text-xs text-foreground space-y-1">
                      {appt.doctorNotes && (
                        <p>
                          <span className="font-semibold">Visit Notes: </span>
                          <span className="text-muted-foreground">{appt.doctorNotes}</span>
                        </p>
                      )}
                      {appt.prescriptionText && (
                        <p className="whitespace-pre-line">
                          <span className="font-semibold">Prescription: </span>
                          <span className="text-muted-foreground font-mono">
                            {appt.prescriptionText}
                          </span>
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Live Queue Ticket Summary + Actions */}
                <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
                  <div className="bg-ink text-ink-foreground rounded-2xl px-4 py-3 flex items-center gap-4">
                    {sess && tab === 'upcoming' && (
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-ink-foreground/65">
                          Serving
                        </p>
                        <p className="font-display font-mono tabular-nums text-lg font-bold">
                          #{sess.currentTokenNo || 0}
                        </p>
                      </div>
                    )}
                    <div className="bg-token text-token-foreground rounded-xl px-3 py-1.5">
                      <p className="text-[10px] uppercase tracking-wider font-semibold opacity-75">
                        Token
                      </p>
                      <p className="font-display font-mono tabular-nums text-lg font-bold leading-tight">
                        #{appt.tokenNo}
                      </p>
                    </div>
                    <div className="text-xs font-mono tabular-nums text-ink-foreground/85">
                      {liveEta && <p>{appt.slotTime ? liveEta : `est. ${liveEta}`}</p>}
                      {sess && tab === 'upcoming' && (
                        <p className="text-ink-foreground/65">{ahead} ahead</p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 justify-end">
                    {tab === 'upcoming' && (
                      <>
                        <button
                          type="button"
                          disabled={actionBusy === appt.id}
                          onClick={() => openReschedule(appt)}
                          className="px-3.5 py-2 text-xs font-medium text-foreground bg-background border border-border rounded-xl hover:bg-muted cursor-pointer"
                        >
                          Reschedule
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy === appt.id}
                          onClick={() => handleCancel(appt.id)}
                          className="px-3.5 py-2 text-xs font-medium text-destructive border border-destructive/25 rounded-xl hover:bg-destructive/10 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </>
                    )}
                    {appt.invoiceId && (
                      <button
                        type="button"
                        onClick={() => openInvoice(appt.invoiceId!)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-secondary-foreground bg-secondary border border-border rounded-xl hover:opacity-90 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        View Invoice
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl max-w-md w-full p-6 space-y-4 shadow-lift">
            <h3 className="font-display text-lg font-bold text-foreground">Reschedule Visit</h3>
            <p className="text-xs text-muted-foreground">
              Choose a new open session with {rescheduleTarget.doctorName}.
            </p>
            {altSessions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No alternative open sessions available.</p>
            ) : (
              <>
                <select
                  value={newSessionId}
                  onChange={(e) => {
                    setNewSessionId(e.target.value);
                    setNewSlot('');
                  }}
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
                >
                  {altSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {formatDateLabel(s.date)} · {format12h(s.startTime)}–{format12h(s.endTime)}
                    </option>
                  ))}
                </select>
                {selectedRescheduleSess?.mode === 'slot' && (
                  <div className="grid grid-cols-3 gap-2 max-h-40 overflow-y-auto">
                    {computeSlotsForSession(selectedRescheduleSess).map((slot) => {
                      const taken = (selectedRescheduleSess.takenSlots || []).includes(slot);
                      return (
                        <button
                          key={slot}
                          type="button"
                          disabled={taken}
                          onClick={() => setNewSlot(slot)}
                          className={`py-1.5 text-xs font-mono rounded-xl border ${
                            taken
                              ? 'bg-muted text-muted-foreground/50 border-border cursor-not-allowed'
                              : newSlot === slot
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'bg-background text-foreground border-border cursor-pointer'
                          }`}
                        >
                          {format12h(slot)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="px-4 py-2 text-xs font-medium text-foreground border border-border rounded-xl cursor-pointer hover:bg-muted"
              >
                Close
              </button>
              <button
                type="button"
                disabled={!newSessionId || actionBusy === rescheduleTarget.id}
                onClick={handleConfirmReschedule}
                className="px-4 py-2 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer disabled:opacity-50"
              >
                Confirm Reschedule
              </button>
            </div>
          </div>
        </div>
      )}

      {activeInvoice && (
        <InvoiceModal invoice={activeInvoice} onClose={() => setActiveInvoice(null)} />
      )}
    </div>
  );
}
