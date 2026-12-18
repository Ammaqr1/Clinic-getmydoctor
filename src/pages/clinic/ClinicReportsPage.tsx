import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { addDays, formatINR, todayISTDate } from '../../lib/bookingEngine';
import { ClinicWorkspaceLayout } from '../../components/ClinicWorkspaceLayout';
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
        const [apptSnap, invSnap] = await Promise.all([
          getDocs(query(collection(db, 'appointments'), where('orgId', '==', org.id), limit(200))),
          getDocs(query(collection(db, 'invoices'), where('orgId', '==', org.id), limit(200))),
        ]);
        if (!active) return;
        setAppointments(apptSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Appointment)));
        setInvoices(invSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Invoice)));
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [org.id]);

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
            <div className="bg-card border border-border rounded-2xl p-6 space-y-4 shadow-soft">
              <h2 className="font-display text-base font-bold text-foreground">
                Collections by Payment Method
              </h2>
              <div className="space-y-3 text-sm">
                {(['upi', 'cash', 'card'] as const).map((method) => (
                  <div key={method} className="flex items-center justify-between">
                    <span className="uppercase text-xs font-medium text-muted-foreground">
                      {method}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-foreground">
                      {formatINR(metrics.byMethod[method] || 0)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-card border border-border rounded-2xl p-6 space-y-4 shadow-soft">
              <h2 className="font-display text-base font-bold text-foreground">
                Bookings by Channel
              </h2>
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">Patient Web App</span>
                  <span className="font-mono tabular-nums font-semibold text-foreground">
                    {metrics.webBookings}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    Reception Walk-in
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-foreground">
                    {metrics.walkins}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    WhatsApp (Phase 2)
                  </span>
                  <span className="font-mono tabular-nums text-muted-foreground">0</span>
                </div>
              </div>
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
