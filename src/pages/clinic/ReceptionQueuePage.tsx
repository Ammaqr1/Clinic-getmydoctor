import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { ArrowRight, Plus, Receipt, RefreshCw, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  bookAppointmentTransactional,
  callNextTokenTransactional,
  cancelAppointmentTransactional,
  cancelSessionAndNotifyAppointments,
  computeSlotsForSession,
  createInvoiceTransactional,
  format12h,
  formatINR,
  getOnlineCapacityLimit,
  logAuditEvent,
  skipAppointmentTokenTransactional,
  todayISTDate,
} from '../../lib/bookingEngine';
import { ClinicWorkspaceLayout } from '../../components/ClinicWorkspaceLayout';
import type {
  Appointment,
  AppointmentStatus,
  Clinic,
  DoctorClinic,
  Organization,
  PaymentMethod,
  Session,
} from '../../types/clinicq';

function ReceptionBoard({ org, clinic }: { org: Organization; clinic: Clinic | null }) {
  const [date, setDate] = useState(todayISTDate());
  const [doctors, setDoctors] = useState<DoctorClinic[]>([]);
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>('all');
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [banner, setBanner] = useState('');

  const [walkinOpen, setWalkinOpen] = useState(false);
  const [walkinName, setWalkinName] = useState('');
  const [walkinPhone, setWalkinPhone] = useState('');
  const [walkinReason, setWalkinReason] = useState('');
  const [walkinSlot, setWalkinSlot] = useState('');

  const [invoiceTarget, setInvoiceTarget] = useState<Appointment | null>(null);
  const [extraDesc, setExtraDesc] = useState('');
  const [extraPrice, setExtraPrice] = useState<number>(0);
  const [discount, setDiscount] = useState<number>(0);
  const [taxRate, setTaxRate] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('upi');
  const [markPaidNow, setMarkPaidNow] = useState<boolean>(true);

  const loadBoard = async () => {
    if (!clinic) return;
    setLoading(true);
    setBanner('');
    try {
      const [docSnap, sessSnap, apptSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'doctor_clinics'),
            where('orgId', '==', org.id),
            where('clinicId', '==', clinic.id),
            limit(30)
          )
        ),
        getDocs(
          query(
            collection(db, 'sessions'),
            where('orgId', '==', org.id),
            where('clinicId', '==', clinic.id),
            where('date', '==', date),
            limit(50)
          )
        ),
        getDocs(
          query(
            collection(db, 'appointments'),
            where('orgId', '==', org.id),
            where('clinicId', '==', clinic.id),
            where('date', '==', date),
            limit(150)
          )
        ),
      ]);
      const docsList = docSnap.docs.map((d) => ({ id: d.id, ...d.data() } as DoctorClinic));
      const sessList = sessSnap.docs
        .map((d) => ({ id: d.id, ...d.data() } as Session))
        .sort((a, b) => a.startTime.localeCompare(b.startTime));
      const apptList = apptSnap.docs
        .map((d) => ({ id: d.id, ...d.data() } as Appointment))
        .sort((a, b) => a.tokenNo - b.tokenNo);

      setDoctors(docsList);
      setSessions(sessList);
      setAppointments(apptList);
      if (sessList.length > 0 && !sessList.some((s) => s.id === selectedSessionId)) {
        setSelectedSessionId(sessList[0].id);
      } else if (sessList.length === 0) {
        setSelectedSessionId('');
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(error, OperationType.LIST, 'appointments');
      }
      setBanner('Unable to load reception queue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBoard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinic?.id, date]);

  const filteredSessions = useMemo(
    () =>
      selectedDoctorId === 'all'
        ? sessions
        : sessions.filter((s) => s.doctorClinicId === selectedDoctorId),
    [sessions, selectedDoctorId]
  );

  const activeSession = useMemo(
    () =>
      filteredSessions.find((s) => s.id === selectedSessionId) || filteredSessions[0] || null,
    [filteredSessions, selectedSessionId]
  );

  const queueAppointments = useMemo(() => {
    if (!activeSession) return [];
    return appointments
      .filter((a) => a.sessionId === activeSession.id)
      .sort((a, b) => a.tokenNo - b.tokenNo);
  }, [appointments, activeSession]);

  const handleStatusUpdate = async (appt: Appointment, status: AppointmentStatus) => {
    setBusyId(appt.id);
    setBanner('');
    try {
      if (status === 'cancelled') {
        await cancelAppointmentTransactional(appt.id, 'Cancelled at reception');
      } else {
        await updateDoc(doc(db, 'appointments', appt.id), {
          status,
          updatedAt: serverTimestamp(),
        });
      }
      await logAuditEvent({
        orgId: org.id,
        action: `appointment_${status}`,
        entity: 'appointment',
        entityId: appt.id,
        summary: `Token #${appt.tokenNo} (${appt.patientName}) marked ${status}`,
      });
      await loadBoard();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setBusyId('');
    }
  };

  const handleCallNext = async () => {
    if (!activeSession) return;
    const inConsult = queueAppointments.find((a) => a.status === 'in_consultation');
    const nextWaiting =
      queueAppointments.find((a) => a.status === 'checked_in') ||
      queueAppointments.find((a) => a.status === 'booked');
    if (!nextWaiting) {
      setBanner('No waiting or checked-in patients left in this session.');
      return;
    }
    setBusyId('call_next');
    try {
      await callNextTokenTransactional({
        sessionId: activeSession.id,
        activeAppointmentId: inConsult?.id,
        nextAppointmentId: nextWaiting.id,
        nextTokenNo: nextWaiting.tokenNo,
      });
      setBanner(`Now serving Token #${nextWaiting.tokenNo} (${nextWaiting.patientName}).`);
      await loadBoard();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Call next failed.');
    } finally {
      setBusyId('');
    }
  };

  const handleSkip = async (appt: Appointment) => {
    if (!activeSession) return;
    setBusyId(appt.id);
    try {
      const newToken = await skipAppointmentTokenTransactional({
        sessionId: activeSession.id,
        appointmentId: appt.id,
      });
      setBanner(`Moved ${appt.patientName} to end of queue as Token #${newToken}.`);
      await loadBoard();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to skip patient.');
    } finally {
      setBusyId('');
    }
  };

  const handleAddWalkin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !walkinName.trim()) return;
    setBusyId('walkin');
    setBanner('');
    try {
      const res = await bookAppointmentTransactional({
        sessionId: activeSession.id,
        patientName: walkinName,
        patientPhone: walkinPhone,
        channel: 'walkin',
        slotTime: activeSession.mode === 'slot' ? walkinSlot || undefined : undefined,
        reason: walkinReason,
      });
      await logAuditEvent({
        orgId: org.id,
        action: 'walkin_added',
        entity: 'appointment',
        entityId: res.appointmentId,
        summary: `Walk-in ${walkinName} assigned Token #${res.tokenNo}`,
      });
      setWalkinOpen(false);
      setWalkinName('');
      setWalkinPhone('');
      setWalkinReason('');
      setWalkinSlot('');
      setBanner(`Walk-in added as Token #${res.tokenNo}.`);
      await loadBoard();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to add walk-in.');
    } finally {
      setBusyId('');
    }
  };

  const handleCancelSession = async () => {
    if (!activeSession) return;
    setBusyId('cancel_session');
    try {
      const affected = await cancelSessionAndNotifyAppointments(
        activeSession.id,
        org.id,
        'Session cancelled by clinic desk'
      );
      setBanner(`Session cancelled. ${affected} active bookings marked cancelled.`);
      await loadBoard();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to cancel session.');
    } finally {
      setBusyId('');
    }
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceTarget || !clinic) return;
    const docRecord = doctors.find((d) => d.id === invoiceTarget.doctorClinicId);
    const consultFee = docRecord?.fee ?? 600;
    const items = [
      {
        description: `Outpatient Consultation — ${invoiceTarget.doctorName || 'Doctor'}`,
        qty: 1,
        unitPrice: consultFee,
        amount: consultFee,
      },
    ];
    if (extraDesc.trim() && extraPrice > 0) {
      items.push({
        description: extraDesc.trim(),
        qty: 1,
        unitPrice: extraPrice,
        amount: extraPrice,
      });
    }
    const subtotal = items.reduce((s, i) => s + i.amount, 0);
    const taxable = Math.max(0, subtotal - discount);
    const total = taxable + Math.round((taxable * taxRate) / 100);

    setBusyId('create_invoice');
    try {
      const res = await createInvoiceTransactional({
        orgId: org.id,
        clinicId: clinic.id,
        clinicName: clinic.name,
        clinicAddress: clinic.address,
        clinicGstin: org.gstin,
        appointment: invoiceTarget,
        items,
        discount,
        taxRate,
        paymentMethod: markPaidNow ? payMethod : undefined,
        paidAmount: markPaidNow ? total : 0,
      });
      setInvoiceTarget(null);
      setExtraDesc('');
      setExtraPrice(0);
      setDiscount(0);
      setBanner(`Invoice ${res.invoiceNo} generated.`);
      await loadBoard();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to create invoice.');
    } finally {
      setBusyId('');
    }
  };

  if (!clinic) {
    return (
      <div className="bg-card border border-border rounded-2xl p-6 text-sm text-muted-foreground shadow-soft">
        No clinic location found for this organization. Add a clinic in Clinic Settings first.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-card border border-border rounded-2xl p-4 shadow-soft flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono tabular-nums"
          />
          <select
            value={selectedDoctorId}
            onChange={(e) => setSelectedDoctorId(e.target.value)}
            className="px-3 py-2 text-sm bg-background border border-input rounded-xl"
          >
            <option value="all">All Doctors</option>
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.doctorName}
              </option>
            ))}
          </select>
          {filteredSessions.length > 0 && (
            <select
              value={activeSession?.id || ''}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              className="px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono tabular-nums"
            >
              {filteredSessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.doctorName} · {format12h(s.startTime)}–{format12h(s.endTime)} ({s.status})
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadBoard}
            className="p-2.5 text-muted-foreground hover:text-foreground border border-border bg-background rounded-xl hover:bg-muted cursor-pointer"
            aria-label="Refresh queue"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          {activeSession && activeSession.status === 'open' && (
            <button
              type="button"
              onClick={() => setWalkinOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer whitespace-nowrap shadow-soft"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Walk-in
            </button>
          )}
        </div>
      </div>

      {banner && (
        <p className="text-xs font-medium text-secondary-foreground bg-secondary border border-border rounded-xl p-3">
          {banner}
        </p>
      )}

      {!activeSession ? (
        <div className="bg-card border border-border rounded-2xl p-10 text-center shadow-soft">
          <p className="font-display text-base font-semibold text-foreground mb-1">
            No sessions on {date}
          </p>
          <p className="text-xs text-muted-foreground">
            Generate sessions for your doctors under Doctors & Schedules, or pick another date.
          </p>
        </div>
      ) : (
        <>
          {/* Dark Botanical Live Queue Strip */}
          <div className="bg-ink text-ink-foreground rounded-2xl shadow-lift grid grid-cols-1 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/10">
            <div className="p-4 sm:p-5 flex items-center gap-3">
              <div className="bg-token text-token-foreground rounded-xl px-3.5 py-2">
                <p className="text-[10px] uppercase tracking-wider font-semibold opacity-80">
                  Now Serving
                </p>
                <p className="font-display font-mono tabular-nums text-2xl font-bold mt-0.5">
                  #{activeSession.currentTokenNo || 0}
                </p>
              </div>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-ink-foreground/65">Total Booked / Cap</p>
              <p className="font-mono tabular-nums text-xl font-bold mt-1">
                {activeSession.bookedCount} / {activeSession.capacity}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-ink-foreground/65">Online Cap (Walk-in Reserve)</p>
              <p className="font-mono tabular-nums text-xl font-bold mt-1">
                {getOnlineCapacityLimit(activeSession)}{' '}
                <span className="text-xs font-normal text-ink-foreground/70">
                  ({activeSession.walkinReservePct}% held)
                </span>
              </p>
            </div>
            <div className="p-4 sm:p-5 flex items-center justify-end gap-2">
              {activeSession.status === 'open' && (
                <>
                  <button
                    type="button"
                    disabled={busyId === 'call_next'}
                    onClick={handleCallNext}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-token-foreground bg-token rounded-xl hover:opacity-90 cursor-pointer whitespace-nowrap"
                  >
                    Call Next
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busyId === 'cancel_session'}
                    onClick={handleCancelSession}
                    className="px-3 py-2 text-xs font-medium text-ink-foreground/85 border border-white/20 rounded-xl hover:bg-white/10 cursor-pointer whitespace-nowrap"
                  >
                    Cancel Session
                  </button>
                </>
              )}
            </div>
          </div>

          {/* High-Density Queue Table */}
          <div className="bg-card border border-border rounded-2xl overflow-x-auto shadow-soft">
            {loading ? (
              <div className="p-8 text-center text-sm text-muted-foreground">Loading queue...</div>
            ) : queueAppointments.length === 0 ? (
              <div className="p-10 text-center text-sm text-muted-foreground">
                No patients booked in this session yet. Click &ldquo;Add Walk-in&rdquo; to register
                a front-desk patient.
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-muted border-b border-border text-xs text-muted-foreground">
                  <tr>
                    <th className="text-left font-medium py-3 px-4">Token / Slot</th>
                    <th className="text-left font-medium py-3 px-4">Patient</th>
                    <th className="text-left font-medium py-3 px-4">Channel</th>
                    <th className="text-left font-medium py-3 px-4">Status</th>
                    <th className="text-right font-medium py-3 px-4">Queue Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {queueAppointments.map((appt) => (
                    <tr key={appt.id} className="hover:bg-muted/40">
                      <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-foreground">
                        #{appt.tokenNo}
                        {appt.slotTime ? (
                          <span className="text-xs font-normal text-muted-foreground ml-2">
                            {format12h(appt.slotTime)}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-4">
                        <p className="font-semibold text-foreground">{appt.patientName}</p>
                        <p className="text-xs font-mono text-muted-foreground">
                          {appt.patientPhone || 'No phone'}
                          {appt.reason ? ` · ${appt.reason}` : ''}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-muted-foreground capitalize">
                        {appt.channel}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`text-xs font-semibold ${
                            appt.status === 'completed'
                              ? 'text-success'
                              : appt.status === 'in_consultation'
                              ? 'text-primary'
                              : appt.status === 'checked_in'
                              ? 'text-secondary-foreground'
                              : appt.status === 'cancelled' || appt.status === 'no_show'
                              ? 'text-destructive'
                              : 'text-warning'
                          }`}
                        >
                          {appt.status.replace('_', ' ').toUpperCase()}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                          {appt.status === 'booked' && (
                            <button
                              type="button"
                              disabled={busyId === appt.id}
                              onClick={() => handleStatusUpdate(appt, 'checked_in')}
                              className="px-2.5 py-1 text-xs font-semibold text-secondary-foreground bg-secondary border border-border rounded-lg hover:opacity-90 cursor-pointer"
                            >
                              Check In
                            </button>
                          )}
                          {(appt.status === 'booked' || appt.status === 'checked_in') && (
                            <>
                              <button
                                type="button"
                                disabled={busyId === appt.id}
                                onClick={() => handleSkip(appt)}
                                className="px-2.5 py-1 text-xs font-medium text-foreground border border-border rounded-lg hover:bg-muted cursor-pointer"
                              >
                                Skip
                              </button>
                              <button
                                type="button"
                                disabled={busyId === appt.id}
                                onClick={() => handleStatusUpdate(appt, 'no_show')}
                                className="px-2.5 py-1 text-xs font-medium text-warning border border-warning/30 rounded-lg hover:bg-warning/10 cursor-pointer"
                              >
                                No-show
                              </button>
                              <button
                                type="button"
                                disabled={busyId === appt.id}
                                onClick={() => handleStatusUpdate(appt, 'cancelled')}
                                className="px-2.5 py-1 text-xs font-medium text-destructive border border-destructive/25 rounded-lg hover:bg-destructive/10 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          )}
                          {appt.status === 'in_consultation' && (
                            <button
                              type="button"
                              disabled={busyId === appt.id}
                              onClick={() => handleStatusUpdate(appt, 'completed')}
                              className="px-2.5 py-1 text-xs font-semibold text-primary-foreground bg-primary rounded-lg hover:opacity-90 cursor-pointer"
                            >
                              Complete
                            </button>
                          )}
                          {!appt.invoiceId && appt.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => setInvoiceTarget(appt)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-foreground border border-border rounded-lg hover:bg-muted cursor-pointer"
                            >
                              <Receipt className="w-3 h-3" />
                              Bill
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {/* Walk-in Modal */}
      {walkinOpen && activeSession && (
        <div className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAddWalkin}
            className="bg-card border border-border rounded-2xl max-w-md w-full p-6 space-y-4 shadow-lift"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-foreground">
                Add Walk-in Patient
              </h3>
              <button
                type="button"
                onClick={() => setWalkinOpen(false)}
                className="p-1 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Uses full session capacity ({activeSession.bookedCount}/{activeSession.capacity}),
              including walk-in reserve slots.
            </p>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Patient Name *
              </label>
              <input
                type="text"
                required
                value={walkinName}
                onChange={(e) => setWalkinName(e.target.value)}
                placeholder="e.g., Rajesh Sharma"
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">Phone Number</label>
              <input
                type="tel"
                value={walkinPhone}
                onChange={(e) => setWalkinPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
            {activeSession.mode === 'slot' && (
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Slot (leave blank for next free slot)
                </label>
                <select
                  value={walkinSlot}
                  onChange={(e) => setWalkinSlot(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
                >
                  <option value="">Next available slot</option>
                  {computeSlotsForSession(activeSession)
                    .filter((s) => !(activeSession.takenSlots || []).includes(s))
                    .map((s) => (
                      <option key={s} value={s}>
                        {format12h(s)}
                      </option>
                    ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Visit Reason (optional)
              </label>
              <input
                type="text"
                value={walkinReason}
                onChange={(e) => setWalkinReason(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setWalkinOpen(false)}
                className="px-4 py-2 text-xs font-medium text-foreground border border-border rounded-xl cursor-pointer hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === 'walkin'}
                className="px-4 py-2 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer"
              >
                {busyId === 'walkin' ? 'Adding...' : 'Assign Token'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick Create Invoice Modal */}
      {invoiceTarget && (
        <div className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateInvoice}
            className="bg-card border border-border rounded-2xl max-w-md w-full p-6 space-y-4 shadow-lift"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-foreground">
                Create Visit Invoice
              </h3>
              <button
                type="button"
                onClick={() => setInvoiceTarget(null)}
                className="p-1 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Patient: <span className="font-semibold text-foreground">{invoiceTarget.patientName}</span>{' '}
              · Base consult:{' '}
              <span className="font-mono text-foreground">
                {formatINR(
                  doctors.find((d) => d.id === invoiceTarget.doctorClinicId)?.fee ?? 600
                )}
              </span>
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Extra Item (optional)
                </label>
                <input
                  type="text"
                  value={extraDesc}
                  onChange={(e) => setExtraDesc(e.target.value)}
                  placeholder="ECG / Blood Panel"
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Extra Amount (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={extraPrice}
                  onChange={(e) => setExtraPrice(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Discount (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={discount}
                  onChange={(e) => setDiscount(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">GST %</label>
                <select
                  value={taxRate}
                  onChange={(e) => setTaxRate(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
                >
                  <option value={0}>0% (Exempt healthcare)</option>
                  <option value={5}>5% GST</option>
                  <option value={18}>18% GST</option>
                </select>
              </div>
            </div>

            <div className="pt-2 border-t border-border space-y-2">
              <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={markPaidNow}
                  onChange={(e) => setMarkPaidNow(e.target.checked)}
                  className="rounded border-input accent-primary"
                />
                Record full payment now
              </label>
              {markPaidNow && (
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
                >
                  <option value="upi">UPI</option>
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                </select>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setInvoiceTarget(null)}
                className="px-4 py-2 text-xs font-medium text-foreground border border-border rounded-xl cursor-pointer hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === 'create_invoice'}
                className="px-4 py-2 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer"
              >
                {busyId === 'create_invoice' ? 'Generating...' : 'Generate Invoice'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export function ReceptionQueuePage() {
  return (
    <ClinicWorkspaceLayout
      title="Reception Queue"
      subtitle="Manage today's appointments, walk-ins, live token progression, and visit billing."
    >
      {({ org, clinic }) => <ReceptionBoard org={org} clinic={clinic} />}
    </ClinicWorkspaceLayout>
  );
}
