import { Printer, X } from 'lucide-react';
import type { Invoice } from '../types/clinicq';
import { formatDateTimeIST, formatINR } from '../lib/bookingEngine';

interface Props {
  invoice: Invoice;
  onClose: () => void;
}

export function InvoiceModal({ invoice, onClose }: Props) {
  return (
    <div className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-card border border-border rounded-2xl max-w-2xl w-full p-8 shadow-lift">
        <div className="flex items-start justify-between gap-4 pb-6 border-b border-border no-print">
          <div>
            <p className="text-xs text-muted-foreground">Tax Invoice & Visit Receipt</p>
            <h2 className="text-lg font-semibold text-foreground font-mono tabular-nums mt-0.5">
              {invoice.invoiceNo}
            </h2>
            {invoice.createdAt ? (
              <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
                Issued: {formatDateTimeIST(invoice.createdAt)}
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice"
              className="p-2 text-muted-foreground hover:text-foreground border border-border rounded-xl cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="pt-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-semibold text-foreground">
                {invoice.clinicName}
              </h3>
              <p className="text-sm text-muted-foreground mt-1">{invoice.clinicAddress}</p>
              {invoice.clinicGstin && (
                <p className="text-xs font-mono text-muted-foreground mt-1">
                  GSTIN: {invoice.clinicGstin}
                </p>
              )}
            </div>
            <div className="sm:text-right">
              <p className="text-xs text-muted-foreground">Billed To</p>
              <p className="text-sm font-semibold text-foreground">{invoice.patientName}</p>
              {invoice.patientPhone && (
                <p className="text-xs font-mono text-muted-foreground mt-0.5">
                  {invoice.patientPhone}
                </p>
              )}
              <p className="text-xs text-muted-foreground mt-2">
                Status:{' '}
                <span
                  className={
                    invoice.status === 'paid'
                      ? 'text-success font-semibold'
                      : invoice.status === 'partial'
                      ? 'text-warning font-semibold'
                      : 'text-destructive font-semibold'
                  }
                >
                  {invoice.status.toUpperCase()}
                </span>
              </p>
            </div>
          </div>

          <div className="border border-border rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="text-left font-medium py-2.5 px-4">Description</th>
                  <th className="text-right font-medium py-2.5 px-4">Qty</th>
                  <th className="text-right font-medium py-2.5 px-4">Rate</th>
                  <th className="text-right font-medium py-2.5 px-4">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {invoice.items.map((item, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 px-4 text-foreground">{item.description}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-muted-foreground">
                      {item.qty}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-muted-foreground">
                      {formatINR(item.unitPrice)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-foreground font-medium">
                      {formatINR(item.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col sm:flex-row sm:justify-between gap-6 pt-2">
            <div className="text-xs text-muted-foreground space-y-1">
              <p className="font-semibold text-foreground">Payments Recorded</p>
              {invoice.payments.length === 0 ? (
                <p>No payments recorded yet.</p>
              ) : (
                invoice.payments.map((p, i) => (
                  <p key={i} className="font-mono tabular-nums">
                    {p.method.toUpperCase()} · {formatINR(p.amount)}
                    {p.paidAt ? ` · ${formatDateTimeIST(p.paidAt)}` : ''}
                    {p.reference ? ` · Ref: ${p.reference}` : ''}
                  </p>
                ))
              )}
            </div>

            <div className="w-full sm:w-64 space-y-1.5 text-sm">
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatINR(invoice.subtotal)}</span>
              </div>
              {invoice.discount > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Discount</span>
                  <span className="font-mono tabular-nums">-{formatINR(invoice.discount)}</span>
                </div>
              )}
              {invoice.taxAmount > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>GST ({invoice.taxRate}%)</span>
                  <span className="font-mono tabular-nums">{formatINR(invoice.taxAmount)}</span>
                </div>
              )}
              <div className="flex justify-between font-semibold text-foreground pt-2 border-t border-border">
                <span>Total</span>
                <span className="font-mono tabular-nums">{formatINR(invoice.total)}</span>
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Amount Paid</span>
                <span className="font-mono tabular-nums">{formatINR(invoice.paidAmount)}</span>
              </div>
              <div className="flex justify-between text-xs font-semibold text-foreground">
                <span>Balance Due</span>
                <span className="font-mono tabular-nums">
                  {formatINR(Math.max(0, invoice.total - invoice.paidAmount))}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
