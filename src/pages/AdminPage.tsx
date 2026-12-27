import { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { camelize } from '../lib/mappers';
import { formatDateTimeIST } from '../lib/bookingEngine';
import { useAuth } from '../context/AuthContext';
import { REPORT_ISSUE_LABELS } from '../components/ClinicClaimReportDialogs';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import type { Clinic, ClinicClaim, ClinicReport } from '../types/clinicq';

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

export function AdminPage() {
  const { user, authReady, isPlatformAdmin, signInWithGoogle } = useAuth();
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [claims, setClaims] = useState<ClinicClaim[]>([]);
  const [reports, setReports] = useState<ClinicReport[]>([]);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const loadAll = useCallback(async () => {
    if (!isPlatformAdmin) return;
    setLoading(true);
    try {
      const [clinicsRes, claimsRes, reportsRes] = await Promise.all([
        supabase
          .from('clinics')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200),
        supabase
          .from('clinic_claims')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),
        supabase
          .from('clinic_reports')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),
      ]);

      if (clinicsRes.error) throw clinicsRes.error;
      setClinics((clinicsRes.data ?? []).map((r) => camelize<Clinic>(r)));

      if (isMissingTableOrFnError(claimsRes.error) || isMissingTableOrFnError(reportsRes.error)) {
        setMigrationMissing(true);
        setClaims([]);
        setReports([]);
      } else {
        setMigrationMissing(false);
        if (claimsRes.error) throw claimsRes.error;
        if (reportsRes.error) throw reportsRes.error;
        setClaims(camelize<ClinicClaim[]>(claimsRes.data ?? []));
        setReports(camelize<ClinicReport[]>(reportsRes.data ?? []));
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

  const clinicNameById = (id: string) =>
    clinics.find((c) => c.id === id)?.name || id;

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

  const pendingClaimsCount = claims.filter((c) => c.status === 'pending').length;
  const openReportsCount = reports.filter((r) => r.status === 'open').length;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-6">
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
          Run migration <span className="font-mono font-semibold">0008_clinic_claims_and_reports.sql</span>{' '}
          in your Supabase SQL Editor to enable unclaimed badges, claim requests, and edit reports.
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
          <TabsTrigger value="claims">
            Claim Requests ({pendingClaimsCount})
          </TabsTrigger>
          <TabsTrigger value="reports">
            Wrong-Info Reports ({openReportsCount})
          </TabsTrigger>
        </TabsList>

        {/* Clinics Table */}
        <TabsContent value="clinics">
          <div className="bg-card border border-border rounded-2xl overflow-x-auto shadow-soft">
            {loading ? (
              <div className="p-8 text-center text-sm text-muted-foreground">Loading clinics...</div>
            ) : clinics.length === 0 ? (
              <div className="p-10 text-center text-sm text-muted-foreground">
                No clinics registered yet.
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-muted border-b border-border text-xs text-muted-foreground">
                  <tr>
                    <th className="text-left font-medium py-3 px-4">Clinic</th>
                    <th className="text-left font-medium py-3 px-4">City &amp; Phone</th>
                    <th className="text-left font-medium py-3 px-4">Status</th>
                    <th className="text-left font-medium py-3 px-4">Ownership</th>
                    <th className="text-right font-medium py-3 px-4">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {clinics.map((c) => {
                    const isClaimed = c.isClaimed !== false;
                    return (
                      <tr key={c.id} className="hover:bg-muted/40">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-foreground">{c.name}</p>
                          <p className="text-xs text-muted-foreground">{c.address}</p>
                        </td>
                        <td className="py-3 px-4 text-xs text-muted-foreground">
                          {c.city} · <span className="font-mono">{c.phone}</span>
                        </td>
                        <td className="py-3 px-4">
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
                        <td className="py-3 px-4">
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
        </TabsContent>

        {/* Ownership Claims Table */}
        <TabsContent value="claims">
          <div className="bg-card border border-border rounded-2xl overflow-x-auto shadow-soft">
            {claims.length === 0 ? (
              <div className="p-10 text-center space-y-1.5">
                <p className="text-sm font-medium text-foreground">No clinic claim requests yet.</p>
                <p className="text-xs text-muted-foreground">
                  Requesters must open an unclaimed clinic page, sign in, and submit the Claim This
                  Clinic form for requests to appear here.
                </p>
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-muted border-b border-border text-xs text-muted-foreground">
                  <tr>
                    <th className="text-left font-medium py-3 px-4">Clinic</th>
                    <th className="text-left font-medium py-3 px-4">Requester</th>
                    <th className="text-left font-medium py-3 px-4">Notes</th>
                    <th className="text-left font-medium py-3 px-4">Status</th>
                    <th className="text-right font-medium py-3 px-4">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {claims.map((clm) => (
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
                        {clm.requesterEmail && (
                          <p className="text-muted-foreground">{clm.requesterEmail}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-muted-foreground max-w-xs whitespace-pre-line">
                        {clm.notes || '—'}
                      </td>
                      <td className="py-3 px-4">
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
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </TabsContent>

        {/* Wrong-Info Reports Table */}
        <TabsContent value="reports">
          <div className="bg-card border border-border rounded-2xl overflow-x-auto shadow-soft">
            {reports.length === 0 ? (
              <div className="p-10 text-center text-sm text-muted-foreground">
                No wrong-info reports submitted yet.
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-muted border-b border-border text-xs text-muted-foreground">
                  <tr>
                    <th className="text-left font-medium py-3 px-4">Clinic</th>
                    <th className="text-left font-medium py-3 px-4">Issue</th>
                    <th className="text-left font-medium py-3 px-4">Details</th>
                    <th className="text-left font-medium py-3 px-4">Reporter</th>
                    <th className="text-left font-medium py-3 px-4">Status</th>
                    <th className="text-right font-medium py-3 px-4">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {reports.map((rpt) => (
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
                      <td className="py-3 px-4 text-xs text-muted-foreground">
                        <p>{rpt.reporterName || 'Anonymous'}</p>
                        {rpt.reporterContact && <p className="font-mono">{rpt.reporterContact}</p>}
                      </td>
                      <td className="py-3 px-4">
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
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
