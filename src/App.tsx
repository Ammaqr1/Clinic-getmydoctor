/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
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

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <div className="min-h-screen flex flex-col bg-background text-foreground">
            <Navbar />
            <div className="flex-1">
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/clinics" element={<ClinicsDirectoryPage />} />
                <Route path="/c/:slug" element={<ClinicDetailPage />} />
                <Route path="/auth" element={<SignInPage />} />
                <Route path="/signin" element={<SignInPage />} />

                {/* Patient Portal */}
                <Route path="/app" element={<Navigate to="/app/visits" replace />} />
                <Route path="/app/visits" element={<PatientVisitsPage />} />
                <Route path="/app/family" element={<PatientFamilyPage />} />
                <Route path="/app/invoices" element={<PatientInvoicesPage />} />

                {/* Clinic Dashboard */}
                <Route path="/clinic" element={<Navigate to="/clinic/reception" replace />} />
                <Route path="/clinic/reception" element={<ReceptionQueuePage />} />
                <Route path="/clinic/doctor" element={<DoctorDeskPage />} />
                <Route path="/clinic/doctors" element={<DoctorsSchedulesPage />} />
                <Route path="/clinic/invoices" element={<ClinicInvoicesPage />} />
                <Route path="/clinic/reports" element={<ClinicReportsPage />} />
                <Route path="/clinic/staff" element={<ClinicStaffPage />} />
                <Route path="/clinic/settings" element={<ClinicSettingsPage />} />
                <Route path="/clinic/whatsapp" element={<WhatsAppPage />} />

                {/* Platform Admin */}
                <Route path="/admin" element={<AdminPage />} />

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
          </div>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
