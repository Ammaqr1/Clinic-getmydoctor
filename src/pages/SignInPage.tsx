import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarCheck2,
  Check,
  ClipboardList,
  Receipt,
  UserRound,
} from 'lucide-react';
import {
  clearPostAuthRedirect,
  isSafeInternalPath,
  readPostAuthRedirect,
  saveOrgSignupDraft,
  useAuth,
  type PortalMode,
} from '../context/AuthContext';
import { BrandLogo } from '../components/BrandLogo';

function isClinicWorkspacePath(path: string): boolean {
  return path === '/clinic' || path.startsWith('/clinic/');
}

function isPublicClinicPath(path: string): boolean {
  return path.startsWith('/c/') || path === '/clinics' || path.startsWith('/clinics/');
}

type AuthTab = 'signin' | 'signup';

export function SignInPage() {
  const {
    user,
    authReady,
    loadingData,
    organizations,
    portalMode,
    setPortalMode,
    signInWithGoogle,
    logout,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawRedirectParam = searchParams.get('redirect');
  const redirectParam = isSafeInternalPath(rawRedirectParam)
    ? rawRedirectParam
    : readPostAuthRedirect();
  const asParam = searchParams.get('as');
  const modeParam = searchParams.get('mode');

  const initialRole: PortalMode | null =
    asParam === 'patient' || asParam === 'clinic'
      ? asParam
      : redirectParam && isClinicWorkspacePath(redirectParam)
      ? 'clinic'
      : redirectParam?.startsWith('/app')
      ? 'patient'
      : null;

  const [selectedRole, setSelectedRole] = useState<PortalMode | null>(initialRole);
  const [authTab, setAuthTab] = useState<AuthTab>(
    modeParam === 'signup' || location.pathname === '/signup' ? 'signup' : 'signin'
  );

  // Patient sign-up fields
  const [patientName, setPatientName] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [patientCity, setPatientCity] = useState('Kochi');

  // Clinic sign-up fields
  const [orgName, setOrgName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [clinicCity, setClinicCity] = useState('Kochi');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Sync URL ?as= changes
  useEffect(() => {
    if (asParam === 'patient' || asParam === 'clinic') {
      setSelectedRole(asParam);
    }
  }, [asParam]);

  // If already signed in and portalMode is active (and not explicitly overriding), redirect to perspective home
  useEffect(() => {
    if (!authReady || !user || loadingData) return;
    if (asParam === 'patient' || asParam === 'clinic') return;
    if (redirectParam && isPublicClinicPath(redirectParam)) {
      clearPostAuthRedirect();
      navigate(redirectParam, { replace: true });
      return;
    }
    if (portalMode === 'patient') {
      const target =
        redirectParam && !isClinicWorkspacePath(redirectParam) ? redirectParam : '/app/visits';
      clearPostAuthRedirect();
      navigate(target, { replace: true });
    } else if (portalMode === 'clinic') {
      const target =
        redirectParam && isClinicWorkspacePath(redirectParam)
          ? redirectParam
          : organizations.length > 0
          ? '/clinic/reception'
          : '/clinic/settings';
      clearPostAuthRedirect();
      navigate(target, { replace: true });
    }
  }, [authReady, user, loadingData, portalMode, organizations.length, asParam, redirectParam, navigate]);

  const handleChooseRole = (role: PortalMode) => {
    setErrorMsg('');
    if (user) {
      setPortalMode(role);
      clearPostAuthRedirect();
      if (redirectParam && isPublicClinicPath(redirectParam)) {
        navigate(redirectParam, { replace: true });
        return;
      }
      if (role === 'patient') {
        const target =
          redirectParam && !isClinicWorkspacePath(redirectParam) ? redirectParam : '/app/visits';
        navigate(target, { replace: true });
      } else {
        const target =
          redirectParam && isClinicWorkspacePath(redirectParam)
            ? redirectParam
            : organizations.length > 0
            ? '/clinic/reception'
            : '/clinic/settings';
        navigate(target, { replace: true });
      }
      return;
    }

    setSelectedRole(role);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('as', role);
    setSearchParams(nextParams, { replace: true });
  };

  const handleBackToChoice = () => {
    setErrorMsg('');
    setSelectedRole(null);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('as');
    setSearchParams(nextParams, { replace: true });
  };

  const handleGoogleContinue = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedRole) return;

    setBusy(true);
    setErrorMsg('');
    try {
      if (selectedRole === 'clinic' && authTab === 'signup' && orgName.trim()) {
        saveOrgSignupDraft({ orgName: orgName.trim(), city: clinicCity.trim() || 'Kochi' });
      } else {
        saveOrgSignupDraft(null);
      }

      const { hasOrg } = await signInWithGoogle({
        portalMode: selectedRole,
        fullName:
          authTab === 'signup'
            ? selectedRole === 'patient'
              ? patientName
              : ownerName
            : undefined,
        phone: selectedRole === 'patient' && authTab === 'signup' ? patientPhone : undefined,
        city:
          authTab === 'signup'
            ? selectedRole === 'patient'
              ? patientCity
              : clinicCity
            : undefined,
      });

      clearPostAuthRedirect();
      if (redirectParam && isPublicClinicPath(redirectParam)) {
        navigate(redirectParam, { replace: true });
      } else if (selectedRole === 'patient') {
        const target =
          redirectParam && !isClinicWorkspacePath(redirectParam) ? redirectParam : '/app/visits';
        navigate(target, { replace: true });
      } else {
        const target =
          redirectParam && isClinicWorkspacePath(redirectParam)
            ? redirectParam
            : authTab === 'signup' || !hasOrg
            ? '/clinic/settings'
            : '/clinic/reception';
        navigate(target, { replace: true });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete sign in.';
      setErrorMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  if (!authReady) return null;

  // Step 1: Role selection screen (Patient vs Clinic / Organization)
  if (!selectedRole) {
    return (
      <div className="bg-hero min-h-[calc(100vh-4rem)] flex items-center justify-center px-4 sm:px-6 py-12">
        <div className="max-w-4xl w-full space-y-8">
          <div className="text-center max-w-xl mx-auto space-y-3">
            <BrandLogo size="lg" className="justify-center" />
            <h1
              className="font-display text-3xl sm:text-4xl font-bold text-foreground tracking-tight"
              style={{ textWrap: 'balance' }}
            >
              {user ? 'Choose your workspace' : 'Sign in or create an account'}
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              {user
                ? `Signed in as ${user.email}. Select where you want to continue.`
                : 'Select whether you are visiting as a patient or managing a clinic organization. Your dashboard and navigation adapt cleanly to your choice.'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
            {/* Patient Choice Card */}
            <button
              type="button"
              onClick={() => handleChooseRole('patient')}
              className="group text-left bg-card border border-border rounded-3xl p-7 sm:p-8 shadow-soft hover:border-primary hover:shadow-lift transition-all flex flex-col justify-between cursor-pointer"
            >
              <div className="space-y-5">
                <div className="w-12 h-12 rounded-2xl bg-secondary text-secondary-foreground flex items-center justify-center">
                  <UserRound className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-foreground group-hover:text-primary transition-colors">
                    Patient & Family
                  </h2>
                  <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
                    Book clinic visits, follow your live queue token from home, and keep family
                    prescriptions and receipts in one place.
                  </p>
                </div>

                <ul className="space-y-2.5 pt-2 border-t border-border text-xs sm:text-sm text-foreground/85">
                  <li className="flex items-center gap-2.5">
                    <Check className="w-4 h-4 text-primary shrink-0" />
                    <span>Find verified clinics & reserve slots or tokens</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <Check className="w-4 h-4 text-primary shrink-0" />
                    <span>Track live &ldquo;Now Serving&rdquo; queue status</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <Check className="w-4 h-4 text-primary shrink-0" />
                    <span>Manage family profiles, prescriptions & GST receipts</span>
                  </li>
                </ul>
              </div>

              <div className="mt-7 pt-4 border-t border-border flex items-center justify-between text-sm font-semibold text-primary">
                <span>{user ? 'Enter Patient Portal' : 'Continue as Patient'}</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </div>
            </button>

            {/* Clinic / Organization Choice Card */}
            <button
              type="button"
              onClick={() => handleChooseRole('clinic')}
              className="group text-left bg-ink text-ink-foreground border border-white/10 rounded-3xl p-7 sm:p-8 shadow-lift hover:border-token/70 transition-all flex flex-col justify-between cursor-pointer"
            >
              <div className="space-y-5">
                <div className="w-12 h-12 rounded-2xl bg-token text-token-foreground flex items-center justify-center">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-ink-foreground group-hover:text-token transition-colors">
                    Clinic & Organization
                  </h2>
                  <p className="text-sm text-ink-foreground/75 mt-1.5 leading-relaxed">
                    Run outpatient queues, manage doctors and schedules, coordinate reception and
                    staff roles, and issue GST invoices.
                  </p>
                </div>

                <ul className="space-y-2.5 pt-2 border-t border-white/10 text-xs sm:text-sm text-ink-foreground/85">
                  <li className="flex items-center gap-2.5">
                    <Check className="w-4 h-4 text-token shrink-0" />
                    <span>Organization onboarding, clinics & staff invites</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <Check className="w-4 h-4 text-token shrink-0" />
                    <span>Reception walk-ins, check-ins & doctor desk</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <Check className="w-4 h-4 text-token shrink-0" />
                    <span>GST billing, reports & WhatsApp integration</span>
                  </li>
                </ul>
              </div>

              <div className="mt-7 pt-4 border-t border-white/10 flex items-center justify-between text-sm font-semibold text-token">
                <span>{user ? 'Enter Clinic Workspace' : 'Continue as Clinic / Organization'}</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </div>
            </button>
          </div>

          {user && (
            <div className="text-center">
              <button
                type="button"
                onClick={() => logout()}
                className="text-xs font-medium text-muted-foreground hover:text-foreground underline underline-offset-4 cursor-pointer"
              >
                Sign out of {user.email}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Step 2: Perspective-specific Sign In / Sign Up screen
  const isPatient = selectedRole === 'patient';

  return (
    <div className="bg-hero min-h-[calc(100vh-4rem)] flex items-center justify-center px-4 sm:px-6 py-10 sm:py-12">
      <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Perspective Preview Panel */}
        <div
          className={`lg:col-span-5 rounded-3xl p-7 sm:p-8 flex flex-col justify-between border ${
            isPatient
              ? 'bg-secondary/60 border-border text-foreground'
              : 'bg-ink border-white/10 text-ink-foreground shadow-lift'
          }`}
        >
          <div className="space-y-6">
            <button
              type="button"
              onClick={handleBackToChoice}
              className={`inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                isPatient
                  ? 'text-muted-foreground hover:text-foreground'
                  : 'text-ink-foreground/70 hover:text-ink-foreground'
              }`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Switch between Patient & Clinic
            </button>

            <div>
              <p
                className={`text-xs font-semibold uppercase tracking-wider mb-2 ${
                  isPatient ? 'text-primary' : 'text-token'
                }`}
              >
                {isPatient ? 'Patient Portal' : 'Clinic & Organization Workspace'}
              </p>
              <h2
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight"
                style={{ textWrap: 'balance' }}
              >
                {isPatient
                  ? 'Everything for your family visits in one calm view.'
                  : 'Built for clinic reception desks, doctors, and multi-branch teams.'}
              </h2>
            </div>

            {isPatient ? (
              <div className="bg-ink text-ink-foreground rounded-2xl p-5 space-y-4 border border-white/10 shadow-soft">
                <div className="flex items-center justify-between text-xs text-ink-foreground/70">
                  <span>Live Token Preview</span>
                  <span className="font-mono">General Medicine</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-white/10 rounded-xl p-3">
                    <p className="text-[10px] uppercase tracking-wider text-ink-foreground/65">
                      Now Serving
                    </p>
                    <p className="font-display font-mono tabular-nums text-2xl font-bold mt-1">
                      #09
                    </p>
                  </div>
                  <div className="bg-token text-token-foreground rounded-xl p-3">
                    <p className="text-[10px] uppercase tracking-wider font-semibold opacity-75">
                      Your Token
                    </p>
                    <p className="font-display font-mono tabular-nums text-2xl font-bold mt-1">
                      #12
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs text-ink-foreground/80">
                  <CalendarCheck2 className="w-4 h-4 text-token shrink-0" />
                  <span>Instant rescheduling, prescriptions & tax receipts</span>
                </div>
              </div>
            ) : (
              <div className="space-y-3 pt-2">
                <div className="bg-white/10 rounded-2xl p-4 flex items-start gap-3">
                  <ClipboardList className="w-5 h-5 text-token shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-ink-foreground">
                      Reception & Doctor Queue
                    </p>
                    <p className="text-xs text-ink-foreground/70 mt-0.5">
                      Walk-in admission, call-next token controls, and visit notes in real time.
                    </p>
                  </div>
                </div>
                <div className="bg-white/10 rounded-2xl p-4 flex items-start gap-3">
                  <Building2 className="w-5 h-5 text-token shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-ink-foreground">
                      Organization & Staff Roles
                    </p>
                    <p className="text-xs text-ink-foreground/70 mt-0.5">
                      Manage clinic locations, doctor schedules, receptionists, and audit logs.
                    </p>
                  </div>
                </div>
                <div className="bg-white/10 rounded-2xl p-4 flex items-start gap-3">
                  <Receipt className="w-5 h-5 text-token shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-ink-foreground">
                      GST Invoices & Collections
                    </p>
                    <p className="text-xs text-ink-foreground/70 mt-0.5">
                      Sequential invoice numbering with UPI, Cash, and Card settlements.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <p
            className={`text-xs pt-6 mt-6 border-t ${
              isPatient
                ? 'border-border text-muted-foreground'
                : 'border-white/10 text-ink-foreground/65'
            }`}
          >
            {isPatient
              ? 'You will only see patient booking, visit tracking, family profiles, and receipts.'
              : 'You will enter the clinic & organization workspace directly after authenticating.'}
          </p>
        </div>

        {/* Right Auth Form Card */}
        <div className="lg:col-span-7 bg-card border border-border rounded-3xl p-7 sm:p-10 shadow-lift flex flex-col justify-between">
          {user ? (
            <div className="space-y-6 my-auto">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-primary mb-1.5">
                  Account Ready
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
                  Continue as {isPatient ? 'Patient' : 'Clinic / Organization'}
                </h1>
                <p className="text-sm text-muted-foreground mt-1.5">
                  Signed in as <span className="font-medium text-foreground">{user.email}</span>
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleChooseRole(selectedRole)}
                className="w-full py-3.5 px-5 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 transition-opacity inline-flex items-center justify-center gap-2 cursor-pointer shadow-soft"
              >
                <span>{isPatient ? 'Open My Patient Portal' : 'Open Clinic Workspace'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="pt-4 border-t border-border flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={handleBackToChoice}
                  className="font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  Change role
                </button>
                <button
                  type="button"
                  onClick={() => logout()}
                  className="font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  Sign out
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleGoogleContinue} className="space-y-6">
              {/* Sign In / Sign Up Segmented Control */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex p-1 bg-muted border border-border rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('signin');
                      setErrorMsg('');
                    }}
                    className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      authTab === 'signin'
                        ? 'bg-card text-foreground shadow-soft'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('signup');
                      setErrorMsg('');
                    }}
                    className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      authTab === 'signup'
                        ? 'bg-card text-foreground shadow-soft'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Sign Up
                  </button>
                </div>

                <span className="text-xs font-medium text-muted-foreground">
                  {isPatient ? 'Patient Account' : 'Clinic & Organization'}
                </span>
              </div>

              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
                  {isPatient
                    ? authTab === 'signin'
                      ? 'Sign in to your Patient Portal'
                      : 'Create your Patient Account'
                    : authTab === 'signin'
                    ? 'Sign in to your Clinic Workspace'
                    : 'Register your Clinic Organization'}
                </h1>
                <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
                  {isPatient
                    ? authTab === 'signin'
                      ? 'View your upcoming appointments, live queue token, family profiles, and receipts.'
                      : 'Add your basic profile details once so booking for yourself and your family takes seconds.'
                    : authTab === 'signin'
                    ? 'Access your organization clinics, reception queue, doctor desk, or invited staff role.'
                    : 'Set up your healthcare organization to configure clinics, doctor schedules, and billing.'}
                </p>
              </div>

              {authTab === 'signup' && isPatient && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-foreground mb-1.5">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={patientName}
                      onChange={(e) => setPatientName(e.target.value)}
                      placeholder="e.g., Aarav Sharma"
                      className="w-full px-3.5 py-2.5 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-foreground mb-1.5">
                        Mobile Number (optional)
                      </label>
                      <input
                        type="tel"
                        value={patientPhone}
                        onChange={(e) => setPatientPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                        className="w-full px-3.5 py-2.5 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-foreground mb-1.5">
                        City
                      </label>
                      <input
                        type="text"
                        value={patientCity}
                        onChange={(e) => setPatientCity(e.target.value)}
                        placeholder="Kochi"
                        className="w-full px-3.5 py-2.5 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                  </div>
                </div>
              )}

              {authTab === 'signup' && !isPatient && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-foreground mb-1.5">
                      Organization / Clinic Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      placeholder="e.g., Swasthya Care Polyclinic"
                      className="w-full px-3.5 py-2.5 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-foreground mb-1.5">
                        Your Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={ownerName}
                        onChange={(e) => setOwnerName(e.target.value)}
                        placeholder="e.g., Dr. Kavita Rao"
                        className="w-full px-3.5 py-2.5 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-foreground mb-1.5">
                        Primary City
                      </label>
                      <input
                        type="text"
                        value={clinicCity}
                        onChange={(e) => setClinicCity(e.target.value)}
                        placeholder="Kochi"
                        className="w-full px-3.5 py-2.5 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                  </div>
                </div>
              )}

              {errorMsg && (
                <p className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-xl p-3">
                  {errorMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full py-3.5 px-5 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60 shadow-soft inline-flex items-center justify-center gap-2"
              >
                <span>
                  {busy
                    ? 'Connecting with Google...'
                    : isPatient
                    ? authTab === 'signin'
                      ? 'Sign In as Patient with Google'
                      : 'Create Patient Account with Google'
                    : authTab === 'signin'
                    ? 'Sign In to Clinic with Google'
                    : 'Create Organization with Google'}
                </span>
                {!busy && <ArrowRight className="w-4 h-4" />}
              </button>

              <div className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {authTab === 'signin' ? "Don't have an account yet?" : 'Already registered?'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab(authTab === 'signin' ? 'signup' : 'signin');
                    setErrorMsg('');
                  }}
                  className="font-semibold text-primary hover:underline cursor-pointer"
                >
                  {authTab === 'signin' ? 'Create an account →' : 'Sign in instead →'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
