import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { UserPlus } from 'lucide-react';
import { db } from '../../lib/firebase';
import { logAuditEvent } from '../../lib/bookingEngine';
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
    const [memSnap, logSnap] = await Promise.all([
      getDocs(query(collection(db, 'memberships'), where('orgId', '==', org.id), limit(30))),
      getDocs(query(collection(db, 'audit_logs'), where('orgId', '==', org.id), limit(30))),
    ]);
    setMembers(memSnap.docs.map((d) => ({ id: d.id, ...d.data() } as MembershipIndex)));
    setLogs(logSnap.docs.map((d) => ({ id: d.id, ...d.data() } as AuditLog)));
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
      const memId = `${org.id}_${cleanEmail.replace(/[^a-z0-9]/g, '_')}`;
      await setDoc(doc(db, 'memberships', memId), {
        orgId: org.id,
        orgName: org.name,
        userId: '',
        email: cleanEmail,
        role: inviteRole,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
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
    await updateDoc(doc(db, 'memberships', m.id), {
      isActive: !m.isActive,
      updatedAt: serverTimestamp(),
    });
    if (m.userId) {
      await updateDoc(doc(db, 'organizations', org.id, 'members', m.userId), {
        isActive: !m.isActive,
        updatedAt: serverTimestamp(),
      });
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
