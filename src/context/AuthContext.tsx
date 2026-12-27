import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { camelize } from '../lib/mappers';
import { makeId } from '../lib/bookingEngine';
import type {
  Clinic,
  ConsentRecord,
  FamilyMember,
  MembershipIndex,
  Organization,
  UserProfile,
} from '../types/clinicq';

/** Minimal signed-in user shape, kept compatible with what pages already read. */
export interface AppUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}

function toAppUser(u: SupabaseUser): AppUser {
  const meta = (u.user_metadata || {}) as Record<string, unknown>;
  return {
    uid: u.id,
    email: u.email ?? null,
    displayName: (meta.full_name as string) || (meta.name as string) || null,
    emailVerified: Boolean(u.email_confirmed_at),
  };
}

export type PortalMode = 'patient' | 'clinic';

export interface SignInOptions {
  portalMode?: PortalMode;
  fullName?: string;
  phone?: string;
  city?: string;
  /** Safe same-origin relative path to return to after Google sign-in (e.g. /clinics/my-clinic?claim=1). */
  redirectTo?: string;
}

export interface OrgSignupDraft {
  orgName: string;
  city?: string;
}

const PORTAL_STORAGE_KEY = 'clinicq_portal_mode';
const ORG_DRAFT_STORAGE_KEY = 'clinicq_org_signup_draft';
const PENDING_PROFILE_KEY = 'clinicq_pending_profile';
const POST_AUTH_REDIRECT_KEY = 'clinicq_post_auth_redirect';
const POST_AUTH_REDIRECT_TTL_MS = 15 * 60 * 1000;

export function isSafeInternalPath(path: string | null | undefined): path is string {
  return Boolean(path && path.startsWith('/') && !path.startsWith('//') && !path.includes('\\'));
}

export function savePostAuthRedirect(path: string | null): void {
  try {
    if (!isSafeInternalPath(path)) {
      localStorage.removeItem(POST_AUTH_REDIRECT_KEY);
      return;
    }
    localStorage.setItem(
      POST_AUTH_REDIRECT_KEY,
      JSON.stringify({ path, expiresAt: Date.now() + POST_AUTH_REDIRECT_TTL_MS })
    );
  } catch {
    // ignore storage failures
  }
}

export function readPostAuthRedirect(): string | null {
  try {
    const raw = localStorage.getItem(POST_AUTH_REDIRECT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { path?: string; expiresAt?: number };
    if (!parsed?.path || !parsed.expiresAt || Date.now() > parsed.expiresAt) {
      localStorage.removeItem(POST_AUTH_REDIRECT_KEY);
      return null;
    }
    return isSafeInternalPath(parsed.path) ? parsed.path : null;
  } catch {
    return null;
  }
}

export function clearPostAuthRedirect(): void {
  try {
    localStorage.removeItem(POST_AUTH_REDIRECT_KEY);
  } catch {
    // ignore storage failures
  }
}

function readStoredPortalMode(): PortalMode | null {
  try {
    const val = localStorage.getItem(PORTAL_STORAGE_KEY);
    return val === 'patient' || val === 'clinic' ? val : null;
  } catch {
    return null;
  }
}

export function saveOrgSignupDraft(draft: OrgSignupDraft | null): void {
  try {
    if (!draft || !draft.orgName.trim()) {
      sessionStorage.removeItem(ORG_DRAFT_STORAGE_KEY);
    } else {
      sessionStorage.setItem(ORG_DRAFT_STORAGE_KEY, JSON.stringify(draft));
    }
  } catch {
    // ignore storage failures
  }
}

export function consumeOrgSignupDraft(): OrgSignupDraft | null {
  try {
    const raw = sessionStorage.getItem(ORG_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(ORG_DRAFT_STORAGE_KEY);
    const parsed = JSON.parse(raw) as OrgSignupDraft;
    return parsed?.orgName ? parsed : null;
  } catch {
    return null;
  }
}

interface AuthContextValue {
  user: AppUser | null;
  authReady: boolean;
  profile: UserProfile | null;
  familyMembers: FamilyMember[];
  consents: ConsentRecord[];
  memberships: MembershipIndex[];
  organizations: Organization[];
  orgClinics: Clinic[];
  isPlatformAdmin: boolean;
  loadingData: boolean;
  portalMode: PortalMode | null;
  setPortalMode: (mode: PortalMode | null) => void;
  signInWithGoogle: (options?: SignInOptions) => Promise<{ hasOrg: boolean }>;
  logout: () => Promise<void>;
  refreshUserData: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

type PendingProfile = { fullName?: string; phone?: string; city?: string };

function takePendingProfile(): PendingProfile | null {
  try {
    const raw = sessionStorage.getItem(PENDING_PROFILE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PENDING_PROFILE_KEY);
    return JSON.parse(raw) as PendingProfile;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [familyMembers, setFamilyMembers] = useState<FamilyMember[]>([]);
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [memberships, setMemberships] = useState<MembershipIndex[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [orgClinics, setOrgClinics] = useState<Clinic[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [portalMode, setPortalModeState] = useState<PortalMode | null>(readStoredPortalMode);
  const loadSeq = useRef(0);

  const setPortalMode = useCallback((mode: PortalMode | null) => {
    setPortalModeState(mode);
    try {
      if (mode) {
        localStorage.setItem(PORTAL_STORAGE_KEY, mode);
      } else {
        localStorage.removeItem(PORTAL_STORAGE_KEY);
      }
    } catch {
      // ignore storage failures
    }
  }, []);

  // Session bootstrap + changes. Do NOT await Supabase calls inside this callback (can deadlock);
  // data loading happens in a separate effect keyed on the user id.
  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setUser(data.session?.user ? toAppUser(data.session.user) : null);
      setAuthReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setUser((prev) => {
        const next = session?.user ? toAppUser(session.user) : null;
        // keep identity stable on token refresh so effects keyed on it do not re-run
        return prev && next && prev.uid === next.uid && prev.email === next.email ? prev : next;
      });
      setAuthReady(true);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const loadUserWorkspace = useCallback(async (currentUser: AppUser): Promise<{ hasOrg: boolean }> => {
    const seq = ++loadSeq.current;
    setLoadingData(true);
    try {
      const uid = currentUser.uid;

      // Link any staff invites sent to this email before the account existed.
      await supabase.rpc('claim_memberships');

      // Profile row is created by a database trigger on sign-up.
      let { data: profRow, error: profErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', uid)
        .maybeSingle();
      if (profErr) throw profErr;

      // Details typed on the sign-up form before the Google redirect.
      const pending = takePendingProfile();
      if (profRow && pending) {
        const patch: Record<string, string> = {};
        if (pending.fullName?.trim()) patch.full_name = pending.fullName.trim().slice(0, 120);
        if (pending.phone?.trim()) patch.phone = pending.phone.trim().slice(0, 20);
        if (pending.city?.trim()) patch.city = pending.city.trim().slice(0, 80);
        if (Object.keys(patch).length > 0) {
          const { data: updated, error } = await supabase
            .from('profiles')
            .update(patch)
            .eq('id', uid)
            .select('*')
            .single();
          if (error) throw error;
          profRow = updated;
        }
      }
      if (seq !== loadSeq.current) return { hasOrg: false };
      const loadedProfile = profRow
        ? ({ ...camelize<UserProfile>(profRow), uid } as UserProfile)
        : null;
      setProfile(loadedProfile);

      // Family members & consents
      const [famRes, consentRes] = await Promise.all([
        supabase.from('family_members').select('*').eq('owner_user_id', uid).limit(20),
        supabase.from('consents').select('*').eq('user_id', uid).limit(10),
      ]);
      if (famRes.error) throw famRes.error;
      if (consentRes.error) throw consentRes.error;
      let family = camelize<FamilyMember[]>(famRes.data ?? []);
      if (family.length === 0 && loadedProfile) {
        const selfId = makeId('fam');
        const { data: created, error } = await supabase
          .from('family_members')
          .insert({
            id: selfId,
            owner_user_id: uid,
            name: loadedProfile.fullName || currentUser.displayName || 'Patient User',
            phone: loadedProfile.phone || null,
            gender: 'other',
            relation: 'self',
          })
          .select('*')
          .single();
        if (!error && created) family = [camelize<FamilyMember>(created)];
      }
      setFamilyMembers(family);
      setConsents(camelize<ConsentRecord[]>(consentRes.data ?? []));

      // Active memberships (with org name)
      const { data: memRows, error: memErr } = await supabase
        .from('org_members')
        .select('*, organizations(name)')
        .eq('user_id', uid)
        .eq('is_active', true)
        .limit(20);
      if (memErr) throw memErr;
      const activeMemberships: MembershipIndex[] = (memRows ?? []).map((r: any) => ({
        id: r.id,
        orgId: r.org_id,
        orgName: r.organizations?.name ?? '',
        userId: r.user_id ?? undefined,
        email: r.email,
        role: r.role,
        isActive: r.is_active,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
      if (seq !== loadSeq.current) return { hasOrg: false };
      setMemberships(activeMemberships);

      if (activeMemberships.length === 0) {
        setOrganizations([]);
        setOrgClinics([]);
        return { hasOrg: false };
      }

      const orgIds = Array.from(new Set(activeMemberships.map((m) => m.orgId))).slice(0, 10);
      const [orgRes, clinicRes] = await Promise.all([
        supabase.from('organizations').select('*').in('id', orgIds),
        supabase.from('clinics').select('*').in('org_id', orgIds).limit(100),
      ]);
      if (orgRes.error) throw orgRes.error;
      if (clinicRes.error) throw clinicRes.error;
      if (seq !== loadSeq.current) return { hasOrg: false };
      const loadedOrgs = camelize<Organization[]>(orgRes.data ?? []);
      setOrganizations(loadedOrgs);
      setOrgClinics(camelize<Clinic[]>(clinicRes.data ?? []));
      return { hasOrg: loadedOrgs.length > 0 };
    } catch (error) {
      console.error('Error loading user workspace:', error);
      return { hasOrg: false };
    } finally {
      if (seq === loadSeq.current) setLoadingData(false);
    }
  }, []);

  const userId = user?.uid ?? null;
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      loadSeq.current++;
      setProfile(null);
      setFamilyMembers([]);
      setConsents([]);
      setMemberships([]);
      setOrganizations([]);
      setOrgClinics([]);
      setLoadingData(false);
      return;
    }
    loadUserWorkspace(user);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, userId, loadUserWorkspace]);

  const signInWithGoogle = useCallback(
    async (options?: SignInOptions): Promise<{ hasOrg: boolean }> => {
      if (options?.portalMode) {
        setPortalMode(options.portalMode);
      }
      try {
        const pending: PendingProfile = {
          fullName: options?.fullName,
          phone: options?.phone,
          city: options?.city,
        };
        if (pending.fullName || pending.phone || pending.city) {
          sessionStorage.setItem(PENDING_PROFILE_KEY, JSON.stringify(pending));
        } else {
          sessionStorage.removeItem(PENDING_PROFILE_KEY);
        }
      } catch {
        // ignore storage failures
      }

      // Preserve ?redirect= (or explicit options.redirectTo) so /signin can return the user after Google returns.
      const here = new URL(window.location.href);
      const back = new URL('/signin', window.location.origin);
      const requestedRedirect = isSafeInternalPath(options?.redirectTo)
        ? options.redirectTo
        : here.searchParams.get('redirect');
      const redirect = isSafeInternalPath(requestedRedirect) ? requestedRedirect : null;
      if (redirect) {
        back.searchParams.set('redirect', redirect);
        savePostAuthRedirect(redirect);
      } else {
        clearPostAuthRedirect();
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: back.toString() },
      });
      if (error) throw error;
      // The browser is navigating to Google; never resolve so callers do not navigate early.
      return new Promise<{ hasOrg: boolean }>(() => {});
    },
    [setPortalMode]
  );

  const logout = useCallback(async () => {
    setPortalMode(null);
    saveOrgSignupDraft(null);
    clearPostAuthRedirect();
    try {
      sessionStorage.removeItem(PENDING_PROFILE_KEY);
    } catch {
      // ignore
    }
    const { error } = await supabase.auth.signOut();
    if (error) console.error('Sign out failed:', error);
    // Clear local state even if the network call failed
    setUser(null);
  }, [setPortalMode]);

  const refreshUserData = useCallback(async () => {
    if (user) {
      await loadUserWorkspace(user);
    }
  }, [user, loadUserWorkspace]);

  const isPlatformAdmin = Boolean(profile?.isPlatformAdmin);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        profile,
        familyMembers,
        consents,
        memberships,
        organizations,
        orgClinics,
        isPlatformAdmin,
        loadingData,
        portalMode,
        setPortalMode,
        signInWithGoogle,
        logout,
        refreshUserData,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
