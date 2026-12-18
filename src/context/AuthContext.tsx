import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  PLATFORM_ADMIN_EMAIL,
  testConnection,
} from '../lib/firebase';
import { makeId } from '../lib/bookingEngine';
import type {
  Clinic,
  ConsentRecord,
  FamilyMember,
  MembershipIndex,
  Organization,
  UserProfile,
} from '../types/clinicq';

export type PortalMode = 'patient' | 'clinic';

export interface SignInOptions {
  portalMode?: PortalMode;
  fullName?: string;
  phone?: string;
  city?: string;
}

export interface OrgSignupDraft {
  orgName: string;
  city?: string;
}

const PORTAL_STORAGE_KEY = 'clinicq_portal_mode';
const ORG_DRAFT_STORAGE_KEY = 'clinicq_org_signup_draft';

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
  user: User | null;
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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [familyMembers, setFamilyMembers] = useState<FamilyMember[]>([]);
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [memberships, setMemberships] = useState<MembershipIndex[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [orgClinics, setOrgClinics] = useState<Clinic[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [portalMode, setPortalModeState] = useState<PortalMode | null>(readStoredPortalMode);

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

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const loadUserWorkspace = useCallback(
    async (
      currentUser: User,
      overrides?: { fullName?: string; phone?: string; city?: string }
    ): Promise<{ hasOrg: boolean }> => {
      setLoadingData(true);
      try {
        const uid = currentUser.uid;
        const userRef = doc(db, 'users', uid);
        let userSnap = await getDoc(userRef);

        const cleanName = overrides?.fullName?.trim().slice(0, 120);
        const cleanPhone = overrides?.phone?.trim().slice(0, 20);
        const cleanCity = overrides?.city?.trim().slice(0, 80);

        if (!userSnap.exists()) {
          const displayName =
            cleanName || currentUser.displayName || currentUser.email?.split('@')[0] || 'Patient User';
          await setDoc(userRef, {
            uid,
            email: currentUser.email || '',
            fullName: displayName.slice(0, 120),
            phone: cleanPhone || '',
            city: cleanCity || 'Bengaluru',
            gender: '',
            dob: '',
            isPlatformAdmin: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          const selfMemberId = makeId('fam');
          await setDoc(doc(db, 'users', uid, 'family_members', selfMemberId), {
            ownerUserId: uid,
            name: displayName.slice(0, 120),
            phone: cleanPhone || '',
            gender: 'other',
            dob: '',
            relation: 'self',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          userSnap = await getDoc(userRef);
        } else if (cleanName || cleanPhone || cleanCity) {
          const existing = userSnap.data();
          await updateDoc(userRef, {
            fullName: cleanName || existing.fullName || 'Patient User',
            phone: cleanPhone || existing.phone || '',
            city: cleanCity || existing.city || 'Bengaluru',
            updatedAt: serverTimestamp(),
          });
          userSnap = await getDoc(userRef);
        }

        const loadedProfile = userSnap.exists()
          ? ({ id: userSnap.id, ...userSnap.data() } as UserProfile)
          : null;
        setProfile(loadedProfile);

        // Family members & consents
        const [famSnap, consentSnap] = await Promise.all([
          getDocs(query(collection(db, 'users', uid, 'family_members'), limit(20))),
          getDocs(query(collection(db, 'users', uid, 'consents'), limit(10))),
        ]);
        setFamilyMembers(famSnap.docs.map((d) => ({ id: d.id, ...d.data() } as FamilyMember)));
        setConsents(consentSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ConsentRecord)));

        // Claim pending email-invited memberships if any
        if (currentUser.email) {
          const emailMemSnap = await getDocs(
            query(
              collection(db, 'memberships'),
              where('email', '==', currentUser.email),
              limit(20)
            )
          );
          const batch = writeBatch(db);
          let claimed = 0;
          for (const mDoc of emailMemSnap.docs) {
            const data = mDoc.data() as MembershipIndex;
            if (!data.userId && data.isActive) {
              batch.update(mDoc.ref, { userId: uid, updatedAt: serverTimestamp() });
              batch.set(doc(db, 'organizations', data.orgId, 'members', uid), {
                orgId: data.orgId,
                userId: uid,
                email: data.email,
                fullName: loadedProfile?.fullName || currentUser.displayName || data.email,
                role: data.role,
                clinicIds: [],
                isActive: data.isActive,
                inviteId: mDoc.id,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              claimed++;
            }
          }
          if (claimed > 0) {
            await batch.commit();
          }
        }

        // Load active memberships by userId
        const memSnap = await getDocs(
          query(collection(db, 'memberships'), where('userId', '==', uid), limit(20))
        );
        const activeMemberships = memSnap.docs
          .map((d) => ({ id: d.id, ...d.data() } as MembershipIndex))
          .filter((m) => m.isActive);
        setMemberships(activeMemberships);

        if (activeMemberships.length > 0) {
          const orgIds = Array.from(new Set(activeMemberships.map((m) => m.orgId))).slice(0, 10);

          // Ensure user_workspaces/{uid} is populated before running org-scoped list queries
          const wsRef = doc(db, 'user_workspaces', uid);
          const wsSnap = await getDoc(wsRef);
          let wsOrgIds: string[] =
            wsSnap.exists() && Array.isArray(wsSnap.data().orgIds)
              ? [...(wsSnap.data().orgIds as string[])]
              : [];

          for (const oid of orgIds) {
            if (!wsOrgIds.includes(oid)) {
              const memberSnap = await getDoc(doc(db, 'organizations', oid, 'members', uid));
              if (memberSnap.exists() && memberSnap.data().isActive === true) {
                const nextOrgIds = [...wsOrgIds, oid];
                if (!wsSnap.exists() && wsOrgIds.length === 0) {
                  await setDoc(wsRef, {
                    userId: uid,
                    orgIds: nextOrgIds,
                    lastOrgId: oid,
                    updatedAt: serverTimestamp(),
                  });
                } else {
                  await updateDoc(wsRef, {
                    orgIds: nextOrgIds,
                    lastOrgId: oid,
                    updatedAt: serverTimestamp(),
                  });
                }
                wsOrgIds = nextOrgIds;
              }
            }
          }

          const orgDocs = await Promise.all(orgIds.map((oid) => getDoc(doc(db, 'organizations', oid))));
          const loadedOrgs = orgDocs
            .filter((d) => d.exists())
            .map((d) => ({ id: d.id, ...d.data() } as Organization));
          setOrganizations(loadedOrgs);

          const clinicArrays = await Promise.all(
            orgIds.map((oid) =>
              getDocs(query(collection(db, 'clinics'), where('orgId', '==', oid), limit(20)))
            )
          );
          const clinicsList = clinicArrays.flatMap((snap) =>
            snap.docs.map((d) => ({ id: d.id, ...d.data() } as Clinic))
          );
          setOrgClinics(clinicsList);

          return { hasOrg: loadedOrgs.length > 0 };
        } else {
          setOrganizations([]);
          setOrgClinics([]);
          return { hasOrg: false };
        }
      } catch (error) {
        if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
          handleFirestoreError(error, OperationType.GET, `users/${currentUser.uid}`);
        }
        console.error('Error loading user workspace:', error);
        return { hasOrg: false };
      } finally {
        setLoadingData(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setProfile(null);
      setFamilyMembers([]);
      setConsents([]);
      setMemberships([]);
      setOrganizations([]);
      setOrgClinics([]);
      return;
    }
    loadUserWorkspace(user);
  }, [authReady, user, loadUserWorkspace]);

  const signInWithGoogle = useCallback(
    async (options?: SignInOptions): Promise<{ hasOrg: boolean }> => {
      if (options?.portalMode) {
        setPortalMode(options.portalMode);
      }
      const cred = await signInWithPopup(auth, googleProvider);
      return loadUserWorkspace(cred.user, {
        fullName: options?.fullName,
        phone: options?.phone,
        city: options?.city,
      });
    },
    [loadUserWorkspace, setPortalMode]
  );

  const logout = useCallback(async () => {
    setPortalMode(null);
    saveOrgSignupDraft(null);
    await signOut(auth);
  }, [setPortalMode]);

  const refreshUserData = useCallback(async () => {
    if (user) {
      await loadUserWorkspace(user);
    }
  }, [user, loadUserWorkspace]);

  const isPlatformAdmin =
    Boolean(profile?.isPlatformAdmin) ||
    Boolean(user?.email && user.email === PLATFORM_ADMIN_EMAIL && user.emailVerified);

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
