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
import { ClipboardList, FileText, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import {
  computeEstimatedTime,
  computeSlotsForSession,
  format12h,
  formatDateLabel,
  rescheduleAppointmentTransactional,
  cancelAppointmentTransactional,
  todayISTDate,
} from '../lib/bookingEngine';
import { InvoiceModal } from '../components/InvoiceModal';
import { VisitSummaryModal } from '../components/VisitSummaryModal';
import { PatientWorkspaceLayout } from '../components/PatientWorkspaceLayout';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs';
import type { Appointment, Invoice, Session } from '../types/clinicq';

function statusMeta(status: Appointment['status']) {
  switch (status) {
    case 'completed':
      return { label: 'Completed', color: 'text-success' };
    case 'in_consultation':
      return { label: 'In Consultation', color: 'text-primary' };
    case 'checked_in':
      return { label: 'Checked In', color: 'text-warning' };
    case 'cancelled':
      return { label: 'Cancelled', color: 'text-destructive' };
    case 'no_show':
      return { label: 'No Show', color: 'text-destructive' };
    default:
      return { label: 'Booked', color: 'text-warning' };
  }
}

export function PatientVisitsPage() {
  const { user, authReady } = useAuth();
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
  const [activeSummary, setActiveSummary] = useState<Appointment | null>(null);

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
      const msg = 'Unable to load your visits right now.';
      setErrorMsg(msg);
      toast.error(msg);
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
      toast.success('Appointment cancelled.');
      if (user) await loadVisits(user.uid);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cancellation failed.';
      setErrorMsg(msg);
      toast.error(msg);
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
      toast.success('Appointment rescheduled.');
      if (user) await loadVisits(user.uid);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Reschedule failed.';
      setErrorMsg(msg);
      toast.error(msg);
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

  const upcomingList = appointments.filter((a) =>
    ['booked', 'checked_in', 'in_consultation'].includes(a.status)
  );
  const pastList = appointments.filter((a) =>
    ['completed', 'no_show', 'cancelled'].includes(a.status)
  );
  const selectedRescheduleSess = altSessions.find((s) => s.id === newSessionId) || null;

  return (
    <PatientWorkspaceLayout
      title="My Visits"
      subtitle="Track live queue status, prescriptions, past appointments, and clinic receipts."
      headerActions={
        <Button asChild size="sm">
          <Link to="/clinics">Book Visit</Link>
        </Button>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Tabs value={tab} onValueChange={(v) => setTab(v as 'upcoming' | 'past')}>
            <TabsList>
              <TabsTrigger value="upcoming">Upcoming ({upcomingList.length})</TabsTrigger>
              <TabsTrigger value="past">Past &amp; Cancelled ({pastList.length})</TabsTrigger>
            </TabsList>
          </Tabs>

          {user && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => loadVisits(user.uid)}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh Queue
            </Button>
          )}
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
        ) : tab === 'upcoming' ? (
          upcomingList.length === 0 ? (
            <Card className="p-10 text-center space-y-2">
              <p className="font-display text-base font-semibold text-foreground">
                No upcoming appointments
              </p>
              <p className="text-xs text-muted-foreground pb-2">
                Find a verified outpatient clinic and reserve a token or fixed slot.
              </p>
              <div>
                <Button asChild size="sm">
                  <Link to="/clinics">Browse Clinics</Link>
                </Button>
              </div>
            </Card>
          ) : (
            <div className="space-y-4">
              {upcomingList.map((appt) => {
                const sess = sessionsMap[appt.sessionId];
                const ahead = sess ? Math.max(0, appt.tokenNo - (sess.currentTokenNo || 0) - 1) : 0;
                const liveEta = sess
                  ? appt.slotTime
                    ? format12h(appt.slotTime)
                    : computeEstimatedTime(sess, appt.tokenNo - 1)
                  : appt.startTime
                    ? format12h(appt.startTime)
                    : '';
                const st = statusMeta(appt.status);

                return (
                  <Card
                    key={appt.id}
                    className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
                  >
                    <div className="space-y-2 flex-1">
                      <p className="text-xs text-muted-foreground font-mono tabular-nums">
                        {formatDateLabel(appt.date)} · {appt.clinicName || 'Clinic'} ·{' '}
                        <span className={`${st.color} font-semibold uppercase`}>{st.label}</span>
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

                    <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
                      <div className="bg-ink text-ink-foreground rounded-2xl px-4 py-3 flex items-center gap-4">
                        {sess && (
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
                          {liveEta && (
                            <p>{appt.slotTime ? `${liveEta} IST` : `est. ${liveEta} IST`}</p>
                          )}
                          {sess && <p className="text-ink-foreground/65">{ahead} ahead</p>}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 justify-end">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={actionBusy === appt.id}
                          onClick={() => openReschedule(appt)}
                        >
                          Reschedule
                        </Button>
                        <Button
                          type="button"
                          variant="outline-destructive"
                          size="sm"
                          disabled={actionBusy === appt.id}
                          onClick={() => handleCancel(appt.id)}
                        >
                          Cancel
                        </Button>
                        {appt.invoiceId && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => openInvoice(appt.invoiceId!)}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            View Invoice
                          </Button>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )
        ) : pastList.length === 0 ? (
          <Card className="p-10 text-center space-y-2">
            <p className="font-display text-base font-semibold text-foreground">
              No past or cancelled visits yet
            </p>
            <p className="text-xs text-muted-foreground">
              Completed and cancelled appointments will appear here in a summary table.
            </p>
          </Card>
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <Table className="min-w-[680px]">
                <TableHeader className="bg-muted/80">
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Date &amp; Time (IST)</TableHead>
                    <TableHead>Doctor &amp; Clinic</TableHead>
                    <TableHead>Patient</TableHead>
                    <TableHead className="text-right">Token</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Records</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pastList.map((appt) => {
                    const sess = sessionsMap[appt.sessionId];
                    const visitTime = appt.slotTime
                      ? `${format12h(appt.slotTime)} IST`
                      : sess
                        ? `${computeEstimatedTime(sess, appt.tokenNo - 1)} IST`
                        : appt.startTime
                          ? `${format12h(appt.startTime)} IST`
                          : '—';
                    const st = statusMeta(appt.status);

                    return (
                      <TableRow key={appt.id}>
                        <TableCell className="whitespace-nowrap">
                          <p className="font-semibold text-foreground">
                            {formatDateLabel(appt.date)}
                          </p>
                          <p className="text-[11px] font-mono text-muted-foreground tabular-nums mt-0.5">
                            {visitTime}
                          </p>
                        </TableCell>
                        <TableCell>
                          <p className="font-semibold text-foreground">
                            {appt.doctorName || 'Doctor'}
                          </p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            {appt.clinicName || 'Clinic'}
                          </p>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <p className="font-medium text-foreground">{appt.patientName}</p>
                          <p className="text-[11px] text-muted-foreground capitalize mt-0.5">
                            {appt.patientRelation || 'self'}
                          </p>
                        </TableCell>
                        <TableCell className="text-right font-mono font-semibold tabular-nums text-foreground">
                          #{appt.tokenNo}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <span className={`font-semibold ${st.color}`}>{st.label}</span>
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setActiveSummary(appt)}
                              className="h-7 px-2.5 text-[11px]"
                            >
                              <ClipboardList className="w-3 h-3" />
                              Summary
                            </Button>
                            {appt.invoiceId && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => openInvoice(appt.invoiceId!)}
                                className="h-7 px-2.5 text-[11px]"
                              >
                                <FileText className="w-3 h-3" />
                                Invoice
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </Card>
        )}

        {/* Reschedule Modal */}
        {rescheduleTarget && (
          <div className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-xs flex items-center justify-center p-4">
            <Card className="max-w-md w-full p-6 space-y-4 shadow-lift">
              <div>
                <h3 className="font-display text-lg font-bold text-foreground">Reschedule Visit</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Choose a new open session with {rescheduleTarget.doctorName} (all times in IST).
                </p>
              </div>
              {altSessions.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No alternative open sessions available.
                </p>
              ) : (
                <>
                  <Select
                    value={newSessionId}
                    onValueChange={(v) => {
                      setNewSessionId(v);
                      setNewSlot('');
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Choose session" />
                    </SelectTrigger>
                    <SelectContent>
                      {altSessions.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {formatDateLabel(s.date)} · {format12h(s.startTime)}–
                          {format12h(s.endTime)} IST
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {selectedRescheduleSess?.mode === 'slot' && (
                    <div className="grid grid-cols-3 gap-2 max-h-40 overflow-y-auto">
                      {computeSlotsForSession(selectedRescheduleSess).map((slot) => {
                        const taken = (selectedRescheduleSess.takenSlots || []).includes(slot);
                        return (
                          <Button
                            key={slot}
                            type="button"
                            size="sm"
                            variant={newSlot === slot ? 'default' : 'outline'}
                            disabled={taken}
                            onClick={() => setNewSlot(slot)}
                            className="font-mono text-xs h-8"
                          >
                            {format12h(slot)}
                          </Button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRescheduleTarget(null)}
                >
                  Close
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!newSessionId || actionBusy === rescheduleTarget.id}
                  onClick={handleConfirmReschedule}
                >
                  Confirm Reschedule
                </Button>
              </div>
            </Card>
          </div>
        )}

        {activeSummary && (
          <VisitSummaryModal
            appointment={activeSummary}
            session={sessionsMap[activeSummary.sessionId]}
            onClose={() => setActiveSummary(null)}
            onOpenInvoice={(invoiceId) => openInvoice(invoiceId)}
          />
        )}

        {activeInvoice && (
          <InvoiceModal invoice={activeInvoice} onClose={() => setActiveInvoice(null)} />
        )}
      </div>
    </PatientWorkspaceLayout>
  );
}
