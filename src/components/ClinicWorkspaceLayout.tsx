import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  CalendarClock,
  ClipboardList,
  MessageSquare,
  Receipt,
  Stethoscope,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { seedDemoClinicCatalog } from '../lib/demoSeed';
import type { Clinic, Organization } from '../types/clinicq';

interface Props {
  title: string;
  subtitle?: string;
  children: (ctx: {
    org: Organization;
    clinic: Clinic | null;
    allOrgClinics: Clinic[];
  }) => React.ReactNode;
  allowWithoutOrg?: boolean;
}

export function ClinicWorkspaceLayout({ title, subtitle, children, allowWithoutOrg }: Props) {
  const {
    user,
    authReady,
    organizations,
    orgClinics,
    memberships,
    isPlatformAdmin,
    signInWithGoogle,
    refreshUserData,
  } = useAuth();
  const location = useLocation();
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [selectedClinicId, setSelectedClinicId] = useState<string>('');
  const [seedBusy, setSeedBusy] = useState(false);
  const [seedMessage, setSeedMessage] = useState('');

  const activeOrg =
    organizations.find((o) => o.id === selectedOrgId) || organizations[0] || null;
  const scopedClinics = activeOrg
    ? orgClinics.filter((c) => c.orgId === activeOrg.id)
    : [];
  const activeClinic =
    scopedClinics.find((c) => c.id === selectedClinicId) || scopedClinics[0] || null;
  const activeMembership = activeOrg
    ? memberships.find((m) => m.orgId === activeOrg.id)
    : null;

  const navItems = [
    { to: '/clinic/reception', label: 'Reception Queue', icon: ClipboardList },
    { to: '/clinic/doctor', label: 'Doctor Desk', icon: Stethoscope },
    { to: '/clinic/doctors', label: 'Doctors & Schedules', icon: CalendarClock },
    { to: '/clinic/invoices', label: 'Billing & Invoices', icon: Receipt },
    { to: '/clinic/reports', label: 'Reports', icon: BarChart3 },
    { to: '/clinic/staff', label: 'Staff & Audit', icon: Users },
    { to: '/clinic/settings', label: 'Clinic Settings', icon: Building2 },
    { to: '/clinic/whatsapp', label: 'WhatsApp Integration', icon: MessageSquare },
  ];

  const handleSeedDemo = async () => {
    if (!user) return;
    setSeedBusy(true);
    setSeedMessage('');
    try {
      const res = await seedDemoClinicCatalog(user, isPlatformAdmin);
      setSeedMessage(res.message);
      await refreshUserData();
    } catch (err) {
      setSeedMessage(err instanceof Error ? err.message : 'Unable to initialize sample data.');
    } finally {
      setSeedBusy(false);
    }
  };

  if (!authReady) return null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Dark Botanical Sidebar */}
        <aside className="lg:col-span-3 bg-sidebar text-sidebar-foreground border border-sidebar-border rounded-2xl p-4 shadow-soft space-y-5 lg:sticky lg:top-24">
          {activeOrg ? (
            <div className="pb-4 border-b border-sidebar-border space-y-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-sidebar-foreground/60">
                  Organization
                </p>
                {organizations.length > 1 ? (
                  <select
                    value={activeOrg.id}
                    onChange={(e) => setSelectedOrgId(e.target.value)}
                    className="mt-1.5 w-full px-2.5 py-1.5 text-sm font-medium bg-sidebar-accent border border-sidebar-border text-sidebar-foreground rounded-lg focus:outline-none"
                  >
                    {organizations.map((o) => (
                      <option key={o.id} value={o.id} className="bg-ink text-ink-foreground">
                        {o.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="font-display text-base font-semibold text-sidebar-foreground truncate mt-0.5">
                    {activeOrg.name}
                  </p>
                )}
                {activeMembership && (
                  <p className="text-xs text-sidebar-foreground/70 capitalize mt-0.5">
                    Role: {activeMembership.role}
                  </p>
                )}
              </div>

              {scopedClinics.length > 0 && (
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-sidebar-foreground/60 mb-1">
                    Active Location
                  </p>
                  <select
                    value={activeClinic?.id || ''}
                    onChange={(e) => setSelectedClinicId(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-medium bg-sidebar-accent border border-sidebar-border text-sidebar-foreground rounded-lg focus:outline-none"
                  >
                    {scopedClinics.map((c) => (
                      <option key={c.id} value={c.id} className="bg-ink text-ink-foreground">
                        {c.name} ({c.city})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          ) : (
            <div className="pb-4 border-b border-sidebar-border">
              <p className="text-[11px] uppercase tracking-wider text-sidebar-foreground/60">
                Clinic Workspace
              </p>
              <p className="font-display text-base font-semibold text-sidebar-foreground mt-0.5">
                Setup & Operations
              </p>
            </div>
          )}

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-xl transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-sidebar-primary text-sidebar-primary-foreground font-semibold shadow-soft'
                      : 'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground font-medium'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </aside>

        {/* Main Workspace Content */}
        <main className="lg:col-span-9 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Clinic Workspace · {activeClinic ? activeClinic.name : 'Setup'}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight mt-0.5">
                {title}
              </h1>
              {subtitle && <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>}
            </div>
          </div>

          {!user && !allowWithoutOrg ? (
            <div className="bg-card border border-border rounded-2xl p-8 text-center shadow-soft">
              <h2 className="font-display text-lg font-semibold text-foreground mb-2">
                Sign in to access Clinic Workspace
              </h2>
              <p className="text-sm text-muted-foreground max-w-md mx-auto mb-5">
                Sign in with your Google account to manage clinic reception queues, doctor
                schedules, and GST billing.
              </p>
              <button
                type="button"
                onClick={() => signInWithGoogle({ portalMode: 'clinic' })}
                className="px-5 py-2.5 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 transition-opacity cursor-pointer"
              >
                Sign In with Google
              </button>
            </div>
          ) : !activeOrg && !allowWithoutOrg ? (
            <div className="bg-card border border-border rounded-2xl p-8 space-y-4 shadow-soft">
              <h2 className="font-display text-lg font-semibold text-foreground">
                Set up your Clinic Organization
              </h2>
              <p className="text-sm text-muted-foreground max-w-xl leading-relaxed">
                You are not linked to an organization yet. Create your own clinic organization in
                Clinic Settings, or load a sample Indian clinic network (2 clinics, 3 doctors, 5
                days of sessions) to test the full reception and booking engine immediately.
              </p>
              {seedMessage && (
                <p className="text-xs font-medium text-secondary-foreground bg-secondary border border-border rounded-xl p-3">
                  {seedMessage}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  to="/clinic/settings"
                  className="px-4 py-2.5 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 transition-opacity"
                >
                  Create Organization
                </Link>
                <button
                  type="button"
                  disabled={seedBusy}
                  onClick={handleSeedDemo}
                  className="px-4 py-2.5 text-sm font-medium text-foreground bg-background border border-border rounded-xl hover:bg-muted transition-colors cursor-pointer"
                >
                  {seedBusy ? 'Initializing...' : 'Load Sample Clinic Network'}
                </button>
              </div>
            </div>
          ) : (
            children({
              org: activeOrg as Organization,
              clinic: activeClinic,
              allOrgClinics: scopedClinics,
            })
          )}
        </main>
      </div>
    </div>
  );
}
