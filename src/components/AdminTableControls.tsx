import { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy, Mail } from 'lucide-react';
import { toast } from 'sonner';

export function ContactEmailCell({ email }: { email?: string | null }) {
  const [copied, setCopied] = useState(false);
  const clean = email?.trim() || '';

  if (!clean) {
    return <span className="text-muted-foreground/70">—</span>;
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(clean);
      setCopied(true);
      toast.success(`Copied ${clean}`);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Could not copy email.');
    }
  };

  return (
    <span className="inline-flex items-center gap-1.5 min-w-0 max-w-[230px]">
      <a
        href={`mailto:${clean}`}
        title={`Email ${clean}`}
        className="inline-flex items-center gap-1 text-primary hover:underline underline-offset-2 truncate"
      >
        <Mail className="w-3 h-3 shrink-0" />
        <span className="truncate">{clean}</span>
      </a>
      <button
        type="button"
        onClick={() => void handleCopy()}
        title="Copy email"
        aria-label={`Copy ${clean}`}
        className="shrink-0 p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
      >
        {copied ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3" />}
      </button>
    </span>
  );
}

export function FilterToggleChip({
  label,
  count,
  active,
  tone = 'default',
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  tone?: 'default' | 'success' | 'warning' | 'destructive';
  onClick: () => void;
}) {
  const activeStyles =
    tone === 'success'
      ? 'bg-success/10 text-success border-success/40'
      : tone === 'warning'
      ? 'bg-warning/10 text-warning border-warning/40'
      : tone === 'destructive'
      ? 'bg-destructive/10 text-destructive border-destructive/40'
      : 'bg-primary text-primary-foreground border-primary';

  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
        active
          ? activeStyles
          : 'bg-background text-muted-foreground border-border hover:text-foreground hover:bg-muted'
      }`}
    >
      {active && <Check className="w-3 h-3 shrink-0" />}
      <span>{label}</span>
      <span
        className={`font-mono tabular-nums text-[11px] ${
          active ? 'opacity-85' : 'text-muted-foreground/80'
        }`}
      >
        {count}
      </span>
    </button>
  );
}

function getVisiblePages(current: number, total: number): (number | 'ellipsis')[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: (number | 'ellipsis')[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

export function AdminPaginationBar({
  totalItems,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  totalItems: number;
  page: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(totalItems, safePage * pageSize);
  const visiblePages = getVisiblePages(safePage, totalPages);

  return (
    <div className="px-4 py-3 border-t border-border bg-muted/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
      <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
        <span className="font-mono tabular-nums">
          {totalItems === 0 ? '0 results' : `Showing ${startIdx}–${endIdx} of ${totalItems}`}
        </span>
        <label className="inline-flex items-center gap-1.5">
          <span>Rows:</span>
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="h-7 px-2 text-xs font-mono bg-background border border-input rounded-lg text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            {[10, 25, 50, 100].map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label="Previous page"
            className="inline-flex items-center gap-1 h-7 px-2 rounded-lg border border-border bg-background text-foreground hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Prev</span>
          </button>

          {visiblePages.map((item, idx) =>
            item === 'ellipsis' ? (
              <span key={`e-${idx}`} className="px-1.5 text-muted-foreground select-none">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                aria-current={item === safePage ? 'page' : undefined}
                onClick={() => onPageChange(item)}
                className={`h-7 min-w-7 px-2 rounded-lg border text-xs font-mono tabular-nums cursor-pointer transition-colors ${
                  item === safePage
                    ? 'bg-primary text-primary-foreground border-primary font-semibold'
                    : 'bg-background text-foreground border-border hover:bg-muted'
                }`}
              >
                {item}
              </button>
            )
          )}

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label="Next page"
            className="inline-flex items-center gap-1 h-7 px-2 rounded-lg border border-border bg-background text-foreground hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
