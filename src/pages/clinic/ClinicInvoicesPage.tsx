import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { FileText, IndianRupee } from 'lucide-react';
import { db } from '../../lib/firebase';
import { formatINR } from '../../lib/bookingEngine';
import { ClinicWorkspaceLayout } from '../../components/ClinicWorkspaceLayout';
import { InvoiceModal } from '../../components/InvoiceModal';
import type { Clinic, Invoice, Organization, PaymentMethod } from '../../types/clinicq';

function ClinicInvoicesContent({ org, clinic }: { org: Organization; clinic: Clinic | null }) {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'unpaid' | 'partial' | 'paid'>('all');
  const [loading, setLoading] = useState(false);
  const [viewInvoice, setViewInvoice] = useState<Invoice | null>(null);
  const [payTarget, setPayTarget] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('upi');
  const [payRef, setPayRef] = useState('');

  const loadInvoices = async () => {
    setLoading(true);
    try {
      const q = clinic
        ? query(
            collection(db, 'invoices'),
            where('orgId', '==', org.id),
            where('clinicId', '==', clinic.id),
            limit(60)
          )
        : query(collection(db, 'invoices'), where('orgId', '==', org.id), limit(60));
      const snap = await getDocs(q);
      setInvoices(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Invoice)));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInvoices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [org.id, clinic?.id]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget || payAmount <= 0) return;
    const newPaid = Math.min(payTarget.total, payTarget.paidAmount + payAmount);
    const newStatus = newPaid >= payTarget.total ? 'paid' : 'partial';
    const updatedPayments = [
      ...payTarget.payments,
      {
        amount: payAmount,
        method: payMethod,
        reference: payRef.trim(),
        paidAt: new Date().toISOString(),
      },
    ];

    await updateDoc(doc(db, 'invoices', payTarget.id), {
      paidAmount: newPaid,
      status: newStatus,
      payments: updatedPayments,
      updatedAt: serverTimestamp(),
    });
    setPayTarget(null);
    setPayRef('');
    await loadInvoices();
  };

  const filtered = invoices.filter((i) =>
    statusFilter === 'all' ? true : i.status === statusFilter
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 bg-muted border border-border rounded-xl">
          {(['all', 'unpaid', 'partial', 'paid'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg capitalize cursor-pointer ${
                statusFilter === s
                  ? 'bg-card text-foreground shadow-soft'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground font-mono tabular-nums">
          {filtered.length} invoices
        </p>
      </div>

      <div className="bg-card border border-border rounded-2xl overflow-x-auto shadow-soft">
        {loading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Loading invoices...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            No invoices found. Generate an invoice directly from any visit in Reception Queue.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted border-b border-border text-xs text-muted-foreground">
              <tr>
                <th className="text-left font-medium py-3 px-4">Invoice No</th>
                <th className="text-left font-medium py-3 px-4">Patient</th>
                <th className="text-right font-medium py-3 px-4">Total</th>
                <th className="text-right font-medium py-3 px-4">Paid</th>
                <th className="text-left font-medium py-3 px-4">Status</th>
                <th className="text-right font-medium py-3 px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((inv) => (
                <tr key={inv.id} className="hover:bg-muted/40">
                  <td className="py-3 px-4 font-mono tabular-nums font-semibold text-foreground">
                    {inv.invoiceNo}
                  </td>
                  <td className="py-3 px-4">
                    <p className="font-semibold text-foreground">{inv.patientName}</p>
                    <p className="text-xs font-mono text-muted-foreground">
                      {inv.patientPhone || ''}
                    </p>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-foreground">
                    {formatINR(inv.total)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-muted-foreground">
                    {formatINR(inv.paidAmount)}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`text-xs font-semibold ${
                        inv.status === 'paid'
                          ? 'text-success'
                          : inv.status === 'partial'
                          ? 'text-warning'
                          : 'text-destructive'
                      }`}
                    >
                      {inv.status.toUpperCase()}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right space-x-2">
                    {inv.status !== 'paid' && inv.status !== 'void' && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayTarget(inv);
                          setPayAmount(Math.max(0, inv.total - inv.paidAmount));
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-secondary-foreground bg-secondary border border-border rounded-lg hover:opacity-90 cursor-pointer"
                      >
                        <IndianRupee className="w-3 h-3" />
                        Collect
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setViewInvoice(inv)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-foreground border border-border rounded-lg hover:bg-muted cursor-pointer"
                    >
                      <FileText className="w-3 h-3" />
                      Print / PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {payTarget && (
        <div className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleRecordPayment}
            className="bg-card border border-border rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-lift"
          >
            <h3 className="font-display text-lg font-bold text-foreground">
              Record Payment ({payTarget.invoiceNo})
            </h3>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">Amount (₹)</label>
              <input
                type="number"
                required
                min={1}
                max={payTarget.total - payTarget.paidAmount}
                value={payAmount}
                onChange={(e) => setPayAmount(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">Method</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl"
              >
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
                <option value="card">Card</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Reference / UTR (optional)
              </label>
              <input
                type="text"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="px-4 py-2 text-xs font-medium text-foreground border border-border rounded-xl cursor-pointer hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 cursor-pointer"
              >
                Save Payment
              </button>
            </div>
          </form>
        </div>
      )}

      {viewInvoice && <InvoiceModal invoice={viewInvoice} onClose={() => setViewInvoice(null)} />}
    </div>
  );
}

export function ClinicInvoicesPage() {
  return (
    <ClinicWorkspaceLayout
      title="Billing & Invoices"
      subtitle="Track sequential GST invoices, UPI/Cash/Card collections, and printable PDF receipts."
    >
      {({ org, clinic }) => <ClinicInvoicesContent org={org} clinic={clinic} />}
    </ClinicWorkspaceLayout>
  );
}
