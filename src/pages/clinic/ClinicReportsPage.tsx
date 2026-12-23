import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { mapAppointment, mapInvoice } from '../../lib/mappers';
import { addDays, formatINR, todayISTDate } from '../../lib/bookingEngine';
import { ClinicWorkspaceLayout } from '../../components/ClinicWorkspaceLayout';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import type { Appointment, Invoice, Organization } from '../../types/clinicq';

function ClinicReportsContent({ org }: { org: Organization }) {
  const [fromDate, setFromDate] = useState(addDays(todayISTDate(), -30));
  const [toDate, setToDate] = useState(addDays(todayISTDate(), 7));
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [apptRes, invRes] = await Promise.all([
          supabase
            .from('appointments')
            .select('*')
            .eq('org_id', org.id)
            .gte('date', fromDate)
            .lte('date', toDate)
            .limit(1000),
          supabase.from('invoices').select('*').eq('org_id', org.id).limit(1000),
        ]);
        if (apptRes.error) throw apptRes.error;
        if (invRes.error) throw invRes.error;
        if (!active) return;
        setAppointments((apptRes.data ?? []).map((r) => mapAppointment(r)));
        setInvoices((invRes.data ?? []).map((r) => mapInvoice(r)));
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [org.id, fromDate, toDate]);

  const metrics = useMemo(() => {
    const scopedAppts = appointments.filter((a) => a.date >= fromDate && a.date <= toDate);
    const totalAppts = scopedAppts.length;
    const walkins = scopedAppts.filter((a) => a.channel === 'walkin').length;
    const webBookings = scopedAppts.filter((a) => a.channel === 'web').length;
    const noShows = scopedAppts.filter((a) => a.status === 'no_show').length;
    const noShowRate = totalAppts > 0 ? Math.round((noShows / totalAppts) * 100) : 0;

    const totalRevenue = invoices.reduce((s, i) => s + (i.total || 0), 0);
    const totalCollected = invoices.reduce((s, i) => s + (i.paidAmount || 0), 0);

    const byMethod: Record<string, number> = { upi: 0, cash: 0, card: 0, online: 0 };
    invoices.forEach((inv) => {
      (inv.payments || []).forEach((p) => {
        byMethod[p.method] = (byMethod[p.method] || 0) + (p.amount || 0);
      });
    });

    return {
      totalAppts,
      walkins,
      webBookings,
      noShows,
      noShowRate,
      totalRevenue,
      totalCollected,
      byMethod,
    };
  }, [appointments, invoices, fromDate, toDate]);

  return (
    <div className="space-y-6">
      <div className="bg-card border border-border rounded-2xl p-4 shadow-soft flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>From</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-3 py-1.5 bg-background border border-input rounded-xl font-mono text-foreground"
          />
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>To</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-3 py-1.5 bg-background border border-input rounded-xl font-mono text-foreground"
          />
        </div>
      </div>

      {loading ? (
        <div className="h-32 bg-card border border-border rounded-2xl animate-pulse" />
      ) : (
        <>
          <div className="bg-card border border-border rounded-2xl shadow-soft grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border">
            <div className="p-5">
              <p className="text-xs text-muted-foreground">Total Appointments</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-foreground mt-1">
                {metrics.totalAppts}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Web {metrics.webBookings} · Walk-in {metrics.walkins}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-muted-foreground">No-Show Rate</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-foreground mt-1">
                {metrics.noShowRate}%
              </p>
              <p className="text-xs text-muted-foreground mt-1">{metrics.noShows} no-shows</p>
            </div>
            <div className="p-5">
              <p className="text-xs text-muted-foreground">Total Invoiced</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-foreground mt-1">
                {formatINR(metrics.totalRevenue)}
              </p>
              <p className="text-xs text-muted-foreground mt-1">{invoices.length} invoices</p>
            </div>
            <div className="p-5">
              <p className="text-xs text-muted-foreground">Total Collected</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-primary mt-1">
                {formatINR(metrics.totalCollected)}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Due: {formatINR(Math.max(0, metrics.totalRevenue - metrics.totalCollected))}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-soft">
              <h2 className="font-display text-base font-bold text-foreground p-4 pb-3">
                Collections by Payment Method
              </h2>
              <Table>
                <TableHeader className="bg-muted/80">
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Method</TableHead>
                    <TableHead className="text-right">Collected</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(['upi', 'cash', 'card'] as const).map((method) => (
                    <TableRow key={method}>
                      <TableCell className="uppercase text-xs font-medium text-muted-foreground">
                        {method}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums font-semibold text-foreground">
                        {formatINR(metrics.byMethod[method] || 0)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-soft">
              <h2 className="font-display text-base font-bold text-foreground p-4 pb-3">
                Bookings by Channel
              </h2>
              <Table>
                <TableHeader className="bg-muted/80">
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Channel</TableHead>
                    <TableHead className="text-right">Bookings</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell className="text-xs font-medium text-muted-foreground">
                      Patient Web App
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums font-semibold text-foreground">
                      {metrics.webBookings}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="text-xs font-medium text-muted-foreground">
                      Reception Walk-in
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums font-semibold text-foreground">
                      {metrics.walkins}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="text-xs font-medium text-muted-foreground">
                      WhatsApp (Phase 2)
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                      0
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function ClinicReportsPage() {
  return (
    <ClinicWorkspaceLayout
      title="Reports & Analytics"
      subtitle="Daily and monthly bookings, walk-in share, no-show rates, and payment collections."
    >
      {({ org }) => <ClinicReportsContent org={org} />}
    </ClinicWorkspaceLayout>
  );
}
