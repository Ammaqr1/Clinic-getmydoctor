import { useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Trash2, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { makeId } from '../lib/bookingEngine';
import { PatientWorkspaceLayout } from '../components/PatientWorkspaceLayout';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import type { FamilyRelation } from '../types/clinicq';

export function PatientFamilyPage() {
  const { user, profile, familyMembers, consents, refreshUserData } = useAuth();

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

  const handleSaveProfile = async () => {
    if (!user) return;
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
      toast.success('Account profile saved.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save profile.';
      setStatusMsg(msg);
      toast.error(msg);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !memName.trim()) return;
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
      toast.success('Family profile added.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to add family profile.');
    } finally {
      setAddingMember(false);
    }
  };

  const handleRemoveFamily = async (memberId: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'family_members', memberId));
      await refreshUserData();
      toast.success('Family profile removed.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to remove family profile.');
    }
  };

  const toggleConsent = async (type: 'data_processing' | 'whatsapp_optin') => {
    if (!user) return;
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
    <PatientWorkspaceLayout
      title="Family Profiles & Privacy"
      subtitle="Book appointments for your spouse, children, or parents from one account."
      authHeading="Family Profiles & DPDP Privacy"
      authDescription="Sign in to manage family member profiles and privacy consents."
    >
      <div className="space-y-6">
        {statusMsg && (
          <p className="text-xs font-medium text-secondary-foreground bg-secondary border border-border rounded-xl p-3">
            {statusMsg}
          </p>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Card className="p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-foreground">Primary Profile</h2>
            <div className="space-y-1.5">
              <Label>Full Name</Label>
              <Input
                type="text"
                value={fullName || profile?.fullName || ''}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Mobile Number</Label>
              <Input
                type="tel"
                value={phone || profile?.phone || ''}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
              />
            </div>
            <div className="space-y-1.5">
              <Label>City</Label>
              <Input
                type="text"
                value={city || profile?.city || ''}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Kochi"
              />
            </div>
            <Button type="button" size="sm" disabled={savingProfile} onClick={handleSaveProfile}>
              {savingProfile ? 'Saving...' : 'Save Profile'}
            </Button>
          </Card>

          <Card className="p-6 space-y-4">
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
                  <Button
                    type="button"
                    size="sm"
                    variant={granted ? 'outline' : 'default'}
                    onClick={() => toggleConsent(type)}
                  >
                    {granted ? 'Revoke' : 'Grant'}
                  </Button>
                </div>
              );
            })}
          </Card>
        </div>

        <Card className="p-6 space-y-6">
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
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => handleRemoveFamily(m.id)}
                    aria-label={`Remove ${m.name}`}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleAddFamily} className="pt-4 border-t border-border space-y-4">
            <p className="text-sm font-semibold text-foreground">Add Family Member</p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <Input
                type="text"
                required
                value={memName}
                onChange={(e) => setMemName(e.target.value)}
                placeholder="Full Name"
              />
              <Select
                value={memRelation}
                onValueChange={(v) => setMemRelation(v as FamilyRelation)}
              >
                <SelectTrigger aria-label="Relation">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="spouse">Spouse</SelectItem>
                  <SelectItem value="child">Child</SelectItem>
                  <SelectItem value="parent">Parent</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
              <Select
                value={memGender}
                onValueChange={(v) => setMemGender(v as 'male' | 'female' | 'other')}
              >
                <SelectTrigger aria-label="Gender">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="female">Female</SelectItem>
                  <SelectItem value="male">Male</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
              <Input
                type="tel"
                value={memPhone}
                onChange={(e) => setMemPhone(e.target.value)}
                placeholder="Phone (optional)"
              />
            </div>
            <Button type="submit" size="sm" disabled={addingMember}>
              <UserPlus className="w-3.5 h-3.5" />
              {addingMember ? 'Adding...' : 'Add Family Profile'}
            </Button>
          </form>
        </Card>
      </div>
    </PatientWorkspaceLayout>
  );
}
