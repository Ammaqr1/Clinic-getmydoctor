import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, FileText, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { APPOINTMENT_SELECT, camelize, mapAppointment, mapInvoice } from '../lib/mappers';
import { useAuth } from '../context/AuthContext';
import {
  computeEstimatedTime,
  computeSlotsForSession,
  format12h,
  formatDateLabel,
  rescheduleAppointmentTransactional,
  cancelAppointmentTransactional,
  nowISTMinutes,
  parseTimeToMinutes,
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

function statusMeta(status: Appointment['status'] | 'missed') {
  switch (status) {
    case 'missed':
      return { label: 'Missed', color: 'text-muted-foreground' };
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

  // Re-evaluate every minute so a visit moves to "Past" as soon as its time is over.
  const [nowMin, setNowMin] = useState(nowISTMinutes());
  useEffect(() => {
    const t = window.setInterval(() => setNowMin(nowISTMinutes()), 60000);
    return () => window.clearInterval(t);
  }, []);

  const loadVisits = async (uid: string) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const { data, error } = await supabase
        .from('appointments')
        .select(APPOINTMENT_SELECT)
        .eq('patient_user_id', uid)
        .order('date', { ascending: false })
        .order('start_time', { ascending: false })
        .limit(60);
      if (error) throw error;
      const list = (data ?? []).map((r) => mapAppointment(r as never));
      setAppointments(list);

      const sessionIds = Array.from(new Set(list.map((a) => a.sessionId))).slice(0, 60);
      const map: Record<string, Session> = {};
      if (sessionIds.length > 0) {
        const { data: sessRows, error: sessErr } = await supabase
          .from('sessions')
          .select('*')
          .in('id', sessionIds);
        if (sessErr) throw sessErr;
        camelize<Session[]>(sessRows ?? []).forEach((s) => {
          map[s.id] = s;
        });
      }
      setSessionsMap(map);
    } catch (error) {
      console.error('Failed to load visits:', error);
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
      const { data, error } = await supabase
        .from('sessions')
        .select('*')
        .eq('doctor_clinic_id', appt.doctorClinicId)
        .eq('status', 'open')
        .gte('date', todayISTDate())
        .order('date', { ascending: true })
        .order('start_time', { ascending: true })
        .limit(60);
      if (error) throw error;
      const list = camelize<Session[]>(data ?? []).filter((s) => s.bookedCount < s.capacity);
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
      const { data, error } = await supabase
        .from('invoices')
        .select('*')
        .eq('id', invoiceId)
        .maybeSingle();
      if (error) throw error;
      if (data) setActiveInvoice(mapInvoice(data));
    } catch (error) {
      console.error('Failed to open invoice:', error);
      toast.error('Unable to open this invoice.');
    }
  };

  // A booked / checked-in visit whose day, or whose session, is over was never attended.
  const isExpired = (a: Appointment) => {
    if (!['booked', 'checked_in'].includes(a.status)) return false;
    const today = todayISTDate();
    if (a.date < today) return true;
    if (a.date > today) return false;
    const sess = sessionsMap[a.sessionId];
    const endTime = sess?.endTime || a.slotTime;
    return endTime ? parseTimeToMinutes(endTime) <= nowMin : false;
  };
  const displayStatus = (a: Appointment) => (isExpired(a) ? 'missed' : a.status);

  const upcomingList = appointments.filter(
    (a) => ['booked', 'checked_in', 'in_consultation'].includes(a.status) && !isExpired(a)
  );
  const pastList = appointments.filter(
    (a) => ['completed', 'no_show', 'cancelled'].includes(a.status) || isExpired(a)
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
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <Table className="min-w-[900px]">
                  <TableHeader className="bg-muted/80">
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Date</TableHead>
                      <TableHead>Doctor &amp; Clinic</TableHead>
                      <TableHead>Patient</TableHead>
                      <TableHead className="text-right">Serving</TableHead>
                      <TableHead className="text-right">Your Token</TableHead>
                      <TableHead>Est. Time (IST)</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {upcomingList.map((appt) => {
                      const sess = sessionsMap[appt.sessionId];
                      const ahead = sess
                        ? Math.max(0, appt.tokenNo - (sess.currentTokenNo || 0) - 1)
                        : 0;
                      const liveEta = sess
                        ? appt.slotTime
                          ? format12h(appt.slotTime)
                          : computeEstimatedTime(sess, appt.tokenNo - 1)
                        : appt.startTime
                          ? format12h(appt.startTime)
                          : '';
                      const st = statusMeta(appt.status);

                      return (
                        <TableRow key={appt.id}>
                          <TableCell className="whitespace-nowrap font-semibold text-foreground">
                            {formatDateLabel(appt.date)}
                          </TableCell>
                          <TableCell>
                            <p className="font-semibold text-foreground">
                              {appt.doctorName || 'Doctor'}
                            </p>
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              {appt.clinicName || 'Clinic'}
                            </p>
                          </TableCell>
                          <TableCell className="max-w-[260px]">
                            <p className="font-medium text-foreground">{appt.patientName}</p>
                            <p className="text-[11px] text-muted-foreground capitalize mt-0.5">
                              {appt.patientRelation || 'self'}
                              {appt.reason ? ` · ${appt.reason}` : ''}
                            </p>
                            {appt.sharedWithPatient &&
                              (appt.doctorNotes || appt.prescriptionText) && (
                                <div className="mt-2 pt-2 border-t border-border text-[11px] space-y-1 whitespace-normal">
                                  {appt.doctorNotes && (
                                    <p>
                                      <span className="font-semibold">Visit Notes: </span>
                                      <span className="text-muted-foreground">
                                        {appt.doctorNotes}
                                      </span>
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
                          </TableCell>
                          <TableCell className="text-right font-mono font-semibold tabular-nums text-foreground">
                            {sess ? `#${sess.currentTokenNo || 0}` : '—'}
                          </TableCell>
                          <TableCell className="text-right">
                            <span className="inline-block bg-token text-token-foreground rounded-lg px-2.5 py-1 font-mono font-bold tabular-nums">
                              #{appt.tokenNo}
                            </span>
                          </TableCell>
                          <TableCell className="whitespace-nowrap font-mono tabular-nums">
                            {liveEta ? (
                              <>
                                <p className="text-foreground">
                                  {appt.slotTime ? liveEta : `est. ${liveEta}`}
                                </p>
                                {sess && (
                                  <p className="text-[11px] text-muted-foreground">
                                    {ahead} ahead
                                  </p>
                                )}
                              </>
                            ) : (
                              '—'
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <span className={`${st.color} font-semibold uppercase`}>{st.label}</span>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-2">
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
          )
        ) : pastList.length === 0 ? (
          <Card className="p-10 text-center space-y-2">
            <p className="font-display text-base font-semibold text-foreground">
              No past, missed or cancelled visits yet
            </p>
            <p className="text-xs text-muted-foreground">
              Completed, cancelled and missed appointments will appear here in a summary table.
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
                    const st = statusMeta(displayStatus(appt));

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
