interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

const SIZE_CLASSES = {
  sm: { icon: 'w-6 h-6', text: 'text-sm', pill: 'text-[11px] px-1.5 py-0.5 rounded' },
  md: { icon: 'w-8 h-8', text: 'text-xl', pill: 'text-[17px] px-1.5 py-0.5 rounded-md' },
  lg: { icon: 'w-9 h-9', text: 'text-lg', pill: 'text-xs px-1.5 py-0.5 rounded-md' },
};

export function BrandLogo({
  size = 'md',
  showWordmark = true,
  className = '',
}: BrandLogoProps) {
  const s = SIZE_CLASSES[size];

  return (
    <span className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${className}`}>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 40 40"
        fill="none"
        aria-hidden="true"
        className={`${s.icon} shrink-0`}
      >
        <rect width="40" height="40" rx="11" className="fill-primary" />
        <rect x="16.5" y="9" width="7" height="22" rx="2.5" className="fill-primary-foreground" />
        <rect x="9" y="16.5" width="22" height="7" rx="2.5" className="fill-primary-foreground" />
        <circle
          cx="29"
          cy="11"
          r="4"
          strokeWidth="2"
          className="fill-token stroke-primary"
        />
      </svg>

      {showWordmark && (
        <span
          className={`font-display font-bold tracking-tight text-foreground inline-flex items-center gap-0.5 ${s.text}`}
        >
          <span>GetMy</span>
          <span className={`bg-token text-token-foreground leading-none ${s.pill}`}>
            Doctor
          </span>
        </span>
      )}
    </span>
  );
}
