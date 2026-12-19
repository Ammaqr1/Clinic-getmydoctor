import { FileText, Printer, X } from 'lucide-react';
import type { Appointment, Session } from '../types/clinicq';
import {
  computeEstimatedTime,
  format12h,
  formatDateLabel,
  formatDateTimeIST,
} from '../lib/bookingEngine';
import { Button } from './ui/button';

interface Props {
  appointment: Appointment;
  session?: Session;
  onClose: () => void;
  onOpenInvoice?: (invoiceId: string) => void;
}

function statusDisplay(status: Appointment['status']) {
  switch (status) {
    case 'completed':
      return { label: 'Completed', className: 'text-success' };
    case 'in_consultation':
      return { label: 'In Consultation', className: 'text-primary' };
    case 'checked_in':
      return { label: 'Checked In', className: 'text-warning' };
    case 'cancelled':
      return { label: 'Cancelled', className: 'text-destructive' };
    case 'no_show':
      return { label: 'No Show', className: 'text-destructive' };
    default:
      return { label: 'Booked', className: 'text-warning' };
  }
}

export function VisitSummaryModal({
  appointment: appt,
  session,
  onClose,
  onOpenInvoice,
}: Props) {
  const st = statusDisplay(appt.status);
  const visitTime = appt.slotTime
    ? `${format12h(appt.slotTime)} IST`
    : session
      ? `${computeEstimatedTime(session, appt.tokenNo - 1)} IST`
      : appt.startTime
        ? `${format12h(appt.startTime)} IST`
        : '—';

  const hasSharedNotes = Boolean(appt.sharedWithPatient && appt.doctorNotes?.trim());
  const hasSharedRx = Boolean(appt.sharedWithPatient && appt.prescriptionText?.trim());
  const hasReason = Boolean(appt.reason?.trim());
  const hasCancelReason = Boolean(appt.status === 'cancelled' && appt.cancelReason?.trim());
  const hasAnyDetail = hasSharedNotes || hasSharedRx || hasReason || hasCancelReason;

  return (
    <div className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-card border border-border rounded-2xl max-w-2xl w-full p-6 sm:p-8 shadow-lift">
        {/* Header — mirrors InvoiceModal */}
        <div className="flex items-start justify-between gap-4 pb-6 border-b border-border">
          <div>
            <p className="text-xs text-muted-foreground">Visit Summary &amp; Consultation Record</p>
            <h2 className="text-lg font-semibold text-foreground font-mono tabular-nums mt-0.5">
              Token #{appt.tokenNo} · {formatDateLabel(appt.date)}
            </h2>
            <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
              Scheduled: {visitTime}
            </p>
          </div>
          <div className="flex items-center gap-2 no-print">
            <Button type="button" size="sm" onClick={() => window.print()}>
              <Printer className="w-4 h-4" />
              Print / Save PDF
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={onClose}
              aria-label="Close visit summary"
              className="h-9 w-9"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div className="pt-6 space-y-6">
          {/* Clinic / Patient summary header */}
          <div className="flex flex-col sm:flex-row sm:justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-semibold text-foreground">
                {appt.clinicName || 'Clinic'}
              </h3>
              <p className="text-sm text-muted-foreground mt-1">
                {appt.doctorName || 'Doctor'}
              </p>
              <p className="text-xs text-muted-foreground mt-1 capitalize">
                {appt.mode === 'slot' ? 'Fixed Slot Booking' : 'Queue Token'} ·{' '}
                {appt.channel.replace('_', ' ')}
              </p>
            </div>
            <div className="sm:text-right">
              <p className="text-xs text-muted-foreground">Patient</p>
              <p className="text-sm font-semibold text-foreground">
                {appt.patientName}
                {appt.patientRelation ? (
                  <span className="text-xs font-normal text-muted-foreground capitalize">
                    {' '}
                    ({appt.patientRelation})
                  </span>
                ) : null}
              </p>
              {appt.patientPhone && (
                <p className="text-xs font-mono text-muted-foreground mt-0.5">
                  {appt.patientPhone}
                </p>
              )}
              <p className="text-xs text-muted-foreground mt-2">
                Status:{' '}
                <span className={`font-semibold uppercase ${st.className}`}>{st.label}</span>
              </p>
            </div>
          </div>

          {/* Structured Notes & Reasons */}
          <div className="space-y-4">
            {hasCancelReason && (
              <div className="rounded-xl border border-destructive/25 bg-destructive/5 p-4 space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-destructive">
                  Cancellation Reason
                </p>
                <p className="text-sm text-foreground whitespace-pre-line leading-relaxed">
                  {appt.cancelReason}
                </p>
              </div>
            )}

            {hasReason && (
              <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Reason for Visit
                </p>
                <p className="text-sm text-foreground whitespace-pre-line leading-relaxed">
                  {appt.reason}
                </p>
              </div>
            )}

            {hasSharedNotes && (
              <div className="rounded-xl border border-border bg-background p-4 space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  Doctor&apos;s Consultation Notes
                </p>
                <p className="text-sm text-foreground whitespace-pre-line leading-relaxed">
                  {appt.doctorNotes}
                </p>
              </div>
            )}

            {hasSharedRx && (
              <div className="rounded-xl border border-border bg-background p-4 space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  Prescription (Rx)
                </p>
                <p className="text-sm font-mono text-foreground whitespace-pre-line leading-relaxed">
                  {appt.prescriptionText}
                </p>
              </div>
            )}

            {!hasAnyDetail && (
              <div className="rounded-xl border border-border bg-muted/30 p-5 text-center">
                <p className="text-sm font-medium text-foreground">
                  No consultation notes or reason recorded
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  If the doctor shares visit notes or a prescription, they will appear here.
                </p>
              </div>
            )}
          </div>

          {/* Footer metadata + Invoice link */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-border">
            <div className="text-[11px] font-mono text-muted-foreground space-y-0.5">
              {appt.createdAt ? <p>Booked: {formatDateTimeIST(appt.createdAt)}</p> : null}
              {appt.updatedAt ? <p>Updated: {formatDateTimeIST(appt.updatedAt)}</p> : null}
            </div>

            {appt.invoiceId && onOpenInvoice && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="no-print self-start sm:self-auto"
                onClick={() => {
                  const id = appt.invoiceId!;
                  onClose();
                  onOpenInvoice(id);
                }}
              >
                <FileText className="w-3.5 h-3.5" />
                View Invoice
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
