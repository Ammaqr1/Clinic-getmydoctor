import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { MapPin, Search } from 'lucide-react';
import { db } from '../lib/firebase';
import { getClinicImage } from '../lib/assets';
import { formatINR, todayISTDate } from '../lib/bookingEngine';
import type { Clinic, DoctorClinic, Session } from '../types/clinicq';

export function ClinicsDirectoryPage() {
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [doctors, setDoctors] = useState<DoctorClinic[]>([]);
  const [todaySessions, setTodaySessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchText, setSearchText] = useState('');
  const [selectedCity, setSelectedCity] = useState('All');
  const [selectedSpecialty, setSelectedSpecialty] = useState('All');
  const [selectedLanguage, setSelectedLanguage] = useState('All');
  const [maxFee, setMaxFee] = useState<number>(5000);
  const [availableTodayOnly, setAvailableTodayOnly] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const today = todayISTDate();
        const [clinicSnap, docSnap, sessSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'clinics'),
              where('isPublished', '==', true),
              where('verificationStatus', '==', 'verified'),
              limit(50)
            )
          ),
          getDocs(query(collection(db, 'doctor_clinics'), where('isActive', '==', true), limit(100))),
          getDocs(
            query(
              collection(db, 'sessions'),
              where('date', '==', today),
              where('status', '==', 'open'),
              limit(100)
            )
          ),
        ]);
        if (!active) return;
        setClinics(clinicSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Clinic)));
        setDoctors(docSnap.docs.map((d) => ({ id: d.id, ...d.data() } as DoctorClinic)));
        setTodaySessions(sessSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Session)));
      } catch (err) {
        console.error('Failed to load clinic directory:', err);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const cities = useMemo(
    () => ['All', ...Array.from(new Set(clinics.map((c) => c.city).filter(Boolean)))],
    [clinics]
  );

  const specialties = useMemo(() => {
    const all = new Set<string>();
    clinics.forEach((c) => c.specialties.forEach((s) => all.add(s)));
    doctors.forEach((d) => all.add(d.specialty));
    return ['All', ...Array.from(all)];
  }, [clinics, doctors]);

  const languages = useMemo(() => {
    const all = new Set<string>();
    clinics.forEach((c) => c.languages.forEach((l) => all.add(l)));
    return ['All', ...Array.from(all)];
  }, [clinics]);

  const todayClinicIds = useMemo(
    () => new Set(todaySessions.filter((s) => s.bookedCount < s.capacity).map((s) => s.clinicId)),
    [todaySessions]
  );

  const filteredClinics = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return clinics.filter((c) => {
      const clinicDocs = doctors.filter((d) => d.clinicId === c.id);
      if (selectedCity !== 'All' && c.city !== selectedCity) return false;
      if (
        selectedSpecialty !== 'All' &&
        !c.specialties.includes(selectedSpecialty) &&
        !clinicDocs.some((d) => d.specialty === selectedSpecialty)
      ) {
        return false;
      }
      if (selectedLanguage !== 'All' && !c.languages.includes(selectedLanguage)) return false;
      if (availableTodayOnly && !todayClinicIds.has(c.id)) return false;
      if (clinicDocs.length > 0 && !clinicDocs.some((d) => d.fee <= maxFee)) return false;
      if (q) {
        const hay = [
          c.name,
          c.city,
          c.area || '',
          c.specialties.join(' '),
          ...clinicDocs.map((d) => `${d.doctorName} ${d.specialty}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    clinics,
    doctors,
    searchText,
    selectedCity,
    selectedSpecialty,
    selectedLanguage,
    maxFee,
    availableTodayOnly,
    todayClinicIds,
  ]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
      <div className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary mb-1">
          Clinic Directory
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-foreground tracking-tight">
          Find a Clinic
        </h1>
        <p className="text-sm text-muted-foreground mt-1.5">
          Filter verified outpatient clinics by city, specialty, doctor, language, or fee.
        </p>
      </div>

      {/* Filter Bar */}
      <div className="bg-card border border-border rounded-2xl p-5 mb-8 shadow-soft space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search clinic name, area, specialty, or doctor..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="md:col-span-2">
            <select
              value={selectedCity}
              onChange={(e) => setSelectedCity(e.target.value)}
              aria-label="Filter by city"
              className="w-full px-3 py-2.5 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c === 'All' ? 'All Cities' : c}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={selectedSpecialty}
              onChange={(e) => setSelectedSpecialty(e.target.value)}
              aria-label="Filter by specialty"
              className="w-full px-3 py-2.5 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {specialties.map((s) => (
                <option key={s} value={s}>
                  {s === 'All' ? 'All Specialties' : s}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={selectedLanguage}
              onChange={(e) => setSelectedLanguage(e.target.value)}
              aria-label="Filter by language"
              className="w-full px-3 py-2.5 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {languages.map((l) => (
                <option key={l} value={l}>
                  {l === 'All' ? 'All Languages' : l}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-border">
          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2 text-sm text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={availableTodayOnly}
                onChange={(e) => setAvailableTodayOnly(e.target.checked)}
                className="rounded border-input accent-primary"
              />
              Available today
            </label>

            <div className="flex items-center gap-3 text-sm text-foreground">
              <span>Max consultation fee:</span>
              <select
                value={maxFee}
                onChange={(e) => setMaxFee(Number(e.target.value))}
                className="px-2.5 py-1 text-sm bg-background border border-input rounded-lg font-mono tabular-nums"
              >
                <option value={5000}>Any</option>
                <option value={500}>Up to ₹500</option>
                <option value={800}>Up to ₹800</option>
                <option value={1200}>Up to ₹1,200</option>
              </select>
            </div>
          </div>

          <p className="text-xs text-muted-foreground font-mono tabular-nums">
            {filteredClinics.length} {filteredClinics.length === 1 ? 'clinic' : 'clinics'} shown
          </p>
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-card border border-border rounded-2xl p-5 animate-pulse shadow-soft"
            >
              <div className="aspect-[4/3] bg-muted rounded-xl mb-4" />
              <div className="h-5 bg-muted rounded w-3/4 mb-2" />
              <div className="h-4 bg-muted rounded w-1/2" />
            </div>
          ))}
        </div>
      ) : filteredClinics.length === 0 ? (
        <div className="bg-card border border-border rounded-2xl p-10 text-center shadow-soft">
          <h2 className="font-display text-lg font-semibold text-foreground mb-2">
            No matching verified clinics
          </h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto mb-6">
            Try clearing your search filters, or sign in to Clinic Setup to register a clinic or load
            the sample Indian clinic network.
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSearchText('');
                setSelectedCity('All');
                setSelectedSpecialty('All');
                setSelectedLanguage('All');
                setMaxFee(5000);
                setAvailableTodayOnly(false);
              }}
              className="px-4 py-2 text-sm font-medium text-foreground bg-background border border-border rounded-xl hover:bg-muted cursor-pointer"
            >
              Reset Filters
            </button>
            <Link
              to="/clinic/settings"
              className="px-4 py-2 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90"
            >
              Clinic Setup
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredClinics.map((clinic) => {
            const clinicDocs = doctors.filter((d) => d.clinicId === clinic.id);
            const minFee =
              clinicDocs.length > 0 ? Math.min(...clinicDocs.map((d) => d.fee)) : null;
            const hasToday = todayClinicIds.has(clinic.id);
            return (
              <Link
                key={clinic.id}
                to={`/c/${clinic.slug}`}
                className="group bg-card border border-border rounded-2xl overflow-hidden shadow-soft hover:border-primary/60 transition-all flex flex-col"
              >
                <div className="aspect-[4/3] bg-muted overflow-hidden">
                  <img
                    src={getClinicImage(clinic.imageKey)}
                    alt={clinic.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">
                      {clinic.city}
                      {clinic.area ? ` · ${clinic.area}` : ''}
                      {hasToday ? ' · Open today' : ''}
                    </p>
                    <h2 className="font-display text-lg font-semibold text-foreground group-hover:text-primary transition-colors">
                      {clinic.name}
                    </h2>
                    <p className="text-sm text-muted-foreground mt-1">
                      {clinic.specialties.join(' · ')}
                    </p>
                    <p className="text-xs text-muted-foreground mt-2">
                      {clinicDocs.length} {clinicDocs.length === 1 ? 'doctor' : 'doctors'} ·{' '}
                      {clinic.languages.join(', ')}
                    </p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-border flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground inline-flex items-center gap-1 truncate">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      {clinic.address}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-primary shrink-0">
                      {minFee !== null ? `From ${formatINR(minFee)}` : 'View'}
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
