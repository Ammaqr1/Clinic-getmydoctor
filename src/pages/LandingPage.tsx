import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarCheck2, Clock, FileCheck2, MapPin } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { camelize } from '../lib/mappers';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from '../components/BrandLogo';
import { ClinicPhotoCarousel } from '../components/ClinicPhotoCarousel';
import { PaginationControls } from '../components/PaginationControls';
import {
  getCachedGooglePlace,
  GoogleRatingRevealButton,
  PlatformRatingInline,
  type GooglePlaceRatingState,
} from '../components/GoogleRatingFetcher';
import { buildGoogleMapsDirectionsUrl } from '../lib/mapsUtils';
import { fetchClinicReviewSummaries, type ClinicReviewSummary } from '../lib/reviewStats';
import type { Clinic } from '../types/clinicq';

const HOME_PAGE_SIZE = 6;

export function LandingPage() {
  const { user, portalMode } = useAuth();
  const isPatientSession = Boolean(user && portalMode !== 'clinic');

  const [liveClinics, setLiveClinics] = useState<Clinic[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [googleTick, setGoogleTick] = useState(0);
  const [platformRatings, setPlatformRatings] = useState<Record<string, ClinicReviewSummary>>({});

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, error } = await supabase
          .from('clinics')
          .select('*')
          .eq('is_published', true)
          .eq('verification_status', 'verified')
          .order('created_at', { ascending: false })
          .limit(200);
        if (error) throw error;
        if (active) {
          const loaded = camelize<Clinic[]>(data ?? []);
          setLiveClinics(loaded);
          fetchClinicReviewSummaries(loaded.map((c) => c.id)).then((summaries) => {
            if (active) setPlatformRatings(summaries);
          });
        }
      } catch (err) {
        console.error('Error loading featured clinics:', err);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const paginatedClinics = useMemo(() => {
    const start = (page - 1) * HOME_PAGE_SIZE;
    return liveClinics.slice(start, start + HOME_PAGE_SIZE);
  }, [liveClinics, page]);

  // Keep photo carousel reactive when a user clicks to reveal a Google listing
  const readGoogleState = (placeId?: string): GooglePlaceRatingState | undefined => {
    void googleTick;
    return getCachedGooglePlace(placeId);
  };

  return (
    <div className="bg-background text-foreground">
      {/* Hero Section */}
      <section className="bg-hero border-b border-border/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-10 lg:gap-14 items-center">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-primary mb-4">
                Outpatient Booking & Live Queue Engine
              </p>
              <h1
                className="font-display font-bold text-foreground tracking-tight leading-[1.05] mb-5"
                style={{ fontSize: 'clamp(2.5rem, 4.6vw, 3.85rem)', textWrap: 'balance' }}
              >
                Know your turn before you leave home.
              </h1>
              <p className="text-base sm:text-lg text-muted-foreground leading-relaxed max-w-xl mb-8">
                Book a doctor slot or join a live token queue in seconds. Track what number the
                clinic is serving right now—so you step in right on time, not an hour early.
              </p>
              <div className="flex flex-wrap items-center gap-3.5">
                <Link
                  to="/clinics"
                  className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 transition-opacity shadow-soft whitespace-nowrap"
                >
                  Book an appointment
                  <ArrowRight className="w-4 h-4" />
                </Link>
                {isPatientSession ? (
                  <Link
                    to="/app/visits"
                    className="inline-flex items-center gap-2 px-5 py-3.5 text-sm font-semibold text-foreground bg-card border border-border rounded-xl hover:bg-muted transition-colors whitespace-nowrap"
                  >
                    My Visits & Queue
                  </Link>
                ) : (
                  <Link
                    to="/auth?as=clinic"
                    className="inline-flex items-center gap-2 px-5 py-3.5 text-sm font-semibold text-foreground bg-card border border-border rounded-xl hover:bg-muted transition-colors whitespace-nowrap"
                  >
                    List your clinic
                  </Link>
                )}
              </div>
            </div>

            {/* Dark Botanical Live Queue Preview Ticket Card */}
            <div className="bg-ink text-ink-foreground rounded-3xl p-6 sm:p-7 shadow-lift border border-white/10">
              <div className="flex items-start justify-between gap-4 pb-5 border-b border-white/10">
                <div>
                  <p className="text-xs uppercase tracking-wider text-ink-foreground/65">
                    Live Queue Preview
                  </p>
                  <p className="font-display text-lg font-semibold text-ink-foreground mt-1">
                    Dr. Ananya Deshmukh · General Medicine
                  </p>
                </div>
                <span className="text-xs font-mono text-ink-foreground/75 shrink-0">
                  Edappally, Kochi
                </span>
              </div>

              <div className="grid grid-cols-2 gap-4 my-5">
                <div className="bg-white/10 rounded-2xl p-4 sm:p-5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-foreground/70">
                    Now Serving
                  </p>
                  <p className="font-display font-mono tabular-nums text-4xl sm:text-5xl font-bold text-ink-foreground mt-2">
                    #09
                  </p>
                  <p className="text-xs text-ink-foreground/65 mt-2">Consultation room 2</p>
                </div>

                <div className="bg-token text-token-foreground rounded-2xl p-4 sm:p-5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-token-foreground/75">
                    Your Token
                  </p>
                  <p className="font-display font-mono tabular-nums text-4xl sm:text-5xl font-bold mt-2">
                    #15
                  </p>
                  <p className="text-xs font-mono tabular-nums font-medium mt-2">est. 11:40 am</p>
                </div>
              </div>

              <div className="pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-foreground/80 font-mono tabular-nums">
                <span>6 patients ahead of you</span>
                <span>about 48 minutes</span>
              </div>
            </div>
          </div>

          {/* 3-Card Feature Row */}
          <div className="mt-14 grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="rounded-2xl border border-border bg-card p-6 shadow-soft">
              <div className="w-10 h-10 rounded-xl bg-secondary text-secondary-foreground flex items-center justify-center mb-4">
                <CalendarCheck2 className="w-5 h-5" />
              </div>
              <h2 className="font-display text-lg font-semibold text-foreground">
                Slots or tokens
              </h2>
              <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
                Pick a fixed consultation time slot or claim the next live queue token—always in
                sync with clinic availability.
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-6 shadow-soft">
              <div className="w-10 h-10 rounded-xl bg-secondary text-secondary-foreground flex items-center justify-center mb-4">
                <Clock className="w-5 h-5" />
              </div>
              <h2 className="font-display text-lg font-semibold text-foreground">Live queue</h2>
              <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
                Watch the active token number move in real time and arrive right before your turn
                instead of waiting in crowded lobbies.
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-6 shadow-soft">
              <div className="w-10 h-10 rounded-xl bg-secondary text-secondary-foreground flex items-center justify-center mb-4">
                <FileCheck2 className="w-5 h-5" />
              </div>
              <h2 className="font-display text-lg font-semibold text-foreground">One record</h2>
              <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
                Family profiles, visit notes, prescriptions, and GST-compliant clinic invoices all
                live cleanly under one patient account.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Live / Featured Clinics Directory Preview */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-14">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
              Verified Outpatient Clinics
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              Browse verified clinics, check open doctor sessions, and reserve your visit.
            </p>
          </div>
          <Link
            to="/clinics"
            className="text-sm font-semibold text-primary hover:underline underline-offset-4 whitespace-nowrap"
          >
            View all clinics →
          </Link>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="bg-card border border-border rounded-2xl p-5 animate-pulse shadow-soft"
              >
                <div className="aspect-[4/3] bg-muted rounded-xl mb-4" />
                <div className="h-5 bg-muted rounded w-2/3 mb-2" />
                <div className="h-4 bg-muted rounded w-1/2" />
              </div>
            ))}
          </div>
        ) : liveClinics.length > 0 ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {paginatedClinics.map((clinic) => {
                const gState = readGoogleState(clinic.placeId);
                return (
                  <Link
                    key={clinic.id}
                    to={`/c/${clinic.slug}`}
                    className="group bg-card border border-border rounded-2xl overflow-hidden shadow-soft hover:border-primary/60 transition-all flex flex-col"
                  >
                    <div className="relative aspect-[4/3] bg-muted overflow-hidden">
                      <ClinicPhotoCarousel
                        imageKey={clinic.imageKey}
            photoUrls={clinic.photoUrls}
                        alt={clinic.name}
                        googlePhotos={gState?.photos}
                        compact
                        imgClassName="group-hover:scale-[1.02] transition-transform duration-200"
                      />
                    </div>
                    <div className="p-5 flex-1 flex flex-col justify-between">
                      <div>
                        <p className="text-xs text-muted-foreground mb-1">
                          {clinic.city} · {clinic.area || 'Outpatient'} ·{' '}
                          {clinic.isClaimed === false ? (
                            <span className="text-warning font-medium">Unclaimed (public info)</span>
                          ) : (
                            'Verified'
                          )}
                        </p>
                        <h3 className="font-display text-lg font-semibold text-foreground group-hover:text-primary transition-colors">
                          {clinic.name}
                        </h3>
                        {(platformRatings[clinic.id]?.count > 0 || clinic.placeId) && (
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                            {platformRatings[clinic.id]?.count > 0 && (
                              <PlatformRatingInline
                                avg={platformRatings[clinic.id].avg}
                                count={platformRatings[clinic.id].count}
                                showLabel
                              />
                            )}
                            {clinic.placeId && (
                              <GoogleRatingRevealButton
                                placeId={clinic.placeId}
                                mapsFallbackUrl={buildGoogleMapsDirectionsUrl(clinic)}
                                compact
                                onLoaded={() => setGoogleTick((t) => t + 1)}
                              />
                            )}
                          </div>
                        )}
                        <p className="text-sm text-muted-foreground mt-1.5 line-clamp-2">
                          {clinic.specialties.join(' · ')}
                        </p>
                      </div>
                      <div className="mt-4 pt-3 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1 truncate">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          {clinic.address}
                        </span>
                        <span
                          className={`font-semibold shrink-0 ml-2 ${
                            clinic.isClaimed === false ? 'text-warning' : 'text-primary'
                          }`}
                        >
                          {clinic.isClaimed === false ? 'Request →' : 'Book →'}
                        </span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>

            <PaginationControls
              totalItems={liveClinics.length}
              page={page}
              pageSize={HOME_PAGE_SIZE}
              onPageChange={setPage}
            />
          </div>
        ) : (
          <div className="space-y-6">
            <div className="bg-card border border-border rounded-2xl p-6 shadow-soft flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-foreground">
                  No verified clinics published yet
                </h3>
                <p className="text-sm text-muted-foreground mt-1">
                  {isPatientSession
                    ? 'Verified clinics will appear here as soon as healthcare providers publish their schedules.'
                    : 'Sign in as a Clinic & Organization to register a clinic in the directory.'}
                </p>
              </div>
              {isPatientSession ? (
                <Link
                  to="/clinics"
                  className="px-4 py-2.5 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
                >
                  Check Directory
                </Link>
              ) : (
                <Link
                  to="/auth?as=clinic"
                  className="px-4 py-2.5 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
                >
                  Open Clinic Setup
                </Link>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Capabilities Band */}
      {!isPatientSession && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-14 border-t border-border">
          <div className="max-w-2xl mb-10">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
              Built for Indian outpatient clinics
            </h2>
            <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
              Whether a patient books from home or walks up to the front desk, both paths write to
              the same session state—eliminating double bookings and crowded waiting rooms.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-card border border-border rounded-2xl p-6 shadow-soft">
              <h3 className="font-display text-base font-semibold text-foreground mb-2">
                01 · Reception & Doctor Queues
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Manage check-ins, walk-in reserves, call-next token progression, skip-to-end,
                no-shows, and clinical notes shared directly with patients.
              </p>
            </div>
            <div className="bg-card border border-border rounded-2xl p-6 shadow-soft">
              <h3 className="font-display text-base font-semibold text-foreground mb-2">
                02 · Family Profiles & GST Billing
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Book for parents, spouse, or children from one account. Issue sequential GST
                invoices with UPI, Cash, and Card tracking.
              </p>
            </div>
            <div className="bg-card border border-border rounded-2xl p-6 shadow-soft">
              <h3 className="font-display text-base font-semibold text-foreground mb-2">
                03 · WhatsApp Bot (Phase 2)
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed mb-3">
                Meta Cloud API Embedded Signup and utility template flows are scoped for clinic
                workspaces ready to link their Business number.
              </p>
              <Link
                to="/auth?as=clinic"
                className="text-sm font-semibold text-primary hover:underline underline-offset-4"
              >
                Sign in as Clinic →
              </Link>
            </div>
          </div>
        </section>
      )}

      <footer className="border-t border-border bg-card/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <BrandLogo size="sm" />
            <span className="font-sans font-normal text-muted-foreground">
              · Outpatient Booking & Queue Platform
            </span>
          </div>
          <div className="flex items-center gap-6">
            <Link to="/clinics" className="hover:text-foreground transition-colors">
              Find Clinics
            </Link>
            {isPatientSession ? (
              <>
                <Link to="/app/visits" className="hover:text-foreground transition-colors">
                  My Visits
                </Link>
                <Link to="/app/family" className="hover:text-foreground transition-colors">
                  Family Profiles
                </Link>
                <Link to="/app/invoices" className="hover:text-foreground transition-colors">
                  My Invoices
                </Link>
              </>
            ) : (
              <>
                <Link to="/auth?as=patient" className="hover:text-foreground transition-colors">
                  Patient Sign In
                </Link>
                <Link to="/auth?as=clinic" className="hover:text-foreground transition-colors">
                  Clinic & Organization
                </Link>
              </>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
