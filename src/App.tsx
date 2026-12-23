/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { APIProvider } from '@vis.gl/react-google-maps';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { Toaster } from './components/ui/sonner';
import { LandingPage } from './pages/LandingPage';
import { ClinicsDirectoryPage } from './pages/ClinicsDirectoryPage';
import { ClinicDetailPage } from './pages/ClinicDetailPage';
import { SignInPage } from './pages/SignInPage';
import { PatientVisitsPage } from './pages/PatientVisitsPage';
import { PatientFamilyPage } from './pages/PatientFamilyPage';
import { PatientInvoicesPage } from './pages/PatientInvoicesPage';
import { ReceptionQueuePage } from './pages/clinic/ReceptionQueuePage';
import { DoctorDeskPage } from './pages/clinic/DoctorDeskPage';
import { DoctorsSchedulesPage } from './pages/clinic/DoctorsSchedulesPage';
import { ClinicInvoicesPage } from './pages/clinic/ClinicInvoicesPage';
import { ClinicReportsPage } from './pages/clinic/ClinicReportsPage';
import { ClinicStaffPage } from './pages/clinic/ClinicStaffPage';
import { ClinicSettingsPage } from './pages/clinic/ClinicSettingsPage';
import { WhatsAppPage } from './pages/clinic/WhatsAppPage';
import { AdminPage } from './pages/AdminPage';

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

function PatientOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, authReady, portalMode, organizations } = useAuth();
  if (!authReady) return null;
  if (user && portalMode === 'clinic') {
    return (
      <Navigate
        to={organizations.length > 0 ? '/clinic/reception' : '/clinic/settings'}
        replace
      />
    );
  }
  return <>{children}</>;
}

function ClinicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, authReady, portalMode } = useAuth();
  if (!authReady) return null;
  if (user && portalMode === 'patient') {
    return <Navigate to="/app/visits" replace />;
  }
  return <>{children}</>;
}

function HomeRoute() {
  const { user, authReady, portalMode, organizations } = useAuth();
  if (!authReady) return null;
  if (user && portalMode === 'clinic') {
    return (
      <Navigate
        to={organizations.length > 0 ? '/clinic/reception' : '/clinic/settings'}
        replace
      />
    );
  }
  return <ClinicsDirectoryPage />;
}

function AppShell() {
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  // Workspace pages render the navbar inside their own layout so the sidebar can run full height.
  const { pathname } = useLocation();
  // (/clinics, the directory, draws its own navbar because it has a signed-out and a sidebar variant)
  const navInsideLayout =
    pathname === '/' || pathname === '/clinics' || pathname === '/clinic' || pathname.startsWith('/clinic/') || pathname.startsWith('/app');

  useEffect(() => {
    const handleQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      {!navInsideLayout && <Navbar />}
      <div className="flex-1">
        <Routes>
          <Route path="/" element={<HomeRoute />} />
          <Route path="/home" element={<LandingPage />} />
          <Route path="/clinics" element={<ClinicsDirectoryPage />} />
          <Route path="/c/:slug" element={<ClinicDetailPage />} />
          <Route path="/auth" element={<SignInPage />} />
          <Route path="/signin" element={<SignInPage />} />
          <Route path="/signup" element={<SignInPage />} />

          {/* Patient Portal */}
          <Route path="/app" element={<Navigate to="/app/visits" replace />} />
          <Route
            path="/app/visits"
            element={
              <PatientOnlyRoute>
                <PatientVisitsPage />
              </PatientOnlyRoute>
            }
          />
          <Route
            path="/app/family"
            element={
              <PatientOnlyRoute>
                <PatientFamilyPage />
              </PatientOnlyRoute>
            }
          />
          <Route
            path="/app/invoices"
            element={
              <PatientOnlyRoute>
                <PatientInvoicesPage />
              </PatientOnlyRoute>
            }
          />

          {/* Clinic & Organization Workspace */}
          <Route path="/clinic" element={<Navigate to="/clinic/reception" replace />} />
          <Route
            path="/clinic/reception"
            element={
              <ClinicOnlyRoute>
                <ReceptionQueuePage />
              </ClinicOnlyRoute>
            }
          />
          <Route
            path="/clinic/doctor"
            element={
              <ClinicOnlyRoute>
                <DoctorDeskPage />
              </ClinicOnlyRoute>
            }
          />
          <Route
            path="/clinic/doctors"
            element={
              <ClinicOnlyRoute>
                <DoctorsSchedulesPage />
              </ClinicOnlyRoute>
            }
          />
          <Route
            path="/clinic/invoices"
            element={
              <ClinicOnlyRoute>
                <ClinicInvoicesPage />
              </ClinicOnlyRoute>
            }
          />
          <Route
            path="/clinic/reports"
            element={
              <ClinicOnlyRoute>
                <ClinicReportsPage />
              </ClinicOnlyRoute>
            }
          />
          <Route
            path="/clinic/staff"
            element={
              <ClinicOnlyRoute>
                <ClinicStaffPage />
              </ClinicOnlyRoute>
            }
          />
          <Route
            path="/clinic/settings"
            element={
              <ClinicOnlyRoute>
                <ClinicSettingsPage />
              </ClinicOnlyRoute>
            }
          />
          <Route
            path="/clinic/whatsapp"
            element={
              <ClinicOnlyRoute>
                <WhatsAppPage />
              </ClinicOnlyRoute>
            }
          />

          {/* Platform Admin */}
          <Route path="/admin" element={<AdminPage />} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
      <Toaster />
    </div>
  );
}

export default function App() {
  const routerTree = (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );

  return (
    <ErrorBoundary>
      <AuthProvider>
        {GOOGLE_MAPS_API_KEY ? (
          <APIProvider apiKey={GOOGLE_MAPS_API_KEY} language="en" region="IN">
            {routerTree}
          </APIProvider>
        ) : (
          routerTree
        )}
      </AuthProvider>
    </ErrorBoundary>
  );
}
