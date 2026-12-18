import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function SignInPage() {
  const { user, profile, authReady, signInWithGoogle, logout } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  const asParam = searchParams.get('as');

  const [roleIntent, setRoleIntent] = useState<'patient' | 'clinic'>(
    asParam === 'clinic' || redirectParam?.startsWith('/clinic') ? 'clinic' : 'patient'
  );
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleGoogleAuth = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      await signInWithGoogle();
      if (redirectParam) {
        navigate(redirectParam);
      } else {
        navigate(roleIntent === 'clinic' ? '/clinic/settings' : '/app/visits');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in.';
      if (msg.includes('popup-blocked')) {
        setErrorMsg(
          'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.'
        );
      } else if (msg.includes('popup-closed-by-user')) {
        setErrorMsg('Sign-in was cancelled before completing.');
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  if (!authReady) return null;

  return (
    <div className="bg-hero min-h-[calc(100vh-4rem)] flex items-center justify-center px-4 sm:px-6 py-12">
      <div className="max-w-lg w-full bg-card border border-border rounded-3xl p-8 sm:p-10 shadow-lift space-y-6">
        {user ? (
          <>
            <div>
              <p className="text-xs font-semibold text-primary mb-1.5">Signed In</p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
                {profile?.fullName || user.displayName || 'ClinicQ Account'}
              </h1>
              <p className="text-sm text-muted-foreground mt-1">{user.email}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <Link
                to="/clinic/settings"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-3 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 transition-opacity"
              >
                Clinic Setup
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/app/visits"
                className="inline-flex items-center justify-center px-4 py-3 text-sm font-medium text-foreground bg-background border border-border rounded-xl hover:bg-muted transition-colors"
              >
                Patient Portal
              </Link>
            </div>

            <div className="pt-4 border-t border-border">
              <button
                type="button"
                onClick={() => logout()}
                className="text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Sign out of this account
              </button>
            </div>
          </>
        ) : (
          <>
            <div>
              <div className="inline-flex items-center gap-1.5 font-display text-base font-bold text-foreground mb-4">
                <span>Clinic</span>
                <span className="rounded-md bg-token px-1.5 py-0.5 text-token-foreground text-xs leading-none">
                  Q
                </span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
                Sign in or create your account
              </h1>
              <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
                One account works for booking patient visits, tracking live queue tokens, and
                running your clinic reception desk.
              </p>
            </div>

            <div>
              <p className="text-xs font-medium text-foreground mb-2">I am continuing as:</p>
              <div className="grid grid-cols-2 gap-2 p-1.5 bg-muted rounded-xl border border-border">
                <button
                  type="button"
                  onClick={() => setRoleIntent('patient')}
                  className={`py-2 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    roleIntent === 'patient'
                      ? 'bg-card text-foreground shadow-soft'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Patient / Family
                </button>
                <button
                  type="button"
                  onClick={() => setRoleIntent('clinic')}
                  className={`py-2 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    roleIntent === 'clinic'
                      ? 'bg-card text-foreground shadow-soft'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Clinic Owner / Staff
                </button>
              </div>
            </div>

            {errorMsg && (
              <p className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-xl p-3">
                {errorMsg}
              </p>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleAuth}
              className="w-full py-3.5 px-4 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60 shadow-soft"
            >
              {busy
                ? 'Opening Google Sign-In...'
                : roleIntent === 'clinic'
                ? 'Continue with Google to Clinic Setup'
                : 'Continue with Google'}
            </button>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Clinic staff invited by email automatically unlock their assigned organization roles
              upon signing in with their invited Google account.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
