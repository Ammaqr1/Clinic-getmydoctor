import { Navbar } from './Navbar';
import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  CalendarCheck2,
  MapPin,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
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

interface Props {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  requireAuth?: boolean;
  authHeading?: string;
  authDescription?: string;
  headerActions?: React.ReactNode;
}

const PATIENT_NAV_ITEMS = [
  { to: '/clinics', label: 'Find Clinics', icon: MapPin },
  { to: '/app/visits', label: 'My Visits', icon: CalendarCheck2 },
  { to: '/app/family', label: 'Family Profiles', icon: Users },
  { to: '/app/invoices', label: 'My Invoices', icon: Receipt },
];

function PatientSidebarBody({
  displayName,
  city,
}: {
  displayName: string;
  city: string;
}) {
  const location = useLocation();
  const { open, isMobile, setOpenMobile, toggleSidebar } = useSidebar();
  const collapsed = !open && !isMobile;

  return (
    <>
      <SidebarHeader className={collapsed ? 'p-3 items-center' : 'p-4'}>
        {collapsed ? (
          <div
            title={displayName}
            className="w-9 h-9 rounded-xl bg-sidebar-accent border border-sidebar-border flex items-center justify-center font-display text-sm font-bold text-sidebar-foreground"
          >
            {displayName.charAt(0).toUpperCase()}
          </div>
        ) : (
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] uppercase tracking-wider text-sidebar-foreground/60">
                Patient Portal
              </p>
              <p className="font-display text-base font-semibold text-sidebar-foreground truncate mt-0.5">
                {displayName}
              </p>
              <p className="text-xs text-sidebar-foreground/70 mt-0.5 truncate">{city}</p>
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
          {PATIENT_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              location.pathname === item.to ||
              (item.to === '/clinics' &&
                (location.pathname === '/' || location.pathname.startsWith('/c/')));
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

export function PatientWorkspaceLayout({
  title,
  subtitle,
  children,
  requireAuth = true,
  authHeading = 'Patient Portal',
  authDescription = 'Sign in to track live token queues, reschedule visits, manage family profiles, and view prescriptions and GST invoices.',
  headerActions,
}: Props) {
  const { user, profile, authReady, signInWithGoogle } = useAuth();

  if (!authReady) return null;

  const displayName = profile?.fullName || user?.displayName || 'Patient Account';
  const city = profile?.city || 'Kochi';

  return (
    <SidebarProvider>
      <Sidebar>
        <PatientSidebarBody displayName={displayName} city={city} />
      </Sidebar>

      <SidebarInset>
        <Navbar />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-border pb-4">
            <div className="flex items-start gap-3 min-w-0">
              <SidebarTrigger className="mt-1" />
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground">
                  Patient Portal · All times in IST
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight mt-0.5">
                  {title}
                </h1>
                {subtitle && <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>}
              </div>
            </div>
            {headerActions && <div className="flex flex-wrap items-center gap-2 shrink-0">{headerActions}</div>}
          </div>

          {requireAuth && !user ? (
            <Card className="max-w-xl mx-auto text-center">
              <CardHeader className="items-center">
                <CardTitle className="text-xl">{authHeading}</CardTitle>
                <CardDescription className="text-sm max-w-md">{authDescription}</CardDescription>
              </CardHeader>
              <CardContent className="flex justify-center">
                <Button onClick={() => signInWithGoogle({ portalMode: 'patient' })}>
                  Sign In with Google
                </Button>
              </CardContent>
            </Card>
          ) : (
            children
          )}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
