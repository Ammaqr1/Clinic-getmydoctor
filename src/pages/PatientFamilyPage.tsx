import { useEffect, useState } from 'react';
import { Pencil, Star, Trash2, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import type { FamilyMember, FamilyRelation } from '../types/clinicq';

type Gender = 'male' | 'female' | 'other';

interface EditDraft {
  id: string;
  isPrimary: boolean;
  name: string;
  relation: FamilyRelation;
  gender: Gender;
  phone: string;
  city: string;
}

export function PatientFamilyPage() {
  const { user, profile, familyMembers, consents, refreshUserData } = useAuth();

  const [memName, setMemName] = useState('');
  const [memRelation, setMemRelation] = useState<FamilyRelation>('spouse');
  const [memGender, setMemGender] = useState<Gender>('female');
  const [memPhone, setMemPhone] = useState('');
  const [addingMember, setAddingMember] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [editing, setEditing] = useState<EditDraft | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const selfMember = familyMembers.find((m) => m.relation === 'self') || null;
  const others = familyMembers.filter((m) => m.relation !== 'self');

  // Primary profile is always the first row; it is backed by the account profile + the "self" member.
  const primaryRow = {
    id: selfMember?.id || 'primary-profile',
    name: profile?.fullName || selfMember?.name || user?.displayName || 'Patient',
    relation: 'self' as FamilyRelation,
    gender: (selfMember?.gender || 'other') as Gender,
    phone: profile?.phone || selfMember?.phone || '',
    city: profile?.city || '',
  };

  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditing(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing]);

  const openEditPrimary = () =>
    setEditing({
      id: primaryRow.id,
      isPrimary: true,
      name: primaryRow.name,
      relation: 'self',
      gender: primaryRow.gender,
      phone: primaryRow.phone,
      city: primaryRow.city,
    });

  const openEditMember = (m: FamilyMember) =>
    setEditing({
      id: m.id,
      isPrimary: false,
      name: m.name,
      relation: m.relation,
      gender: m.gender,
      phone: m.phone || '',
      city: '',
    });

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !editing) return;
    const name = editing.name.trim().slice(0, 120);
    if (!name) {
      toast.error('Name is required.');
      return;
    }
    const phone = editing.phone.trim().slice(0, 20);
    setSavingEdit(true);
    setStatusMsg('');
    try {
      if (editing.isPrimary) {
        const { error: profErr } = await supabase
          .from('profiles')
          .update({ full_name: name, phone: phone || null, city: editing.city.trim().slice(0, 80) || null })
          .eq('id', user.uid);
        if (profErr) throw profErr;

        // Keep the "self" family member in step so bookings for yourself use the same details.
        if (selfMember) {
          const { error } = await supabase
            .from('family_members')
            .update({ name, phone: phone || null, gender: editing.gender })
            .eq('id', selfMember.id);
          if (error) throw error;
        } else {
          const { error } = await supabase.from('family_members').insert({
            id: makeId('fam'),
            owner_user_id: user.uid,
            name,
            phone: phone || null,
            gender: editing.gender,
            relation: 'self',
          });
          if (error) throw error;
        }
      } else {
        const { error } = await supabase
          .from('family_members')
          .update({ name, phone: phone || null, gender: editing.gender, relation: editing.relation })
          .eq('id', editing.id);
        if (error) throw error;
      }
      await refreshUserData();
      setEditing(null);
      toast.success('Profile saved.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAddFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !memName.trim()) return;
    setAddingMember(true);
    setStatusMsg('');
    try {
      const { error } = await supabase.from('family_members').insert({
        id: makeId('fam'),
        owner_user_id: user.uid,
        name: memName.trim().slice(0, 120),
        phone: memPhone.trim().slice(0, 20) || null,
        gender: memGender,
        relation: memRelation,
      });
      if (error) throw error;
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

  const handleRemoveFamily = async (m: FamilyMember) => {
    if (!window.confirm(`Remove ${m.name} from your family profiles?`)) return;
    try {
      const { error } = await supabase.from('family_members').delete().eq('id', m.id);
      if (error) throw error;
      await refreshUserData();
      toast.success('Family profile removed.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to remove family profile.');
    }
  };

  const toggleConsent = async (type: 'data_processing' | 'whatsapp_optin') => {
    if (!user) return;
    const existing = consents.find((c) => c.type === type);
    try {
      const { error } = await supabase.from('consents').upsert(
        {
          id: existing?.id || makeId('cns'),
          user_id: user.uid,
          type,
          granted: existing ? !existing.granted : true,
          ...(existing ? {} : { granted_at: new Date().toISOString() }),
        },
        { onConflict: 'user_id,type' }
      );
      if (error) throw error;
      await refreshUserData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update consent.');
    }
  };

  const rowActions = (
    opts: { primary: boolean; name: string; onEdit: () => void; onDelete?: () => void }
  ) => (
    <div className="inline-flex items-center justify-end gap-1">
      {opts.primary && (
        <span
          title="Primary profile"
          aria-label="Primary profile"
          className="inline-flex items-center gap-1 px-2 py-1 mr-1 rounded-lg bg-token text-token-foreground text-[11px] font-semibold"
        >
          <Star className="w-3 h-3 fill-current" />
          Primary
        </span>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={opts.onEdit}
        aria-label={`Edit ${opts.name}`}
        title="Edit"
        className="text-muted-foreground hover:text-foreground"
      >
        <Pencil className="w-4 h-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={opts.onDelete}
        disabled={opts.primary}
        aria-label={`Remove ${opts.name}`}
        title={opts.primary ? 'The primary profile cannot be removed' : 'Remove'}
        className="text-muted-foreground hover:text-destructive"
      >
        <Trash2 className="w-4 h-4" />
      </Button>
    </div>
  );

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

        <Card className="p-6 space-y-6">
          <h2 className="font-display text-lg font-bold text-foreground">
            Profiles ({others.length + 1})
          </h2>

          <div className="border border-border rounded-xl overflow-x-auto">
            <Table className="min-w-[640px]">
              <TableHeader className="bg-muted/80">
                <TableRow className="hover:bg-transparent">
                  <TableHead>Name</TableHead>
                  <TableHead>Relation</TableHead>
                  <TableHead>Gender</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>City</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow className="bg-secondary/30">
                  <TableCell className="text-sm font-semibold text-foreground">
                    {primaryRow.name}
                  </TableCell>
                  <TableCell>Self</TableCell>
                  <TableCell className="capitalize">{primaryRow.gender}</TableCell>
                  <TableCell className="font-mono text-muted-foreground">
                    {primaryRow.phone || '—'}
                  </TableCell>
                  <TableCell>{primaryRow.city || '—'}</TableCell>
                  <TableCell className="text-right">
                    {rowActions({ primary: true, name: primaryRow.name, onEdit: openEditPrimary })}
                  </TableCell>
                </TableRow>
                {others.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="text-sm font-semibold text-foreground">{m.name}</TableCell>
                    <TableCell className="capitalize">{m.relation}</TableCell>
                    <TableCell className="capitalize">{m.gender}</TableCell>
                    <TableCell className="font-mono text-muted-foreground">
                      {m.phone || '—'}
                    </TableCell>
                    <TableCell className="text-muted-foreground">—</TableCell>
                    <TableCell className="text-right">
                      {rowActions({
                        primary: false,
                        name: m.name,
                        onEdit: () => openEditMember(m),
                        onDelete: () => handleRemoveFamily(m),
                      })}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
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
              <Select value={memGender} onValueChange={(v) => setMemGender(v as Gender)}>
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

        <Card className="p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-foreground">
            DPDP Act Consent Controls
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Manage explicit consent for health visit record processing and future reminders.
          </p>

          <div className="border border-border rounded-xl overflow-hidden">
            <Table>
              <TableHeader className="bg-muted/80">
                <TableRow className="hover:bg-transparent">
                  <TableHead>Consent</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(['data_processing', 'whatsapp_optin'] as const).map((type) => {
                  const rec = consents.find((c) => c.type === type);
                  const granted = Boolean(rec?.granted);
                  return (
                    <TableRow key={type}>
                      <TableCell className="text-sm font-semibold text-foreground">
                        {type === 'data_processing'
                          ? 'Outpatient Health Data Processing'
                          : 'Appointment Reminders (Phase 2 WhatsApp)'}
                      </TableCell>
                      <TableCell>
                        <span
                          className={`text-xs font-semibold ${
                            granted ? 'text-success' : 'text-muted-foreground'
                          }`}
                        >
                          {granted ? 'GRANTED' : 'NOT GRANTED'}
                        </span>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant={granted ? 'outline' : 'default'}
                          onClick={() => toggleConsent(type)}
                        >
                          {granted ? 'Revoke' : 'Grant'}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </Card>
      </div>

      {editing && (
        <div
          className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-xs flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditing(null);
          }}
        >
          <form
            onSubmit={handleSaveEdit}
            role="dialog"
            aria-modal="true"
            aria-label={editing.isPrimary ? 'Edit primary profile' : 'Edit family profile'}
            className="bg-card border border-border rounded-2xl max-w-md w-full p-6 space-y-4 shadow-lift"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-foreground">
                {editing.isPrimary ? 'Edit Primary Profile' : 'Edit Family Profile'}
              </h3>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setEditing(null)}
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-name">Full Name</Label>
              <Input
                id="edit-name"
                required
                autoFocus
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              {!editing.isPrimary && (
                <div className="space-y-1.5">
                  <Label>Relation</Label>
                  <Select
                    value={editing.relation}
                    onValueChange={(v) => setEditing({ ...editing, relation: v as FamilyRelation })}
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
                </div>
              )}
              <div className="space-y-1.5">
                <Label>Gender</Label>
                <Select
                  value={editing.gender}
                  onValueChange={(v) => setEditing({ ...editing, gender: v as Gender })}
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
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-phone">Mobile Number</Label>
              <Input
                id="edit-phone"
                type="tel"
                value={editing.phone}
                onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                placeholder="+91 98765 43210"
              />
            </div>

            {editing.isPrimary && (
              <div className="space-y-1.5">
                <Label htmlFor="edit-city">City</Label>
                <Input
                  id="edit-city"
                  value={editing.city}
                  onChange={(e) => setEditing({ ...editing, city: e.target.value })}
                  placeholder="Kochi"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={savingEdit}>
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </PatientWorkspaceLayout>
  );
}
