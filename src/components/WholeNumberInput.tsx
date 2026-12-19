import { useEffect, useState } from 'react';
import { Input } from './ui/input';

interface WholeNumberInputProps {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  id?: string;
}

function cleanWholeNumberInput(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

export function WholeNumberInput({
  value,
  onChange,
  min = 0,
  max,
  placeholder,
  className = '',
  ariaLabel,
  id,
}: WholeNumberInputProps) {
  const clamp = (n: number) => {
    const low = Math.max(min, n);
    return typeof max === 'number' ? Math.min(max, low) : low;
  };

  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() => String(clamp(Math.round(Number(value) || 0))));

  useEffect(() => {
    if (!focused) {
      setDraft(String(clamp(Math.round(Number(value) || 0))));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused, min, max]);

  return (
    <Input
      id={id}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      value={draft}
      placeholder={placeholder ?? String(min)}
      aria-label={ariaLabel}
      onFocus={() => {
        setFocused(true);
        setDraft(String(clamp(Math.round(Number(value) || 0))));
      }}
      onChange={(e) => {
        const cleaned = cleanWholeNumberInput(e.target.value);
        setDraft(cleaned);
        if (cleaned === '') {
          onChange(min);
          return;
        }
        onChange(clamp(parseInt(cleaned, 10)));
      }}
      onBlur={() => {
        setFocused(false);
        const nextVal = draft === '' ? min : clamp(parseInt(draft, 10));
        onChange(nextVal);
        setDraft(String(nextVal));
      }}
      className={className}
    />
  );
}
