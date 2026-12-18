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
        <div className="divide-y divide-border">
          {members.map((m) => (
            <div key={m.id} className="p-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-foreground">{m.email}</p>
                <p className="text-xs text-muted-foreground capitalize">
                  {m.role} · {m.userId ? 'Linked account' : 'Pending first sign-in'} ·{' '}
                  {m.isActive ? 'Active' : 'Inactive'}
                </p>
              </div>
              {m.role !== 'owner' && (
                <button
                  type="button"
                  onClick={() => toggleActive(m)}
                  className="px-3 py-1.5 text-xs font-medium text-foreground border border-border rounded-xl hover:bg-muted cursor-pointer"
                >
                  {m.isActive ? 'Deactivate' : 'Reactivate'}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-soft">
        <div className="p-4 bg-muted border-b border-border">
          <h3 className="text-sm font-semibold text-foreground">Recent Audit Log</h3>
        </div>
        <div className="divide-y divide-border max-h-64 overflow-y-auto">
          {logs.length === 0 ? (
            <p className="p-4 text-xs text-muted-foreground">No audit entries recorded yet.</p>
          ) : (
            logs.map((l) => (
              <div key={l.id} className="p-3.5 text-xs flex items-center justify-between gap-4">
                <div>
                  <span className="font-mono font-semibold text-foreground">{l.action}</span>
                  <span className="text-muted-foreground ml-2">{l.summary}</span>
                </div>
                <span className="text-muted-foreground shrink-0">{l.actorEmail}</span>
              </div>
            ))
          )}
        </div>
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
