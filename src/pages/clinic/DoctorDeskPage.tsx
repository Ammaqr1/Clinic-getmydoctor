import { useEffect, useState } from 'react';
import { toast } from 'sonner';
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
import { ArrowRight, Check } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { callNextTokenTransactional, format12h, todayISTDate } from '../../lib/bookingEngine';
import { ClinicWorkspaceLayout } from '../../components/ClinicWorkspaceLayout';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import type { Appointment, Clinic, DoctorClinic, Organization, Session } from '../../types/clinicq';

function DoctorDeskContent({ org, clinic }: { org: Organization; clinic: Clinic | null }) {
  const [doctors, setDoctors] = useState<DoctorClinic[]>([]);
  const [selectedDoctorId, setSelectedDoctorId] = useState('');
  const [sessions, setSessions] = useState<Session[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [selectedApptId, setSelectedApptId] = useState('');
  const [notes, setNotes] = useState('');
  const [prescription, setPrescription] = useState('');
  const [shareWithPatient, setShareWithPatient] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const today = todayISTDate();

  const loadData = async () => {
    if (!clinic) return;
    try {
      const [docSnap, sessSnap, apptSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'doctor_clinics'),
            where('orgId', '==', org.id),
            where('clinicId', '==', clinic.id),
            limit(20)
          )
        ),
        getDocs(
          query(
            collection(db, 'sessions'),
            where('orgId', '==', org.id),
            where('clinicId', '==', clinic.id),
            where('date', '==', today),
            limit(30)
          )
        ),
        getDocs(
          query(
            collection(db, 'appointments'),
            where('orgId', '==', org.id),
            where('clinicId', '==', clinic.id),
            where('date', '==', today),
            limit(100)
          )
        ),
      ]);
      const docsList = docSnap.docs.map((d) => ({ id: d.id, ...d.data() } as DoctorClinic));
      setDoctors(docsList);
      if (docsList.length > 0 && !selectedDoctorId) {
        setSelectedDoctorId(docsList[0].id);
      }
      setSessions(sessSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Session)));
      setAppointments(
        apptSnap.docs
          .map((d) => ({ id: d.id, ...d.data() } as Appointment))
          .sort((a, b) => a.tokenNo - b.tokenNo)
      );
    } catch (error) {
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(error, OperationType.LIST, 'appointments');
      }
      setStatusMsg('Unable to load doctor queue.');
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinic?.id]);

  const docSessions = sessions.filter((s) => s.doctorClinicId === selectedDoctorId);
  const activeSession = docSessions[0] || null;
  const docQueue = appointments.filter((a) => a.doctorClinicId === selectedDoctorId);
  const activeAppt =
    docQueue.find((a) => a.id === selectedApptId) ||
    docQueue.find((a) => a.status === 'in_consultation') ||
    docQueue[0] ||
    null;

  useEffect(() => {
    if (activeAppt) {
      setNotes(activeAppt.doctorNotes || '');
      setPrescription(activeAppt.prescriptionText || '');
      setShareWithPatient(activeAppt.sharedWithPatient ?? true);
    }
  }, [activeAppt?.id]);

  const handleCallNext = async () => {
    if (!activeSession) return;
    const inConsult = docQueue.find(
      (a) => a.sessionId === activeSession.id && a.status === 'in_consultation'
    );
    const next =
      docQueue.find((a) => a.sessionId === activeSession.id && a.status === 'checked_in') ||
      docQueue.find((a) => a.sessionId === activeSession.id && a.status === 'booked');
    if (!next) {
      setStatusMsg('No waiting patients in today’s queue.');
      toast.info('No waiting patients in today’s queue.');
      return;
    }
    setBusy(true);
    try {
      await callNextTokenTransactional({
        sessionId: activeSession.id,
        activeAppointmentId: inConsult?.id,
        nextAppointmentId: next.id,
        nextTokenNo: next.tokenNo,
      });
      setSelectedApptId(next.id);
      const okMsg = `Called Token #${next.tokenNo} (${next.patientName}).`;
      setStatusMsg(okMsg);
      toast.success(okMsg);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to call next token.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNotes = async (markComplete: boolean) => {
    if (!activeAppt) return;
    setBusy(true);
    setStatusMsg('');
    try {
      await updateDoc(doc(db, 'appointments', activeAppt.id), {
        doctorNotes: notes.trim().slice(0, 2000),
        prescriptionText: prescription.trim().slice(0, 2000),
        sharedWithPatient: shareWithPatient,
        status: markComplete ? 'completed' : activeAppt.status,
        updatedAt: serverTimestamp(),
      });
      const okMsg = markComplete
        ? `Visit completed & notes saved for ${activeAppt.patientName}.`
        : 'Consultation notes saved.';
      setStatusMsg(okMsg);
      toast.success(okMsg);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save consultation notes.');
    } finally {
      setBusy(false);
    }
  };

  if (!clinic) {
    return (
      <div className="bg-card border border-border rounded-2xl p-6 text-sm text-muted-foreground shadow-soft">
        Create or select a clinic first.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-card border border-border rounded-2xl p-4 shadow-soft flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <label className="text-xs font-semibold text-muted-foreground">Consultant:</label>
          <select
            value={selectedDoctorId}
            onChange={(e) => {
              setSelectedDoctorId(e.target.value);
              setSelectedApptId('');
            }}
            className="px-3 py-2 text-sm bg-background border border-input rounded-xl"
          >
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.doctorName} ({d.specialty})
              </option>
            ))}
          </select>
        </div>

        {activeSession && (
          <button
            type="button"
            disabled={busy}
            onClick={handleCallNext}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer shadow-soft"
          >
            Call Next Token
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {statusMsg && (
        <p className="text-xs font-medium text-secondary-foreground bg-secondary border border-border rounded-xl p-3">
          {statusMsg}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Queue List */}
        <div className="lg:col-span-5 bg-card border border-border rounded-2xl divide-y divide-border overflow-hidden shadow-soft">
          <div className="p-4 bg-muted border-b border-border flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">Today&apos;s Queue</h2>
            <span className="text-xs font-mono text-muted-foreground">
              {docQueue.length} patients
            </span>
          </div>
          {docQueue.length === 0 ? (
            <div className="p-6 text-xs text-muted-foreground">
              No appointments scheduled for this doctor today.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/80">
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Token</TableHead>
                    <TableHead>Patient</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {docQueue.map((a) => (
                    <TableRow
                      key={a.id}
                      tabIndex={0}
                      role="button"
                      aria-selected={activeAppt?.id === a.id}
                      onClick={() => setSelectedApptId(a.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedApptId(a.id);
                        }
                      }}
                      className={`cursor-pointer ${
                        activeAppt?.id === a.id ? 'bg-secondary/70 hover:bg-secondary/70' : ''
                      }`}
                    >
                      <TableCell className="font-mono tabular-nums font-semibold text-foreground whitespace-nowrap">
                        #{a.tokenNo}
                        {a.slotTime ? (
                          <span className="block text-[11px] font-normal text-muted-foreground">
                            {format12h(a.slotTime)}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <p className="font-semibold text-foreground">{a.patientName}</p>
                        {a.reason && (
                          <p className="text-[11px] text-muted-foreground mt-0.5">{a.reason}</p>
                        )}
                      </TableCell>
                      <TableCell className="text-xs font-semibold text-primary uppercase whitespace-nowrap">
                        {a.status.replace('_', ' ')}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>

        {/* Consultation Notes & Prescription */}
        <div className="lg:col-span-7 bg-card border border-border rounded-2xl p-6 space-y-4 shadow-soft">
          {!activeAppt ? (
            <p className="text-sm text-muted-foreground">Select a patient from today&apos;s queue.</p>
          ) : (
            <>
              <div className="border-b border-border pb-4">
                <p className="text-xs text-muted-foreground font-mono">
                  Token #{activeAppt.tokenNo} · {activeAppt.patientRelation || 'self'}
                </p>
                <h2 className="font-display text-lg font-bold text-foreground">
                  {activeAppt.patientName}
                </h2>
                {activeAppt.reason && (
                  <p className="text-xs text-muted-foreground mt-1">Reason: {activeAppt.reason}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Clinical Visit Notes
                </label>
                <textarea
                  rows={4}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Chief complaints, vitals, clinical observations..."
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Prescription / Advice
                </label>
                <textarea
                  rows={4}
                  value={prescription}
                  onChange={(e) => setPrescription(e.target.value)}
                  placeholder="1. Tab Paracetamol 650mg SOS&#10;2. Hydration & rest for 3 days"
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={shareWithPatient}
                  onChange={(e) => setShareWithPatient(e.target.checked)}
                  className="rounded border-input accent-primary"
                />
                Share visit notes & prescription in the Patient Portal
              </label>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSaveNotes(false)}
                  className="px-4 py-2 text-xs font-medium text-foreground border border-border rounded-xl hover:bg-muted cursor-pointer"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSaveNotes(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Save & Mark Complete
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function DoctorDeskPage() {
  return (
    <ClinicWorkspaceLayout
      title="Doctor Desk"
      subtitle="View today's consultation queue, call next token, and share visit prescriptions."
    >
      {({ org, clinic }) => <DoctorDeskContent org={org} clinic={clinic} />}
    </ClinicWorkspaceLayout>
  );
}
