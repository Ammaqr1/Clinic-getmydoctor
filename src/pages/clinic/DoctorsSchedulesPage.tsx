import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CalendarPlus, Clock, Edit3, Info, Plus, Trash2, UserPen, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { camelize, snakeize } from '../../lib/mappers';
import { DoctorAvatar } from '../../components/DoctorAvatar';
import { DoctorAvatarPicker } from '../../components/DoctorAvatarPicker';
import { WholeNumberInput } from '../../components/WholeNumberInput';
import {
  getQualificationOptions,
  getSpecialtyOptions,
} from '../../lib/medicalOptions';
import {
  cancelSessionAndNotifyAppointments,
  format12h,
  formatDateLabel,
  formatINR,
  generateSessionsForDoctorClinic,
  logAuditEvent,
  makeId,
  parseTimeToMinutes,
  syncFutureSessionsForDoctorClinic,
  todayISTDate,
} from '../../lib/bookingEngine';
import { ClinicWorkspaceLayout } from '../../components/ClinicWorkspaceLayout';
import {
  DoctorScheduleEditor,
  SCHEDULE_PRESETS,
  summarizeWeeklySchedule,
  TIME_OPTIONS,
  type DoctorScheduleConfig,
} from '../../components/DoctorScheduleEditor';
import { Button } from '../../components/ui/button';
import { Card, CardContent } from '../../components/ui/card';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Progress } from '../../components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { Textarea } from '../../components/ui/textarea';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../../components/ui/tooltip';
import type {
  Clinic,
  DoctorClinic,
  Organization,
  ScheduleException,
  Session,
} from '../../types/clinicq';

function FollowupWindowInfoTip() {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label="What is Follow-up Window (days)?"
          className="inline-flex items-center justify-center text-muted-foreground hover:text-primary focus:outline-none focus-visible:text-primary cursor-pointer"
        >
          <Info className="w-3.5 h-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="w-60">
        Number of days after a patient&apos;s first visit when they can return at the discounted
        Follow-up Fee instead of the full fee. Set to 0 for no follow-up window.
      </TooltipContent>
    </Tooltip>
  );
}

function defaultScheduleConfig(): DoctorScheduleConfig {
  return {
    bookingMode: 'slot',
    slotMinutes: 15,
    maxTokens: 20,
    avgConsultMinutes: 10,
    walkinReservePct: 20,
    weeklySchedules: SCHEDULE_PRESETS[0].build(),
  };
}

function validateScheduleConfig(cfg: DoctorScheduleConfig): string | null {
  if (!cfg.weeklySchedules || cfg.weeklySchedules.length === 0) {
    return 'Please turn on at least one available day in the doctor weekly schedule.';
  }
  if (cfg.weeklySchedules.length > 21) {
    return 'Maximum 21 weekly shifts are allowed per doctor.';
  }
  for (const s of cfg.weeklySchedules) {
    if (parseTimeToMinutes(s.endTime) <= parseTimeToMinutes(s.startTime)) {
      return 'Every clinic shift must have an end time later than its start time.';
    }
  }
  return null;
}

function DoctorsSchedulesContent({ org, clinic }: { org: Organization; clinic: Clinic | null }) {
  const [doctors, setDoctors] = useState<DoctorClinic[]>([]);
  const [exceptions, setExceptions] = useState<ScheduleException[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  // Add Doctor state
  const [showAddDoc, setShowAddDoc] = useState(false);
  const [doctorName, setDoctorName] = useState('');
  const [qualifications, setQualifications] = useState('MBBS, MD');
  const [specialty, setSpecialty] = useState('General Medicine');
  const [regNo, setRegNo] = useState('');
  const [experienceYears, setExperienceYears] = useState(8);
  const [languagesText, setLanguagesText] = useState(clinic?.languages.join(', ') || 'English, Hindi');
  const [bio, setBio] = useState('');
  const [fee, setFee] = useState(600);
  const [followupFee, setFollowupFee] = useState(400);
  const [followupDays, setFollowupDays] = useState(7);
  const [photoKey, setPhotoKey] = useState('ananya');
  const [photoUrl, setPhotoUrl] = useState('');
  const [autoPublishSessions, setAutoPublishSessions] = useState(true);
  const [addScheduleCfg, setAddScheduleCfg] = useState<DoctorScheduleConfig>(defaultScheduleConfig);

  // Edit Doctor Details & Schedule state
  const [editingDoc, setEditingDoc] = useState<DoctorClinic | null>(null);
  const [editTab, setEditTab] = useState<'details' | 'schedule'>('details');
  const [editDoctorName, setEditDoctorName] = useState('');
  const [editQualifications, setEditQualifications] = useState('');
  const [editSpecialty, setEditSpecialty] = useState('');
  const [editRegNo, setEditRegNo] = useState('');
  const [editExperienceYears, setEditExperienceYears] = useState(8);
  const [editLanguagesText, setEditLanguagesText] = useState('English');
  const [editBio, setEditBio] = useState('');
  const [editPhotoKey, setEditPhotoKey] = useState('ananya');
  const [editPhotoUrl, setEditPhotoUrl] = useState('');
  const [editFee, setEditFee] = useState(600);
  const [editFollowupFee, setEditFollowupFee] = useState(400);
  const [editFollowupDays, setEditFollowupDays] = useState(7);
  const [editIsActive, setEditIsActive] = useState(true);
  const [editScheduleCfg, setEditScheduleCfg] = useState<DoctorScheduleConfig>(defaultScheduleConfig);

  // Exceptions state
  const [excDoctorId, setExcDoctorId] = useState('');
  const [excDate, setExcDate] = useState(todayISTDate());
  const [excType, setExcType] = useState<'leave' | 'custom_hours' | 'extra'>('leave');
  const [excStartTime, setExcStartTime] = useState('10:00');
  const [excEndTime, setExcEndTime] = useState('13:00');
  const [excReason, setExcReason] = useState('');

  // Doctors & Sessions filters
  const [doctorSpecialtyFilter, setDoctorSpecialtyFilter] = useState('All');
  const [doctorQualificationFilter, setDoctorQualificationFilter] = useState('All');
  const [sessionDoctorFilter, setSessionDoctorFilter] = useState('all');
  const [sessionRangeFilter, setSessionRangeFilter] = useState<'today' | 'week' | 'all'>('all');

  const loadAll = async () => {
    if (!clinic) return;
    try {
      const [docRes, excRes, sessRes] = await Promise.all([
        supabase
          .from('doctor_clinics')
          .select('*')
          .eq('clinic_id', clinic.id)
          .order('doctor_name')
          .limit(100),
        supabase
          .from('schedule_exceptions')
          .select('*')
          .eq('clinic_id', clinic.id)
          .gte('date', todayISTDate())
          .order('date')
          .limit(200),
        supabase
          .from('sessions')
          .select('*')
          .eq('clinic_id', clinic.id)
          .gte('date', todayISTDate())
          .order('date')
          .limit(300),
      ]);
      const firstErr = docRes.error || excRes.error || sessRes.error;
      if (firstErr) throw new Error(firstErr.message);
      const docList = (docRes.data ?? []).map((r) => ({
        ...camelize<DoctorClinic>(r),
        clinicName: clinic.name,
        clinicCity: clinic.city,
      }));
      setDoctors(docList);
      if (docList.length > 0 && !excDoctorId) setExcDoctorId(docList[0].id);
      setExceptions(
        (excRes.data ?? []).map((r) => {
          const ex = camelize<ScheduleException>(r);
          return { ...ex, startTime: ex.startTime ?? '', endTime: ex.endTime ?? '', reason: ex.reason ?? '' };
        })
      );
      setSessions(
        (sessRes.data ?? [])
          .map((r) => camelize<Session>(r))
          .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))
      );
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to load doctor schedules.');
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinic?.id]);

  const openEditDoctor = (d: DoctorClinic, tab: 'details' | 'schedule' = 'details') => {
    setErrMsg('');
    setMsg('');
    setShowAddDoc(false);
    setEditingDoc(d);
    setEditTab(tab);
    setEditDoctorName(d.doctorName || '');
    setEditQualifications(d.qualifications || '');
    setEditSpecialty(d.specialty || '');
    setEditRegNo(d.registrationNo || '');
    setEditExperienceYears(d.experienceYears ?? 8);
    setEditLanguagesText((d.languages || clinic?.languages || ['English']).join(', '));
    setEditBio(d.bio || '');
    setEditPhotoKey(d.photoKey || 'ananya');
    setEditPhotoUrl(d.photoUrl || '');
    setEditFee(d.fee);
    setEditFollowupFee(d.followupFee ?? 400);
    setEditFollowupDays(d.followupDays ?? 7);
    setEditIsActive(d.isActive !== false);
    setEditScheduleCfg({
      bookingMode: d.bookingMode,
      slotMinutes: d.slotMinutes || 15,
      maxTokens: d.maxTokens || 20,
      avgConsultMinutes: d.avgConsultMinutes || 10,
      walkinReservePct: d.walkinReservePct ?? 20,
      weeklySchedules:
        d.weeklySchedules && d.weeklySchedules.length > 0
          ? d.weeklySchedules
          : SCHEDULE_PRESETS[0].build(),
    });
  };

  const handleAddDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinic || !doctorName.trim()) return;
    setErrMsg('');
    setMsg('');

    const trimmedName = doctorName.trim();
    const trimmedSpecialty = specialty.trim();
    if (trimmedName.length < 2) {
      setErrMsg('Doctor name must be at least 2 characters.');
      return;
    }
    if (trimmedSpecialty.length < 2) {
      setErrMsg('Specialty must be at least 2 characters.');
      return;
    }

    const validationError = validateScheduleConfig(addScheduleCfg);
    if (validationError) {
      setErrMsg(validationError);
      return;
    }

    const parsedLanguages = languagesText
      .split(',')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 15);
    const expInt = Math.min(70, Math.max(0, Math.round(Number(experienceYears) || 0)));
    const fupDaysInt = Math.min(90, Math.max(0, Math.round(Number(followupDays) || 0)));
    const trimmedPhotoUrl = photoUrl.trim();

    setBusy(true);
    try {
      const id = makeId('dc');
      const newDocPayload: Omit<DoctorClinic, 'id'> = {
        orgId: org.id,
        clinicId: clinic.id,
        clinicName: clinic.name,
        clinicCity: clinic.city,
        doctorName: trimmedName,
        qualifications: qualifications.trim(),
        specialty: trimmedSpecialty,
        registrationNo: regNo.trim() || 'NMC-VERIFIED',
        experienceYears: expInt,
        languages: parsedLanguages.length > 0 ? parsedLanguages : clinic.languages,
        bio: bio.trim() || `Consultant in ${trimmedSpecialty} at ${clinic.name}.`,
        photoKey: photoKey || 'ananya',
        fee: Math.max(0, Math.min(50000, Number(fee) || 0)),
        followupFee: Math.max(0, Math.min(50000, Number(followupFee) || 0)),
        followupDays: fupDaysInt,
        bookingMode: addScheduleCfg.bookingMode,
        slotMinutes: Math.round(Number(addScheduleCfg.slotMinutes)),
        maxTokens: Math.round(Number(addScheduleCfg.maxTokens)),
        avgConsultMinutes: Math.round(Number(addScheduleCfg.avgConsultMinutes)),
        walkinReservePct: Math.round(Number(addScheduleCfg.walkinReservePct)),
        weeklySchedules: addScheduleCfg.weeklySchedules,
        isActive: true,
      };
      if (trimmedPhotoUrl) {
        newDocPayload.photoUrl = trimmedPhotoUrl;
      }

      const { clinicName: _cn, clinicCity: _cc, ...insertable } = newDocPayload;
      const { error: insErr } = await supabase
        .from('doctor_clinics')
        .insert({ id, ...snakeize(insertable as Record<string, unknown>) });
      if (insErr) throw new Error(insErr.message);

      await logAuditEvent({
        orgId: org.id,
        action: 'doctor_added',
        entity: 'doctor_clinic',
        entityId: id,
        summary: `Added ${trimmedName} (${trimmedSpecialty}) to ${clinic.name}`,
      });

      let publishedCount = 0;
      if (autoPublishSessions) {
        publishedCount = await generateSessionsForDoctorClinic(
          { id, ...newDocPayload },
          [],
          14
        );
      }

      setDoctorName('');
      setRegNo('');
      setBio('');
      setPhotoKey('ananya');
      setPhotoUrl('');
      setAddScheduleCfg(defaultScheduleConfig());
      setShowAddDoc(false);
      const okMsg = autoPublishSessions
        ? `Doctor added and ${publishedCount} bookable sessions published for the next 14 days.`
        : 'Doctor saved. Click "Publish 14d Sessions" when ready for patients to book.';
      setMsg(okMsg);
      toast.success(okMsg);
      await loadAll();
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Unable to save doctor.';
      setErrMsg(errText);
      toast.error(errText);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDoctorChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDoc) return;
    setErrMsg('');
    setMsg('');

    const trimmedName = editDoctorName.trim();
    const trimmedSpecialty = editSpecialty.trim();
    if (trimmedName.length < 2) {
      setEditTab('details');
      setErrMsg('Doctor name must be at least 2 characters.');
      return;
    }
    if (trimmedSpecialty.length < 2) {
      setEditTab('details');
      setErrMsg('Specialty must be at least 2 characters.');
      return;
    }

    const validationError = validateScheduleConfig(editScheduleCfg);
    if (validationError) {
      setEditTab('schedule');
      setErrMsg(validationError);
      return;
    }

    const parsedLanguages = editLanguagesText
      .split(',')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 15);
    const expInt = Math.min(70, Math.max(0, Math.round(Number(editExperienceYears) || 0)));
    const fupDaysInt = Math.min(90, Math.max(0, Math.round(Number(editFollowupDays) || 0)));
    const trimmedPhotoUrl = editPhotoUrl.trim();

    setBusy(true);
    try {
      const updatedFields = {
        doctorName: trimmedName,
        qualifications: editQualifications.trim().slice(0, 120),
        specialty: trimmedSpecialty.slice(0, 80),
        registrationNo: editRegNo.trim().slice(0, 60),
        experienceYears: expInt,
        languages: parsedLanguages.length > 0 ? parsedLanguages : ['English'],
        bio: editBio.trim().slice(0, 500),
        photoKey: editPhotoKey || 'ananya',
        fee: Math.max(0, Math.min(50000, Number(editFee) || 0)),
        followupFee: Math.max(0, Math.min(50000, Number(editFollowupFee) || 0)),
        followupDays: fupDaysInt,
        isActive: editIsActive,
        bookingMode: editScheduleCfg.bookingMode,
        slotMinutes: Math.round(Number(editScheduleCfg.slotMinutes)),
        maxTokens: Math.round(Number(editScheduleCfg.maxTokens)),
        avgConsultMinutes: Math.round(Number(editScheduleCfg.avgConsultMinutes)),
        walkinReservePct: Math.round(Number(editScheduleCfg.walkinReservePct)),
        weeklySchedules: editScheduleCfg.weeklySchedules,
      };

      const { error: updErr } = await supabase
        .from('doctor_clinics')
        .update({
          ...snakeize(updatedFields as Record<string, unknown>),
          photo_url: trimmedPhotoUrl || null,
        })
        .eq('id', editingDoc.id);
      if (updErr) throw new Error(updErr.message);

      const docExceptions = exceptions.filter((ex) => ex.doctorClinicId === editingDoc.id);
      const updatedDoctor: DoctorClinic = {
        ...editingDoc,
        ...updatedFields,
        photoUrl: trimmedPhotoUrl || undefined,
      };
      const { created } = await syncFutureSessionsForDoctorClinic(
        updatedDoctor,
        docExceptions,
        14
      );

      await logAuditEvent({
        orgId: org.id,
        action: 'doctor_updated',
        entity: 'doctor_clinic',
        entityId: editingDoc.id,
        summary: `Updated profile, avatar & ${editScheduleCfg.bookingMode} schedule for ${trimmedName}`,
      });

      const okMsg = `Saved updated details & hours for ${trimmedName} and synced ${created} upcoming sessions.`;
      setMsg(okMsg);
      toast.success(okMsg);
      setEditingDoc(null);
      await loadAll();
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Unable to update doctor details.';
      setErrMsg(errText);
      toast.error(errText);
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateSessions = async (d: DoctorClinic) => {
    setBusy(true);
    setErrMsg('');
    setMsg('');
    try {
      const docExceptions = exceptions.filter((ex) => ex.doctorClinicId === d.id);
      const created = await generateSessionsForDoctorClinic(d, docExceptions, 14);
      const okMsg =
        created > 0
          ? `Published ${created} new open sessions for ${d.doctorName} over the next 14 days.`
          : `All sessions for ${d.doctorName} are already up to date.`;
      setMsg(okMsg);
      toast.success(okMsg);
      await loadAll();
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Unable to generate sessions.';
      setErrMsg(errText);
      toast.error(errText);
    } finally {
      setBusy(false);
    }
  };

  const handleAddException = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinic || !excDoctorId) return;
    setErrMsg('');
    setMsg('');

    if (excType !== 'leave' && parseTimeToMinutes(excEndTime) <= parseTimeToMinutes(excStartTime)) {
      setErrMsg('Exception end time must be later than start time.');
      return;
    }

    setBusy(true);
    try {
      const id = makeId('exc');
      const newException: ScheduleException = {
        id,
        orgId: org.id,
        clinicId: clinic.id,
        doctorClinicId: excDoctorId,
        date: excDate,
        type: excType,
        startTime: excType === 'leave' ? '' : excStartTime,
        endTime: excType === 'leave' ? '' : excEndTime,
        reason: excReason.trim() || (excType === 'leave' ? 'Doctor on leave' : 'Custom hours'),
      };

      const { error: excErr } = await supabase.from('schedule_exceptions').insert({
        id,
        org_id: newException.orgId,
        clinic_id: newException.clinicId,
        doctor_clinic_id: newException.doctorClinicId,
        date: newException.date,
        type: newException.type,
        start_time: newException.startTime || null,
        end_time: newException.endTime || null,
        reason: newException.reason,
      });
      if (excErr) throw new Error(excErr.message);

      // Immediately sync open unbooked sessions for this doctor so leave/custom hours apply cleanly
      const targetDoc = doctors.find((d) => d.id === excDoctorId);
      if (targetDoc) {
        const nextExceptions = [...exceptions.filter((ex) => ex.doctorClinicId === excDoctorId), newException];
        await syncFutureSessionsForDoctorClinic(targetDoc, nextExceptions, 14);
      }

      setExcReason('');
      const okMsg = `Saved ${excType.replace('_', ' ')} for ${formatDateLabel(excDate)} and updated sessions.`;
      setMsg(okMsg);
      toast.success(okMsg);
      await loadAll();
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Unable to save schedule exception.';
      setErrMsg(errText);
      toast.error(errText);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteException = async (ex: ScheduleException) => {
    setBusy(true);
    setErrMsg('');
    try {
      const { error: delErr } = await supabase.from('schedule_exceptions').delete().eq('id', ex.id);
      if (delErr) throw new Error(delErr.message);
      const targetDoc = doctors.find((d) => d.id === ex.doctorClinicId);
      if (targetDoc) {
        const remaining = exceptions.filter((item) => item.id !== ex.id && item.doctorClinicId === ex.doctorClinicId);
        await syncFutureSessionsForDoctorClinic(targetDoc, remaining, 14);
      }
      const okMsg = `Removed exception for ${formatDateLabel(ex.date)}.`;
      setMsg(okMsg);
      toast.success(okMsg);
      await loadAll();
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Unable to remove exception.';
      setErrMsg(errText);
      toast.error(errText);
    } finally {
      setBusy(false);
    }
  };

  const handleCancelSession = async (s: Session) => {
    setBusy(true);
    setErrMsg('');
    try {
      const affected = await cancelSessionAndNotifyAppointments(
        s.id,
        org.id,
        'Doctor session cancelled by clinic'
      );
      const okMsg = `Cancelled ${s.doctorName} on ${formatDateLabel(s.date)} (${format12h(s.startTime)}). ${affected} active bookings cancelled.`;
      setMsg(okMsg);
      toast.success(okMsg);
      await loadAll();
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Unable to cancel session.';
      setErrMsg(errText);
      toast.error(errText);
    } finally {
      setBusy(false);
    }
  };

  const doctorFilterSpecialties = useMemo(() => {
    const unique = new Set<string>();
    doctors.forEach((d) => {
      if (d.specialty?.trim()) unique.add(d.specialty.trim());
    });
    return ['All', ...Array.from(unique).sort((a, b) => a.localeCompare(b))];
  }, [doctors]);

  const doctorFilterQualifications = useMemo(() => {
    const unique = new Set<string>();
    doctors.forEach((d) => {
      if (d.qualifications?.trim()) unique.add(d.qualifications.trim());
    });
    return ['All', ...Array.from(unique).sort((a, b) => a.localeCompare(b))];
  }, [doctors]);

  const filteredDoctors = useMemo(() => {
    return doctors.filter((d) => {
      if (doctorSpecialtyFilter !== 'All' && d.specialty !== doctorSpecialtyFilter) return false;
      if (
        doctorQualificationFilter !== 'All' &&
        (d.qualifications || '') !== doctorQualificationFilter
      ) {
        return false;
      }
      return true;
    });
  }, [doctors, doctorSpecialtyFilter, doctorQualificationFilter]);

  const todayStr = todayISTDate();
  const weekEndStr = useMemo(() => {
    const [y, m, d] = todayStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + 6)).toISOString().slice(0, 10);
  }, [todayStr]);

  const doctorById = useMemo(() => {
    const map = new Map<string, DoctorClinic>();
    doctors.forEach((d) => map.set(d.id, d));
    return map;
  }, [doctors]);

  const doctorScopedSessions = useMemo(() => {
    if (sessionDoctorFilter === 'all') return sessions;
    return sessions.filter((s) => s.doctorClinicId === sessionDoctorFilter);
  }, [sessions, sessionDoctorFilter]);

  const sessionCounts = useMemo(() => {
    let todayCount = 0;
    let weekCount = 0;
    for (const s of doctorScopedSessions) {
      if (s.date === todayStr) todayCount += 1;
      if (s.date >= todayStr && s.date <= weekEndStr) weekCount += 1;
    }
    return { today: todayCount, week: weekCount, all: doctorScopedSessions.length };
  }, [doctorScopedSessions, todayStr, weekEndStr]);

  const filteredSessions = useMemo(() => {
    if (sessionRangeFilter === 'today') {
      return doctorScopedSessions.filter((s) => s.date === todayStr);
    }
    if (sessionRangeFilter === 'week') {
      return doctorScopedSessions.filter((s) => s.date >= todayStr && s.date <= weekEndStr);
    }
    return doctorScopedSessions;
  }, [doctorScopedSessions, sessionRangeFilter, todayStr, weekEndStr]);

  const sessionTotals = useMemo(() => {
    let totalSlots = 0;
    let booked = 0;
    for (const s of filteredSessions) {
      if (s.status === 'cancelled') continue;
      totalSlots += s.capacity || 0;
      booked += s.bookedCount || 0;
    }
    return {
      totalSlots,
      booked,
      available: Math.max(0, totalSlots - booked),
    };
  }, [filteredSessions]);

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
          Set each doctor&apos;s available days, shift hours, slot length or token limits, and leave days.
        </p>
        <Button
          type="button"
          size="sm"
          onClick={() => {
            setEditingDoc(null);
            setShowAddDoc((v) => !v);
            setErrMsg('');
          }}
        >
          <Plus className="w-3.5 h-3.5" />
          {showAddDoc ? 'Close Form' : 'Add Doctor & Hours'}
        </Button>
      </div>

      {msg && (
        <p className="text-xs font-medium text-secondary-foreground bg-secondary border border-border rounded-xl p-3">
          {msg}
        </p>
      )}

      {errMsg && (
        <p className="text-xs font-medium text-destructive bg-destructive/10 border border-destructive/20 rounded-xl p-3">
          {errMsg}
        </p>
      )}

      {/* Add New Doctor & Visual Schedule Form */}
      {showAddDoc && (
        <form
          onSubmit={handleAddDoctor}
          className="bg-card border border-border rounded-3xl p-6 sm:p-7 space-y-6 shadow-lift"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-foreground">
                Add Doctor to {clinic.name}
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Enter doctor details, choose how appointments work, and pick their weekly hours.
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setShowAddDoc(false)}
              aria-label="Close add doctor form"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label>Doctor Name *</Label>
              <Input
                type="text"
                required
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
                placeholder="Dr. Kavita Nair"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="add-doctor-qualifications">Qualifications</Label>
              <Select
                value={qualifications || '__none__'}
                onValueChange={(v) => setQualifications(v === '__none__' ? '' : v)}
              >
                <SelectTrigger id="add-doctor-qualifications">
                  <SelectValue placeholder="Select qualification" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">None specified</SelectItem>
                  {getQualificationOptions(qualifications).map((q) => (
                    <SelectItem key={q} value={q}>
                      {q}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="add-doctor-specialty">Specialty *</Label>
              <Select value={specialty} onValueChange={setSpecialty}>
                <SelectTrigger id="add-doctor-specialty">
                  <SelectValue placeholder="Select specialty" />
                </SelectTrigger>
                <SelectContent>
                  {getSpecialtyOptions(specialty).map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <Label>Consult Fee (₹)</Label>
              <WholeNumberInput
                min={0}
                max={50000}
                value={fee}
                onChange={setFee}
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Follow-up Fee (₹)</Label>
              <WholeNumberInput
                min={0}
                max={50000}
                value={followupFee}
                onChange={setFollowupFee}
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <span>Follow-up Window (days)</span>
                <FollowupWindowInfoTip />
              </Label>
              <WholeNumberInput
                min={0}
                max={90}
                value={followupDays}
                onChange={setFollowupDays}
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Reg No (NMC/State)</Label>
              <Input
                type="text"
                value={regNo}
                onChange={(e) => setRegNo(e.target.value)}
                placeholder="KMC-90211"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label>Experience (years)</Label>
              <WholeNumberInput
                min={0}
                max={70}
                value={experienceYears}
                onChange={setExperienceYears}
                className="font-mono"
              />
            </div>
            <div className="sm:col-span-2 space-y-1.5">
              <Label>Languages Spoken (comma-separated)</Label>
              <Input
                type="text"
                value={languagesText}
                onChange={(e) => setLanguagesText(e.target.value)}
                placeholder="English, Hindi, Kannada"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Short Bio (shown to patients)</Label>
            <Textarea
              rows={2}
              maxLength={500}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="e.g., Senior physician specializing in preventive care, fever workups, and chronic disease management."
            />
          </div>

          <DoctorAvatarPicker
            doctorName={doctorName}
            photoKey={photoKey}
            photoUrl={photoUrl}
            onChange={({ photoKey: nextKey, photoUrl: nextUrl }) => {
              setPhotoKey(nextKey);
              setPhotoUrl(nextUrl);
            }}
          />

          <DoctorScheduleEditor value={addScheduleCfg} onChange={setAddScheduleCfg} />

          <div className="pt-4 border-t border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <Checkbox
                id="auto-publish-sessions"
                checked={autoPublishSessions}
                onCheckedChange={(checked) => setAutoPublishSessions(checked === true)}
              />
              <Label htmlFor="auto-publish-sessions" className="font-normal cursor-pointer">
                Automatically publish bookable appointments for the next 14 days
              </Label>
            </div>

            <div className="flex items-center gap-2 justify-end">
              <Button type="button" variant="outline" size="sm" onClick={() => setShowAddDoc(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                {busy ? 'Saving...' : 'Save Doctor & Schedule'}
              </Button>
            </div>
          </div>
        </form>
      )}

      {/* Edit Existing Doctor Details & Schedule Panel */}
      {editingDoc && (
        <form
          onSubmit={handleSaveDoctorChanges}
          className="bg-card border-2 border-primary/40 rounded-3xl p-6 sm:p-7 space-y-6 shadow-lift"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <DoctorAvatar
                name={editDoctorName || editingDoc.doctorName}
                photoKey={editPhotoKey}
                photoUrl={editPhotoUrl}
                className="w-12 h-12 rounded-xl border border-border"
                textClassName="text-base"
              />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                  Editing Doctor Profile & Schedule
                </p>
                <h2 className="font-display text-lg font-bold text-foreground">
                  {editDoctorName || editingDoc.doctorName} · {editSpecialty || editingDoc.specialty}
                </h2>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setEditingDoc(null)}
              aria-label="Close doctor editor"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>

          {/* Editor Tabs */}
          <Tabs value={editTab} onValueChange={(v) => setEditTab(v as 'details' | 'schedule')}>
            <TabsList>
              <TabsTrigger value="details">
                <UserPen className="w-3.5 h-3.5" />
                Doctor Details &amp; Photo
              </TabsTrigger>
              <TabsTrigger value="schedule">
                <Clock className="w-3.5 h-3.5" />
                Hours &amp; Slots
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {editTab === 'details' ? (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label>Doctor Name *</Label>
                  <Input
                    type="text"
                    required
                    value={editDoctorName}
                    onChange={(e) => setEditDoctorName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-doctor-qualifications">Qualifications</Label>
                  <Select
                    value={editQualifications || '__none__'}
                    onValueChange={(v) => setEditQualifications(v === '__none__' ? '' : v)}
                  >
                    <SelectTrigger id="edit-doctor-qualifications">
                      <SelectValue placeholder="Select qualification" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">None specified</SelectItem>
                      {getQualificationOptions(editQualifications).map((q) => (
                        <SelectItem key={q} value={q}>
                          {q}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-doctor-specialty">Specialty *</Label>
                  <Select value={editSpecialty} onValueChange={setEditSpecialty}>
                    <SelectTrigger id="edit-doctor-specialty">
                      <SelectValue placeholder="Select specialty" />
                    </SelectTrigger>
                    <SelectContent>
                      {getSpecialtyOptions(editSpecialty).map((s) => (
                        <SelectItem key={s} value={s}>
                          {s}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="space-y-1.5">
                  <Label>Consult Fee (₹)</Label>
                  <WholeNumberInput
                    min={0}
                    max={50000}
                    value={editFee}
                    onChange={setEditFee}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Follow-up Fee (₹)</Label>
                  <WholeNumberInput
                    min={0}
                    max={50000}
                    value={editFollowupFee}
                    onChange={setEditFollowupFee}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="flex items-center gap-1.5">
                    <span>Follow-up Window (days)</span>
                    <FollowupWindowInfoTip />
                  </Label>
                  <WholeNumberInput
                    min={0}
                    max={90}
                    value={editFollowupDays}
                    onChange={setEditFollowupDays}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Reg No (NMC/State)</Label>
                  <Input
                    type="text"
                    value={editRegNo}
                    onChange={(e) => setEditRegNo(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label>Experience (years)</Label>
                  <WholeNumberInput
                    min={0}
                    max={70}
                    value={editExperienceYears}
                    onChange={setEditExperienceYears}
                    className="font-mono"
                  />
                </div>
                <div className="sm:col-span-2 space-y-1.5">
                  <Label>Languages Spoken (comma-separated)</Label>
                  <Input
                    type="text"
                    value={editLanguagesText}
                    onChange={(e) => setEditLanguagesText(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label>Short Bio (shown to patients)</Label>
                  <span className="text-[11px] font-mono text-muted-foreground">
                    {editBio.length}/500
                  </span>
                </div>
                <Textarea
                  rows={2}
                  maxLength={500}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                />
              </div>

              <DoctorAvatarPicker
                doctorName={editDoctorName || editingDoc.doctorName}
                photoKey={editPhotoKey}
                photoUrl={editPhotoUrl}
                onChange={({ photoKey: nextKey, photoUrl: nextUrl }) => {
                  setEditPhotoKey(nextKey);
                  setEditPhotoUrl(nextUrl);
                }}
              />

              <div className="flex items-center gap-2">
                <Checkbox
                  id="edit-doctor-active"
                  checked={editIsActive}
                  onCheckedChange={(checked) => setEditIsActive(checked === true)}
                />
                <Label htmlFor="edit-doctor-active" className="font-normal cursor-pointer">
                  Visible &amp; active for online patient booking
                </Label>
              </div>
            </div>
          ) : (
            <DoctorScheduleEditor value={editScheduleCfg} onChange={setEditScheduleCfg} />
          )}

          <div className="pt-4 border-t border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              Saving updates doctor details and unbooked future sessions while keeping existing patient bookings safe.
            </p>
            <div className="flex items-center gap-2 justify-end shrink-0">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditingDoc(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                {busy ? 'Saving...' : 'Save Changes & Sync 14 Days'}
              </Button>
            </div>
          </div>
        </form>
      )}

      {/* Doctors List */}
      {doctors.length === 0 ? (
        <Card className="p-8 text-center space-y-3">
          <p className="font-display text-base font-semibold text-foreground">
            No doctors added to {clinic.name} yet
          </p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Add your first doctor to configure consultation fees, fixed slots or token queues, and weekly clinic hours.
          </p>
          <Button type="button" size="sm" onClick={() => setShowAddDoc(true)}>
            <Plus className="w-3.5 h-3.5" />
            Add First Doctor
          </Button>
        </Card>
      ) : (
        <div className="space-y-4">
          {doctors.length > 1 && (
            <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <p className="text-xs font-semibold text-foreground">
                Doctors ({filteredDoctors.length} of {doctors.length})
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Select value={doctorSpecialtyFilter} onValueChange={setDoctorSpecialtyFilter}>
                  <SelectTrigger aria-label="Filter doctors by specialty" className="h-8 w-44 text-xs">
                    <SelectValue placeholder="All Specialties" />
                  </SelectTrigger>
                  <SelectContent>
                    {doctorFilterSpecialties.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s === 'All' ? 'All Specialties' : s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={doctorQualificationFilter} onValueChange={setDoctorQualificationFilter}>
                  <SelectTrigger aria-label="Filter doctors by qualification" className="h-8 w-48 text-xs">
                    <SelectValue placeholder="All Qualifications" />
                  </SelectTrigger>
                  <SelectContent>
                    {doctorFilterQualifications.map((q) => (
                      <SelectItem key={q} value={q}>
                        {q === 'All' ? 'All Qualifications' : q}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {(doctorSpecialtyFilter !== 'All' || doctorQualificationFilter !== 'All') && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setDoctorSpecialtyFilter('All');
                      setDoctorQualificationFilter('All');
                    }}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </Card>
          )}

          {filteredDoctors.length === 0 ? (
            <Card className="p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-foreground">
                No doctors match the selected filters
              </p>
              <Button
                type="button"
                variant="link"
                size="sm"
                onClick={() => {
                  setDoctorSpecialtyFilter('All');
                  setDoctorQualificationFilter('All');
                }}
              >
                Reset filters
              </Button>
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <Table className="min-w-[980px]">
                  <TableHeader className="bg-muted/80">
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Doctor</TableHead>
                      <TableHead>Specialty</TableHead>
                      <TableHead className="text-right">Fee</TableHead>
                      <TableHead>Booking</TableHead>
                      <TableHead>Weekly Clinic Hours</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredDoctors.map((d) => (
                      <TableRow key={d.id} className={d.isActive === false ? 'opacity-70' : ''}>
                        <TableCell>
                          <div className="flex items-center gap-3 min-w-[200px]">
                            <DoctorAvatar
                              name={d.doctorName}
                              photoKey={d.photoKey}
                              photoUrl={d.photoUrl}
                              className="w-10 h-10 rounded-lg border border-border shrink-0"
                              textClassName="text-sm"
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-foreground">{d.doctorName}</p>
                              <p className="text-[11px] text-muted-foreground">
                                {d.qualifications || '—'}
                                {d.experienceYears ? ` · ${d.experienceYears} yrs exp` : ''}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-foreground">{d.specialty}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums text-foreground whitespace-nowrap">
                          {formatINR(d.fee)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <p className="text-foreground">
                            {d.bookingMode === 'slot'
                              ? `Fixed Slots (${d.slotMinutes}m)`
                              : `Token Queue (max ${d.maxTokens})`}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {d.walkinReservePct}% walk-in reserve
                          </p>
                        </TableCell>
                        <TableCell className="font-mono text-[11px] leading-relaxed text-foreground min-w-[200px]">
                          {summarizeWeeklySchedule(d.weeklySchedules)}
                        </TableCell>
                        <TableCell>
                          <span
                            className={`text-xs font-semibold ${
                              d.isActive === false ? 'text-muted-foreground' : 'text-success'
                            }`}
                          >
                            {d.isActive === false ? 'PAUSED' : 'ACTIVE'}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openEditDoctor(d, 'details')}
                            >
                              <UserPen className="w-3.5 h-3.5" />
                              Details
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openEditDoctor(d, 'schedule')}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Hours
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              disabled={busy}
                              onClick={() => handleGenerateSessions(d)}
                            >
                              <CalendarPlus className="w-3.5 h-3.5" />
                              Publish 14d
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Upcoming Bookable Sessions — shadcn Table, Tabs & Progress */}
      <Card className="overflow-hidden">
        <div className="p-5 border-b border-border space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-foreground">
                Upcoming Bookable Sessions
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                See each doctor&apos;s scheduled shifts, total patient slots, how many are booked, and how many are still open.
              </p>
            </div>
            {doctors.length > 1 && (
              <Select value={sessionDoctorFilter} onValueChange={setSessionDoctorFilter}>
                <SelectTrigger aria-label="Filter sessions by doctor" className="h-8 w-48 text-xs font-medium">
                  <SelectValue placeholder="All Doctors" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Doctors</SelectItem>
                  {doctors.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.doctorName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <Tabs
              value={sessionRangeFilter}
              onValueChange={(v) => setSessionRangeFilter(v as 'today' | 'week' | 'all')}
            >
              <TabsList>
                <TabsTrigger value="today">Today ({sessionCounts.today})</TabsTrigger>
                <TabsTrigger value="week">Next 7 Days ({sessionCounts.week})</TabsTrigger>
                <TabsTrigger value="all">All Upcoming ({sessionCounts.all})</TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="flex flex-wrap items-center gap-5 text-xs">
              <div>
                <span className="text-muted-foreground">Total Slots: </span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {sessionTotals.totalSlots}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Booked: </span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {sessionTotals.booked}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Open: </span>
                <span className="font-mono font-semibold text-success tabular-nums">
                  {sessionTotals.available}
                </span>
              </div>
            </div>
          </div>
        </div>

        {filteredSessions.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-foreground">
              {sessionRangeFilter === 'today'
                ? 'No doctor sessions scheduled for today.'
                : sessionRangeFilter === 'week'
                  ? 'No doctor sessions scheduled in the next 7 days.'
                  : 'No upcoming bookable sessions yet.'}
            </p>
            <p className="text-xs text-muted-foreground">
              {sessionRangeFilter !== 'all' && sessionCounts.all > 0
                ? 'Try switching to "All Upcoming" to see later dates.'
                : 'Click "Publish 14d Sessions" on any doctor card above to generate bookable shifts.'}
            </p>
            {sessionRangeFilter !== 'all' && sessionCounts.all > 0 && (
              <Button
                type="button"
                variant="link"
                size="sm"
                onClick={() => setSessionRangeFilter('all')}
              >
                View All Upcoming ({sessionCounts.all})
              </Button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
            <Table className="min-w-[720px]">
              <TableHeader className="sticky top-0 z-10 bg-muted/90 backdrop-blur-sm">
                <TableRow className="hover:bg-transparent">
                  <TableHead>Date &amp; Time (IST)</TableHead>
                  <TableHead>Doctor</TableHead>
                  <TableHead>Booking Type</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Booked</TableHead>
                  <TableHead>Slots Left</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredSessions.map((s) => {
                  const isToday = s.date === todayStr;
                  const docMeta = doctorById.get(s.doctorClinicId);
                  const remaining = Math.max(0, (s.capacity || 0) - (s.bookedCount || 0));
                  const pct =
                    s.capacity > 0 ? Math.min(100, Math.round((s.bookedCount / s.capacity) * 100)) : 0;
                  const isFull = s.status === 'open' && remaining === 0;
                  const statusLabel =
                    s.status === 'cancelled'
                      ? 'Cancelled'
                      : s.status === 'closed'
                        ? 'Closed'
                        : isFull
                          ? 'Full'
                          : 'Open';
                  const statusColor =
                    s.status === 'cancelled' || isFull
                      ? 'text-destructive'
                      : s.status === 'closed'
                        ? 'text-muted-foreground'
                        : 'text-success';

                  return (
                    <TableRow
                      key={s.id}
                      className={`${isToday ? 'bg-primary/[0.04]' : ''} ${
                        s.status === 'cancelled' ? 'opacity-60' : ''
                      }`}
                    >
                      <TableCell className="whitespace-nowrap">
                        <p className="font-semibold text-foreground">
                          {isToday ? (
                            <span className="text-primary">Today</span>
                          ) : (
                            formatDateLabel(s.date)
                          )}
                          {isToday && (
                            <span className="ml-1.5 font-normal text-muted-foreground">
                              · {formatDateLabel(s.date)}
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] font-mono text-muted-foreground tabular-nums mt-0.5">
                          {format12h(s.startTime)} – {format12h(s.endTime)}
                        </p>
                      </TableCell>
                      <TableCell>
                        <p className="font-semibold text-foreground">
                          {s.doctorName || docMeta?.doctorName || 'Doctor'}
                        </p>
                        {docMeta?.specialty && (
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            {docMeta.specialty}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {s.mode === 'slot' ? `${s.slotMinutes}-min Slots` : 'Token Queue'}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-foreground">
                        {s.capacity}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-foreground">
                        {s.bookedCount}
                      </TableCell>
                      <TableCell className="min-w-[130px]">
                        <div className="space-y-1.5">
                          <span
                            className={`font-semibold tabular-nums ${
                              s.status === 'cancelled'
                                ? 'text-muted-foreground'
                                : remaining === 0
                                  ? 'text-destructive'
                                  : 'text-foreground'
                            }`}
                          >
                            {s.status === 'cancelled'
                              ? '—'
                              : remaining === 0
                                ? 'Full (0 left)'
                                : `${remaining} left`}
                          </span>
                          {s.status !== 'cancelled' && (
                            <Progress
                              value={pct}
                              className="w-24"
                              indicatorClassName={remaining === 0 ? 'bg-destructive' : 'bg-primary'}
                            />
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span className={`font-semibold ${statusColor}`}>{statusLabel}</span>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {s.status === 'open' ? (
                          <Button
                            type="button"
                            variant="outline-destructive"
                            size="sm"
                            disabled={busy}
                            onClick={() => handleCancelSession(s)}
                            className="h-7 px-2.5 text-[11px]"
                          >
                            Cancel
                          </Button>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      {/* Leaves, Holidays & Extra Shifts */}
      <Card>
        <CardContent className="p-5 sm:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form onSubmit={handleAddException} className="lg:col-span-6 space-y-3">
              <div>
                <h3 className="font-display text-base font-bold text-foreground">
                  Leaves, Holidays &amp; Extra Shifts
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Override a doctor&apos;s regular schedule for a specific date.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Select value={excDoctorId} onValueChange={setExcDoctorId}>
                  <SelectTrigger aria-label="Select doctor">
                    <SelectValue placeholder="Doctor" />
                  </SelectTrigger>
                  <SelectContent>
                    {doctors.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.doctorName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  type="date"
                  value={excDate}
                  onChange={(e) => setExcDate(e.target.value)}
                  className="font-mono"
                />
                <Select
                  value={excType}
                  onValueChange={(v) => setExcType(v as 'leave' | 'custom_hours' | 'extra')}
                >
                  <SelectTrigger aria-label="Exception type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="leave">Day Off / Leave</SelectItem>
                    <SelectItem value="custom_hours">Special Hours</SelectItem>
                    <SelectItem value="extra">Extra Session</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {excType !== 'leave' && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Start Time</Label>
                    <Select value={excStartTime} onValueChange={setExcStartTime}>
                      <SelectTrigger className="h-8 text-xs font-mono">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {TIME_OPTIONS.map((t) => (
                          <SelectItem key={t} value={t}>
                            {format12h(t)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">End Time</Label>
                    <Select value={excEndTime} onValueChange={setExcEndTime}>
                      <SelectTrigger className="h-8 text-xs font-mono">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {TIME_OPTIONS.filter(
                          (t) => parseTimeToMinutes(t) > parseTimeToMinutes(excStartTime)
                        ).map((t) => (
                          <SelectItem key={t} value={t}>
                            {format12h(t)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3">
                <Input
                  type="text"
                  value={excReason}
                  onChange={(e) => setExcReason(e.target.value)}
                  placeholder="Reason (e.g., Medical conference, Diwali)"
                  className="flex-1"
                />
                <Button type="submit" variant="ink" size="sm" disabled={busy || !excDoctorId}>
                  Save Exception
                </Button>
              </div>
            </form>

            <div className="lg:col-span-6 lg:border-l lg:border-border lg:pl-6 space-y-2">
              <p className="text-xs font-semibold text-foreground">
                Saved Exceptions ({exceptions.length})
              </p>
              {exceptions.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4">
                  No leaves or schedule overrides added yet.
                </p>
              ) : (
                <div className="max-h-60 overflow-auto border border-border rounded-xl">
                  <Table className="min-w-[420px]">
                    <TableHeader className="bg-muted/80 sticky top-0">
                      <TableRow className="hover:bg-transparent">
                        <TableHead>Doctor</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Override</TableHead>
                        <TableHead className="text-right">Remove</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {exceptions.map((ex) => {
                        const docName =
                          doctors.find((d) => d.id === ex.doctorClinicId)?.doctorName || 'Doctor';
                        return (
                          <TableRow key={ex.id}>
                            <TableCell className="font-medium text-foreground">{docName}</TableCell>
                            <TableCell className="whitespace-nowrap">
                              {formatDateLabel(ex.date)}
                            </TableCell>
                            <TableCell className="font-mono text-[11px] text-muted-foreground">
                              {ex.type === 'leave'
                                ? 'Day Off / Leave'
                                : `${format12h(ex.startTime || '10:00')}–${format12h(ex.endTime || '13:00')}`}
                              {ex.reason ? ` · ${ex.reason}` : ''}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                disabled={busy}
                                onClick={() => handleDeleteException(ex)}
                                aria-label="Remove exception"
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function DoctorsSchedulesPage() {
  return (
    <ClinicWorkspaceLayout
      title="Doctors & Schedules"
      subtitle="Set available days, appointment slot lengths or token queues, leave overrides, and bookable sessions."
    >
      {({ org, clinic }) => <DoctorsSchedulesContent org={org} clinic={clinic} />}
    </ClinicWorkspaceLayout>
  );
}
