import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function Navbar() {
  const { user, profile, portalMode, organizations, isPlatformAdmin, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await logout();
      navigate('/auth', { replace: true });
    } catch (err) {
      console.error('Sign out error:', err);
    } finally {
      setAuthBusy(false);
    }
  };

  const activePortal =
    portalMode ||
    (location.pathname.startsWith('/clinic')
      ? 'clinic'
      : organizations.length > 0 && !location.pathname.startsWith('/app')
      ? 'clinic'
      : 'patient');

  const clinicHome = organizations.length > 0 ? '/clinic/reception' : '/clinic/settings';

  const navLinks = !user
    ? [
        { to: '/clinics', label: 'Find Clinics' },
        { to: '/auth?as=patient', label: 'For Patients' },
        { to: '/auth?as=clinic', label: 'For Clinics' },
      ]
    : activePortal === 'clinic'
    ? [
        { to: '/clinic/reception', label: 'Reception' },
        { to: '/clinic/doctor', label: 'Doctor Desk' },
        { to: '/clinic/invoices', label: 'Billing' },
        { to: '/clinic/settings', label: 'Organization' },
        ...(isPlatformAdmin ? [{ to: '/admin', label: 'Admin' }] : []),
      ]
    : [
        { to: '/clinics', label: 'Find Clinics' },
        { to: '/app/visits', label: 'My Visits' },
        { to: '/app/family', label: 'Family Profiles' },
        { to: '/app/invoices', label: 'My Invoices' },
      ];

  const brandTarget = !user ? '/' : activePortal === 'clinic' ? clinicHome : '/app/visits';

  const isActive = (path: string) => {
    const [pathname, search] = path.split('?');
    if (search) {
      return location.pathname === pathname && location.search === `?${search}`;
    }
    return location.pathname === pathname || (pathname !== '/' && location.pathname.startsWith(pathname));
  };

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Brand wordmark */}
        <Link
          to={brandTarget}
          className="font-display text-xl font-bold tracking-tight text-foreground whitespace-nowrap shrink-0 inline-flex items-center gap-0.5"
        >
          <span>Clinic</span>
          <span className="rounded-md bg-token px-1.5 py-0.5 text-token-foreground leading-none">
            Q
          </span>
        </Link>

        {/* Zone 2: Perspective-isolated single-line navigation links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-muted-foreground">
          {navLinks.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-foreground ${
                isActive(link.to)
                  ? 'text-primary font-semibold underline decoration-primary/40 underline-offset-8'
                  : ''
              }`}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        {/* Zone 3: Primary action */}
        <div className="hidden md:flex items-center shrink-0">
          {user ? (
            <button
              type="button"
              onClick={handleSignOut}
              disabled={authBusy}
              className="px-4 py-2 text-sm font-medium text-foreground bg-card border border-border rounded-xl hover:bg-muted transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {profile?.fullName?.split(' ')[0] || 'Account'} · Sign Out
            </button>
          ) : (
            <Link
              to="/auth"
              className="px-4 py-2 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 shadow-soft"
            >
              Sign In
            </Link>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label="Toggle navigation menu"
          className="md:hidden p-2 text-foreground border border-border bg-card rounded-xl cursor-pointer"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-border bg-card px-4 py-4 space-y-3">
          <div className="flex flex-col space-y-1">
            {navLinks.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                onClick={() => setMobileOpen(false)}
                className={`px-3 py-2 rounded-lg text-sm font-medium ${
                  isActive(link.to)
                    ? 'bg-secondary text-secondary-foreground font-semibold'
                    : 'text-foreground hover:bg-muted'
                }`}
              >
                {link.label}
              </Link>
            ))}
          </div>
          <div className="pt-3 border-t border-border">
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  handleSignOut();
                }}
                className="w-full px-4 py-2.5 text-sm font-medium text-foreground border border-border bg-background rounded-xl hover:bg-muted transition-colors cursor-pointer"
              >
                Sign Out ({profile?.fullName || user.email})
              </button>
            ) : (
              <Link
                to="/auth"
                onClick={() => setMobileOpen(false)}
                className="block w-full text-center px-4 py-2.5 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 transition-opacity"
              >
                Sign In / Sign Up
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
