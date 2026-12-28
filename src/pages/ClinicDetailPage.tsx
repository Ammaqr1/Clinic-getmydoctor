import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BellRing, CheckCircle2, Clock, ExternalLink, Flag, Globe, Info, MapPin, Phone, ShieldCheck, Users } from 'lucide-react';
import { AdvancedMarker, Map as GoogleMap, Pin } from '@vis.gl/react-google-maps';
import { supabase } from '../lib/supabase';
import { camelize } from '../lib/mappers';
import { useAuth } from '../context/AuthContext';
import { DoctorAvatar } from '../components/DoctorAvatar';
import { PatientPicker } from '../components/PatientPicker';
import { ClinicReviewsSection } from '../components/ClinicReviewsSection';
import { ClinicPhotoCarousel } from '../components/ClinicPhotoCarousel';
import { ClaimClinicDialog, ReportClinicDialog } from '../components/ClinicClaimReportDialogs';
import {
  hasSubmittedBookingInterest,
  isMissingInterestTableError,
  markBookingInterestSubmitted,
} from '../components/BookingInterestDialog';
import { Button } from '../components/ui/button';
import {
  GoogleRatingRevealButton,
  PlatformRatingInline,
  useGooglePlaceState,
  type GooglePlaceRatingState,
} from '../components/GoogleRatingFetcher';
import {
  bookAppointmentTransactional,
  computeEstimatedTime,
  computeSlotsForSession,
  nowISTMinutes,
  parseTimeToMinutes,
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
import type { Clinic, DoctorClinic, FamilyMember, Session } from '../types/clinicq';

async function fetchOpenSessions(clinicId: string): Promise<Session[]> {
  const { data, error } = await supabase
    .from('sessions')
    .select('*')
    .eq('clinic_id', clinicId)
    .eq('status', 'open')
    .gte('date', todayISTDate())
    .order('date', { ascending: true })
    .order('start_time', { ascending: true })
    .limit(200);
  if (error) throw error;
  return camelize<Session[]>(data ?? []);
}

interface MyBooking {
  id: string;
  sessionId: string;
  doctorClinicId: string;
  date: string;
  tokenNo: number;
  slotTime?: string;
  patientName: string;
  status: string;
}

async function fetchMyBookings(clinicId: string, uid: string): Promise<MyBooking[]> {
  const { data, error } = await supabase
    .from('appointments')
    .select('id, session_id, doctor_clinic_id, date, token_no, slot_time, patient_name, status')
    .eq('clinic_id', clinicId)
    .eq('patient_user_id', uid)
    .in('status', ['booked', 'checked_in', 'in_consultation'])
    .gte('date', todayISTDate())
    .order('date')
    .order('token_no');
  if (error) throw error;
  return (data ?? []).map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    doctorClinicId: r.doctor_clinic_id,
    date: r.date,
    tokenNo: r.token_no,
    slotTime: r.slot_time ?? undefined,
    patientName: r.patient_name,
    status: r.status,
  }));
}

export function ClinicDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    user,
    authReady,
    loadingData,
    profile,
    familyMembers,
    consents,
    memberships,
    isPlatformAdmin,
    signInWithGoogle,
    refreshUserData,
  } = useAuth();
  const [claimOpen, setClaimOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [interestBusy, setInterestBusy] = useState(false);
  const [interestCount, setInterestCount] = useState<number>(0);
  const [interestSubmitted, setInterestSubmitted] = useState(false);
  const [interestCheckDone, setInterestCheckDone] = useState(false);
  const [claimSubmitted, setClaimSubmitted] = useState(false);
  const [claimCheckDone, setClaimCheckDone] = useState(false);

  const [clinic, setClinic] = useState<Clinic | null>(null);

  useEffect(() => {
    if (!clinic) return;
    const where = [clinic.area, clinic.city].filter(Boolean).join(', ');
    document.title = `${clinic.name}, ${where} – Book Appointment | GetMyDoctor`;
  }, [clinic]);
  const [doctors, setDoctors] = useState<DoctorClinic[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [liveGoogleState, triggerGoogleLoad] = useGooglePlaceState(clinic?.placeId);
  const googleRatingState: GooglePlaceRatingState = liveGoogleState ?? {
    loading: false,
    errorMsg: '',
  };
  const handleRequestGoogleLoad = useCallback(() => {
    void triggerGoogleLoad({ includePhotos: true, force: Boolean(liveGoogleState?.errorMsg) });
  }, [triggerGoogleLoad, liveGoogleState?.errorMsg]);
  const [platformRating, setPlatformRating] = useState<{ avg: number; count: number }>({
    avg: 0,
    count: 0,
  });
  const handlePlatformStatsChange = useCallback((next: { avg: number; count: number }) => {
    setPlatformRating(next);
  }, []);

  const [selectedDoctorId, setSelectedDoctorId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(todayISTDate());
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [selectedSlot, setSelectedSlot] = useState<string>('');
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [patientPhone, setPatientPhone] = useState<string>('');
  // True only when the visitor typed the number themselves (not the pre-filled fallback).
  const [phoneTyped, setPhoneTyped] = useState(false);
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

  // Clock tick so slots that pass while the page is open disappear on their own.
  const [nowMin, setNowMin] = useState(nowISTMinutes());
  useEffect(() => {
    const t = window.setInterval(() => setNowMin(nowISTMinutes()), 30000);
    return () => window.clearInterval(t);
  }, []);

  // The signed-in user's active bookings at this clinic.
  const [myAppts, setMyAppts] = useState<MyBooking[]>([]);
  const [showForm, setShowForm] = useState(false);

  // Default to "you" (the account holder), otherwise the first saved person.
  useEffect(() => {
    if (familyMembers.length > 0 && !familyMembers.some((m) => m.id === selectedMemberId)) {
      const self = familyMembers.find((m) => m.relation === 'self') || familyMembers[0];
      setSelectedMemberId(self.id);
      setPatientPhone(self.phone || profile?.phone || '');
      setPhoneTyped(false);
    }
  }, [familyMembers, selectedMemberId, profile?.phone]);

  useEffect(() => {
    if (consents.some((c) => c.type === 'data_processing' && c.granted)) {
      setDpdpConsent(true);
    }
  }, [consents]);

  // Switching person also switches the contact number to theirs (falling back to the account's).
  const handleSelectMember = (m: FamilyMember) => {
    setSelectedMemberId(m.id);
    setPatientPhone(m.phone || profile?.phone || '');
    setPhoneTyped(false);
  };

  const PHONE_RE = /^\+?\d{10,13}$/;
  const selectedMember = familyMembers.find((m) => m.id === selectedMemberId) || null;
  const typedPhone = patientPhone.replace(/[\s-]/g, '');
  // A number typed at booking is saved to the person's profile when they have none yet.
  const willSavePhone =
    phoneTyped && PHONE_RE.test(typedPhone) && Boolean(selectedMember) && !selectedMember?.phone;

  useEffect(() => {
    let active = true;
    async function load() {
      if (!slug) return;
      setLoading(true);
      try {
        // Row Level Security decides visibility: public clinics for everyone,
        // unverified ones only for their own staff and platform admins.
        const { data: clinicRow, error: clinicErr } = await supabase
          .from('clinics')
          .select('*')
          .eq('slug', slug)
          .maybeSingle();
        if (clinicErr) throw clinicErr;
        if (!active) return;
        if (!clinicRow) {
          setClinic(null);
          setLoading(false);
          return;
        }
        const c = camelize<Clinic>(clinicRow);
        setClinic(c);

        const [docRes, sessList] = await Promise.all([
          supabase
            .from('doctor_clinics')
            .select('*')
            .eq('clinic_id', c.id)
            .eq('is_active', true)
            .limit(30),
          fetchOpenSessions(c.id),
        ]);
        if (docRes.error) throw docRes.error;
        if (!active) return;
        const docsList = camelize<DoctorClinic[]>(docRes.data ?? []);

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

  useEffect(() => {
    if (!clinic || !user) {
      setMyAppts([]);
      return;
    }
    fetchMyBookings(clinic.id, user.uid).then(setMyAppts).catch((e) => console.error(e));
  }, [clinic?.id, user?.uid]);

  // Load aggregate online-booking interest count & whether the current user already submitted.
  useEffect(() => {
    let active = true;
    if (!clinic || clinic.isClaimed !== false) {
      setInterestCount(0);
      setInterestSubmitted(false);
      setInterestCheckDone(Boolean(clinic));
      return;
    }
    setInterestSubmitted(hasSubmittedBookingInterest(clinic.id));
    setInterestCheckDone(false);

    const countPromise = supabase.rpc('get_clinic_booking_interest_counts', {
      p_clinic_ids: [clinic.id],
    });
    const minePromise = user
      ? supabase
          .from('clinic_booking_interest')
          .select('id')
          .eq('clinic_id', clinic.id)
          .eq('user_id', user.uid)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null });

    Promise.all([countPromise, minePromise]).then(([countRes, mineRes]) => {
      if (!active) return;
      if (!countRes.error && Array.isArray(countRes.data)) {
        const row = countRes.data.find(
          (r: { clinic_id: string; interest_count: number }) => r.clinic_id === clinic.id
        );
        setInterestCount(row ? Number(row.interest_count) || 0 : 0);
      }
      if (!mineRes.error && mineRes.data) {
        markBookingInterestSubmitted(clinic.id);
        setInterestSubmitted(true);
      }
      setInterestCheckDone(true);
    });
    return () => {
      active = false;
    };
  }, [clinic?.id, clinic?.isClaimed, user?.uid]);

  const recordBookingInterest = useCallback(async () => {
    if (!clinic || !user || clinic.isClaimed !== false) return;
    setInterestBusy(true);
    try {
      const { error } = await supabase.from('clinic_booking_interest').insert({
        id: makeId('int'),
        clinic_id: clinic.id,
        user_id: user.uid,
        patient_name: (profile?.fullName || user.displayName || '').trim(),
        patient_contact: (profile?.phone || user.email || '').trim(),
        preferred_note: '',
        source: 'detail_page',
      });
      if (error) {
        if (error.code === '23505') {
          markBookingInterestSubmitted(clinic.id);
          setInterestSubmitted(true);
          toast.info(`You've already recorded interest in ${clinic.name}.`);
          return;
        }
        if (isMissingInterestTableError(error)) {
          throw new Error(
            'Booking interest tracking is not enabled yet. Please run migration 0009_clinic_booking_interest.sql in Supabase.'
          );
        }
        throw new Error(error.message);
      }
      markBookingInterestSubmitted(clinic.id);
      setInterestSubmitted(true);
      setInterestCount((c) => c + 1);
      toast.success(`Thanks! Your interest in booking online at ${clinic.name} has been saved.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save your interest right now.');
    } finally {
      setInterestBusy(false);
    }
  }, [clinic, user, profile?.fullName, profile?.phone]);

  // Auto-save interest right after returning from Google sign-in (?interest=1).
  useEffect(() => {
    if (searchParams.get('interest') !== '1') return;
    if (!authReady || loadingData || !clinic || !user || !interestCheckDone) return;

    const next = new URLSearchParams(searchParams);
    next.delete('interest');
    setSearchParams(next, { replace: true });

    if (clinic.isClaimed === false && !interestSubmitted) {
      void recordBookingInterest();
    }
  }, [
    searchParams,
    setSearchParams,
    authReady,
    loadingData,
    clinic,
    user,
    interestCheckDone,
    interestSubmitted,
    recordBookingInterest,
  ]);

  const handleInterestClick = async () => {
    if (!clinic || interestSubmitted || interestBusy) return;
    if (!user) {
      setInterestBusy(true);
      try {
        await signInWithGoogle({
          portalMode: 'patient',
          redirectTo: `${window.location.pathname}?interest=1`,
        });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Unable to start Google sign-in.');
        setInterestBusy(false);
      }
      return;
    }
    await recordBookingInterest();
  };

  // Check if the signed-in user already has a pending claim for this clinic.
  useEffect(() => {
    let active = true;
    if (!clinic || clinic.isClaimed !== false || !user) {
      setClaimSubmitted(false);
      setClaimCheckDone(Boolean(clinic));
      return;
    }
    setClaimCheckDone(false);
    supabase
      .from('clinic_claims')
      .select('id')
      .eq('clinic_id', clinic.id)
      .eq('user_id', user.uid)
      .eq('status', 'pending')
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (!error && data) {
          setClaimSubmitted(true);
        }
        setClaimCheckDone(true);
      });
    return () => {
      active = false;
    };
  }, [clinic?.id, clinic?.isClaimed, user?.uid]);

  // Auto-open the claim form when returning from Google sign-in (?claim=1).
  useEffect(() => {
    if (searchParams.get('claim') !== '1') return;
    if (!authReady || loadingData || !clinic) return;
    if (user && !claimCheckDone) return;

    const isOwnerOrMember =
      Boolean(user) &&
      (clinic.ownerId === user?.uid ||
        memberships.some((m) => m.orgId === clinic.orgId && m.isActive));

    if (clinic.isClaimed === false && !isOwnerOrMember && !claimSubmitted) {
      setClaimOpen(true);
    }

    const next = new URLSearchParams(searchParams);
    next.delete('claim');
    setSearchParams(next, { replace: true });
  }, [
    searchParams,
    setSearchParams,
    authReady,
    loadingData,
    clinic,
    user,
    memberships,
    claimSubmitted,
    claimCheckDone,
  ]);

  // Sessions that already ended today are not offered any more.
  const liveSessions = useMemo(() => {
    const today = todayISTDate();
    return sessions.filter(
      (s) => s.date > today || (s.date === today && parseTimeToMinutes(s.endTime) > nowMin)
    );
  }, [sessions, nowMin]);

  const myDoctorBookings = useMemo(
    () => myAppts.filter((a) => a.doctorClinicId === selectedDoctorId),
    [myAppts, selectedDoctorId]
  );

  const selectedDoctor = useMemo(
    () => doctors.find((d) => d.id === selectedDoctorId) || null,
    [doctors, selectedDoctorId]
  );

  const doctorDates = useMemo(() => {
    const dates = new Set(
      liveSessions.filter((s) => s.doctorClinicId === selectedDoctorId).map((s) => s.date)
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
      liveSessions.filter(
        (s) => s.doctorClinicId === selectedDoctorId && s.date === selectedDate
      ),
    [liveSessions, selectedDoctorId, selectedDate]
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
    const all = computeSlotsForSession(activeSession);
    if (activeSession.date !== todayISTDate()) return all;
    // Today: hide slots that have started or fall inside the clinic's booking cut-off.
    const cutoff = clinic?.cutoffMinutes ?? 0;
    return all.filter((slot) => parseTimeToMinutes(slot) > nowMin + cutoff);
  }, [activeSession, nowMin, clinic?.cutoffMinutes]);

  // Drop a chosen slot if it expires while the page is open.
  useEffect(() => {
    if (selectedSlot && activeSession?.mode === 'slot' && !allSlots.includes(selectedSlot)) {
      setSelectedSlot('');
    }
  }, [allSlots, selectedSlot, activeSession?.mode]);

  // Go back to wherever the visitor came from (keeps the directory's filters and scroll);
  // if they landed here directly from a link, fall back to the clinics directory.
  const handleBack = () => {
    if (window.history.state && typeof window.history.state.idx === 'number' && window.history.state.idx > 0) {
      navigate(-1);
    } else {
      navigate('/clinics');
    }
  };

  const handleConfirmBooking = async () => {
    setBookingError('');
    if (clinic?.isClaimed === false) {
      setBookingError('Online booking is not active for this unclaimed clinic yet.');
      return;
    }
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

    const member =
      familyMembers.find((m) => m.id === selectedMemberId) ||
      familyMembers.find((m) => m.relation === 'self') ||
      familyMembers[0];
    const patientName = member?.name || profile?.fullName || user.displayName || 'Patient';

    setBookingBusy(true);
    try {
      if (!consents.some((c) => c.type === 'data_processing' && c.granted)) {
        const { error: consentErr } = await supabase.from('consents').upsert(
          {
            id: makeId('cns'),
            user_id: user.uid,
            type: 'data_processing',
            granted: true,
            granted_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,type' }
        );
        if (consentErr) throw consentErr;
        refreshUserData();
      }

      const res = await bookAppointmentTransactional({
        sessionId: activeSession.id,
        patientUserId: user.uid,
        patientProfileId: member?.id || '',
        patientName,
        patientPhone: patientPhone || member?.phone || profile?.phone || '',
        patientEmail:
          (member?.relation === 'self' ? profile?.email : member?.email) || undefined,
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

      // Remember the number for next time. Best-effort: the booking itself already succeeded.
      if (willSavePhone && member) {
        try {
          const { error: phoneErr } = await supabase
            .from('family_members')
            .update({ phone: typedPhone })
            .eq('id', member.id);
          if (phoneErr) throw phoneErr;
          if (member.relation === 'self' && !profile?.phone) {
            const { error: profErr } = await supabase
              .from('profiles')
              .update({ phone: typedPhone })
              .eq('id', user.uid);
            if (profErr) throw profErr;
          }
          await refreshUserData();
          setPhoneTyped(false);
          toast.success(`Saved ${typedPhone} to ${member.name}'s profile.`);
        } catch (phoneSaveErr) {
          console.error('Could not save phone to profile:', phoneSaveErr);
        }
      }

      setSessions(await fetchOpenSessions(clinic!.id));
      setMyAppts(await fetchMyBookings(clinic!.id, user.uid));
      setShowForm(false);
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
      <button
        type="button"
        onClick={handleBack}
        className="inline-flex items-center gap-1.5 -ml-2 -mb-5 px-2 py-1.5 text-sm font-medium text-muted-foreground rounded-lg hover:text-foreground hover:bg-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        Back to clinics
      </button>

      {/* Clinic Hero Card */}
      <div className="bg-card border border-border rounded-3xl overflow-hidden shadow-soft grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="relative lg:col-span-5 aspect-[4/3] lg:aspect-auto lg:min-h-[320px] bg-muted">
          <ClinicPhotoCarousel
            imageKey={clinic.imageKey}
            photoUrls={clinic.photoUrls}
            alt={clinic.name}
            googlePhotos={googleRatingState.photos}
            onLoadGooglePhotos={clinic.placeId && hasGoogleMapsKey() ? handleRequestGoogleLoad : undefined}
            loadingGooglePhotos={googleRatingState.loading}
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
            {(platformRating.count > 0 || clinic.placeId) && (
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
                {platformRating.count > 0 && (
                  <a
                    href="#reviews"
                    className="inline-flex items-center gap-1.5 hover:underline underline-offset-4"
                  >
                    <PlatformRatingInline
                      avg={platformRating.avg}
                      count={platformRating.count}
                      showLabel
                      className="text-sm"
                    />
                  </a>
                )}
                {clinic.placeId && (
                  <GoogleRatingRevealButton
                    placeId={clinic.placeId}
                    mapsFallbackUrl={buildGoogleMapsDirectionsUrl(clinic)}
                    includePhotos
                  />
                )}
              </div>
            )}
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
              {clinic.website && /^https?:\/\//i.test(clinic.website.trim()) && (
                <a
                  href={clinic.website.trim()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline underline-offset-4"
                >
                  <Globe className="w-3.5 h-3.5" />
                  Website
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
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

      {/* Unclaimed Public Listing Notice — NEVER shown on clinics created by an org owner or to the clinic's own members */}
      {clinic.isClaimed === false &&
        clinic.ownerId !== user?.uid &&
        !memberships.some((m) => m.orgId === clinic.orgId && m.isActive) && (
          <div className="bg-warning/5 border border-warning/30 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <Info className="w-5 h-5 text-warning shrink-0 mt-0.5" />
              <div className="space-y-0.5 text-xs">
                <p className="font-semibold text-foreground text-sm">
                  Unclaimed Listing · Listed from public information
                </p>
                <p className="text-muted-foreground leading-relaxed">
                  Details like phone number, opening hours, doctors, or consultation fees may be
                  outdated. Are you the owner or clinic manager? Claim this page to update it and
                  manage bookings.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setReportOpen(true)}
              >
                <Flag className="w-3.5 h-3.5" />
                Report Wrong Info
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={claimSubmitted}
                onClick={() => setClaimOpen(true)}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {claimSubmitted ? 'Claim Pending Review' : 'Claim This Clinic'}
              </Button>
            </div>
          </div>
        )}

      <ClaimClinicDialog
        clinic={clinic}
        open={claimOpen}
        onOpenChange={setClaimOpen}
        onSubmitted={() => setClaimSubmitted(true)}
      />
      <ReportClinicDialog
        clinic={clinic}
        open={reportOpen}
        onOpenChange={setReportOpen}
      />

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
                    setShowForm(false);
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

        {/* Right: Booking Panel (or Interest Card when clinic is unclaimed) */}
        <div className="lg:col-span-5 bg-card border border-border rounded-2xl p-6 space-y-5 shadow-lift sticky top-24">
          {clinic.isClaimed === false ? (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-warning">
                  <BellRing className="w-3.5 h-3.5" />
                  Online Booking Unavailable
                </span>
                <h2 className="font-display text-lg font-bold text-foreground">
                  Want to book online at this clinic?
                </h2>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  This listing was added from public information and isn&apos;t connected for online
                  appointments yet. Let us know you&apos;re interested so we can prioritize bringing
                  online booking here—and notify you once it launches.
                </p>
              </div>

              {interestCount > 0 && (
                <div className="flex items-center gap-2 rounded-xl bg-secondary/70 border border-border px-3.5 py-2.5 text-xs text-foreground">
                  <Users className="w-4 h-4 text-primary shrink-0" />
                  <span>
                    <strong className="font-mono tabular-nums">{interestCount}</strong>{' '}
                    {interestCount === 1 ? 'person has' : 'people have'} requested online booking
                    here
                  </span>
                </div>
              )}

              <Button
                type="button"
                className="w-full"
                variant={interestSubmitted ? 'secondary' : 'default'}
                disabled={interestSubmitted || interestBusy}
                onClick={() => void handleInterestClick()}
              >
                {interestSubmitted ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-success" />
                    Interest Recorded
                  </>
                ) : interestBusy ? (
                  'Saving...'
                ) : (
                  <>
                    <BellRing className="w-4 h-4" />
                    {user
                      ? "I'm Interested in Booking Online"
                      : 'Sign In to Request Online Booking'}
                  </>
                )}
              </Button>

              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-border">
                {clinic.phone && (
                  <a
                    href={`tel:${clinic.phone.replace(/[^\d+]/g, '')}`}
                    className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-semibold text-foreground bg-background border border-border rounded-xl hover:bg-muted transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5 text-primary" />
                    Call Clinic
                  </a>
                )}
                <a
                  href={buildGoogleMapsDirectionsUrl(clinic)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-semibold text-foreground bg-background border border-border rounded-xl hover:bg-muted transition-colors"
                >
                  Directions
                  <ExternalLink className="w-3.5 h-3.5 text-primary" />
                </a>
              </div>

              {clinic.ownerId !== user?.uid &&
                !memberships.some((m) => m.orgId === clinic.orgId && m.isActive) && (
                  <p className="text-[11px] text-muted-foreground pt-1">
                    Manage this clinic?{' '}
                    <button
                      type="button"
                      onClick={() => setClaimOpen(true)}
                      className="font-semibold text-primary hover:underline cursor-pointer"
                    >
                      Claim this page
                    </button>{' '}
                    to turn on online booking.
                  </p>
                )}
            </div>
          ) : (
            <>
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
                  onClick={() => {
                    setConfirmedResult(null);
                    setShowForm(true);
                  }}
                  className="px-3 py-2 text-xs font-medium text-ink-foreground border border-white/20 rounded-xl hover:bg-white/10 cursor-pointer"
                >
                  Book for someone else
                </button>
              </div>
            </div>
          ) : myDoctorBookings.length > 0 && !showForm ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <CheckCircle2 className="w-5 h-5 text-success" />
                You already have {myDoctorBookings.length === 1 ? 'a booking' : 'bookings'} with{' '}
                {selectedDoctor?.doctorName}
              </div>
              {myDoctorBookings.map((b) => (
                <div
                  key={b.id}
                  className="bg-secondary/60 border border-border rounded-xl p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">{b.patientName}</p>
                    <p className="text-xs text-muted-foreground font-mono tabular-nums mt-0.5">
                      {formatDateLabel(b.date)}
                      {b.slotTime ? ` · ${format12h(b.slotTime)}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 px-2.5 py-1 text-xs font-bold font-mono tabular-nums bg-token text-token-foreground rounded-lg">
                    Token #{b.tokenNo}
                  </span>
                </div>
              ))}
              <p className="text-xs text-muted-foreground">
                Need to see {selectedDoctor?.doctorName} for a family member or friend too?
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setShowForm(true)}
                  className="px-4 py-2 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer"
                >
                  Book for someone else
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/app/visits')}
                  className="px-3 py-2 text-xs font-medium text-foreground border border-border rounded-xl hover:bg-muted cursor-pointer"
                >
                  Track Live Queue
                </button>
              </div>
            </div>
          ) : (
            <>
              {myDoctorBookings.length > 0 && (
                <p className="text-xs text-muted-foreground bg-muted/60 border border-border rounded-xl p-2.5">
                  Already booked with this doctor:{' '}
                  {myDoctorBookings.map((b) => b.patientName).join(', ')}. Pick a different person
                  below.
                </p>
              )}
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
                  {user ? (
                    <PatientPicker
                      ownerUserId={user.uid}
                      members={familyMembers}
                      selectedId={selectedMemberId}
                      onSelect={handleSelectMember}
                      onAdded={refreshUserData}
                    />
                  ) : (
                    <p className="text-xs text-muted-foreground bg-muted/60 border border-border rounded-xl p-3">
                      You&apos;ll choose who this appointment is for (yourself or a family member)
                      right after signing in.
                    </p>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-foreground mb-1">
                      Mobile Number (for clinic confirmation)
                    </label>
                    <input
                      type="tel"
                      value={patientPhone}
                      onChange={(e) => {
                        setPatientPhone(e.target.value);
                        setPhoneTyped(true);
                      }}
                      placeholder="+91 98765 43210"
                      className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
                    />
                    {willSavePhone && selectedMember && (
                      <p className="text-[11px] text-muted-foreground mt-1">
                        This number will also be saved to {selectedMember.name}&apos;s profile.
                      </p>
                    )}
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
            </>
          )}
        </div>
      </div>

      {/* Patient Reviews + Live Google Rating */}
      <ClinicReviewsSection
        clinic={clinic}
        externalGoogleState={googleRatingState}
        onRequestGoogleLoad={handleRequestGoogleLoad}
        onStatsChange={handlePlatformStatsChange}
      />
    </div>
  );
}
