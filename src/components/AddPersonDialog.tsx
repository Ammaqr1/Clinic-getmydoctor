import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { camelize } from '../lib/mappers';
import { makeId } from '../lib/bookingEngine';
import { cn } from '../lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import type { FamilyMember, FamilyRelation } from '../types/clinicq';

type Gender = 'male' | 'female' | 'other';
type Relation = Exclude<FamilyRelation, 'self'>;

const RELATIONS: { value: Relation; label: string }[] = [
  { value: 'spouse', label: 'Spouse' },
  { value: 'child', label: 'Child' },
  { value: 'parent', label: 'Parent' },
  { value: 'friend', label: 'Friend' },
  { value: 'other', label: 'Other' },
];

const GENDERS: { value: Gender; label: string }[] = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
];

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        'px-3.5 py-1.5 text-xs font-medium rounded-full border transition-colors cursor-pointer',
        active
          ? 'bg-primary text-primary-foreground border-primary'
          : 'bg-background text-foreground border-border hover:bg-muted'
      )}
    >
      {children}
    </button>
  );
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ownerUserId: string;
  /** Called with the saved person once the row exists in the database. */
  onCreated: (member: FamilyMember) => void | Promise<void>;
  submitLabel?: string;
}

/** Dialog form for adding a family member. Shared by the booking panel and the Family page. */
export function AddPersonDialog({
  open,
  onOpenChange,
  ownerUserId,
  onCreated,
  submitLabel = 'Save person',
}: Props) {
  const [name, setName] = useState('');
  const [relation, setRelation] = useState<Relation>('spouse');
  const [gender, setGender] = useState<Gender>('female');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setName('');
    setPhone('');
    setEmail('');
    setRelation('spouse');
    setGender('female');
    setError('');
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanPhone = phone.replace(/[\s-]/g, '');
    if (cleanName.length < 2) {
      setError('Please enter the full name.');
      return;
    }
    if (cleanPhone && !/^\+?\d{10,13}$/.test(cleanPhone)) {
      setError('Enter a valid mobile number, or leave it empty.');
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
      setError('Enter a valid email address, or leave it empty.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const { data, error: insertErr } = await supabase
        .from('family_members')
        .insert({
          id: makeId('fam'),
          owner_user_id: ownerUserId,
          name: cleanName.slice(0, 120),
          phone: cleanPhone || null,
          email: cleanEmail || null,
          gender,
          relation,
        })
        .select('*')
        .single();
      if (insertErr) throw insertErr;
      await onCreated(camelize<FamilyMember>(data));
      reset();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add this person. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              Add a new person
            </DialogTitle>
            <DialogDescription>
              Save a family member once, then book appointments for them anytime.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <Label htmlFor="ap-name">Full name</Label>
            <Input
              id="ap-name"
              autoComplete="off"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="e.g., Anita Menon"
            />
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-foreground leading-none">Relation to you</p>
            <div role="radiogroup" aria-label="Relation" className="flex flex-wrap gap-2">
              {RELATIONS.map((r) => (
                <Chip key={r.value} active={relation === r.value} onClick={() => setRelation(r.value)}>
                  {r.label}
                </Chip>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-foreground leading-none">Gender</p>
            <div role="radiogroup" aria-label="Gender" className="flex flex-wrap gap-2">
              {GENDERS.map((g) => (
                <Chip key={g.value} active={gender === g.value} onClick={() => setGender(g.value)}>
                  {g.label}
                </Chip>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ap-phone">
              Mobile number <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input
              id="ap-phone"
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                if (error) setError('');
              }}
              placeholder="+91 98765 43210"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ap-email">
              Email <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input
              id="ap-email"
              type="email"
              inputMode="email"
              autoComplete="off"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError('');
              }}
              placeholder="name@example.com"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
