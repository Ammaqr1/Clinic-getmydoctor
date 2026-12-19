import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { collection, doc, getDocs, limit, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { CheckCircle2, Clock, ExternalLink, MapPin, Phone } from 'lucide-react';
import { AdvancedMarker, Map as GoogleMap, Pin } from '@vis.gl/react-google-maps';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { getClinicImage } from '../lib/assets';
import { DoctorAvatar } from '../components/DoctorAvatar';
import {
  bookAppointmentTransactional,
  computeEstimatedTime,
  computeSlotsForSession,
  format12h,
  formatDateLabel,
  formatINR,
  getOnlineCapacityLimit,
  makeId,
  todayISTDate,
} from '../lib/bookingEngine';
import {
  buildGoogleMapsDirectionsUrl,
  GMP_ATTRIBUTION_IDS,
  hasGoogleMapsKey,
} from '../lib/mapsUtils';
import type { Clinic, DoctorClinic, Session } from '../types/clinicq';

export function ClinicDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { user, profile, familyMembers, consents, isPlatformAdmin, signInWithGoogle, refreshUserData } = useAuth();

  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [doctors, setDoctors] = useState<DoctorClinic[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedDoctorId, setSelectedDoctorId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(todayISTDate());
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [selectedSlot, setSelectedSlot] = useState<string>('');
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [patientPhone, setPatientPhone] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [dpdpConsent, setDpdpConsent] = useState<boolean>(false);

  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingError, setBookingError] = useState<string>('');
  const [confirmedResult, setConfirmedResult] = useState<{
    appointmentId: string;
    tokenNo: number;
    slotTime?: string;
    doctorName: string;
    date: string;
    eta: string;
  } | null>(null);

  useEffect(() => {
    if (familyMembers.length > 0 && !selectedMemberId) {
      setSelectedMemberId(familyMembers[0].id);
    }
    if (profile?.phone && !patientPhone) {
      setPatientPhone(profile.phone);
    }
    if (consents.some((c) => c.type === 'data_processing' && c.granted)) {
      setDpdpConsent(true);
    }
  }, [familyMembers, profile, consents, selectedMemberId, patientPhone]);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!slug) return;
      setLoading(true);
      try {
        let clinicSnap = await getDocs(
          query(
            collection(db, 'clinics'),
            where('slug', '==', slug),
            where('isPublished', '==', true),
            where('verificationStatus', '==', 'verified'),
            limit(1)
          )
        );
        if (clinicSnap.empty && user) {
          clinicSnap = await getDocs(
            isPlatformAdmin
              ? query(collection(db, 'clinics'), where('slug', '==', slug), limit(1))
              : query(
                  collection(db, 'clinics'),
                  where('slug', '==', slug),
                  where('ownerId', '==', user.uid),
                  limit(1)
                )
          );
        }
        if (!active) return;
        if (clinicSnap.empty) {
          setClinic(null);
          setLoading(false);
          return;
        }
        const c = { id: clinicSnap.docs[0].id, ...clinicSnap.docs[0].data() } as Clinic;
        setClinic(c);

        const [docSnap, sessSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'doctor_clinics'),
              where('clinicId', '==', c.id),
              where('isActive', '==', true),
              limit(30)
            )
          ),
          getDocs(
            query(
              collection(db, 'sessions'),
              where('clinicId', '==', c.id),
              where('status', '==', 'open'),
              limit(100)
            )
          ),
        ]);
        if (!active) return;
        const docsList = docSnap.docs.map((d) => ({ id: d.id, ...d.data() } as DoctorClinic));
        const sessList = sessSnap.docs
          .map((d) => ({ id: d.id, ...d.data() } as Session))
          .filter((s) => s.date >= todayISTDate())
          .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));

        setDoctors(docsList);
        setSessions(sessList);
        if (docsList.length > 0) {
          setSelectedDoctorId(docsList[0].id);
        }
      } catch (err) {
        console.error('Error loading clinic details:', err);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [slug, user?.uid, isPlatformAdmin]);

  const selectedDoctor = useMemo(
    () => doctors.find((d) => d.id === selectedDoctorId) || null,
    [doctors, selectedDoctorId]
  );

  const doctorDates = useMemo(() => {
    const dates = new Set(
      sessions.filter((s) => s.doctorClinicId === selectedDoctorId).map((s) => s.date)
    );
    return Array.from(dates).sort();
  }, [sessions, selectedDoctorId]);

  useEffect(() => {
    if (doctorDates.length > 0 && !doctorDates.includes(selectedDate)) {
      setSelectedDate(doctorDates[0]);
    }
  }, [doctorDates, selectedDate]);

  const daySessions = useMemo(
    () =>
      sessions.filter(
        (s) => s.doctorClinicId === selectedDoctorId && s.date === selectedDate
      ),
    [sessions, selectedDoctorId, selectedDate]
  );

  useEffect(() => {
    if (daySessions.length > 0 && !daySessions.some((s) => s.id === selectedSessionId)) {
      setSelectedSessionId(daySessions[0].id);
      setSelectedSlot('');
    } else if (daySessions.length === 0) {
      setSelectedSessionId('');
      setSelectedSlot('');
    }
  }, [daySessions, selectedSessionId]);

  const activeSession = useMemo(
    () => daySessions.find((s) => s.id === selectedSessionId) || null,
    [daySessions, selectedSessionId]
  );

  const allSlots = useMemo(() => {
    if (!activeSession || activeSession.mode !== 'slot') return [];
    return computeSlotsForSession(activeSession);
  }, [activeSession]);

  const handleConfirmBooking = async () => {
    setBookingError('');
    if (!user) {
      await signInWithGoogle({ portalMode: 'patient' });
      return;
    }
    if (!activeSession || !selectedDoctor) {
      setBookingError('Please select a doctor and an available session.');
      return;
    }
    if (activeSession.mode === 'slot' && !selectedSlot) {
      setBookingError('Please choose a free time slot.');
      return;
    }
    if (!dpdpConsent) {
      setBookingError('Please provide DPDP Act consent before confirming your appointment.');
      return;
    }

    const member = familyMembers.find((m) => m.id === selectedMemberId) || familyMembers[0];
    const patientName = member?.name || profile?.fullName || user.displayName || 'Patient';

    setBookingBusy(true);
    try {
      if (!consents.some((c) => c.type === 'data_processing' && c.granted)) {
        const consentId = makeId('cns');
        await setDoc(doc(db, 'users', user.uid, 'consents', consentId), {
          userId: user.uid,
          type: 'data_processing',
          granted: true,
          grantedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        refreshUserData();
      }

      const res = await bookAppointmentTransactional({
        sessionId: activeSession.id,
        patientUserId: user.uid,
        patientProfileId: member?.id || '',
        patientName,
        patientPhone: patientPhone || member?.phone || profile?.phone || '',
        patientRelation: member?.relation || 'self',
        channel: 'web',
        slotTime: activeSession.mode === 'slot' ? selectedSlot : undefined,
        reason,
      });

      const eta = res.slotTime
        ? format12h(res.slotTime)
        : computeEstimatedTime(activeSession, res.tokenNo - 1);

      setConfirmedResult({
        appointmentId: res.appointmentId,
        tokenNo: res.tokenNo,
        slotTime: res.slotTime,
        doctorName: selectedDoctor.doctorName,
        date: activeSession.date,
        eta,
      });
      toast.success(`Booking confirmed! Token #${res.tokenNo} with ${selectedDoctor.doctorName}.`);

      const sessSnap = await getDocs(
        query(
          collection(db, 'sessions'),
          where('clinicId', '==', clinic!.id),
          where('status', '==', 'open'),
          limit(100)
        )
      );
      setSessions(
        sessSnap.docs
          .map((d) => ({ id: d.id, ...d.data() } as Session))
          .filter((s) => s.date >= todayISTDate())
          .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to confirm booking.';
      setBookingError(msg);
      toast.error(msg);
    } finally {
      setBookingBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
        <div className="h-64 bg-card border border-border rounded-3xl animate-pulse" />
      </div>
    );
  }

  if (!clinic) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-foreground mb-2">Clinic not found</h1>
        <p className="text-sm text-muted-foreground mb-6">
          This clinic may still be pending verification or the link is incorrect.
        </p>
        <Link
          to="/clinics"
          className="px-4 py-2.5 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90"
        >
          Back to Clinics
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-10">
      {/* Clinic Hero Card */}
      <div className="bg-card border border-border rounded-3xl overflow-hidden shadow-soft grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-5 aspect-[4/3] lg:aspect-auto bg-muted">
          <img
            src={getClinicImage(clinic.imageKey)}
            alt={clinic.name}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <p className="text-xs font-medium text-muted-foreground mb-2">
              {clinic.city}
              {clinic.area ? ` · ${clinic.area}` : ''} ·{' '}
              <span className="text-primary font-semibold">
                {clinic.verificationStatus === 'verified' ? 'Verified Clinic' : 'Pending Verification'}
              </span>
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
              {clinic.name}
            </h1>
            <p className="text-sm text-muted-foreground mt-2">{clinic.specialties.join(' · ')}</p>

            <div className="mt-5 space-y-2 text-sm text-foreground">
              <p className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <span>{clinic.address}</span>
              </p>
              <p className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-primary shrink-0" />
                <span className="font-mono tabular-nums">{clinic.phone}</span>
              </p>
              {clinic.openingHours && (
                <p className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-primary shrink-0" />
                  <span>{clinic.openingHours}</span>
                </p>
              )}
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-border flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-muted-foreground">
              Languages: {clinic.languages.join(', ')} · Booking window: {clinic.bookingWindowDays}{' '}
              days
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <a
                href={buildGoogleMapsDirectionsUrl(clinic)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline underline-offset-4"
              >
                Get Directions
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <Link
                to="/clinic/whatsapp"
                className="text-xs font-semibold text-primary hover:underline underline-offset-4"
              >
                WhatsApp booking (Phase 2)
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Clinic Google Maps Pin & Directions */}
      {typeof clinic.latitude === 'number' &&
        typeof clinic.longitude === 'number' &&
        hasGoogleMapsKey() && (
          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-soft">
            <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-bold text-foreground flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-primary" />
                  Clinic Location on Google Maps
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {clinic.address} · {clinic.city}
                </p>
              </div>
              <a
                href={buildGoogleMapsDirectionsUrl(clinic)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-secondary-foreground bg-secondary border border-border rounded-xl hover:opacity-90"
              >
                Open in Google Maps
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
            <div className="h-[240px] w-full">
              <GoogleMap
                defaultCenter={{ lat: clinic.latitude, lng: clinic.longitude }}
                defaultZoom={16}
                mapId="DEMO_MAP_ID"
                gestureHandling="cooperative"
                streetViewControl={false}
                mapTypeControl={false}
                internalUsageAttributionIds={GMP_ATTRIBUTION_IDS}
                style={{ width: '100%', height: '100%' }}
              >
                <AdvancedMarker
                  position={{ lat: clinic.latitude, lng: clinic.longitude }}
                  title={clinic.name}
                >
                  <Pin background="#0F766E" borderColor="#115E59" glyphColor="#FFFFFF" />
                </AdvancedMarker>
              </GoogleMap>
            </div>
          </div>
        )}

      {/* Doctors + Booking Engine Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Doctors List */}
        <div className="lg:col-span-7 space-y-4">
          <h2 className="font-display text-xl font-bold text-foreground">Consultants & Fees</h2>
          {doctors.length === 0 ? (
            <div className="bg-card border border-border rounded-2xl p-6 text-sm text-muted-foreground shadow-soft">
              No active doctors configured for this clinic yet.
            </div>
          ) : (
            doctors.map((docItem) => {
              const selected = docItem.id === selectedDoctorId;
              return (
                <button
                  key={docItem.id}
                  type="button"
                  onClick={() => {
                    setSelectedDoctorId(docItem.id);
                    setConfirmedResult(null);
                  }}
                  className={`w-full text-left bg-card border rounded-2xl p-5 transition-all cursor-pointer shadow-soft ${
                    selected
                      ? 'border-primary ring-2 ring-primary/15'
                      : 'border-border hover:border-primary/40'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row gap-4">
                    <DoctorAvatar
                      name={docItem.doctorName}
                      photoKey={docItem.photoKey}
                      photoUrl={docItem.photoUrl}
                      className="w-20 h-20 rounded-xl"
                      textClassName="text-xl"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="font-display text-base font-semibold text-foreground">
                            {docItem.doctorName}
                          </h3>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {docItem.specialty}
                            {docItem.qualifications ? ` · ${docItem.qualifications}` : ''}
                            {docItem.experienceYears ? ` · ${docItem.experienceYears} yrs exp` : ''}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-mono tabular-nums text-base font-bold text-foreground">
                            {formatINR(docItem.fee)}
                          </p>
                          <p className="text-xs text-primary font-medium">
                            {docItem.bookingMode === 'token'
                              ? 'Token queue'
                              : `${docItem.slotMinutes}m slots`}
                          </p>
                        </div>
                      </div>
                      {docItem.bio && (
                        <p className="text-sm text-muted-foreground mt-2.5 leading-relaxed">
                          {docItem.bio}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground mt-2.5">
                        Reg: {docItem.registrationNo || 'Verified'} · Languages:{' '}
                        {(docItem.languages || ['English']).join(', ')}
                        {docItem.followupFee !== undefined
                          ? ` · Follow-up ${formatINR(docItem.followupFee)} (${docItem.followupDays || 7}d)`
                          : ''}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right: Booking Panel */}
        <div className="lg:col-span-5 bg-card border border-border rounded-2xl p-6 space-y-5 shadow-lift sticky top-24">
          <div>
            <h2 className="font-display text-lg font-bold text-foreground">Book Appointment</h2>
            {selectedDoctor && (
              <p className="text-xs text-muted-foreground mt-0.5">
                {selectedDoctor.doctorName} · Consultation {formatINR(selectedDoctor.fee)}
              </p>
            )}
          </div>

          {confirmedResult ? (
            <div className="bg-ink text-ink-foreground rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2 text-token font-semibold text-sm">
                <CheckCircle2 className="w-5 h-5" />
                Appointment Confirmed
              </div>
              <div className="bg-token text-token-foreground rounded-xl p-4 flex items-center justify-between">
                <div>
                  <p className="text-[11px] uppercase tracking-wider font-semibold opacity-75">
                    Assigned Token
                  </p>
                  <p className="font-display font-mono tabular-nums text-3xl font-bold mt-0.5">
                    #{confirmedResult.tokenNo}
                  </p>
                </div>
                <div className="text-right text-xs font-mono tabular-nums">
                  <p>{formatDateLabel(confirmedResult.date)}</p>
                  <p className="font-semibold mt-0.5">
                    {confirmedResult.slotTime
                      ? format12h(confirmedResult.slotTime)
                      : `est. ${confirmedResult.eta}`}
                  </p>
                </div>
              </div>
              <p className="text-xs text-ink-foreground/80">
                Consultant: {confirmedResult.doctorName}
              </p>
              <div className="pt-1 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => navigate('/app/visits')}
                  className="px-4 py-2 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer"
                >
                  Track Live Queue
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmedResult(null)}
                  className="px-3 py-2 text-xs font-medium text-ink-foreground border border-white/20 rounded-xl hover:bg-white/10 cursor-pointer"
                >
                  Book Another
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Step 1: Date Selector */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-2">
                  1. Choose Date
                </label>
                {doctorDates.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-2">
                    No open sessions generated yet for this doctor.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {doctorDates.slice(0, 7).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setSelectedDate(d)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                          selectedDate === d
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background text-foreground border-border hover:bg-muted'
                        }`}
                      >
                        {formatDateLabel(d)}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Step 2: Session Selector */}
              {daySessions.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-foreground mb-2">
                    2. Choose Session
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {daySessions.map((sess) => {
                      const onlineMax = getOnlineCapacityLimit(sess);
                      const remaining = Math.max(0, onlineMax - sess.bookedCount);
                      return (
                        <button
                          key={sess.id}
                          type="button"
                          onClick={() => {
                            setSelectedSessionId(sess.id);
                            setSelectedSlot('');
                          }}
                          className={`p-3 text-left rounded-xl border transition-colors cursor-pointer ${
                            selectedSessionId === sess.id
                              ? 'border-primary bg-secondary/70'
                              : 'border-border bg-background hover:bg-muted'
                          }`}
                        >
                          <p className="text-xs font-semibold text-foreground font-mono tabular-nums">
                            {format12h(sess.startTime)} – {format12h(sess.endTime)}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5 font-mono tabular-nums">
                            {remaining > 0 ? `${remaining} online left` : 'Online quota full'}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Step 3: Slot Grid or Live Token Preview */}
              {activeSession && (
                <div>
                  {activeSession.mode === 'slot' ? (
                    <div>
                      <label className="block text-xs font-semibold text-foreground mb-2">
                        3. Select Time Slot
                      </label>
                      <div className="grid grid-cols-3 gap-2 max-h-44 overflow-y-auto pr-1">
                        {allSlots.map((slot) => {
                          const taken = (activeSession.takenSlots || []).includes(slot);
                          const onlineFull =
                            activeSession.bookedCount >= getOnlineCapacityLimit(activeSession);
                          const disabled = taken || onlineFull;
                          return (
                            <button
                              key={slot}
                              type="button"
                              disabled={disabled}
                              onClick={() => setSelectedSlot(slot)}
                              className={`py-2 px-2 text-xs font-mono tabular-nums rounded-xl border transition-colors ${
                                disabled
                                  ? 'bg-muted text-muted-foreground/50 border-border cursor-not-allowed line-through'
                                  : selectedSlot === slot
                                  ? 'bg-primary text-primary-foreground border-primary cursor-pointer'
                                  : 'bg-background text-foreground border-border hover:border-primary cursor-pointer'
                              }`}
                            >
                              {format12h(slot)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="bg-ink text-ink-foreground rounded-2xl p-4 space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="bg-white/10 rounded-xl p-3">
                          <p className="text-[10px] uppercase tracking-wider text-ink-foreground/70">
                            Now Serving
                          </p>
                          <p className="font-display font-mono tabular-nums text-2xl font-bold mt-0.5">
                            #{activeSession.currentTokenNo || 0}
                          </p>
                        </div>
                        <div className="bg-token text-token-foreground rounded-xl p-3">
                          <p className="text-[10px] uppercase tracking-wider text-token-foreground/75 font-semibold">
                            Next Token
                          </p>
                          <p className="font-display font-mono tabular-nums text-2xl font-bold mt-0.5">
                            #{activeSession.nextTokenNo}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-xs text-ink-foreground/80 font-mono tabular-nums">
                        <span>
                          Est. {computeEstimatedTime(activeSession, activeSession.nextTokenNo - 1)}
                        </span>
                        <span>
                          {Math.max(
                            0,
                            getOnlineCapacityLimit(activeSession) - activeSession.bookedCount
                          )}{' '}
                          online open
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Step 4: Patient & Consent */}
              {activeSession && (
                <div className="space-y-3 pt-3 border-t border-border">
                  {user && familyMembers.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-foreground">
                          Patient Profile
                        </label>
                        <Link
                          to="/app/family"
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          Manage family
                        </Link>
                      </div>
                      <select
                        value={selectedMemberId}
                        onChange={(e) => setSelectedMemberId(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
                      >
                        {familyMembers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.relation})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-foreground mb-1">
                      Mobile Number (for clinic confirmation)
                    </label>
                    <input
                      type="tel"
                      value={patientPhone}
                      onChange={(e) => setPatientPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-foreground mb-1">
                      Reason for Visit (optional)
                    </label>
                    <input
                      type="text"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="e.g., Fever follow-up, annual checkup"
                      className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
                    />
                  </div>

                  <label className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dpdpConsent}
                      onChange={(e) => setDpdpConsent(e.target.checked)}
                      className="mt-0.5 rounded border-input accent-primary"
                    />
                    <span>
                      I consent to GetMyDoctor and {clinic.name} processing my visit details in
                      accordance with India&apos;s DPDP Act.
                    </span>
                  </label>

                  {bookingError && (
                    <p className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-xl p-2.5">
                      {bookingError}
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={bookingBusy}
                    onClick={handleConfirmBooking}
                    className="w-full py-3 px-4 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60 shadow-soft"
                  >
                    {!user
                      ? 'Sign In with Google to Confirm'
                      : bookingBusy
                      ? 'Confirming...'
                      : 'Confirm Appointment'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
