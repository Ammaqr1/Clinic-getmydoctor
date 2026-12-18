import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { Check, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { seedDemoClinicCatalog } from '../lib/demoSeed';
import type { Clinic } from '../types/clinicq';

export function AdminPage() {
  const { user, authReady, isPlatformAdmin, signInWithGoogle, refreshUserData } = useAuth();
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const loadClinics = async () => {
    if (!isPlatformAdmin) return;
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, 'clinics'), limit(60)));
      setClinics(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Clinic)));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (authReady && isPlatformAdmin) {
      loadClinics();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, isPlatformAdmin]);

  const handleVerify = async (clinicId: string, status: 'verified' | 'rejected') => {
    setBusy(true);
    try {
      await updateDoc(doc(db, 'clinics', clinicId), {
        verificationStatus: status,
        isPublished: status === 'verified',
        updatedAt: serverTimestamp(),
      });
      setMsg(`Clinic ${status}.`);
      await loadClinics();
    } finally {
      setBusy(false);
    }
  };

  const handleSeedVerified = async () => {
    if (!user) return;
    setBusy(true);
    setMsg('');
    try {
      const res = await seedDemoClinicCatalog(user, true);
      setMsg(res.message);
      await refreshUserData();
      await loadClinics();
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
            Sign in with an authorized platform administrator account to verify clinics.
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

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary mb-1">
            Platform Governance
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
            Clinic Verification
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Verify clinic organizations before they appear in public search.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={handleSeedVerified}
          className="px-4 py-2.5 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer shadow-soft"
        >
          Seed Verified Sample Clinics
        </button>
      </div>

      {msg && (
        <p className="text-xs font-medium text-secondary-foreground bg-secondary border border-border rounded-xl p-3">
          {msg}
        </p>
      )}

      <div className="bg-card border border-border rounded-2xl overflow-x-auto shadow-soft">
        {loading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Loading clinics...</div>
        ) : clinics.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            No clinics registered yet. Click &ldquo;Seed Verified Sample Clinics&rdquo; to populate
            sample Indian outpatient clinics.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted border-b border-border text-xs text-muted-foreground">
              <tr>
                <th className="text-left font-medium py-3 px-4">Clinic</th>
                <th className="text-left font-medium py-3 px-4">City & Phone</th>
                <th className="text-left font-medium py-3 px-4">Status</th>
                <th className="text-right font-medium py-3 px-4">Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {clinics.map((c) => (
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
                  <td className="py-3 px-4 text-right space-x-2">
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
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
