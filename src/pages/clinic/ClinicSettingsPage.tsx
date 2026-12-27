import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Building2, CheckCircle2, Circle, MapPin, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../lib/supabase';
import { consumeOrgSignupDraft, useAuth } from '../../context/AuthContext';
import { makeId, makeSlug } from '../../lib/bookingEngine';
import { ClinicWorkspaceLayout } from '../../components/ClinicWorkspaceLayout';
import {
  ClinicLocationPicker,
  type ClinicLocationValue,
} from '../../components/ClinicLocationPicker';
import { ClinicCoverPhotoPicker } from '../../components/ClinicCoverPhotoPicker';
import { persistClinicPhotos } from '../../lib/clinicPhotos';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import type { Clinic, Organization } from '../../types/clinicq';

interface ClinicDraft {
  name: string;
  phone: string;
  address: string;
  city: string;
  area: string;
  specialtiesText: string;
  languagesText: string;
  openingHours: string;
  website: string;
  walkinPct: number;
  location: ClinicLocationValue;
  imageKey: string;
  photoUrls: string[];
}

function makeEmptyDraft(defaultCity = 'Kochi'): ClinicDraft {
  return {
    name: '',
    phone: '+91 ',
    address: '',
    city: defaultCity,
    area: '',
    specialtiesText: 'General Medicine, Pediatrics',
    languagesText: 'English, Malayalam',
    openingHours: 'Mon–Sat · 10:00 AM – 01:00 PM, 05:00 PM – 08:00 PM',
    website: '',
    walkinPct: 20,
    location: { mapUrl: '' },
    imageKey: 'google',
    photoUrls: [],
  };
}

function normalizeOptionalWebsite(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function ClinicFormFields({
  draft,
  onChange,
}: {
  draft: ClinicDraft;
  onChange: React.Dispatch<React.SetStateAction<ClinicDraft>>;
}) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">
            Clinic Name *
          </label>
          <input
            type="text"
            required
            value={draft.name}
            onChange={(e) => onChange((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="Swasthya Polyclinic Edappally"
            className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">Phone *</label>
          <input
            type="tel"
            required
            value={draft.phone}
            onChange={(e) => onChange((prev) => ({ ...prev, phone: e.target.value }))}
            className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-foreground mb-1">Address *</label>
          <input
            type="text"
            required
            value={draft.address}
            onChange={(e) => onChange((prev) => ({ ...prev, address: e.target.value }))}
            placeholder="42/18, NH Bypass Road, Edappally, Kochi"
            className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">City *</label>
          <input
            type="text"
            required
            value={draft.city}
            onChange={(e) => onChange((prev) => ({ ...prev, city: e.target.value }))}
            className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">
            Area / Locality
          </label>
          <input
            type="text"
            value={draft.area}
            onChange={(e) => onChange((prev) => ({ ...prev, area: e.target.value }))}
            className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">
            Specialties (comma-separated)
          </label>
          <input
            type="text"
            value={draft.specialtiesText}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, specialtiesText: e.target.value }))
            }
            className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">
            Languages (comma-separated)
          </label>
          <input
            type="text"
            value={draft.languagesText}
            onChange={(e) => onChange((prev) => ({ ...prev, languagesText: e.target.value }))}
            className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">
            Opening Hours Summary
          </label>
          <input
            type="text"
            value={draft.openingHours}
            onChange={(e) => onChange((prev) => ({ ...prev, openingHours: e.target.value }))}
            className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">
            Default Walk-in Reserve %
          </label>
          <input
            type="number"
            min={0}
            max={80}
            value={draft.walkinPct}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, walkinPct: Number(e.target.value) }))
            }
            className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-foreground mb-1">
            Website (optional)
          </label>
          <input
            type="url"
            value={draft.website}
            onChange={(e) => onChange((prev) => ({ ...prev, website: e.target.value }))}
            placeholder="https://exampleclinic.com"
            className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
          />
        </div>
      </div>

      <ClinicLocationPicker
        value={draft.location}
        onChange={(location) => onChange((prev) => ({ ...prev, location }))}
        onAddressAutofill={(details) => {
          onChange((prev) => ({
            ...prev,
            name: details.name && !prev.name.trim() ? details.name : prev.name,
            address: details.address || prev.address,
            city: details.city || prev.city,
            area: details.area || prev.area,
          }));
        }}
      />

      <ClinicCoverPhotoPicker
        imageKey={draft.imageKey}
        placeId={draft.location.placeId}
        onChange={(imageKey) => onChange((prev) => ({ ...prev, imageKey }))}
        photoUrls={draft.photoUrls}
        onPhotoUrlsChange={(photoUrls) => onChange((prev) => ({ ...prev, photoUrls }))}
      />
    </div>
  );
}

function ClinicSettingsContent({
  org,
  clinic,
  allOrgClinics,
  selectClinic,
  canManageClinics,
}: {
  org: Organization | null;
  clinic: Clinic | null;
  allOrgClinics: Clinic[];
  selectClinic: (clinicId: string) => void;
  canManageClinics: boolean;
}) {
  const { user, isPlatformAdmin, refreshUserData } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [signupDraft] = useState(() => (!org ? consumeOrgSignupDraft() : null));

  const [orgName, setOrgName] = useState(org?.name || signupDraft?.orgName || '');
  const [legalName, setLegalName] = useState(org?.legalName || '');
  const [gstin, setGstin] = useState(org?.gstin || '');
  const [licenseNo, setLicenseNo] = useState(org?.licenseNo || '');

  const [editDraft, setEditDraft] = useState<ClinicDraft>(() =>
    clinic
      ? {
          name: clinic.name || '',
          phone: clinic.phone || '+91 ',
          address: clinic.address || '',
          city: clinic.city || signupDraft?.city || 'Kochi',
          area: clinic.area || '',
          specialtiesText: clinic.specialties.join(', ') || 'General Medicine, Pediatrics',
          languagesText: clinic.languages.join(', ') || 'English, Malayalam',
          openingHours:
            clinic.openingHours || 'Mon–Sat · 10:00 AM – 01:00 PM, 05:00 PM – 08:00 PM',
          website: clinic.website || '',
          walkinPct: clinic.walkinReservePct ?? 20,
          location: {
            mapUrl: clinic.mapUrl || '',
            latitude: clinic.latitude,
            longitude: clinic.longitude,
            placeId: clinic.placeId,
          },
          imageKey: clinic.imageKey || 'bengaluru',
          photoUrls: clinic.photoUrls ?? [],
        }
      : makeEmptyDraft(signupDraft?.city || 'Kochi')
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [newDraft, setNewDraft] = useState<ClinicDraft>(() =>
    makeEmptyDraft(clinic?.city || 'Kochi')
  );
  const [createError, setCreateError] = useState('');
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (org) {
      setOrgName(org.name || '');
      setLegalName(org.legalName || '');
      setGstin(org.gstin || '');
      setLicenseNo(org.licenseNo || '');
    }
  }, [org?.id]);

  useEffect(() => {
    if (clinic) {
      setEditDraft({
        name: clinic.name || '',
        phone: clinic.phone || '+91 ',
        address: clinic.address || '',
        city: clinic.city || 'Kochi',
        area: clinic.area || '',
        specialtiesText: clinic.specialties.join(', ') || 'General Medicine, Pediatrics',
        languagesText: clinic.languages.join(', ') || 'English, Malayalam',
        openingHours:
          clinic.openingHours || 'Mon–Sat · 10:00 AM – 01:00 PM, 05:00 PM – 08:00 PM',
        website: clinic.website || '',
        walkinPct: clinic.walkinReservePct ?? 20,
        location: {
          mapUrl: clinic.mapUrl || '',
          latitude: clinic.latitude,
          longitude: clinic.longitude,
          placeId: clinic.placeId,
        },
        imageKey: clinic.imageKey || 'bengaluru',
        photoUrls: clinic.photoUrls ?? [],
      });
    }
  }, [clinic?.id]);

  useEffect(() => {
    if (org && canManageClinics && searchParams.get('new') === '1') {
      setNewDraft(makeEmptyDraft(clinic?.city || 'Kochi'));
      setCreateError('');
      setCreateOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [org, canManageClinics, searchParams, setSearchParams, clinic?.city]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !orgName.trim()) return;
    setBusy(true);
    setMsg('');
    try {
      // One database call creates the organization, the owner membership and the audit entry.
      const { error } = await supabase.rpc('create_organization', {
        p_name: orgName.trim(),
        p_legal_name: legalName.trim() || null,
        p_gstin: gstin.trim() || null,
        p_license_no: licenseNo.trim() || null,
      });
      if (error) throw new Error(error.message);
      const okMsg = 'Organization created. Now add your first clinic location below.';
      setMsg(okMsg);
      toast.success(okMsg);
      await refreshUserData();
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Unable to create organization.';
      setMsg(errText);
      toast.error(errText);
    } finally {
      setBusy(false);
    }
  };

  const insertNewClinic = async (draft: ClinicDraft) => {
    if (!user || !org) throw new Error('Organization not ready.');
    const specs = draft.specialtiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const langs = draft.languagesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const trimmedMapUrl = draft.location.mapUrl.trim();
    const hasLat =
      typeof draft.location.latitude === 'number' && Number.isFinite(draft.location.latitude);
    const hasLng =
      typeof draft.location.longitude === 'number' && Number.isFinite(draft.location.longitude);
    const trimmedPlaceId = (draft.location.placeId || '').trim();

    const cid = makeId('cln');
    const { error } = await supabase.from('clinics').insert({
      id: cid,
      org_id: org.id,
      owner_id: user.uid,
      name: draft.name.trim(),
      slug: `${makeSlug(draft.name)}-${cid.slice(-4)}`,
      address: draft.address.trim(),
      city: draft.city.trim(),
      area: draft.area.trim() || null,
      phone: draft.phone.trim(),
      specialties: specs.length > 0 ? specs : ['General Medicine'],
      languages: langs.length > 0 ? langs : ['English'],
      opening_hours: draft.openingHours.trim() || null,
      website: normalizeOptionalWebsite(draft.website),
      booking_window_days: 14,
      cutoff_minutes: 30,
      walkin_reserve_pct: Number(draft.walkinPct),
      image_key: draft.imageKey || (trimmedPlaceId ? 'google' : 'bengaluru'),
      is_published: true,
      verification_status: 'pending',
      map_url: trimmedMapUrl || null,
      latitude: hasLat && hasLng ? draft.location.latitude : null,
      longitude: hasLat && hasLng ? draft.location.longitude : null,
      place_id: trimmedPlaceId || null,
    });
    if (error) throw new Error(error.message);

    if (draft.photoUrls.length > 0) {
      const stored = await persistClinicPhotos(cid, draft.photoUrls);
      const { error: pErr } = await supabase
        .from('clinics')
        .update({ photo_urls: stored, image_key: 'google' })
        .eq('id', cid);
      if (pErr) throw new Error(pErr.message);
    }

    if (isPlatformAdmin) {
      const { error: vErr } = await supabase.rpc('admin_set_clinic_verification', {
        p_clinic: cid,
        p_status: 'verified',
      });
      if (vErr) throw new Error(vErr.message);
    }

    await refreshUserData();
    selectClinic(cid);
    return cid;
  };

  const handleSaveClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !org || !editDraft.name.trim()) return;
    setBusy(true);
    setMsg('');
    try {
      if (clinic) {
        const specs = editDraft.specialtiesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const langs = editDraft.languagesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

        const trimmedMapUrl = editDraft.location.mapUrl.trim();
        const hasLat =
          typeof editDraft.location.latitude === 'number' &&
          Number.isFinite(editDraft.location.latitude);
        const hasLng =
          typeof editDraft.location.longitude === 'number' &&
          Number.isFinite(editDraft.location.longitude);
        const trimmedPlaceId = (editDraft.location.placeId || '').trim();

        const storedPhotos = await persistClinicPhotos(
          clinic.id,
          editDraft.photoUrls,
          clinic.photoUrls ?? []
        );

        const { error } = await supabase
          .from('clinics')
          .update({
            photo_urls: storedPhotos,
            name: editDraft.name.trim(),
            address: editDraft.address.trim(),
            city: editDraft.city.trim(),
            area: editDraft.area.trim() || null,
            phone: editDraft.phone.trim(),
            specialties: specs,
            languages: langs,
            opening_hours: editDraft.openingHours.trim() || null,
            website: normalizeOptionalWebsite(editDraft.website),
            walkin_reserve_pct: Number(editDraft.walkinPct),
            image_key: editDraft.imageKey || 'bengaluru',
            map_url: trimmedMapUrl || null,
            latitude: hasLat && hasLng ? editDraft.location.latitude : null,
            longitude: hasLat && hasLng ? editDraft.location.longitude : null,
            place_id: trimmedPlaceId || null,
          })
          .eq('id', clinic.id);
        if (error) throw new Error(error.message);
        // Use the stored Supabase URLs from now on, so saved photos are never re-fetched from Google.
        setEditDraft((prev) => ({ ...prev, photoUrls: storedPhotos }));
        const okMsg = 'Clinic settings and Google Maps location updated.';
        setMsg(okMsg);
        toast.success(okMsg);
        await refreshUserData();
      } else {
        await insertNewClinic(editDraft);
        const okMsg = isPlatformAdmin
          ? 'Clinic created and published!'
          : 'Clinic created! A platform admin will verify it for public search.';
        setMsg(okMsg);
        toast.success(okMsg);
      }
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Unable to save clinic.';
      setMsg(errText);
      toast.error(errText);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !org || !newDraft.name.trim()) return;
    setCreating(true);
    setCreateError('');
    try {
      await insertNewClinic(newDraft);
      const okMsg = isPlatformAdmin
        ? `"${newDraft.name.trim()}" created and published!`
        : `"${newDraft.name.trim()}" created! A platform admin will verify it for public search.`;
      setMsg(okMsg);
      toast.success(okMsg);
      setCreateOpen(false);
      setNewDraft(makeEmptyDraft(newDraft.city || clinic?.city || 'Kochi'));
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Unable to create clinic.';
      setCreateError(errText);
      toast.error(errText);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      {msg && (
        <p className="text-xs font-medium text-secondary-foreground bg-secondary border border-border rounded-xl p-3">
          {msg}
        </p>
      )}

      {/* Onboarding Checklist */}
      <div className="bg-card border border-border rounded-2xl p-6 space-y-4 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-foreground">
            Clinic Onboarding Checklist
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <div className="flex items-center gap-2 p-3 bg-background rounded-xl border border-border">
            {org ? (
              <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
            ) : (
              <Circle className="w-4 h-4 text-muted-foreground shrink-0" />
            )}
            <span className="font-medium text-foreground">1. Organization Setup</span>
          </div>
          <div className="flex items-center gap-2 p-3 bg-background rounded-xl border border-border">
            {clinic ? (
              <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
            ) : (
              <Circle className="w-4 h-4 text-muted-foreground shrink-0" />
            )}
            <span className="font-medium text-foreground">2. Add Clinic Location</span>
          </div>
          <Link
            to="/clinic/doctors"
            className="flex items-center gap-2 p-3 bg-background rounded-xl border border-border hover:border-primary"
          >
            <Circle className="w-4 h-4 text-muted-foreground shrink-0" />
            <span className="font-medium text-foreground">3. Doctors & Sessions</span>
          </Link>
          <Link
            to="/clinic/whatsapp"
            className="flex items-center gap-2 p-3 bg-background rounded-xl border border-border hover:border-primary"
          >
            <Circle className="w-4 h-4 text-muted-foreground shrink-0" />
            <span className="font-medium text-foreground">4. WhatsApp (Phase 2)</span>
          </Link>
        </div>
      </div>

      {/* Organization Form (create if missing) */}
      {!org && (
        <form
          onSubmit={handleCreateOrg}
          className="bg-card border border-border rounded-2xl p-6 space-y-4 shadow-soft"
        >
          <h2 className="font-display text-lg font-bold text-foreground">
            Step 1: Register Healthcare Organization
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Organization Name *
              </label>
              <input
                type="text"
                required
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="e.g., Swasthya Care Polyclinic"
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Legal Entity Name
              </label>
              <input
                type="text"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                GSTIN (optional)
              </label>
              <input
                type="text"
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
                placeholder="29AABCS1429B1ZN"
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Clinical Establishment Licence No
              </label>
              <input
                type="text"
                value={licenseNo}
                onChange={(e) => setLicenseNo(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy || !user}
            className="px-5 py-2.5 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer disabled:opacity-50"
          >
            {user ? 'Create Organization' : 'Sign In First'}
          </button>
        </form>
      )}

      {/* Organization Clinics List + New Clinic button */}
      {org && (
        <div className="bg-card border border-border rounded-2xl p-6 space-y-4 shadow-soft">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-foreground flex items-center gap-2">
                <Building2 className="w-4 h-4 text-primary" />
                {org.name} — Clinics ({allOrgClinics.length})
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Manage every clinic location under this organization. Select a clinic to edit its
                settings or switch workspace location.
              </p>
            </div>
            {canManageClinics && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setNewDraft(makeEmptyDraft(clinic?.city || 'Kochi'));
                  setCreateError('');
                  setCreateOpen(true);
                }}
              >
                <Plus className="w-4 h-4" />
                New Clinic
              </Button>
            )}
          </div>

          {allOrgClinics.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {allOrgClinics.map((c) => {
                const isSelected = clinic?.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => selectClinic(c.id)}
                    className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-primary bg-primary/5'
                        : 'border-border bg-background hover:border-primary/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-foreground truncate">{c.name}</p>
                      {isSelected && (
                        <span className="text-[11px] font-semibold text-primary shrink-0">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1 truncate">
                      <MapPin className="w-3 h-3 shrink-0" />
                      {c.area ? `${c.area}, ${c.city}` : c.city}
                    </p>
                    <p className="text-[11px] font-mono text-muted-foreground mt-2 capitalize">
                      Status: {c.verificationStatus}
                    </p>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              No clinics added yet. Use the form below or click New Clinic to add your first
              location.
            </p>
          )}
        </div>
      )}

      {/* Clinic Form */}
      {org && (
        <form
          onSubmit={handleSaveClinic}
          className="bg-card border border-border rounded-2xl p-6 space-y-4 shadow-soft"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-foreground">
              {clinic
                ? `Edit ${clinic.name} — Location & Booking Rules`
                : 'Step 2: Add First Clinic Location'}
            </h2>
            {clinic && (
              <span className="text-xs font-mono text-muted-foreground">
                Verification: {clinic.verificationStatus}
              </span>
            )}
          </div>

          <ClinicFormFields draft={editDraft} onChange={setEditDraft} />

          <button
            type="submit"
            disabled={busy}
            className="px-5 py-2.5 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer disabled:opacity-50"
          >
            {clinic ? 'Update Clinic Settings' : 'Create Clinic Location'}
          </button>
        </form>
      )}

      {/* Create New Clinic Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create New Clinic</DialogTitle>
            <DialogDescription>
              Add a new clinic location under <strong>{org?.name}</strong>. It will share your
              organization&apos;s billing entity, staff directory, and audit log.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateClinic} className="space-y-5">
            {createError && (
              <p className="text-xs font-medium text-destructive bg-destructive/10 border border-destructive/30 rounded-xl p-3">
                {createError}
              </p>
            )}

            <ClinicFormFields draft={newDraft} onChange={setNewDraft} />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                disabled={creating}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={creating || !newDraft.name.trim()}>
                {creating ? 'Creating...' : 'Create Clinic'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function ClinicSettingsPage() {
  return (
    <ClinicWorkspaceLayout
      title="Clinic Settings & Onboarding"
      subtitle="Configure your healthcare organization, clinic locations, and booking policies."
      allowWithoutOrg
    >
      {({ org, clinic, allOrgClinics, selectClinic, canManageClinics }) => (
        <ClinicSettingsContent
          org={org}
          clinic={clinic}
          allOrgClinics={allOrgClinics}
          selectClinic={selectClinic}
          canManageClinics={canManageClinics}
        />
      )}
    </ClinicWorkspaceLayout>
  );
}
