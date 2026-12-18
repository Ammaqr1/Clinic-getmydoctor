import { useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Trash2, UserPlus } from 'lucide-react';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { makeId } from '../lib/bookingEngine';
import type { FamilyRelation } from '../types/clinicq';

export function PatientFamilyPage() {
  const { user, authReady, profile, familyMembers, consents, signInWithGoogle, refreshUserData } =
    useAuth();

  const [fullName, setFullName] = useState(profile?.fullName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [city, setCity] = useState(profile?.city || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [memName, setMemName] = useState('');
  const [memRelation, setMemRelation] = useState<FamilyRelation>('spouse');
  const [memGender, setMemGender] = useState<'male' | 'female' | 'other'>('female');
  const [memPhone, setMemPhone] = useState('');
  const [addingMember, setAddingMember] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  if (!authReady) return null;

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-card border border-border rounded-3xl p-8 shadow-soft">
          <h1 className="font-display text-2xl font-bold text-foreground mb-2">
            Family Profiles & DPDP Privacy
          </h1>
          <p className="text-sm text-muted-foreground mb-6">
            Sign in to manage family member profiles and privacy consents.
          </p>
          <button
            type="button"
            onClick={() => signInWithGoogle({ portalMode: 'patient' })}
            className="px-5 py-2.5 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer"
          >
            Sign In with Google
          </button>
        </div>
      </div>
    );
  }

  const handleSaveProfile = async () => {
    setSavingProfile(true);
    setStatusMsg('');
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        fullName: (fullName || profile?.fullName || 'Patient').trim().slice(0, 120),
        phone: phone.trim().slice(0, 20),
        city: city.trim().slice(0, 80),
        updatedAt: serverTimestamp(),
      });
      await refreshUserData();
      setStatusMsg('Account profile saved.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memName.trim()) return;
    setAddingMember(true);
    setStatusMsg('');
    try {
      const id = makeId('fam');
      await setDoc(doc(db, 'users', user.uid, 'family_members', id), {
        ownerUserId: user.uid,
        name: memName.trim().slice(0, 120),
        phone: memPhone.trim().slice(0, 20),
        gender: memGender,
        dob: '',
        relation: memRelation,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMemName('');
      setMemPhone('');
      await refreshUserData();
      setStatusMsg('Family profile added.');
    } finally {
      setAddingMember(false);
    }
  };

  const handleRemoveFamily = async (memberId: string) => {
    await deleteDoc(doc(db, 'users', user.uid, 'family_members', memberId));
    await refreshUserData();
  };

  const toggleConsent = async (type: 'data_processing' | 'whatsapp_optin') => {
    const existing = consents.find((c) => c.type === type);
    if (existing) {
      await updateDoc(doc(db, 'users', user.uid, 'consents', existing.id), {
        granted: !existing.granted,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'users', user.uid, 'consents', makeId('cns')), {
        userId: user.uid,
        type,
        granted: true,
        grantedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await refreshUserData();
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary mb-1">
            Patient Account
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
            Family Profiles & Privacy
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Book appointments for your spouse, children, or parents from one account.
          </p>
        </div>
        <Link
          to="/app/visits"
          className="px-4 py-2 text-xs font-medium text-foreground bg-card border border-border rounded-xl hover:bg-muted"
        >
          Back to My Visits
        </Link>
      </div>

      {statusMsg && (
        <p className="text-xs font-medium text-secondary-foreground bg-secondary border border-border rounded-xl p-3">
          {statusMsg}
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Account Details */}
        <div className="bg-card border border-border rounded-2xl p-6 space-y-4 shadow-soft">
          <h2 className="font-display text-lg font-bold text-foreground">Primary Profile</h2>
          <div>
            <label className="block text-xs font-semibold text-foreground mb-1">Full Name</label>
            <input
              type="text"
              value={fullName || profile?.fullName || ''}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-foreground mb-1">Mobile Number</label>
            <input
              type="tel"
              value={phone || profile?.phone || ''}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-foreground mb-1">City</label>
            <input
              type="text"
              value={city || profile?.city || ''}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Bengaluru"
              className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
            />
          </div>
          <button
            type="button"
            disabled={savingProfile}
            onClick={handleSaveProfile}
            className="px-4 py-2.5 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer"
          >
            {savingProfile ? 'Saving...' : 'Save Profile'}
          </button>
        </div>

        {/* DPDP Consents */}
        <div className="bg-card border border-border rounded-2xl p-6 space-y-4 shadow-soft">
          <h2 className="font-display text-lg font-bold text-foreground">
            DPDP Act Consent Controls
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Manage explicit consent for health visit record processing and future reminders.
          </p>

          {(['data_processing', 'whatsapp_optin'] as const).map((type) => {
            const rec = consents.find((c) => c.type === type);
            const granted = Boolean(rec?.granted);
            return (
              <div
                key={type}
                className="flex items-center justify-between gap-4 p-3.5 bg-background border border-border rounded-xl"
              >
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    {type === 'data_processing'
                      ? 'Outpatient Health Data Processing'
                      : 'Appointment Reminders (Phase 2 WhatsApp)'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Status: {granted ? 'Granted' : 'Not granted'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleConsent(type)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-xl border cursor-pointer ${
                    granted
                      ? 'bg-card text-foreground border-border hover:bg-muted'
                      : 'bg-primary text-primary-foreground border-primary hover:opacity-90'
                  }`}
                >
                  {granted ? 'Revoke' : 'Grant'}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Family Members List + Add Form */}
      <div className="bg-card border border-border rounded-2xl p-6 space-y-6 shadow-soft">
        <h2 className="font-display text-lg font-bold text-foreground">
          Saved Family Profiles ({familyMembers.length})
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {familyMembers.map((m) => (
            <div
              key={m.id}
              className="p-4 bg-background border border-border rounded-xl flex items-start justify-between gap-3"
            >
              <div>
                <p className="text-sm font-semibold text-foreground">{m.name}</p>
                <p className="text-xs text-muted-foreground mt-0.5 capitalize">
                  {m.relation} · {m.gender}
                </p>
                {m.phone && (
                  <p className="text-xs font-mono text-muted-foreground mt-1">{m.phone}</p>
                )}
              </div>
              {m.relation !== 'self' && (
                <button
                  type="button"
                  onClick={() => handleRemoveFamily(m.id)}
                  aria-label={`Remove ${m.name}`}
                  className="p-1.5 text-muted-foreground hover:text-destructive cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={handleAddFamily} className="pt-4 border-t border-border space-y-4">
          <p className="text-sm font-semibold text-foreground">Add Family Member</p>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={memName}
              onChange={(e) => setMemName(e.target.value)}
              placeholder="Full Name"
              className="px-3 py-2 text-sm bg-background border border-input rounded-xl"
            />
            <select
              value={memRelation}
              onChange={(e) => setMemRelation(e.target.value as FamilyRelation)}
              className="px-3 py-2 text-sm bg-background border border-input rounded-xl"
            >
              <option value="spouse">Spouse</option>
              <option value="child">Child</option>
              <option value="parent">Parent</option>
              <option value="other">Other</option>
            </select>
            <select
              value={memGender}
              onChange={(e) => setMemGender(e.target.value as 'male' | 'female' | 'other')}
              className="px-3 py-2 text-sm bg-background border border-input rounded-xl"
            >
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </select>
            <input
              type="tel"
              value={memPhone}
              onChange={(e) => setMemPhone(e.target.value)}
              placeholder="Phone (optional)"
              className="px-3 py-2 text-sm bg-background border border-input rounded-xl"
            />
          </div>
          <button
            type="submit"
            disabled={addingMember}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            {addingMember ? 'Adding...' : 'Add Family Profile'}
          </button>
        </form>
      </div>
    </div>
  );
}
