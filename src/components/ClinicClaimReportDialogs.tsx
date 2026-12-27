import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { makeId } from '../lib/bookingEngine';
import { useAuth } from '../context/AuthContext';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Textarea } from './ui/textarea';
import type { Clinic, ClinicReportIssueType } from '../types/clinicq';

export const REPORT_ISSUE_LABELS: Record<ClinicReportIssueType, string> = {
  wrong_phone: 'Wrong phone number',
  wrong_hours: 'Wrong opening hours',
  wrong_address: 'Wrong address / map pin',
  wrong_doctors: 'Incorrect doctors or fees',
  closed: 'Clinic permanently closed',
  other: 'Other incorrect details',
};

export function ClaimClinicDialog({
  clinic,
  open,
  onOpenChange,
  onSubmitted,
}: {
  clinic: Clinic;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmitted?: () => void;
}) {
  const { user, profile, signInWithGoogle } = useAuth();
  const [name, setName] = useState(profile?.fullName || user?.displayName || '');
  const [phone, setPhone] = useState(profile?.phone || '+91 ');
  const [roleAtClinic, setRoleAtClinic] = useState('Owner / Doctor');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    if (!open || !user) return;
    setName((prev) => prev.trim() || profile?.fullName || user.displayName || '');
    setPhone((prev) => {
      const trimmed = prev.trim();
      if (!trimmed || trimmed === '+91') {
        return profile?.phone || '+91 ';
      }
      return prev;
    });
  }, [open, user, profile?.fullName, profile?.phone]);

  const handleSignInToClaim = async () => {
    setSigningIn(true);
    setErrMsg('');
    try {
      await signInWithGoogle({
        portalMode: 'clinic',
        redirectTo: `${window.location.pathname}?claim=1`,
      });
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Unable to start Google sign-in.';
      setErrMsg(text);
      toast.error(text);
      setSigningIn(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      await handleSignInToClaim();
      return;
    }
    if (!name.trim() || phone.trim().length < 5) {
      setErrMsg('Please enter your name and a valid contact phone number.');
      return;
    }

    setSaving(true);
    setErrMsg('');
    try {
      const { error } = await supabase.from('clinic_claims').insert({
        id: makeId('clm'),
        clinic_id: clinic.id,
        user_id: user.uid,
        requester_name: name.trim(),
        requester_email: user.email || '',
        requester_phone: phone.trim(),
        role_at_clinic: roleAtClinic.trim() || 'Owner / Doctor',
        notes: notes.trim(),
      });
      if (error) {
        if (error.code === '23505') {
          throw new Error('You already have a pending claim request for this clinic.');
        }
        throw new Error(error.message);
      }
      toast.success('Claim request submitted! Our team will verify and hand over access.');
      onSubmitted?.();
      onOpenChange(false);
      setNotes('');
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Unable to submit claim request.';
      setErrMsg(text);
      toast.error(text);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Claim {clinic.name}</DialogTitle>
          <DialogDescription>
            Verify that you own or manage this clinic. Once approved by a platform admin, you can
            edit timings, doctors, fees, photos, and accept online bookings.
          </DialogDescription>
        </DialogHeader>

        {!user ? (
          <div className="space-y-4 py-2">
            {errMsg && (
              <p className="text-xs font-medium text-destructive bg-destructive/10 border border-destructive/20 rounded-xl p-3">
                {errMsg}
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              Sign in with Google to submit an ownership claim for <strong>{clinic.name}</strong>.
              You&apos;ll return straight to this page to complete your request.
            </p>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={signingIn}
              >
                Cancel
              </Button>
              <Button type="button" onClick={handleSignInToClaim} disabled={signingIn}>
                {signingIn ? 'Redirecting...' : 'Sign In with Google'}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {errMsg && (
              <p className="text-xs font-medium text-destructive bg-destructive/10 border border-destructive/20 rounded-xl p-3">
                {errMsg}
              </p>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="claim-name">Your Full Name *</Label>
              <Input
                id="claim-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Dr. / Owner name"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="claim-phone">Contact Phone *</Label>
                <Input
                  id="claim-phone"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="claim-role">Your Role *</Label>
                <Input
                  id="claim-role"
                  required
                  value={roleAtClinic}
                  onChange={(e) => setRoleAtClinic(e.target.value)}
                  placeholder="Owner, Doctor, Manager"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="claim-notes">Verification Details / Corrections (optional)</Label>
              <Textarea
                id="claim-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Share your official clinic phone, registration number, or any details that need updating..."
                maxLength={1000}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Submitting...' : 'Submit Claim Request'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function ReportClinicDialog({
  clinic,
  open,
  onOpenChange,
}: {
  clinic: Clinic;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { user, profile } = useAuth();
  const [issueType, setIssueType] = useState<ClinicReportIssueType>('wrong_hours');
  const [details, setDetails] = useState('');
  const [reporterName, setReporterName] = useState(profile?.fullName || user?.displayName || '');
  const [reporterContact, setReporterContact] = useState(profile?.phone || user?.email || '');
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    if (!open || !user) return;
    setReporterName((prev) => prev.trim() || profile?.fullName || user.displayName || '');
    setReporterContact((prev) => prev.trim() || profile?.phone || user.email || '');
  }, [open, user, profile?.fullName, profile?.phone]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (details.trim().length < 5) {
      setErrMsg('Please describe what is incorrect (at least a few words).');
      return;
    }

    setSaving(true);
    setErrMsg('');
    try {
      const { error } = await supabase.from('clinic_reports').insert({
        id: makeId('rpt'),
        clinic_id: clinic.id,
        user_id: user?.uid ?? null,
        reporter_name: reporterName.trim(),
        reporter_contact: reporterContact.trim(),
        issue_type: issueType,
        details: details.trim(),
      });
      if (error) throw new Error(error.message);
      toast.success('Thank you! Your correction report has been sent.');
      setDetails('');
      onOpenChange(false);
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Unable to send report.';
      setErrMsg(text);
      toast.error(text);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Report Wrong Info — {clinic.name}</DialogTitle>
          <DialogDescription>
            Help keep this listing accurate by letting us know what needs fixing.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errMsg && (
            <p className="text-xs font-medium text-destructive bg-destructive/10 border border-destructive/20 rounded-xl p-3">
              {errMsg}
            </p>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="report-type">What is incorrect? *</Label>
            <select
              id="report-type"
              value={issueType}
              onChange={(e) => setIssueType(e.target.value as ClinicReportIssueType)}
              className="w-full h-9 px-3 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {(Object.entries(REPORT_ISSUE_LABELS) as [ClinicReportIssueType, string][]).map(
                ([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                )
              )}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="report-details">Details / Correct Info *</Label>
            <Textarea
              id="report-details"
              required
              rows={3}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="e.g., Correct phone number is..., or clinic closes at 7 PM instead of 8 PM..."
              maxLength={1500}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="report-name">Your Name (optional)</Label>
              <Input
                id="report-name"
                value={reporterName}
                onChange={(e) => setReporterName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="report-contact">Phone / Email (optional)</Label>
              <Input
                id="report-contact"
                value={reporterContact}
                onChange={(e) => setReporterContact(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Sending...' : 'Send Report'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
