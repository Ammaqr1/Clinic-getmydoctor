import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../lib/utils';
import { AddPersonDialog } from './AddPersonDialog';
import type { FamilyMember } from '../types/clinicq';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

interface Props {
  ownerUserId: string;
  members: FamilyMember[];
  selectedId: string;
  onSelect: (member: FamilyMember) => void;
  /** Called after a new person is saved so the parent can refresh the account data. */
  onAdded: () => Promise<void>;
}

/**
 * "Who is this appointment for?" — tiles instead of a dropdown. Adding someone opens a dialog
 * so the booking flow stays short and the patient never leaves the page.
 */
export function PatientPicker({ ownerUserId, members, selectedId, onSelect, onAdded }: Props) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  // You first, then everyone else alphabetically.
  const ordered = useMemo(
    () =>
      [...members].sort((a, b) => {
        if (a.relation === 'self') return -1;
        if (b.relation === 'self') return 1;
        return a.name.localeCompare(b.name);
      }),
    [members]
  );

  // Keep the selected person visible inside the scroll area (e.g. someone just added).
  useEffect(() => {
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!list || !el) return;
    const top = el.offsetTop - 4;
    const bottom = el.offsetTop + el.offsetHeight + 4;
    if (top < list.scrollTop) list.scrollTo({ top, behavior: 'smooth' });
    else if (bottom > list.scrollTop + list.clientHeight) {
      list.scrollTo({ top: bottom - list.clientHeight, behavior: 'smooth' });
    }
  }, [selectedId, ordered.length]);

  return (
    <fieldset className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <legend className="text-xs font-semibold text-foreground">
          Who is this appointment for?
        </legend>
        <Link
          to="/app/family"
          className="text-[11px] font-medium text-muted-foreground hover:text-primary hover:underline"
        >
          Manage profiles
        </Link>
      </div>

      <div
        ref={listRef}
        role="radiogroup"
        aria-label="Patient"
        className={cn(
          'relative grid grid-cols-1 gap-2',
          // Three tiles (60px each + 8px gaps) plus a peek of the fourth so scrolling is obvious.
          ordered.length > 3 && 'max-h-[13.5rem] overflow-y-auto pr-1 overscroll-contain'
        )}
      >
        {ordered.map((m) => {
          const selected = m.id === selectedId;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onSelect(m)}
              className={cn(
                'w-full h-[60px] shrink-0 flex items-center gap-3 text-left px-3 rounded-xl border transition-colors cursor-pointer',
                selected
                  ? 'border-primary bg-primary/5 ring-1 ring-primary'
                  : 'border-border bg-background hover:bg-muted/60'
              )}
            >
              <span
                className={cn(
                  'w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0',
                  selected ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'
                )}
                aria-hidden="true"
              >
                {initials(m.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground truncate">
                  {m.name}
                </span>
                <span className="block text-[11px] text-muted-foreground truncate">
                  <span className="capitalize">{m.relation === 'self' ? 'You' : m.relation}</span>
                  {m.phone ? ` · ${m.phone}` : ''}
                  {m.email ? ` · ${m.email}` : ''}
                </span>
              </span>
              {selected && <Check className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />}
            </button>
          );
        })}

      </div>

      {ordered.length > 3 && (
        <p className="text-[11px] text-muted-foreground -mt-1">
          Showing 3 of {ordered.length} · scroll for more
        </p>
      )}

      <div className="grid grid-cols-1">
        <button
          type="button"
          onClick={() => setDialogOpen(true)}
          className="w-full h-[60px] flex items-center gap-3 px-3 rounded-xl border border-dashed border-border text-left text-sm font-medium text-primary hover:bg-primary/5 transition-colors cursor-pointer"
        >
          <span className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
            <Plus className="w-4 h-4" aria-hidden="true" />
          </span>
          {members.length === 0 ? 'Add the patient' : 'Book for someone else'}
        </button>
      </div>

      <AddPersonDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        ownerUserId={ownerUserId}
        submitLabel="Save & book for this person"
        onCreated={async (created) => {
          await onAdded();
          onSelect(created);
          toast.success(`${created.name} added. Booking for them now.`);
        }}
      />
    </fieldset>
  );
}
