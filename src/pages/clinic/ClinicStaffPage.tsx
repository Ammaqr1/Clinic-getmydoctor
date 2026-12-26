import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../lib/supabase';
import { camelize } from '../../lib/mappers';
import { formatDateTimeIST, logAuditEvent, makeId } from '../../lib/bookingEngine';
import { ClinicWorkspaceLayout } from '../../components/ClinicWorkspaceLayout';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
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
import type { AuditLog, MembershipIndex, Organization, UserRole } from '../../types/clinicq';

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

function ClinicStaffContent({ org }: { org: Organization }) {
  const [members, setMembers] = useState<MembershipIndex[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState<number>(10);
  const [logTotalCount, setLogTotalCount] = useState(0);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('receptionist');
  const [busy, setBusy] = useState(false);
  const [inviteError, setInviteError] = useState('');

  const loadMembers = useCallback(async () => {
    const memRes = await supabase
      .from('org_members')
      .select('*')
      .eq('org_id', org.id)
      .order('created_at')
      .limit(100);
    setMembers(
      (memRes.data ?? []).map((r) => ({
        ...camelize<MembershipIndex>(r),
        orgName: org.name,
        userId: (r.user_id as string | null) ?? undefined,
      }))
    );
  }, [org.id, org.name]);

  const loadLogs = useCallback(
    async (page: number, pageSize: number) => {
      setLogsLoading(true);
      try {
        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;
        const { data, count, error } = await supabase
          .from('audit_logs')
          .select('*', { count: 'exact' })
          .eq('org_id', org.id)
          .order('created_at', { ascending: false })
          .range(from, to);
        if (error) {
          console.error('Failed to load audit logs:', error);
          return;
        }
        setLogs((data ?? []).map((r) => camelize<AuditLog>(r)));
        setLogTotalCount(count ?? 0);
      } finally {
        setLogsLoading(false);
      }
    },
    [org.id]
  );

  useEffect(() => {
    setLogPage(1);
    loadMembers();
  }, [org.id, loadMembers]);

  useEffect(() => {
    loadLogs(logPage, logPageSize);
  }, [loadLogs, logPage, logPageSize]);

  const totalLogPages = Math.max(1, Math.ceil(logTotalCount / logPageSize));
  const rangeStart = logTotalCount === 0 ? 0 : (logPage - 1) * logPageSize + 1;
  const rangeEnd = Math.min(logTotalCount, logPage * logPageSize);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail) return;
    setBusy(true);
    setInviteError('');
    try {
      const memId = makeId('mem');
      // Access is linked automatically when this email signs in (database trigger).
      const { error } = await supabase.from('org_members').insert({
        id: memId,
        org_id: org.id,
        email: cleanEmail,
        role: inviteRole,
        is_active: true,
      });
      if (error) {
        throw new Error(
          error.code === '23505' ? `${cleanEmail} is already on this team.` : error.message
        );
      }
      await logAuditEvent({
        orgId: org.id,
        action: 'staff_invited',
        entity: 'membership',
        entityId: memId,
        summary: `Invited ${cleanEmail} as ${inviteRole}`,
      });
      setInviteEmail('');
      setInviteRole('receptionist');
      setInviteOpen(false);
      toast.success(
        `Invited ${cleanEmail} as ${inviteRole}. They will receive access automatically when they sign in with Google.`
      );
      await loadMembers();
      if (logPage === 1) {
        await loadLogs(1, logPageSize);
      } else {
        setLogPage(1);
      }
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Unable to invite staff.';
      setInviteError(text);
      toast.error(text);
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (m: MembershipIndex) => {
    const { error } = await supabase
      .from('org_members')
      .update({ is_active: !m.isActive })
      .eq('id', m.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    await logAuditEvent({
      orgId: org.id,
      action: m.isActive ? 'staff_deactivated' : 'staff_activated',
      entity: 'membership',
      entityId: m.id,
      summary: `${m.isActive ? 'Deactivated' : 'Activated'} ${m.email}`,
    });
    toast.success(`${m.isActive ? 'Deactivated' : 'Reactivated'} ${m.email}.`);
    await loadMembers();
    if (logPage === 1) {
      await loadLogs(1, logPageSize);
    } else {
      setLogPage(1);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-soft">
        <div className="p-4 bg-muted border-b border-border flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-foreground">
            Team Members ({members.length})
          </h3>

          <Dialog
            open={inviteOpen}
            onOpenChange={(open) => {
              setInviteOpen(open);
              if (!open) setInviteError('');
            }}
          >
            <DialogTrigger asChild>
              <Button type="button" size="sm">
                <UserPlus className="w-3.5 h-3.5" />
                Invite Staff
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Invite Organization Staff</DialogTitle>
                <DialogDescription>
                  They will receive access automatically when they sign in with Google using this
                  email address.
                </DialogDescription>
              </DialogHeader>

              <form onSubmit={handleInvite} className="space-y-4 pt-2">
                <div className="space-y-1.5">
                  <Label htmlFor="invite-email">Email Address *</Label>
                  <Input
                    id="invite-email"
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="staff@clinic.in"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="invite-role">Role</Label>
                  <Select
                    value={inviteRole}
                    onValueChange={(v) => setInviteRole(v as UserRole)}
                  >
                    <SelectTrigger id="invite-role">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="receptionist">Receptionist</SelectItem>
                      <SelectItem value="doctor">Doctor</SelectItem>
                      <SelectItem value="admin">Clinic Admin</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {inviteError && (
                  <p className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-xl p-2.5">
                    {inviteError}
                  </p>
                )}

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => setInviteOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={busy}>
                    <UserPlus className="w-3.5 h-3.5" />
                    {busy ? 'Sending...' : 'Send Staff Invite'}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
        <div className="overflow-x-auto">
          <Table className="min-w-[620px]">
            <TableHeader className="bg-muted/80">
              <TableRow className="hover:bg-transparent">
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Account</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-semibold text-foreground">{m.email}</TableCell>
                  <TableCell className="capitalize">{m.role}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {m.userId ? 'Linked account' : 'Pending first sign-in'}
                  </TableCell>
                  <TableCell>
                    <span
                      className={`text-xs font-semibold ${
                        m.isActive ? 'text-success' : 'text-muted-foreground'
                      }`}
                    >
                      {m.isActive ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    {m.role !== 'owner' && (
                      <button
                        type="button"
                        onClick={() => toggleActive(m)}
                        className="px-3 py-1.5 text-xs font-medium text-foreground border border-border rounded-xl hover:bg-muted cursor-pointer"
                      >
                        {m.isActive ? 'Deactivate' : 'Reactivate'}
                      </button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-soft">
        <div className="p-4 bg-muted border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Recent Audit Log{logTotalCount > 0 ? ` (${logTotalCount})` : ''}
            </h3>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Rows per page</span>
            <Select
              value={String(logPageSize)}
              onValueChange={(v) => {
                setLogPageSize(Number(v));
                setLogPage(1);
              }}
            >
              <SelectTrigger className="h-8 w-[74px] text-xs bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {logsLoading ? (
          <div className="p-4 space-y-2.5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-8 rounded-lg bg-muted animate-pulse" />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <p className="p-4 text-xs text-muted-foreground">No audit entries recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table className="min-w-[680px]">
              <TableHeader className="bg-muted/80">
                <TableRow className="hover:bg-transparent">
                  <TableHead>Time (IST)</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Summary</TableHead>
                  <TableHead>By</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="font-mono text-[11px] text-muted-foreground whitespace-nowrap tabular-nums">
                      {l.createdAt ? formatDateTimeIST(l.createdAt) : '—'}
                    </TableCell>
                    <TableCell className="font-mono font-semibold text-foreground whitespace-nowrap">
                      {l.action}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{l.summary}</TableCell>
                    <TableCell className="text-muted-foreground whitespace-nowrap">
                      {l.actorEmail}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {logTotalCount > 0 && (
          <div className="px-4 py-3 border-t border-border bg-muted/40 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground tabular-nums">
              Showing <span className="font-semibold text-foreground">{rangeStart}–{rangeEnd}</span>{' '}
              of <span className="font-semibold text-foreground">{logTotalCount}</span> entries
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs"
                disabled={logPage <= 1 || logsLoading}
                onClick={() => setLogPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </Button>
              <span className="text-xs font-mono tabular-nums text-foreground px-1">
                Page {logPage} / {totalLogPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs"
                disabled={logPage >= totalLogPages || logsLoading}
                onClick={() => setLogPage((p) => Math.min(totalLogPages, p + 1))}
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function ClinicStaffPage() {
  return (
    <ClinicWorkspaceLayout
      title="Staff & Audit Log"
      subtitle="Invite clinic admins, receptionists, and doctors, and review activity history."
    >
      {({ org }) => <ClinicStaffContent org={org} />}
    </ClinicWorkspaceLayout>
  );
}
