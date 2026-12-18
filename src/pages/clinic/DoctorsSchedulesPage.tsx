import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { CalendarPlus, Plus } from 'lucide-react';
import { db } from '../../lib/firebase';
import { getDoctorImage } from '../../lib/assets';
import {
  format12h,
  formatDateLabel,
  formatINR,
  generateSessionsForDoctorClinic,
  logAuditEvent,
  makeId,
  todayISTDate,
} from '../../lib/bookingEngine';
import { ClinicWorkspaceLayout } from '../../components/ClinicWorkspaceLayout';
import type {
  BookingMode,
  Clinic,
  DoctorClinic,
  Organization,
  ScheduleException,
  Session,
  WeeklyScheduleSlot,
} from '../../types/clinicq';

function DoctorsSchedulesContent({ org, clinic }: { org: Organization; clinic: Clinic | null }) {
  const [doctors, setDoctors] = useState<DoctorClinic[]>([]);
  const [exceptions, setExceptions] = useState<ScheduleException[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const [showAddDoc, setShowAddDoc] = useState(false);
  const [doctorName, setDoctorName] = useState('');
  const [qualifications, setQualifications] = useState('MBBS, MD');
  const [specialty, setSpecialty] = useState('General Medicine');
  const [regNo, setRegNo] = useState('');
  const [fee, setFee] = useState(600);
  const [followupFee, setFollowupFee] = useState(400);
  const [bookingMode, setBookingMode] = useState<BookingMode>('token');
  const [slotMinutes, setSlotMinutes] = useState(15);
  const [maxTokens, setMaxTokens] = useState(20);
  const [avgConsult] = useState(10);
  const [walkinPct, setWalkinPct] = useState(20);
  const [photoKey, setPhotoKey] = useState('ananya');

  const [excDoctorId, setExcDoctorId] = useState('');
  const [excDate, setExcDate] = useState(todayISTDate());
  const [excType, setExcType] = useState<'leave' | 'custom_hours' | 'extra'>('leave');
  const [excReason, setExcReason] = useState('');

  const loadAll = async () => {
    if (!clinic) return;
    try {
      const [docSnap, excSnap, sessSnap] = await Promise.all([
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
            collection(db, 'schedule_exceptions'),
            where('orgId', '==', org.id),
            where('clinicId', '==', clinic.id),
            limit(50)
          )
        ),
        getDocs(
          query(
            collection(db, 'sessions'),
            where('orgId', '==', org.id),
            where('clinicId', '==', clinic.id),
            limit(60)
          )
        ),
      ]);
      const docList = docSnap.docs.map((d) => ({ id: d.id, ...d.data() } as DoctorClinic));
      setDoctors(docList);
      if (docList.length > 0 && !excDoctorId) setExcDoctorId(docList[0].id);
      setExceptions(excSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ScheduleException)));
      setSessions(
        sessSnap.docs
          .map((d) => ({ id: d.id, ...d.data() } as Session))
          .filter((s) => s.date >= todayISTDate())
          .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))
      );
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to load doctor schedules.');
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinic?.id]);

  const handleAddDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinic || !doctorName.trim()) return;
    setBusy(true);
    setMsg('');
    try {
      const id = makeId('dc');
      const defaultWeekly: WeeklyScheduleSlot[] = [1, 2, 3, 4, 5, 6].flatMap((wd) => [
        { weekday: wd, startTime: '10:00', endTime: '13:00' },
        { weekday: wd, startTime: '17:00', endTime: '20:00' },
      ]);
      await setDoc(doc(db, 'doctor_clinics', id), {
        orgId: org.id,
        clinicId: clinic.id,
        clinicName: clinic.name,
        clinicCity: clinic.city,
        doctorName: doctorName.trim(),
        qualifications: qualifications.trim(),
        specialty: specialty.trim(),
        registrationNo: regNo.trim() || 'NMC-VERIFIED',
        experienceYears: 8,
        languages: clinic.languages,
        bio: `Consultant in ${specialty.trim()} at ${clinic.name}.`,
        photoKey,
        fee: Number(fee),
        followupFee: Number(followupFee),
        followupDays: 7,
        bookingMode,
        slotMinutes: Number(slotMinutes),
        maxTokens: Number(maxTokens),
        avgConsultMinutes: Number(avgConsult),
        walkinReservePct: Number(walkinPct),
        weeklySchedules: defaultWeekly,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAuditEvent({
        orgId: org.id,
        action: 'doctor_added',
        entity: 'doctor_clinic',
        entityId: id,
        summary: `Added ${doctorName} (${specialty}) to ${clinic.name}`,
      });
      setDoctorName('');
      setShowAddDoc(false);
      setMsg('Doctor added with Mon–Sat morning & evening schedules. Click Generate Sessions next.');
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateSessions = async (d: DoctorClinic) => {
    setBusy(true);
    setMsg('');
    try {
      const docExceptions = exceptions.filter((ex) => ex.doctorClinicId === d.id);
      const created = await generateSessionsForDoctorClinic(d, docExceptions, 14);
      setMsg(
        created > 0
          ? `Generated ${created} open sessions for ${d.doctorName} over the next 14 days.`
          : `All sessions for ${d.doctorName} are already up to date.`
      );
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleAddException = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinic || !excDoctorId) return;
    setBusy(true);
    try {
      const id = makeId('exc');
      await setDoc(doc(db, 'schedule_exceptions', id), {
        orgId: org.id,
        clinicId: clinic.id,
        doctorClinicId: excDoctorId,
        date: excDate,
        type: excType,
        startTime: excType === 'leave' ? '' : '10:00',
        endTime: excType === 'leave' ? '' : '13:00',
        reason: excReason.trim() || 'Schedule exception',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setExcReason('');
      setMsg(`Saved ${excType} exception for ${excDate}.`);
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  if (!clinic) {
    return (
      <div className="bg-card border border-border rounded-2xl p-6 text-sm text-muted-foreground shadow-soft">
        Create a clinic first in Clinic Settings.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Configure consultation fees, slot vs. token queue modes, and 14-day session generation.
        </p>
        <button
          type="button"
          onClick={() => setShowAddDoc((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer shadow-soft"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Doctor
        </button>
      </div>

      {msg && (
        <p className="text-xs font-medium text-secondary-foreground bg-secondary border border-border rounded-xl p-3">
          {msg}
        </p>
      )}

      {showAddDoc && (
        <form
          onSubmit={handleAddDoctor}
          className="bg-card border border-border rounded-2xl p-6 space-y-4 shadow-soft"
        >
          <h2 className="font-display text-base font-bold text-foreground">
            Add Consultant to {clinic.name}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Doctor Name *
              </label>
              <input
                type="text"
                required
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
                placeholder="Dr. Kavita Nair"
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Qualifications
              </label>
              <input
                type="text"
                value={qualifications}
                onChange={(e) => setQualifications(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">Specialty *</label>
              <input
                type="text"
                required
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Consult Fee (₹)
              </label>
              <input
                type="number"
                value={fee}
                onChange={(e) => setFee(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Follow-up Fee (₹)
              </label>
              <input
                type="number"
                value={followupFee}
                onChange={(e) => setFollowupFee(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">Booking Mode</label>
              <select
                value={bookingMode}
                onChange={(e) => setBookingMode(e.target.value as BookingMode)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              >
                <option value="token">Token Queue</option>
                <option value="slot">Fixed Slots</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Walk-in Reserve %
              </label>
              <input
                type="number"
                min={0}
                max={80}
                value={walkinPct}
                onChange={(e) => setWalkinPct(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Reg No (NMC/State)
              </label>
              <input
                type="text"
                value={regNo}
                onChange={(e) => setRegNo(e.target.value)}
                placeholder="KMC-90211"
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Slot Length (min)
              </label>
              <input
                type="number"
                min={5}
                max={60}
                value={slotMinutes}
                onChange={(e) => setSlotMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Max Tokens / Session
              </label>
              <input
                type="number"
                min={1}
                max={150}
                value={maxTokens}
                onChange={(e) => setMaxTokens(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Portrait Avatar
              </label>
              <select
                value={photoKey}
                onChange={(e) => setPhotoKey(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              >
                <option value="ananya">Female Physician</option>
                <option value="rohan">Male Specialist</option>
                <option value="meera">Pediatrician</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddDoc(false)}
              className="px-4 py-2 text-xs font-medium text-foreground border border-border rounded-xl cursor-pointer hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer"
            >
              Save Doctor
            </button>
          </div>
        </form>
      )}

      {/* Doctors List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {doctors.map((d) => (
          <div
            key={d.id}
            className="bg-card border border-border rounded-2xl p-5 shadow-soft flex flex-col justify-between gap-4"
          >
            <div className="flex items-start gap-4">
              <img
                src={getDoctorImage(d.photoKey)}
                alt={d.doctorName}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-xl object-cover bg-muted shrink-0"
              />
              <div>
                <h3 className="font-display text-base font-bold text-foreground">
                  {d.doctorName}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {d.specialty} · {d.qualifications}
                </p>
                <p className="text-xs text-foreground mt-1 font-mono tabular-nums">
                  {formatINR(d.fee)} · {d.bookingMode.toUpperCase()} · {d.walkinReservePct}% walk-in
                  reserve
                </p>
              </div>
            </div>
            <div className="pt-3 border-t border-border flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                {d.weeklySchedules.length} weekly slots configured
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleGenerateSessions(d)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-secondary-foreground bg-secondary border border-border rounded-xl hover:opacity-90 cursor-pointer"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                Generate 14d Sessions
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Exceptions + Upcoming Sessions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleAddException}
          className="lg:col-span-5 bg-card border border-border rounded-2xl p-5 space-y-3 shadow-soft"
        >
          <h3 className="font-display text-base font-bold text-foreground">
            Schedule Exceptions (Leave / Holidays)
          </h3>
          <select
            value={excDoctorId}
            onChange={(e) => setExcDoctorId(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
          >
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.doctorName}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="date"
              value={excDate}
              onChange={(e) => setExcDate(e.target.value)}
              className="px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
            />
            <select
              value={excType}
              onChange={(e) => setExcType(e.target.value as 'leave' | 'custom_hours' | 'extra')}
              className="px-3 py-2 text-sm bg-background border border-input rounded-xl"
            >
              <option value="leave">Leave / Holiday</option>
              <option value="custom_hours">Custom Hours</option>
              <option value="extra">Extra Session</option>
            </select>
          </div>
          <input
            type="text"
            value={excReason}
            onChange={(e) => setExcReason(e.target.value)}
            placeholder="Reason (e.g., Medical conference)"
            className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
          />
          <button
            type="submit"
            disabled={busy || !excDoctorId}
            className="px-4 py-2 text-xs font-semibold text-ink-foreground bg-ink rounded-xl hover:opacity-90 cursor-pointer"
          >
            Add Exception
          </button>
        </form>

        <div className="lg:col-span-7 bg-card border border-border rounded-2xl p-5 space-y-3 shadow-soft">
          <h3 className="font-display text-base font-bold text-foreground">
            Upcoming Generated Sessions ({sessions.length})
          </h3>
          <div className="max-h-60 overflow-y-auto divide-y divide-border">
            {sessions.slice(0, 15).map((s) => (
              <div key={s.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <span className="font-semibold text-foreground">{s.doctorName}</span>
                  <span className="text-muted-foreground ml-2">
                    {formatDateLabel(s.date)} · {format12h(s.startTime)}–{format12h(s.endTime)}
                  </span>
                </div>
                <span className="font-mono tabular-nums text-muted-foreground">
                  {s.bookedCount}/{s.capacity} · {s.status}
                </span>
              </div>
            ))}
            {sessions.length === 0 && (
              <p className="text-xs text-muted-foreground py-4">
                No upcoming sessions yet. Click &ldquo;Generate 14d Sessions&rdquo; on a doctor card.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DoctorsSchedulesPage() {
  return (
    <ClinicWorkspaceLayout
      title="Doctors & Schedules"
      subtitle="Manage consultant profiles, weekly shifts, leave exceptions, and concrete bookable sessions."
    >
      {({ org, clinic }) => <DoctorsSchedulesContent org={org} clinic={clinic} />}
    </ClinicWorkspaceLayout>
  );
}
