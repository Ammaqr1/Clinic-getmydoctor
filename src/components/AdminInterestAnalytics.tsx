import { useEffect, useMemo, useState } from 'react';
import { BellRing, CalendarClock, Mail, Phone, Search, TrendingUp, Users, X } from 'lucide-react';
import { formatDateTimeIST } from '../lib/bookingEngine';
import {
  AdminPaginationBar,
  ContactEmailCell,
  FilterToggleChip,
} from './AdminTableControls';
import type { Clinic, ClinicBookingInterest } from '../types/clinicq';

type InterestFilterKey = 'unclaimed_only' | 'has_contact' | 'last_7_days';

interface ContactProfile {
  id: string;
  email: string;
  fullName: string;
}

function toggleInList<T extends string>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function isWithinLastDays(iso: string | undefined, days: number): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts <= days * 24 * 60 * 60 * 1000;
}

function dayKeyIST(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function shortDayLabelIST(date: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }).format(date);
}

export function AdminInterestAnalytics({
  clinics,
  interestRows,
  profilesById,
  migrationMissing,
}: {
  clinics: Clinic[];
  interestRows: ClinicBookingInterest[];
  profilesById: Record<string, ContactProfile>;
  migrationMissing: boolean;
}) {
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<InterestFilterKey[]>([]);
  const [selectedClinicId, setSelectedClinicId] = useState<string>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    setPage(1);
  }, [search, filters, selectedClinicId, pageSize]);

  const clinicById = useMemo(() => {
    const map: Record<string, Clinic> = {};
    for (const c of clinics) map[c.id] = c;
    return map;
  }, [clinics]);

  // Summary KPIs
  const summary = useMemo(() => {
    const last7 = interestRows.filter((r) => isWithinLastDays(r.createdAt, 7)).length;
    const withContact = interestRows.filter((r) => Boolean(r.patientContact?.trim())).length;
    const unclaimedClinicIds = new Set<string>();
    const allClinicIds = new Set<string>();
    for (const r of interestRows) {
      allClinicIds.add(r.clinicId);
      const c = clinicById[r.clinicId];
      if (c && c.isClaimed === false) unclaimedClinicIds.add(r.clinicId);
    }
    return {
      total: interestRows.length,
      last7,
      withContact,
      unclaimedClinicsCount: unclaimedClinicIds.size,
      totalClinicsCount: allClinicIds.size,
    };
  }, [interestRows, clinicById]);

  // Last 7 days daily bar series
  const dailySeries = useMemo(() => {
    const days: { key: string; label: string; count: number }[] = [];
    const indexByKey: Record<string, number> = {};
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400000);
      const key = dayKeyIST(d);
      indexByKey[key] = days.length;
      days.push({ key, label: shortDayLabelIST(d), count: 0 });
    }
    for (const row of interestRows) {
      if (!row.createdAt) continue;
      const d = new Date(row.createdAt);
      if (Number.isNaN(d.getTime())) continue;
      const idx = indexByKey[dayKeyIST(d)];
      if (idx !== undefined) days[idx].count++;
    }
    const maxCount = Math.max(1, ...days.map((d) => d.count));
    return { days, maxCount };
  }, [interestRows]);

  // Ranked clinic demand list for outreach prioritization
  const rankedClinics = useMemo(() => {
    const grouped: Record<
      string,
      { clinicId: string; count: number; last7Count: number; contactsCount: number; lastAt: string }
    > = {};
    for (const row of interestRows) {
      let entry = grouped[row.clinicId];
      if (!entry) {
        entry = {
          clinicId: row.clinicId,
          count: 0,
          last7Count: 0,
          contactsCount: 0,
          lastAt: '',
        };
        grouped[row.clinicId] = entry;
      }
      entry.count++;
      if (isWithinLastDays(row.createdAt, 7)) entry.last7Count++;
      if (row.patientContact?.trim()) entry.contactsCount++;
      if (row.createdAt && (!entry.lastAt || row.createdAt > entry.lastAt)) {
        entry.lastAt = row.createdAt;
      }
    }
    return Object.values(grouped)
      .map((entry) => ({
        ...entry,
        clinic: clinicById[entry.clinicId],
      }))
      .sort((a, b) => b.count - a.count || b.contactsCount - a.contactsCount);
  }, [interestRows, clinicById]);

  const maxClinicDemand = Math.max(1, rankedClinics[0]?.count ?? 1);

  // Filter counts for log chips
  const filterCounts = useMemo(() => {
    let unclaimed = 0;
    let hasContact = 0;
    let last7 = 0;
    for (const row of interestRows) {
      const c = clinicById[row.clinicId];
      if (c && c.isClaimed === false) unclaimed++;
      if (row.patientContact?.trim()) hasContact++;
      if (isWithinLastDays(row.createdAt, 7)) last7++;
    }
    return { unclaimed, hasContact, last7 };
  }, [interestRows, clinicById]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return interestRows.filter((row) => {
      if (selectedClinicId && row.clinicId !== selectedClinicId) return false;
      const c = clinicById[row.clinicId];
      if (filters.includes('unclaimed_only') && (!c || c.isClaimed !== false)) return false;
      if (filters.includes('has_contact') && !row.patientContact?.trim()) return false;
      if (filters.includes('last_7_days') && !isWithinLastDays(row.createdAt, 7)) return false;
      if (!q) return true;
      const profileEmail = row.userId ? profilesById[row.userId]?.email || '' : '';
      const haystack = [
        c?.name || row.clinicId,
        c?.city || '',
        c?.area || '',
        row.patientName || '',
        row.patientContact || '',
        profileEmail,
        row.preferredNote || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [interestRows, selectedClinicId, filters, search, clinicById, profilesById]);

  const paginatedRows = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, page, pageSize]);

  if (migrationMissing) {
    return (
      <div className="bg-card border border-warning/30 rounded-2xl p-6 text-xs text-foreground shadow-soft">
        Run migration{' '}
        <span className="font-mono font-semibold">0009_clinic_booking_interest.sql</span> in your
        Supabase SQL Editor to enable online booking demand tracking and analytics.
      </div>
    );
  }

  const hasFilters = search.trim() !== '' || filters.length > 0 || Boolean(selectedClinicId);

  return (
    <div className="space-y-6">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-2xl p-4 shadow-soft">
          <div className="flex items-center justify-between text-xs text-muted-foreground mb-1.5">
            <span>Total Requests</span>
            <Users className="w-4 h-4 text-primary" />
          </div>
          <p className="font-display font-mono tabular-nums text-2xl font-bold text-foreground">
            {summary.total}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Across {summary.totalClinicsCount}{' '}
            {summary.totalClinicsCount === 1 ? 'clinic' : 'clinics'}
          </p>
        </div>

        <div className="bg-card border border-border rounded-2xl p-4 shadow-soft">
          <div className="flex items-center justify-between text-xs text-muted-foreground mb-1.5">
            <span>Last 7 Days</span>
            <TrendingUp className="w-4 h-4 text-success" />
          </div>
          <p className="font-display font-mono tabular-nums text-2xl font-bold text-foreground">
            {summary.last7}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Recent booking demand</p>
        </div>

        <div className="bg-card border border-border rounded-2xl p-4 shadow-soft">
          <div className="flex items-center justify-between text-xs text-muted-foreground mb-1.5">
            <span>Unclaimed Leads</span>
            <BellRing className="w-4 h-4 text-warning" />
          </div>
          <p className="font-display font-mono tabular-nums text-2xl font-bold text-foreground">
            {summary.unclaimedClinicsCount}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Clinics with waiting patients
          </p>
        </div>

        <div className="bg-card border border-border rounded-2xl p-4 shadow-soft">
          <div className="flex items-center justify-between text-xs text-muted-foreground mb-1.5">
            <span>Contacts Collected</span>
            <Mail className="w-4 h-4 text-primary" />
          </div>
          <p className="font-display font-mono tabular-nums text-2xl font-bold text-foreground">
            {summary.withContact}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Phone/email left to notify
          </p>
        </div>
      </div>

      {/* Top Clinics Outreach Ranking + 7-Day Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 bg-card border border-border rounded-2xl p-5 shadow-soft flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="font-display text-base font-bold text-foreground">
                Top Clinics by Online Booking Interest
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Click a clinic row to filter the request log below and prioritize outreach calls.
              </p>
            </div>
            {selectedClinicId && (
              <button
                type="button"
                onClick={() => setSelectedClinicId('')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/10 rounded-lg cursor-pointer"
              >
                <X className="w-3 h-3" />
                Show all clinics
              </button>
            )}
          </div>

          {rankedClinics.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-8 text-sm text-muted-foreground text-center">
              No online booking interest requests recorded yet. Once visitors click &ldquo;I&apos;m
              Interested in Booking Online&rdquo; on an unclaimed clinic page, the top clinics will
              appear ranked here.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {rankedClinics.map((item) => {
                const isSelected = selectedClinicId === item.clinicId;
                const pct = Math.round((item.count / maxClinicDemand) * 100);
                const share =
                  summary.total > 0 ? Math.round((item.count / summary.total) * 100) : 0;
                const isUnclaimed = item.clinic?.isClaimed === false;
                return (
                  <button
                    key={item.clinicId}
                    type="button"
                    onClick={() =>
                      setSelectedClinicId((prev) => (prev === item.clinicId ? '' : item.clinicId))
                    }
                    className={`w-full text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-primary bg-primary/5'
                        : 'border-border bg-background/60 hover:bg-muted/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1.5">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-foreground truncate">
                          {item.clinic?.name || item.clinicId}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {[item.clinic?.city, item.clinic?.area].filter(Boolean).join(' · ') ||
                            'Location'}
                          {item.clinic?.phone ? ` · ${item.clinic.phone}` : ''}
                          {' · '}
                          <span className={isUnclaimed ? 'text-warning font-medium' : 'text-success font-medium'}>
                            {isUnclaimed ? 'Unclaimed' : 'Claimed'}
                          </span>
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono tabular-nums font-bold text-foreground">
                          {item.count} {item.count === 1 ? 'request' : 'requests'}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-muted-foreground">
                          {share}% · {item.contactsCount} contact{item.contactsCount === 1 ? '' : 's'}
                        </p>
                      </div>
                    </div>
                    <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full bg-primary transition-all"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 7-Day Trend Bar Chart */}
        <div className="lg:col-span-4 bg-card border border-border rounded-2xl p-5 shadow-soft flex flex-col justify-between">
          <div className="mb-4">
            <h2 className="font-display text-base font-bold text-foreground flex items-center gap-1.5">
              <CalendarClock className="w-4 h-4 text-primary" />
              Last 7 Days Trend
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Daily online booking interest submissions (IST).
            </p>
          </div>

          <div className="h-44 flex items-end justify-between gap-2 pt-4 px-1">
            {dailySeries.days.map((d) => {
              const heightPct = d.count === 0 ? 4 : Math.max(12, Math.round((d.count / dailySeries.maxCount) * 100));
              return (
                <div key={d.key} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                  <span className="text-[11px] font-mono tabular-nums font-semibold text-foreground">
                    {d.count > 0 ? d.count : ''}
                  </span>
                  <div
                    title={`${d.label}: ${d.count} request${d.count === 1 ? '' : 's'}`}
                    className={`w-full max-w-[34px] rounded-t-lg transition-all ${
                      d.count > 0 ? 'bg-primary' : 'bg-muted'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                  <span className="text-[10px] font-mono text-muted-foreground whitespace-nowrap">
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Individual Requests Table */}
      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-soft">
        <div className="p-4 border-b border-border space-y-3 bg-muted/20">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search clinic, area, patient name, contact, or note..."
                className="w-full h-9 pl-8 pr-3 text-xs bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setFilters([]);
                  setSelectedClinicId('');
                }}
                className="self-start sm:self-auto inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Clear filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mr-1">
              Filter:
            </span>
            <FilterToggleChip
              label="Unclaimed only"
              count={filterCounts.unclaimed}
              tone="warning"
              active={filters.includes('unclaimed_only')}
              onClick={() => setFilters((prev) => toggleInList(prev, 'unclaimed_only'))}
            />
            <FilterToggleChip
              label="Has contact"
              count={filterCounts.hasContact}
              tone="success"
              active={filters.includes('has_contact')}
              onClick={() => setFilters((prev) => toggleInList(prev, 'has_contact'))}
            />
            <FilterToggleChip
              label="Last 7 days"
              count={filterCounts.last7}
              active={filters.includes('last_7_days')}
              onClick={() => setFilters((prev) => toggleInList(prev, 'last_7_days'))}
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          {paginatedRows.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted-foreground">
              {interestRows.length === 0
                ? 'No booking interest requests yet.'
                : 'No requests match the selected filters.'}
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-muted border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="text-left font-medium py-3 px-4">Clinic</th>
                  <th className="text-left font-medium py-3 px-4">Patient &amp; Contact</th>
                  <th className="text-left font-medium py-3 px-4">Note / Preference</th>
                  <th className="text-left font-medium py-3 px-4">Requested At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {paginatedRows.map((row) => {
                  const c = clinicById[row.clinicId];
                  const contact = row.patientContact?.trim() || '';
                  const profileEmail = row.userId ? profilesById[row.userId]?.email || '' : '';
                  const isEmail = contact.includes('@');
                  return (
                    <tr key={row.id} className="hover:bg-muted/40 align-top">
                      <td className="py-3 px-4 min-w-[200px]">
                        <p className="font-semibold text-foreground">{c?.name || row.clinicId}</p>
                        <p className="text-xs text-muted-foreground">
                          {[c?.city, c?.area].filter(Boolean).join(' · ') || '—'}
                          {c?.isClaimed === false ? (
                            <span className="text-warning font-medium"> · Unclaimed</span>
                          ) : null}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs space-y-0.5">
                        <p className="font-medium text-foreground">
                          {row.patientName || 'Anonymous visitor'}
                        </p>
                        {isEmail ? (
                          <ContactEmailCell email={contact} />
                        ) : (
                          <>
                            {contact && (
                              <a
                                href={`tel:${contact.replace(/[^\d+]/g, '')}`}
                                className="inline-flex items-center gap-1 font-mono text-primary hover:underline"
                              >
                                <Phone className="w-3 h-3 shrink-0" />
                                {contact}
                              </a>
                            )}
                            {profileEmail && <ContactEmailCell email={profileEmail} />}
                          </>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-muted-foreground max-w-xs whitespace-pre-line">
                        {row.preferredNote || '—'}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-muted-foreground whitespace-nowrap">
                        {row.createdAt ? formatDateTimeIST(row.createdAt) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <AdminPaginationBar
          totalItems={filteredRows.length}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>
    </div>
  );
}
