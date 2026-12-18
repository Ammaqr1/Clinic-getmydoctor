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
  signInWithGoogle: () => Promise<void>;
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

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const loadUserWorkspace = useCallback(async (currentUser: User) => {
    setLoadingData(true);
    try {
      const uid = currentUser.uid;
      const userRef = doc(db, 'users', uid);
      let userSnap = await getDoc(userRef);

      if (!userSnap.exists()) {
        const displayName = currentUser.displayName || currentUser.email?.split('@')[0] || 'Patient User';
        await setDoc(userRef, {
          uid,
          email: currentUser.email || '',
          fullName: displayName.slice(0, 120),
          phone: '',
          city: 'Bengaluru',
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
          phone: '',
          gender: 'other',
          dob: '',
          relation: 'self',
          createdAt: serverTimestamp(),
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
        let wsOrgIds: string[] = wsSnap.exists() && Array.isArray(wsSnap.data().orgIds)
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
      } else {
        setOrganizations([]);
        setOrgClinics([]);
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(error, OperationType.GET, `users/${currentUser.uid}`);
      }
      console.error('Error loading user workspace:', error);
    } finally {
      setLoadingData(false);
    }
  }, []);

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

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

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
