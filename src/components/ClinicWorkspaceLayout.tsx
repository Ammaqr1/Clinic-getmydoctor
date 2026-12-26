import { Navbar } from './Navbar';
import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  CalendarClock,
  ClipboardList,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from './ui/sidebar';
import type { Clinic, Organization } from '../types/clinicq';

interface Props {
  title: string;
  subtitle?: string;
  children: (ctx: {
    org: Organization;
    clinic: Clinic | null;
    allOrgClinics: Clinic[];
    selectClinic: (clinicId: string) => void;
    canManageClinics: boolean;
  }) => React.ReactNode;
  allowWithoutOrg?: boolean;
}

const NAV_ITEMS = [
  { to: '/clinic/reception', label: 'Reception Queue', icon: ClipboardList },
  { to: '/clinic/doctor', label: 'Doctor Desk', icon: Stethoscope },
  { to: '/clinic/doctors', label: 'Doctors & Schedules', icon: CalendarClock },
  { to: '/clinic/invoices', label: 'Billing & Invoices', icon: Receipt },
  { to: '/clinic/reports', label: 'Reports', icon: BarChart3 },
  { to: '/clinic/staff', label: 'Staff & Audit', icon: Users },
  { to: '/clinic/settings', label: 'Clinic Settings', icon: Building2 },
  { to: '/clinic/whatsapp', label: 'WhatsApp Integration', icon: MessageSquare },
];

function ClinicSidebarBody({
  organizations,
  activeOrg,
  setSelectedOrgId,
  scopedClinics,
  activeClinic,
  setSelectedClinicId,
  activeMembershipRole,
  canManageClinics,
}: {
  organizations: Organization[];
  activeOrg: Organization | null;
  setSelectedOrgId: (id: string) => void;
  scopedClinics: Clinic[];
  activeClinic: Clinic | null;
  setSelectedClinicId: (id: string) => void;
  activeMembershipRole?: string;
  canManageClinics: boolean;
}) {
  const location = useLocation();
  const { open, isMobile, setOpenMobile, toggleSidebar } = useSidebar();
  const collapsed = !open && !isMobile;

  return (
    <>
      <SidebarHeader className={collapsed ? 'p-3 items-center' : 'p-4'}>
        {collapsed ? (
          <div
            title={activeOrg?.name || 'Clinic Workspace'}
            className="w-9 h-9 rounded-xl bg-sidebar-accent border border-sidebar-border flex items-center justify-center font-display text-sm font-bold text-sidebar-foreground"
          >
            {(activeOrg?.name || 'C').charAt(0).toUpperCase()}
          </div>
        ) : activeOrg ? (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] uppercase tracking-wider text-sidebar-foreground/60">
                  Organization
                </p>
                {organizations.length > 1 ? (
                  <Select value={activeOrg.id} onValueChange={setSelectedOrgId}>
                    <SelectTrigger
                      title={activeOrg.name}
                      className="mt-1.5 h-8 w-full max-w-full overflow-hidden text-xs font-medium bg-sidebar-accent border-sidebar-border text-sidebar-foreground focus:ring-sidebar-primary [&>span]:truncate [&>span]:min-w-0 [&>span]:block [&>span]:text-left"
                    >
                      <SelectValue placeholder="Select organization" />
                    </SelectTrigger>
                    <SelectContent className="max-w-[260px]">
                      {organizations.map((o) => (
                        <SelectItem key={o.id} value={o.id} title={o.name}>
                          <span className="block truncate max-w-[210px]">{o.name}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="font-display text-base font-semibold text-sidebar-foreground truncate mt-0.5">
                    {activeOrg.name}
                  </p>
                )}
                {activeMembershipRole && (
                  <p className="text-xs text-sidebar-foreground/70 capitalize mt-0.5">
                    Role: {activeMembershipRole}
                  </p>
                )}
              </div>
              {isMobile && (
                <button
                  type="button"
                  onClick={() => setOpenMobile(false)}
                  aria-label="Close sidebar"
                  className="p-1.5 rounded-lg text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {scopedClinics.length > 0 && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <p className="text-[11px] uppercase tracking-wider text-sidebar-foreground/60">
                    Active Location
                  </p>
                  {canManageClinics && (
                    <Link
                      to="/clinic/settings?new=1"
                      onClick={() => {
                        if (isMobile) setOpenMobile(false);
                      }}
                      className="inline-flex items-center gap-0.5 text-[11px] font-medium text-sidebar-primary hover:underline"
                    >
                      <Plus className="w-3 h-3" />
                      New
                    </Link>
                  )}
                </div>
                <Select
                  value={activeClinic?.id || ''}
                  onValueChange={setSelectedClinicId}
                >
                  <SelectTrigger
                    title={activeClinic ? `${activeClinic.name} (${activeClinic.city})` : undefined}
                    className="h-8 w-full max-w-full overflow-hidden text-xs font-medium bg-sidebar-accent border-sidebar-border text-sidebar-foreground focus:ring-sidebar-primary [&>span]:truncate [&>span]:min-w-0 [&>span]:block [&>span]:text-left"
                  >
                    <SelectValue placeholder="Select location" />
                  </SelectTrigger>
                  <SelectContent className="max-w-[260px]">
                    {scopedClinics.map((c) => (
                      <SelectItem
                        key={c.id}
                        value={c.id}
                        title={`${c.name} (${c.city})`}
                      >
                        <span className="block truncate max-w-[210px]">
                          {c.name} ({c.city})
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-sidebar-foreground/60">
                Clinic Workspace
              </p>
              <p className="font-display text-base font-semibold text-sidebar-foreground mt-0.5">
                Setup &amp; Operations
              </p>
            </div>
            {isMobile && (
              <button
                type="button"
                onClick={() => setOpenMobile(false)}
                aria-label="Close sidebar"
                className="p-1.5 rounded-lg text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </SidebarHeader>

      <SidebarContent>
        <SidebarMenu>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.to;
            return (
              <SidebarMenuItem key={item.to}>
                <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
                  <Link
                    to={item.to}
                    onClick={() => {
                      if (isMobile) setOpenMobile(false);
                    }}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarContent>

      {!isMobile && (
        <SidebarFooter>
          <SidebarMenuButton
            type="button"
            onClick={toggleSidebar}
            tooltip={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4 shrink-0" />
            ) : (
              <PanelLeftClose className="w-4 h-4 shrink-0" />
            )}
          </SidebarMenuButton>
        </SidebarFooter>
      )}
    </>
  );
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
  const [selectedOrgId, setSelectedOrgIdState] = useState<string>(() => {
    try {
      return localStorage.getItem('getmydoctor_active_org_id') || '';
    } catch {
      return '';
    }
  });
  const [selectedClinicId, setSelectedClinicIdState] = useState<string>(() => {
    try {
      return localStorage.getItem('getmydoctor_active_clinic_id') || '';
    } catch {
      return '';
    }
  });

  const setSelectedOrgId = (id: string) => {
    setSelectedOrgIdState(id);
    try {
      if (id) localStorage.setItem('getmydoctor_active_org_id', id);
      else localStorage.removeItem('getmydoctor_active_org_id');
    } catch {
      // ignore storage errors
    }
  };

  const setSelectedClinicId = (id: string) => {
    setSelectedClinicIdState(id);
    try {
      if (id) localStorage.setItem('getmydoctor_active_clinic_id', id);
      else localStorage.removeItem('getmydoctor_active_clinic_id');
    } catch {
      // ignore storage errors
    }
  };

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
  const canManageClinics =
    isPlatformAdmin || activeMembership?.role === 'owner' || activeMembership?.role === 'admin';

  if (!authReady) return null;

  return (
    <SidebarProvider>
      <Sidebar>
        <ClinicSidebarBody
          organizations={organizations}
          activeOrg={activeOrg}
          setSelectedOrgId={setSelectedOrgId}
          scopedClinics={scopedClinics}
          activeClinic={activeClinic}
          setSelectedClinicId={setSelectedClinicId}
          activeMembershipRole={activeMembership?.role}
          canManageClinics={canManageClinics}
        />
      </Sidebar>

      <SidebarInset>
        <Navbar />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
          <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
            <div className="flex items-start gap-3 min-w-0">
              <SidebarTrigger className="mt-1" />
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground">
                  Clinic Workspace · {activeClinic ? activeClinic.name : 'Setup'}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight mt-0.5">
                  {title}
                </h1>
                {subtitle && <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>}
              </div>
            </div>
          </div>

          {!user && !allowWithoutOrg ? (
            <Card className="text-center">
              <CardHeader className="items-center">
                <CardTitle className="text-lg">Sign in to access Clinic Workspace</CardTitle>
                <CardDescription className="text-sm max-w-md">
                  Sign in with your Google account to manage clinic reception queues, doctor
                  schedules, and GST billing.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex justify-center">
                <Button onClick={() => signInWithGoogle({ portalMode: 'clinic' })}>
                  Sign In with Google
                </Button>
              </CardContent>
            </Card>
          ) : !activeOrg && !allowWithoutOrg ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Set up your Clinic Organization</CardTitle>
                <CardDescription className="text-sm max-w-xl leading-relaxed">
                  You are not linked to an organization yet. Create your own clinic organization in
                  Clinic Settings, or load a sample Indian clinic network (2 clinics, 3 doctors, 5
                  days of sessions) to test the full reception and booking engine immediately.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Button asChild>
                    <Link to="/clinic/settings">Create Organization</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            children({
              org: activeOrg as Organization,
              clinic: activeClinic,
              allOrgClinics: scopedClinics,
              selectClinic: setSelectedClinicId,
              canManageClinics,
            })
          )}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
