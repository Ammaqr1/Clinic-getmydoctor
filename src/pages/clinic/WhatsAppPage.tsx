import { Link } from 'react-router-dom';
import { ClinicWorkspaceLayout } from '../../components/ClinicWorkspaceLayout';

const PLANNED_TEMPLATES = [
  { name: 'booking_confirmed', trigger: 'After any booking (web, walk-in, or bot)', category: 'Utility' },
  { name: 'appointment_reminder', trigger: 'Evening before & 2 hours before session', category: 'Utility' },
  { name: 'turn_approaching', trigger: 'When 2 tokens away from consultation', category: 'Utility' },
  { name: 'session_cancelled', trigger: 'When clinic cancels a session', category: 'Utility' },
  { name: 'invoice_ready', trigger: 'Invoice generated (PDF document header)', category: 'Utility' },
  { name: 'prescription_shared', trigger: 'When doctor shares visit prescription', category: 'Utility' },
];

export function WhatsAppPage() {
  return (
    <ClinicWorkspaceLayout
      title="WhatsApp Business Integration"
      subtitle="Phase 2 — Meta Cloud API Embedded Signup & menu-driven booking bot."
      allowWithoutOrg
    >
      {() => (
        <div className="space-y-6">
          <div className="bg-card border border-border rounded-2xl p-6 space-y-3 shadow-soft">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">
              Phase 2 Roadmap
            </p>
            <h2 className="font-display text-lg font-bold text-foreground">
              WhatsApp booking is reserved for Phase 2 activation
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed max-w-2xl">
              Per your current build scope, live Meta Cloud API webhooks, Embedded Signup token
              exchange, and automated template sends are paused while your core booking engine,
              reception queue, doctor desk, and GST billing operate through the web platform.
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <Link
                to="/clinic/reception"
                className="px-4 py-2.5 text-xs font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90"
              >
                Open Reception Queue
              </Link>
              <Link
                to="/clinics"
                className="px-4 py-2.5 text-xs font-medium text-foreground bg-background border border-border rounded-xl hover:bg-muted"
              >
                View Public Clinics
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-card border border-border rounded-2xl p-6 space-y-3 shadow-soft">
              <h3 className="font-display text-base font-bold text-foreground">
                01 · Meta Tech Provider Onboarding
              </h3>
              <ul className="text-sm text-muted-foreground space-y-2 list-disc list-inside">
                <li>Each clinic connects its own WhatsApp Business number via Embedded Signup.</li>
                <li>
                  Meta bills utility messages directly (~₹0.15 per template message in India).
                </li>
                <li>
                  Coexistence onboarding notice: numbers on Cloud API cannot remain on standard
                  WhatsApp Business unless coexistence mode is selected.
                </li>
              </ul>
            </div>

            <div className="bg-card border border-border rounded-2xl p-6 space-y-3 shadow-soft">
              <h3 className="font-display text-base font-bold text-foreground">
                02 · Menu-Driven Booking Flow
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Structured interactive lists and reply buttons call the exact same transactional
                booking engine used by the patient web portal and reception desk—supporting{' '}
                <span className="font-mono text-xs text-foreground font-medium">
                  STATUS · CANCEL · RESCHEDULE · MENU
                </span>{' '}
                and human reception handover.
              </p>
            </div>
          </div>

          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-soft">
            <div className="p-4 bg-muted border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">
                Planned Meta Utility Templates
              </h3>
            </div>
            <table className="w-full text-sm">
              <thead className="bg-muted/70 border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="text-left font-medium py-2.5 px-4">Template Name</th>
                  <th className="text-left font-medium py-2.5 px-4">Trigger Event</th>
                  <th className="text-left font-medium py-2.5 px-4">Category</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {PLANNED_TEMPLATES.map((tpl) => (
                  <tr key={tpl.name}>
                    <td className="py-2.5 px-4 font-mono text-xs font-semibold text-foreground">
                      {tpl.name}
                    </td>
                    <td className="py-2.5 px-4 text-muted-foreground">{tpl.trigger}</td>
                    <td className="py-2.5 px-4 text-xs text-muted-foreground">{tpl.category}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </ClinicWorkspaceLayout>
  );
}
