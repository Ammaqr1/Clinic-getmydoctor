import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteField, doc, getDoc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { CheckCircle2, Circle } from 'lucide-react';
import { toast } from 'sonner';
import { db } from '../../lib/firebase';
import { consumeOrgSignupDraft, useAuth } from '../../context/AuthContext';
import { currentISTYear, makeId, makeSlug } from '../../lib/bookingEngine';
import { seedDemoClinicCatalog } from '../../lib/demoSeed';
import { ClinicWorkspaceLayout } from '../../components/ClinicWorkspaceLayout';
import {
  ClinicLocationPicker,
  type ClinicLocationValue,
} from '../../components/ClinicLocationPicker';
import type { Clinic, Organization } from '../../types/clinicq';

function ClinicSettingsContent({
  org,
  clinic,
}: {
  org: Organization | null;
  clinic: Clinic | null;
}) {
  const { user, isPlatformAdmin, refreshUserData } = useAuth();
  const [signupDraft] = useState(() => (!org ? consumeOrgSignupDraft() : null));

  const [orgName, setOrgName] = useState(org?.name || signupDraft?.orgName || '');
  const [legalName, setLegalName] = useState(org?.legalName || '');
  const [gstin, setGstin] = useState(org?.gstin || '');
  const [licenseNo, setLicenseNo] = useState(org?.licenseNo || '');

  const [clinicName, setClinicName] = useState(clinic?.name || '');
  const [address, setAddress] = useState(clinic?.address || '');
  const [city, setCity] = useState(clinic?.city || signupDraft?.city || 'Kochi');
  const [area, setArea] = useState(clinic?.area || '');
  const [phone, setPhone] = useState(clinic?.phone || '+91 ');
  const [specialtiesText, setSpecialtiesText] = useState(
    clinic?.specialties.join(', ') || 'General Medicine, Pediatrics'
  );
  const [languagesText, setLanguagesText] = useState(
    clinic?.languages.join(', ') || 'English, Hindi'
  );
  const [openingHours, setOpeningHours] = useState(
    clinic?.openingHours || 'Mon–Sat · 10:00 AM – 01:00 PM, 05:00 PM – 08:00 PM'
  );
  const [walkinPct, setWalkinPct] = useState(clinic?.walkinReservePct ?? 20);
  const [locationVal, setLocationVal] = useState<ClinicLocationValue>({
    mapUrl: clinic?.mapUrl || '',
    latitude: clinic?.latitude,
    longitude: clinic?.longitude,
    placeId: clinic?.placeId,
  });
  const [busy, setBusy] = useState(false);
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
      setClinicName(clinic.name || '');
      setAddress(clinic.address || '');
      setCity(clinic.city || 'Kochi');
      setArea(clinic.area || '');
      setPhone(clinic.phone || '+91 ');
      setSpecialtiesText(clinic.specialties.join(', ') || 'General Medicine, Pediatrics');
      setLanguagesText(clinic.languages.join(', ') || 'English, Hindi');
      setOpeningHours(
        clinic.openingHours || 'Mon–Sat · 10:00 AM – 01:00 PM, 05:00 PM – 08:00 PM'
      );
      setWalkinPct(clinic.walkinReservePct ?? 20);
      setLocationVal({
        mapUrl: clinic.mapUrl || '',
        latitude: clinic.latitude,
        longitude: clinic.longitude,
        placeId: clinic.placeId,
      });
    }
  }, [clinic?.id]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !orgName.trim()) return;
    setBusy(true);
    setMsg('');
    try {
      const newOrgId = makeId('org');
      const wsRef = doc(db, 'user_workspaces', user.uid);
      const wsSnap = await getDoc(wsRef);

      const batch = writeBatch(db);
      batch.set(doc(db, 'organizations', newOrgId), {
        ownerId: user.uid,
        name: orgName.trim(),
        legalName: legalName.trim(),
        gstin: gstin.trim(),
        licenseNo: licenseNo.trim(),
        slug: makeSlug(orgName),
        status: 'pending',
        plan: 'starter',
        invoiceCounterYear: currentISTYear(),
        invoiceCounterLastNo: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'organizations', newOrgId, 'members', user.uid), {
        orgId: newOrgId,
        userId: user.uid,
        email: (user.email || '').toLowerCase(),
        fullName: user.displayName || 'Clinic Owner',
        role: 'owner',
        clinicIds: [],
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'memberships', `${newOrgId}_${user.uid}`), {
        orgId: newOrgId,
        orgName: orgName.trim(),
        userId: user.uid,
        email: (user.email || '').toLowerCase(),
        role: 'owner',
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (!wsSnap.exists()) {
        batch.set(wsRef, {
          userId: user.uid,
          orgIds: [newOrgId],
          lastOrgId: newOrgId,
          updatedAt: serverTimestamp(),
        });
      } else {
        const curIds: string[] = Array.isArray(wsSnap.data().orgIds)
          ? (wsSnap.data().orgIds as string[])
          : [];
        batch.update(wsRef, {
          orgIds: curIds.includes(newOrgId) ? curIds : [...curIds, newOrgId],
          lastOrgId: newOrgId,
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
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

  const handleSaveClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !org || !clinicName.trim()) return;
    setBusy(true);
    setMsg('');
    try {
      const specs = specialtiesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const langs = languagesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const trimmedMapUrl = locationVal.mapUrl.trim();
      const hasLat = typeof locationVal.latitude === 'number' && Number.isFinite(locationVal.latitude);
      const hasLng = typeof locationVal.longitude === 'number' && Number.isFinite(locationVal.longitude);
      const trimmedPlaceId = (locationVal.placeId || '').trim();

      if (clinic) {
        await updateDoc(doc(db, 'clinics', clinic.id), {
          name: clinicName.trim(),
          address: address.trim(),
          city: city.trim(),
          area: area.trim(),
          phone: phone.trim(),
          specialties: specs,
          languages: langs,
          openingHours: openingHours.trim(),
          walkinReservePct: Number(walkinPct),
          mapUrl: trimmedMapUrl ? trimmedMapUrl : deleteField(),
          latitude: hasLat && hasLng ? locationVal.latitude : deleteField(),
          longitude: hasLat && hasLng ? locationVal.longitude : deleteField(),
          placeId: trimmedPlaceId ? trimmedPlaceId : deleteField(),
          updatedAt: serverTimestamp(),
        });
        const okMsg = 'Clinic settings and Google Maps location updated.';
        setMsg(okMsg);
        toast.success(okMsg);
      } else {
        const cid = makeId('cln');
        const batch = writeBatch(db);
        const createPayload: Record<string, unknown> = {
          orgId: org.id,
          ownerId: user.uid,
          name: clinicName.trim(),
          slug: `${makeSlug(clinicName)}-${cid.slice(-4)}`,
          address: address.trim(),
          city: city.trim(),
          area: area.trim(),
          phone: phone.trim(),
          timezone: 'Asia/Kolkata',
          specialties: specs.length > 0 ? specs : ['General Medicine'],
          languages: langs.length > 0 ? langs : ['English'],
          openingHours: openingHours.trim(),
          bookingWindowDays: 14,
          cutoffMinutes: 30,
          walkinReservePct: Number(walkinPct),
          imageKey: 'bengaluru',
          isPublished: true,
          verificationStatus: isPlatformAdmin ? 'verified' : 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (trimmedMapUrl) createPayload.mapUrl = trimmedMapUrl;
        if (hasLat && hasLng) {
          createPayload.latitude = locationVal.latitude;
          createPayload.longitude = locationVal.longitude;
        }
        if (trimmedPlaceId) createPayload.placeId = trimmedPlaceId;

        batch.set(doc(db, 'clinics', cid), createPayload);
        await batch.commit();
        const okMsg = isPlatformAdmin
          ? 'Clinic created and published!'
          : 'Clinic created! A platform admin will verify it for public search.';
        setMsg(okMsg);
        toast.success(okMsg);
      }
      await refreshUserData();
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Unable to save clinic.';
      setMsg(errText);
      toast.error(errText);
    } finally {
      setBusy(false);
    }
  };

  const handleSeedDemo = async () => {
    if (!user) return;
    setBusy(true);
    setMsg('');
    try {
      const res = await seedDemoClinicCatalog(user, isPlatformAdmin);
      setMsg(res.message);
      toast.success(res.message);
      await refreshUserData();
    } finally {
      setBusy(false);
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
          {user && (
            <button
              type="button"
              disabled={busy}
              onClick={handleSeedDemo}
              className="px-3.5 py-1.5 text-xs font-semibold text-secondary-foreground bg-secondary border border-border rounded-xl hover:opacity-90 cursor-pointer"
            >
              Load Sample Clinic Network
            </button>
          )}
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

      {/* Clinic Form */}
      {org && (
        <form
          onSubmit={handleSaveClinic}
          className="bg-card border border-border rounded-2xl p-6 space-y-4 shadow-soft"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-foreground">
              {clinic ? 'Edit Clinic Location & Booking Rules' : 'Step 2: Add First Clinic Location'}
            </h2>
            {clinic && (
              <span className="text-xs font-mono text-muted-foreground">
                Verification: {clinic.verificationStatus}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Clinic Name *
              </label>
              <input
                type="text"
                required
                value={clinicName}
                onChange={(e) => setClinicName(e.target.value)}
                placeholder="Swasthya Polyclinic Edappally"
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">Phone *</label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-foreground mb-1">Address *</label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="42/18, NH Bypass Road, Edappally, Kochi"
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">City *</label>
              <input
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Area / Locality
              </label>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Specialties (comma-separated)
              </label>
              <input
                type="text"
                value={specialtiesText}
                onChange={(e) => setSpecialtiesText(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Languages (comma-separated)
              </label>
              <input
                type="text"
                value={languagesText}
                onChange={(e) => setLanguagesText(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Opening Hours Summary
              </label>
              <input
                type="text"
                value={openingHours}
                onChange={(e) => setOpeningHours(e.target.value)}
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
                value={walkinPct}
                onChange={(e) => setWalkinPct(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
              />
            </div>
          </div>

          <ClinicLocationPicker
            value={locationVal}
            onChange={setLocationVal}
            onAddressAutofill={(details) => {
              if (details.name && !clinicName.trim()) setClinicName(details.name);
              if (details.address) setAddress(details.address);
              if (details.city) setCity(details.city);
              if (details.area) setArea(details.area);
            }}
          />

          <button
            type="submit"
            disabled={busy}
            className="px-5 py-2.5 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer"
          >
            {clinic ? 'Update Clinic Settings' : 'Create Clinic Location'}
          </button>
        </form>
      )}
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
      {({ org, clinic }) => <ClinicSettingsContent org={org} clinic={clinic} />}
    </ClinicWorkspaceLayout>
  );
}
