import { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { camelize } from '../../lib/mappers';
import { logAuditEvent, makeId } from '../../lib/bookingEngine';
import { ClinicWorkspaceLayout } from '../../components/ClinicWorkspaceLayout';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import type { AuditLog, MembershipIndex, Organization, UserRole } from '../../types/clinicq';

function ClinicStaffContent({ org }: { org: Organization }) {
  const [members, setMembers] = useState<MembershipIndex[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('receptionist');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = async () => {
    const [memRes, logRes] = await Promise.all([
      supabase.from('org_members').select('*').eq('org_id', org.id).order('created_at').limit(100),
      supabase
        .from('audit_logs')
        .select('*')
        .eq('org_id', org.id)
        .order('created_at', { ascending: false })
        .limit(30),
    ]);
    setMembers(
      (memRes.data ?? []).map((r) => ({
        ...camelize<MembershipIndex>(r),
        orgName: org.name,
        userId: (r.user_id as string | null) ?? undefined,
      }))
    );
    setLogs((logRes.data ?? []).map((r) => camelize<AuditLog>(r)));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [org.id]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail) return;
    setBusy(true);
    setMsg('');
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
      setMsg(
        `Invited ${cleanEmail} as ${inviteRole}. They will receive access automatically when they sign in with Google.`
      );
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to invite staff.');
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
      setMsg(error.message);
      return;
    }
    await logAuditEvent({
      orgId: org.id,
      action: m.isActive ? 'staff_deactivated' : 'staff_activated',
      entity: 'membership',
      entityId: m.id,
      summary: `${m.isActive ? 'Deactivated' : 'Activated'} ${m.email}`,
    });
    await load();
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleInvite}
        className="bg-card border border-border rounded-2xl p-6 space-y-4 shadow-soft"
      >
        <h2 className="font-display text-base font-bold text-foreground">
          Invite Organization Staff
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="email"
            required
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="staff@clinic.in"
            className="sm:col-span-2 px-3 py-2 text-sm bg-background border border-input rounded-xl"
          />
          <select
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value as UserRole)}
            className="px-3 py-2 text-sm bg-background border border-input rounded-xl"
          >
            <option value="receptionist">Receptionist</option>
            <option value="doctor">Doctor</option>
            <option value="admin">Clinic Admin</option>
          </select>
        </div>
        {msg && (
          <p className="text-xs font-medium text-secondary-foreground bg-secondary border border-border rounded-xl p-3">
            {msg}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer"
        >
          <UserPlus className="w-3.5 h-3.5" />
          Send Staff Invite
        </button>
      </form>

      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-soft">
        <div className="p-4 bg-muted border-b border-border">
          <h3 className="text-sm font-semibold text-foreground">
            Team Members ({members.length})
          </h3>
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
        <div className="p-4 bg-muted border-b border-border">
          <h3 className="text-sm font-semibold text-foreground">Recent Audit Log</h3>
        </div>
        {logs.length === 0 ? (
          <p className="p-4 text-xs text-muted-foreground">No audit entries recorded yet.</p>
        ) : (
          <div className="max-h-72 overflow-auto">
            <Table className="min-w-[560px]">
              <TableHeader className="bg-muted/80 sticky top-0">
                <TableRow className="hover:bg-transparent">
                  <TableHead>Action</TableHead>
                  <TableHead>Summary</TableHead>
                  <TableHead>By</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((l) => (
                  <TableRow key={l.id}>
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
