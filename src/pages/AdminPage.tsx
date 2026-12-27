import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, RefreshCw, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { camelize } from '../lib/mappers';
import { formatDateTimeIST } from '../lib/bookingEngine';
import { useAuth } from '../context/AuthContext';
import { REPORT_ISSUE_LABELS } from '../components/ClinicClaimReportDialogs';
import { isMissingInterestTableError } from '../components/BookingInterestDialog';
import { AdminInterestAnalytics } from '../components/AdminInterestAnalytics';
import {
  AdminPaginationBar,
  ContactEmailCell,
  FilterToggleChip,
} from '../components/AdminTableControls';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import type { Clinic, ClinicBookingInterest, ClinicClaim, ClinicReport } from '../types/clinicq';

type VerificationFilter = 'verified' | 'pending' | 'rejected';
type OwnershipFilter = 'claimed' | 'unclaimed';
type ClaimStatusFilter = 'pending' | 'approved' | 'rejected';
type ReportStatusFilter = 'open' | 'resolved' | 'dismissed';

interface ContactProfile {
  id: string;
  email: string;
  fullName: string;
}

function isMissingTableOrFnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  return (
    e.code === '42P01' ||
    e.code === 'PGRST205' ||
    e.code === '42883' ||
    Boolean(e.message && /clinic_claims|clinic_reports|is_claimed/.test(e.message))
  );
}

function toggleInList<T extends string>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

async function fetchAllClinics(): Promise<Clinic[]> {
  const pageSize = 1000;
  const maxRows = 5000;
  const all: Clinic[] = [];
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const { data, error } = await supabase
      .from('clinics')
      .select('*')
      .order('created_at', { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    const rows = (data ?? []).map((r) => camelize<Clinic>(r));
    all.push(...rows);
    if (rows.length < pageSize) break;
  }
  return all;
}

async function fetchProfilesByIds(ids: string[]): Promise<Record<string, ContactProfile>> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  const map: Record<string, ContactProfile> = {};
  const chunkSize = 200;
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const chunk = uniqueIds.slice(i, i + chunkSize);
    const { data, error } = await supabase
      .from('profiles')
      .select('id, email, full_name')
      .in('id', chunk);
    if (error) throw error;
    for (const row of data ?? []) {
      map[row.id] = {
        id: row.id,
        email: row.email || '',
        fullName: row.full_name || '',
      };
    }
  }
  return map;
}

export function AdminPage() {
  const { user, authReady, isPlatformAdmin, signInWithGoogle } = useAuth();
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [claims, setClaims] = useState<ClinicClaim[]>([]);
  const [reports, setReports] = useState<ClinicReport[]>([]);
  const [interestRows, setInterestRows] = useState<ClinicBookingInterest[]>([]);
  const [profilesById, setProfilesById] = useState<Record<string, ContactProfile>>({});
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [interestMigrationMissing, setInterestMigrationMissing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  // Clinics filters & pagination
  const [clinicSearch, setClinicSearch] = useState('');
  const [verificationFilters, setVerificationFilters] = useState<VerificationFilter[]>([]);
  const [ownershipFilters, setOwnershipFilters] = useState<OwnershipFilter[]>([]);
  const [clinicPage, setClinicPage] = useState(1);
  const [clinicPageSize, setClinicPageSize] = useState(10);

  // Claim requests filters & pagination
  const [claimSearch, setClaimSearch] = useState('');
  const [claimStatusFilters, setClaimStatusFilters] = useState<ClaimStatusFilter[]>([]);
  const [claimPage, setClaimPage] = useState(1);
  const [claimPageSize, setClaimPageSize] = useState(10);

  // Reports filters & pagination
  const [reportSearch, setReportSearch] = useState('');
  const [reportStatusFilters, setReportStatusFilters] = useState<ReportStatusFilter[]>([]);
  const [reportPage, setReportPage] = useState(1);
  const [reportPageSize, setReportPageSize] = useState(10);

  const loadAll = useCallback(async () => {
    if (!isPlatformAdmin) return;
    setLoading(true);
    setMsg('');
    try {
      const [loadedClinics, claimsRes, reportsRes, interestRes] = await Promise.all([
        fetchAllClinics(),
        supabase
          .from('clinic_claims')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(1000),
        supabase
          .from('clinic_reports')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(1000),
        supabase
          .from('clinic_booking_interest')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(2000),
      ]);

      setClinics(loadedClinics);

      let loadedClaims: ClinicClaim[] = [];
      let loadedReports: ClinicReport[] = [];
      let loadedInterest: ClinicBookingInterest[] = [];

      if (isMissingTableOrFnError(claimsRes.error) || isMissingTableOrFnError(reportsRes.error)) {
        setMigrationMissing(true);
      } else {
        setMigrationMissing(false);
        if (claimsRes.error) throw claimsRes.error;
        if (reportsRes.error) throw reportsRes.error;
        loadedClaims = camelize<ClinicClaim[]>(claimsRes.data ?? []);
        loadedReports = camelize<ClinicReport[]>(reportsRes.data ?? []);
      }

      if (isMissingInterestTableError(interestRes.error)) {
        setInterestMigrationMissing(true);
      } else {
        setInterestMigrationMissing(false);
        if (interestRes.error) throw interestRes.error;
        loadedInterest = camelize<ClinicBookingInterest[]>(interestRes.data ?? []);
      }

      setClaims(loadedClaims);
      setReports(loadedReports);
      setInterestRows(loadedInterest);

      const profileIds = [
        ...loadedClinics.map((c) => c.ownerId),
        ...loadedClaims.map((c) => c.userId),
        ...loadedReports.map((r) => r.userId || ''),
        ...loadedInterest.map((i) => i.userId || ''),
      ];
      try {
        const profilesMap = await fetchProfilesByIds(profileIds);
        setProfilesById(profilesMap);
      } catch {
        // Non-fatal: table still works without contact profile lookup
        setProfilesById({});
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to load admin data.');
    } finally {
      setLoading(false);
    }
  }, [isPlatformAdmin]);

  useEffect(() => {
    if (authReady && isPlatformAdmin) {
      void loadAll();
    }
  }, [authReady, isPlatformAdmin, loadAll]);

  // Reset pagination whenever filters/search change
  useEffect(() => {
    setClinicPage(1);
  }, [clinicSearch, verificationFilters, ownershipFilters, clinicPageSize]);

  useEffect(() => {
    setClaimPage(1);
  }, [claimSearch, claimStatusFilters, claimPageSize]);

  useEffect(() => {
    setReportPage(1);
  }, [reportSearch, reportStatusFilters, reportPageSize]);

  const clinicNameById = useCallback(
    (id: string) => clinics.find((c) => c.id === id)?.name || id,
    [clinics]
  );

  // Clinics counts & filtering
  const clinicCounts = useMemo(() => {
    let verified = 0;
    let pending = 0;
    let rejected = 0;
    let claimed = 0;
    let unclaimed = 0;
    for (const c of clinics) {
      if (c.verificationStatus === 'verified') verified++;
      else if (c.verificationStatus === 'pending') pending++;
      else if (c.verificationStatus === 'rejected') rejected++;
      if (c.isClaimed === false) unclaimed++;
      else claimed++;
    }
    return { verified, pending, rejected, claimed, unclaimed };
  }, [clinics]);

  const interestCountsByClinic = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const row of interestRows) {
      counts[row.clinicId] = (counts[row.clinicId] || 0) + 1;
    }
    return counts;
  }, [interestRows]);

  const filteredClinics = useMemo(() => {
    const q = clinicSearch.trim().toLowerCase();
    return clinics.filter((c) => {
      if (verificationFilters.length > 0 && !verificationFilters.includes(c.verificationStatus)) {
        return false;
      }
      const ownershipKey: OwnershipFilter = c.isClaimed === false ? 'unclaimed' : 'claimed';
      if (ownershipFilters.length > 0 && !ownershipFilters.includes(ownershipKey)) {
        return false;
      }
      if (!q) return true;
      const owner = profilesById[c.ownerId];
      const haystack = [
        c.name,
        c.address,
        c.city,
        c.area || '',
        c.phone,
        owner?.fullName || '',
        owner?.email || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [clinics, verificationFilters, ownershipFilters, clinicSearch, profilesById]);

  const paginatedClinics = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredClinics.length / clinicPageSize));
    const safePage = Math.min(clinicPage, totalPages);
    const start = (safePage - 1) * clinicPageSize;
    return filteredClinics.slice(start, start + clinicPageSize);
  }, [filteredClinics, clinicPage, clinicPageSize]);

  // Claims counts & filtering
  const claimCounts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const clm of claims) {
      if (clm.status === 'pending') pending++;
      else if (clm.status === 'approved') approved++;
      else if (clm.status === 'rejected') rejected++;
    }
    return { pending, approved, rejected };
  }, [claims]);

  const filteredClaims = useMemo(() => {
    const q = claimSearch.trim().toLowerCase();
    return claims.filter((clm) => {
      if (claimStatusFilters.length > 0 && !claimStatusFilters.includes(clm.status)) {
        return false;
      }
      if (!q) return true;
      const email = clm.requesterEmail || profilesById[clm.userId]?.email || '';
      const haystack = [
        clinicNameById(clm.clinicId),
        clm.requesterName,
        email,
        clm.requesterPhone,
        clm.roleAtClinic,
        clm.notes || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [claims, claimStatusFilters, claimSearch, profilesById, clinicNameById]);

  const paginatedClaims = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredClaims.length / claimPageSize));
    const safePage = Math.min(claimPage, totalPages);
    const start = (safePage - 1) * claimPageSize;
    return filteredClaims.slice(start, start + claimPageSize);
  }, [filteredClaims, claimPage, claimPageSize]);

  // Reports counts & filtering
  const reportCounts = useMemo(() => {
    let open = 0;
    let resolved = 0;
    let dismissed = 0;
    for (const rpt of reports) {
      if (rpt.status === 'open') open++;
      else if (rpt.status === 'resolved') resolved++;
      else if (rpt.status === 'dismissed') dismissed++;
    }
    return { open, resolved, dismissed };
  }, [reports]);

  const filteredReports = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    return reports.filter((rpt) => {
      if (reportStatusFilters.length > 0 && !reportStatusFilters.includes(rpt.status)) {
        return false;
      }
      if (!q) return true;
      const profileEmail = rpt.userId ? profilesById[rpt.userId]?.email || '' : '';
      const haystack = [
        clinicNameById(rpt.clinicId),
        REPORT_ISSUE_LABELS[rpt.issueType] || rpt.issueType,
        rpt.details,
        rpt.reporterName || '',
        rpt.reporterContact || '',
        profileEmail,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [reports, reportStatusFilters, reportSearch, profilesById, clinicNameById]);

  const paginatedReports = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredReports.length / reportPageSize));
    const safePage = Math.min(reportPage, totalPages);
    const start = (safePage - 1) * reportPageSize;
    return filteredReports.slice(start, start + reportPageSize);
  }, [filteredReports, reportPage, reportPageSize]);

  const handleVerify = async (clinicId: string, status: 'verified' | 'rejected') => {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_set_clinic_verification', {
        p_clinic: clinicId,
        p_status: status,
      });
      if (error) throw new Error(error.message);
      const text = `Clinic ${status}.`;
      setMsg(text);
      toast.success(text);
      await loadAll();
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Update failed.';
      setMsg(text);
      toast.error(text);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleClaimed = async (clinicId: string, nextClaimed: boolean) => {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_set_clinic_claimed', {
        p_clinic: clinicId,
        p_claimed: nextClaimed,
      });
      if (error) throw new Error(error.message);
      const text = nextClaimed
        ? 'Clinic marked as Claimed (owner-managed).'
        : 'Clinic marked as Unclaimed (public listing).';
      setMsg(text);
      toast.success(text);
      await loadAll();
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Unable to update claimed status.';
      setMsg(text);
      toast.error(text);
    } finally {
      setBusy(false);
    }
  };

  const handleReviewClaim = async (claimId: string, status: 'approved' | 'rejected') => {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_review_clinic_claim', {
        p_claim: claimId,
        p_status: status,
      });
      if (error) throw new Error(error.message);
      const text =
        status === 'approved'
          ? 'Claim approved! Ownership transferred and clinic verified.'
          : 'Claim request rejected.';
      setMsg(text);
      toast.success(text);
      await loadAll();
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Unable to review claim.';
      setMsg(text);
      toast.error(text);
    } finally {
      setBusy(false);
    }
  };

  const handleResolveReport = async (reportId: string, status: 'resolved' | 'dismissed') => {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_resolve_clinic_report', {
        p_report: reportId,
        p_status: status,
      });
      if (error) throw new Error(error.message);
      const text = status === 'resolved' ? 'Report marked resolved.' : 'Report dismissed.';
      setMsg(text);
      toast.success(text);
      await loadAll();
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Unable to update report.';
      setMsg(text);
      toast.error(text);
    } finally {
      setBusy(false);
    }
  };

  if (!authReady) return null;

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-card border border-border rounded-3xl p-8 shadow-soft">
          <h1 className="font-display text-2xl font-bold text-foreground mb-2">
            Platform Admin Console
          </h1>
          <p className="text-sm text-muted-foreground mb-6">
            Sign in with an authorized platform administrator account to verify clinics, review
            ownership claims, and resolve edit reports.
          </p>
          <button
            type="button"
            onClick={() => signInWithGoogle({ portalMode: 'clinic' })}
            className="px-5 py-2.5 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer"
          >
            Sign In with Google
          </button>
        </div>
      </div>
    );
  }

  if (!isPlatformAdmin) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-card border border-border rounded-3xl p-8 shadow-soft">
          <h1 className="font-display text-2xl font-bold text-foreground mb-2">
            Platform Admin Access Required
          </h1>
          <p className="text-sm text-muted-foreground">
            Your account ({user.email}) does not hold platform admin privileges.
          </p>
        </div>
      </div>
    );
  }

  const hasClinicFilters =
    clinicSearch.trim() !== '' || verificationFilters.length > 0 || ownershipFilters.length > 0;
  const hasClaimFilters = claimSearch.trim() !== '' || claimStatusFilters.length > 0;
  const hasReportFilters = reportSearch.trim() !== '' || reportStatusFilters.length > 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary mb-1">
            Platform Governance
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
            Clinic Verification, Claims &amp; Reports
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Verify clinics, mark scraped listings as unclaimed, approve owner claim requests, and
            resolve wrong-info reports.
          </p>
        </div>
        <button
          type="button"
          disabled={loading || busy}
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-foreground bg-card border border-border rounded-xl hover:bg-muted cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {migrationMissing && (
        <p className="text-xs font-medium text-foreground bg-warning/10 border border-warning/30 rounded-xl p-3">
          Run migration{' '}
          <span className="font-mono font-semibold">0008_clinic_claims_and_reports.sql</span> in
          your Supabase SQL Editor to enable unclaimed badges, claim requests, and edit reports.
        </p>
      )}

      {msg && (
        <p className="text-xs font-medium text-secondary-foreground bg-secondary border border-border rounded-xl p-3">
          {msg}
        </p>
      )}

      <Tabs defaultValue="clinics" className="space-y-5">
        <TabsList>
          <TabsTrigger value="clinics">Clinics ({clinics.length})</TabsTrigger>
          <TabsTrigger value="interest">
            Booking Interest ({interestRows.length})
          </TabsTrigger>
          <TabsTrigger value="claims">Claim Requests ({claimCounts.pending})</TabsTrigger>
          <TabsTrigger value="reports">Wrong-Info Reports ({reportCounts.open})</TabsTrigger>
        </TabsList>

        {/* Clinics Tab */}
        <TabsContent value="clinics">
          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-soft">
            {/* Multi-select filter & search toolbar */}
            <div className="p-4 border-b border-border space-y-3 bg-muted/20">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={clinicSearch}
                    onChange={(e) => setClinicSearch(e.target.value)}
                    placeholder="Search clinic, city, phone, owner name, or email..."
                    className="w-full h-9 pl-8 pr-3 text-xs bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
                {hasClinicFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setClinicSearch('');
                      setVerificationFilters([]);
                      setOwnershipFilters([]);
                    }}
                    className="self-start sm:self-auto inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Clear filters
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mr-1">
                  Status:
                </span>
                <FilterToggleChip
                  label="Verified"
                  count={clinicCounts.verified}
                  tone="success"
                  active={verificationFilters.includes('verified')}
                  onClick={() =>
                    setVerificationFilters((prev) => toggleInList(prev, 'verified'))
                  }
                />
                <FilterToggleChip
                  label="Pending"
                  count={clinicCounts.pending}
                  tone="warning"
                  active={verificationFilters.includes('pending')}
                  onClick={() =>
                    setVerificationFilters((prev) => toggleInList(prev, 'pending'))
                  }
                />
                <FilterToggleChip
                  label="Rejected"
                  count={clinicCounts.rejected}
                  tone="destructive"
                  active={verificationFilters.includes('rejected')}
                  onClick={() =>
                    setVerificationFilters((prev) => toggleInList(prev, 'rejected'))
                  }
                />

                <span className="text-border hidden sm:inline mx-1">|</span>

                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mr-1">
                  Ownership:
                </span>
                <FilterToggleChip
                  label="Claimed"
                  count={clinicCounts.claimed}
                  active={ownershipFilters.includes('claimed')}
                  onClick={() => setOwnershipFilters((prev) => toggleInList(prev, 'claimed'))}
                />
                <FilterToggleChip
                  label="Unclaimed"
                  count={clinicCounts.unclaimed}
                  tone="warning"
                  active={ownershipFilters.includes('unclaimed')}
                  onClick={() => setOwnershipFilters((prev) => toggleInList(prev, 'unclaimed'))}
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              {loading ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  Loading clinics...
                </div>
              ) : paginatedClinics.length === 0 ? (
                <div className="p-10 text-center text-sm text-muted-foreground">
                  {clinics.length === 0
                    ? 'No clinics registered yet.'
                    : 'No clinics match the selected filters.'}
                </div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-muted border-b border-border text-xs text-muted-foreground">
                    <tr>
                      <th className="text-left font-medium py-3 px-4">Clinic</th>
                      <th className="text-left font-medium py-3 px-4">City &amp; Phone</th>
                      <th className="text-left font-medium py-3 px-4">Owner Contact</th>
                      <th className="text-left font-medium py-3 px-4">Status</th>
                      <th className="text-left font-medium py-3 px-4">Ownership</th>
                      <th className="text-right font-medium py-3 px-4">Interest</th>
                      <th className="text-right font-medium py-3 px-4">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {paginatedClinics.map((c) => {
                      const isClaimed = c.isClaimed !== false;
                      const owner = profilesById[c.ownerId];
                      const interestCount = interestCountsByClinic[c.id] || 0;
                      return (
                        <tr key={c.id} className="hover:bg-muted/40">
                          <td className="py-3 px-4 min-w-[200px]">
                            <p className="font-semibold text-foreground">{c.name}</p>
                            <p className="text-xs text-muted-foreground line-clamp-1">
                              {c.address}
                            </p>
                          </td>
                          <td className="py-3 px-4 text-xs text-muted-foreground whitespace-nowrap">
                            <p className="text-foreground font-medium">{c.city}</p>
                            <p className="font-mono">{c.phone}</p>
                          </td>
                          <td className="py-3 px-4 text-xs">
                            {owner?.fullName && (
                              <p className="text-foreground font-medium truncate max-w-[220px]">
                                {owner.fullName}
                              </p>
                            )}
                            <ContactEmailCell email={owner?.email} />
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`text-xs font-semibold ${
                                c.verificationStatus === 'verified'
                                  ? 'text-success'
                                  : c.verificationStatus === 'rejected'
                                  ? 'text-destructive'
                                  : 'text-warning'
                              }`}
                            >
                              {c.verificationStatus.toUpperCase()}
                            </span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-medium ${
                                isClaimed ? 'text-foreground' : 'text-warning'
                              }`}
                            >
                              {isClaimed ? (
                                <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                              ) : (
                                <ShieldAlert className="w-3.5 h-3.5 text-warning" />
                              )}
                              {isClaimed ? 'Claimed' : 'Unclaimed'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {interestCount > 0 ? (
                              <span className="font-mono tabular-nums text-xs font-semibold text-primary">
                                {interestCount}
                              </span>
                            ) : (
                              <span className="text-xs text-muted-foreground/60">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleVerify(c.id, 'verified')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-secondary-foreground bg-secondary border border-border rounded-lg hover:opacity-90 cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              Verify
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleVerify(c.id, 'rejected')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-destructive border border-destructive/25 rounded-lg hover:bg-destructive/10 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                              Reject
                            </button>
                            {!migrationMissing && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleToggleClaimed(c.id, !isClaimed)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-foreground border border-border rounded-lg hover:bg-muted cursor-pointer"
                              >
                                {isClaimed ? 'Mark Unclaimed' : 'Mark Claimed'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {!loading && (
              <AdminPaginationBar
                totalItems={filteredClinics.length}
                page={clinicPage}
                pageSize={clinicPageSize}
                onPageChange={setClinicPage}
                onPageSizeChange={setClinicPageSize}
              />
            )}
          </div>
        </TabsContent>

        {/* Ownership Claims Tab */}
        <TabsContent value="claims">
          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-soft">
            <div className="p-4 border-b border-border space-y-3 bg-muted/20">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={claimSearch}
                    onChange={(e) => setClaimSearch(e.target.value)}
                    placeholder="Search clinic, requester, email, phone, or notes..."
                    className="w-full h-9 pl-8 pr-3 text-xs bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
                {hasClaimFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setClaimSearch('');
                      setClaimStatusFilters([]);
                    }}
                    className="self-start sm:self-auto inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Clear filters
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mr-1">
                  Status:
                </span>
                <FilterToggleChip
                  label="Pending"
                  count={claimCounts.pending}
                  tone="warning"
                  active={claimStatusFilters.includes('pending')}
                  onClick={() =>
                    setClaimStatusFilters((prev) => toggleInList(prev, 'pending'))
                  }
                />
                <FilterToggleChip
                  label="Approved"
                  count={claimCounts.approved}
                  tone="success"
                  active={claimStatusFilters.includes('approved')}
                  onClick={() =>
                    setClaimStatusFilters((prev) => toggleInList(prev, 'approved'))
                  }
                />
                <FilterToggleChip
                  label="Rejected"
                  count={claimCounts.rejected}
                  tone="destructive"
                  active={claimStatusFilters.includes('rejected')}
                  onClick={() =>
                    setClaimStatusFilters((prev) => toggleInList(prev, 'rejected'))
                  }
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              {paginatedClaims.length === 0 ? (
                <div className="p-10 text-center space-y-1.5">
                  <p className="text-sm font-medium text-foreground">
                    {claims.length === 0
                      ? 'No clinic claim requests yet.'
                      : 'No claim requests match the selected filters.'}
                  </p>
                  {claims.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      Requesters must open an unclaimed clinic page, sign in, and submit the Claim
                      This Clinic form for requests to appear here.
                    </p>
                  )}
                </div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-muted border-b border-border text-xs text-muted-foreground">
                    <tr>
                      <th className="text-left font-medium py-3 px-4">Clinic</th>
                      <th className="text-left font-medium py-3 px-4">Requester</th>
                      <th className="text-left font-medium py-3 px-4">Email</th>
                      <th className="text-left font-medium py-3 px-4">Notes</th>
                      <th className="text-left font-medium py-3 px-4">Status</th>
                      <th className="text-right font-medium py-3 px-4">Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {paginatedClaims.map((clm) => {
                      const email = clm.requesterEmail || profilesById[clm.userId]?.email || '';
                      return (
                        <tr key={clm.id} className="hover:bg-muted/40 align-top">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-foreground">
                              {clinicNameById(clm.clinicId)}
                            </p>
                            {clm.createdAt && (
                              <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
                                {formatDateTimeIST(clm.createdAt)}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <p className="font-semibold text-foreground">{clm.requesterName}</p>
                            <p className="text-muted-foreground">{clm.roleAtClinic}</p>
                            <p className="font-mono text-muted-foreground">{clm.requesterPhone}</p>
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <ContactEmailCell email={email} />
                          </td>
                          <td className="py-3 px-4 text-xs text-muted-foreground max-w-xs whitespace-pre-line">
                            {clm.notes || '—'}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`text-xs font-semibold uppercase ${
                                clm.status === 'approved'
                                  ? 'text-success'
                                  : clm.status === 'rejected'
                                  ? 'text-destructive'
                                  : 'text-warning'
                              }`}
                            >
                              {clm.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                            {clm.status === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleReviewClaim(clm.id, 'approved')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-secondary-foreground bg-secondary border border-border rounded-lg hover:opacity-90 cursor-pointer"
                                >
                                  <Check className="w-3 h-3" />
                                  Approve &amp; Transfer
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleReviewClaim(clm.id, 'rejected')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-destructive border border-destructive/25 rounded-lg hover:bg-destructive/10 cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                  Reject
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <AdminPaginationBar
              totalItems={filteredClaims.length}
              page={claimPage}
              pageSize={claimPageSize}
              onPageChange={setClaimPage}
              onPageSizeChange={setClaimPageSize}
            />
          </div>
        </TabsContent>

        {/* Wrong-Info Reports Tab */}
        <TabsContent value="reports">
          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-soft">
            <div className="p-4 border-b border-border space-y-3 bg-muted/20">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={reportSearch}
                    onChange={(e) => setReportSearch(e.target.value)}
                    placeholder="Search clinic, issue, details, reporter, or email..."
                    className="w-full h-9 pl-8 pr-3 text-xs bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
                {hasReportFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setReportSearch('');
                      setReportStatusFilters([]);
                    }}
                    className="self-start sm:self-auto inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Clear filters
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mr-1">
                  Status:
                </span>
                <FilterToggleChip
                  label="Open"
                  count={reportCounts.open}
                  tone="warning"
                  active={reportStatusFilters.includes('open')}
                  onClick={() =>
                    setReportStatusFilters((prev) => toggleInList(prev, 'open'))
                  }
                />
                <FilterToggleChip
                  label="Resolved"
                  count={reportCounts.resolved}
                  tone="success"
                  active={reportStatusFilters.includes('resolved')}
                  onClick={() =>
                    setReportStatusFilters((prev) => toggleInList(prev, 'resolved'))
                  }
                />
                <FilterToggleChip
                  label="Dismissed"
                  count={reportCounts.dismissed}
                  active={reportStatusFilters.includes('dismissed')}
                  onClick={() =>
                    setReportStatusFilters((prev) => toggleInList(prev, 'dismissed'))
                  }
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              {paginatedReports.length === 0 ? (
                <div className="p-10 text-center text-sm text-muted-foreground">
                  {reports.length === 0
                    ? 'No wrong-info reports submitted yet.'
                    : 'No reports match the selected filters.'}
                </div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-muted border-b border-border text-xs text-muted-foreground">
                    <tr>
                      <th className="text-left font-medium py-3 px-4">Clinic</th>
                      <th className="text-left font-medium py-3 px-4">Issue</th>
                      <th className="text-left font-medium py-3 px-4">Details</th>
                      <th className="text-left font-medium py-3 px-4">Reporter &amp; Contact</th>
                      <th className="text-left font-medium py-3 px-4">Status</th>
                      <th className="text-right font-medium py-3 px-4">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {paginatedReports.map((rpt) => {
                      const profileEmail = rpt.userId ? profilesById[rpt.userId]?.email || '' : '';
                      const contact = rpt.reporterContact?.trim() || '';
                      const contactIsEmail = contact.includes('@');
                      return (
                        <tr key={rpt.id} className="hover:bg-muted/40 align-top">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-foreground">
                              {clinicNameById(rpt.clinicId)}
                            </p>
                            {rpt.createdAt && (
                              <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
                                {formatDateTimeIST(rpt.createdAt)}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium text-foreground">
                            {REPORT_ISSUE_LABELS[rpt.issueType] || rpt.issueType}
                          </td>
                          <td className="py-3 px-4 text-xs text-muted-foreground max-w-xs whitespace-pre-line">
                            {rpt.details}
                          </td>
                          <td className="py-3 px-4 text-xs text-muted-foreground space-y-0.5">
                            <p className="text-foreground font-medium">
                              {rpt.reporterName || 'Anonymous'}
                            </p>
                            {contactIsEmail ? (
                              <ContactEmailCell email={contact} />
                            ) : (
                              <>
                                {contact && <p className="font-mono">{contact}</p>}
                                {profileEmail && <ContactEmailCell email={profileEmail} />}
                              </>
                            )}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`text-xs font-semibold uppercase ${
                                rpt.status === 'resolved'
                                  ? 'text-success'
                                  : rpt.status === 'dismissed'
                                  ? 'text-muted-foreground'
                                  : 'text-warning'
                              }`}
                            >
                              {rpt.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                            {rpt.status === 'open' && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleResolveReport(rpt.id, 'resolved')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-secondary-foreground bg-secondary border border-border rounded-lg hover:opacity-90 cursor-pointer"
                                >
                                  <Check className="w-3 h-3" />
                                  Resolve
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleResolveReport(rpt.id, 'dismissed')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-muted-foreground border border-border rounded-lg hover:bg-muted cursor-pointer"
                                >
                                  Dismiss
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <AdminPaginationBar
              totalItems={filteredReports.length}
              page={reportPage}
              pageSize={reportPageSize}
              onPageChange={setReportPage}
              onPageSizeChange={setReportPageSize}
            />
          </div>
        </TabsContent>

        {/* Online Booking Interest Analytics Tab */}
        <TabsContent value="interest">
          <AdminInterestAnalytics
            clinics={clinics}
            interestRows={interestRows}
            profilesById={profilesById}
            migrationMissing={interestMigrationMissing}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
