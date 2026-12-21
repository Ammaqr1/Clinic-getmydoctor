import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import type { AppUser as User } from '../context/AuthContext';
import { db, handleFirestoreError, OperationType } from './firebase';
import { addDays, currentISTYear, parseTimeToMinutes, todayISTDate } from './bookingEngine';
import type { WeeklyScheduleSlot } from '../types/clinicq';

export const SAMPLE_CLINIC_CARDS = [
  {
    name: 'Swasthya Polyclinic & Diagnostics',
    city: 'Kochi',
    area: 'Edappally, Ernakulam',
    specialties: ['General Medicine', 'Cardiology', 'Diagnostics'],
    languages: ['English', 'Malayalam', 'Hindi'],
    feeRange: '₹600 – ₹1,100',
    imageKey: 'bengaluru',
    slug: 'swasthya-edappally',
    modeLabel: 'Token & Slot modes',
  },
  {
    name: 'Aarogya Family & Child Clinic',
    city: 'Mumbai',
    area: 'Bandra West, Pali Hill',
    specialties: ['Pediatrics', 'Family Medicine', 'Vaccination'],
    languages: ['English', 'Marathi', 'Hindi'],
    feeRange: '₹700 – ₹900',
    imageKey: 'mumbai',
    slug: 'aarogya-bandra',
    modeLabel: 'Live token queue',
  },
];

/**
 * Explicit, user-triggered sample data initializer for trying GetMyDoctor end-to-end.
 * Creates 1 organization, 2 clinics, 3 doctors, and 5 days of sessions.
 * Uses sequential batches so parent documents exist before rule exists() checks run.
 */
export async function seedDemoClinicCatalog(user: User, asAdmin: boolean): Promise<{ created: boolean; message: string }> {
  const orgId = `org_demo_${user.uid.slice(0, 8)}`;
  try {
    const orgSnap = await getDoc(doc(db, 'organizations', orgId));
    if (orgSnap.exists()) {
      return { created: false, message: 'Sample clinic network is already loaded for your account.' };
    }

    const clinic1Id = `clinic_blr_${user.uid.slice(0, 6)}`;
    const clinic2Id = `clinic_bom_${user.uid.slice(0, 6)}`;
    const verificationStatus = asAdmin ? 'verified' : 'pending';
    const wsRef = doc(db, 'user_workspaces', user.uid);
    const wsSnap = await getDoc(wsRef);

    // Batch 1: Organization, owner member, membership index, and workspace index
    const batch1 = writeBatch(db);
    batch1.set(doc(db, 'organizations', orgId), {
      ownerId: user.uid,
      name: 'Swasthya Care Network',
      legalName: 'Swasthya Healthcare Services Pvt Ltd',
      gstin: '29AABCS1429B1ZN',
      licenseNo: 'KL-EKM-CLN-2026-412',
      slug: `swasthya-care-${user.uid.slice(0, 5).toLowerCase()}`,
      status: 'pending',
      plan: 'growth',
      invoiceCounterYear: currentISTYear(),
      invoiceCounterLastNo: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch1.set(doc(db, 'organizations', orgId, 'members', user.uid), {
      orgId,
      userId: user.uid,
      email: (user.email || 'owner@getmydoctor.in').toLowerCase(),
      fullName: user.displayName || 'Clinic Owner',
      role: 'owner',
      clinicIds: [clinic1Id, clinic2Id],
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch1.set(doc(db, 'memberships', `${orgId}_${user.uid}`), {
      orgId,
      orgName: 'Swasthya Care Network',
      userId: user.uid,
      email: (user.email || 'owner@getmydoctor.in').toLowerCase(),
      role: 'owner',
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (!wsSnap.exists()) {
      batch1.set(wsRef, {
        userId: user.uid,
        orgIds: [orgId],
        lastOrgId: orgId,
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingOrgIds: string[] = Array.isArray(wsSnap.data().orgIds)
        ? (wsSnap.data().orgIds as string[])
        : [];
      const nextOrgIds = existingOrgIds.includes(orgId) ? existingOrgIds : [...existingOrgIds, orgId];
      batch1.update(wsRef, {
        orgIds: nextOrgIds,
        lastOrgId: orgId,
        updatedAt: serverTimestamp(),
      });
    }

    await batch1.commit();

    // Batch 2: Clinics (requires committed org member doc)
    const batch2 = writeBatch(db);
    batch2.set(doc(db, 'clinics', clinic1Id), {
      orgId,
      ownerId: user.uid,
      name: 'Swasthya Polyclinic & Diagnostics',
      slug: `swasthya-edappally-${user.uid.slice(0, 4).toLowerCase()}`,
      address: '42/18, NH Bypass Road, Edappally, Ernakulam',
      city: 'Kochi',
      area: 'Edappally',
      phone: '+91 484 234 8890',
      timezone: 'Asia/Kolkata',
      specialties: ['General Medicine', 'Cardiology'],
      languages: ['English', 'Malayalam', 'Hindi'],
      openingHours: 'Mon–Sat · 09:30 AM – 01:30 PM, 05:00 PM – 08:30 PM',
      mapUrl: 'https://www.google.com/maps/search/?api=1&query=9.9816,76.2999',
      latitude: 9.9816,
      longitude: 76.2999,
      bookingWindowDays: 14,
      cutoffMinutes: 30,
      walkinReservePct: 20,
      imageKey: 'bengaluru',
      isPublished: true,
      verificationStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch2.set(doc(db, 'clinics', clinic2Id), {
      orgId,
      ownerId: user.uid,
      name: 'Aarogya Family & Child Clinic',
      slug: `aarogya-bandra-${user.uid.slice(0, 4).toLowerCase()}`,
      address: '14, Pali Mala Road, Bandra West',
      city: 'Mumbai',
      area: 'Bandra West',
      phone: '+91 22 2640 5510',
      timezone: 'Asia/Kolkata',
      specialties: ['Pediatrics', 'General Medicine'],
      languages: ['English', 'Marathi', 'Hindi'],
      openingHours: 'Mon–Sat · 10:00 AM – 01:00 PM, 05:30 PM – 08:00 PM',
      mapUrl: 'https://www.google.com/maps/search/?api=1&query=19.0607,72.8362',
      latitude: 19.0607,
      longitude: 72.8362,
      bookingWindowDays: 14,
      cutoffMinutes: 30,
      walkinReservePct: 25,
      imageKey: 'mumbai',
      isPublished: true,
      verificationStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch2.commit();

    // Batch 3: Doctors & Sessions (requires committed clinics docs)
    const batch3 = writeBatch(db);
    const dailySchedules: WeeklyScheduleSlot[] = [1, 2, 3, 4, 5, 6].flatMap((wd) => [
      { weekday: wd, startTime: '10:00', endTime: '13:00' },
      { weekday: wd, startTime: '17:00', endTime: '20:00' },
    ]);
    const sunSchedule: WeeklyScheduleSlot[] = [{ weekday: 0, startTime: '10:00', endTime: '12:30' }];
    const allWeekSchedules = [...dailySchedules, ...sunSchedule];

    const doctors = [
      {
        id: `dc_ananya_${user.uid.slice(0, 5)}`,
        clinicId: clinic1Id,
        clinicName: 'Swasthya Polyclinic & Diagnostics',
        clinicCity: 'Kochi',
        doctorName: 'Dr. Ananya Deshmukh',
        qualifications: 'MBBS, MD (Internal Medicine)',
        specialty: 'General Medicine',
        registrationNo: 'TCMC-74821',
        experienceYears: 14,
        languages: ['English', 'Malayalam', 'Hindi'],
        bio: 'Senior consultant physician focused on fever workups, diabetes care, hypertension, and preventive adult health.',
        photoKey: 'ananya',
        fee: 650,
        followupFee: 400,
        followupDays: 7,
        bookingMode: 'token' as const,
        slotMinutes: 15,
        maxTokens: 20,
        avgConsultMinutes: 10,
        walkinReservePct: 20,
      },
      {
        id: `dc_rohan_${user.uid.slice(0, 5)}`,
        clinicId: clinic1Id,
        clinicName: 'Swasthya Polyclinic & Diagnostics',
        clinicCity: 'Kochi',
        doctorName: 'Dr. Rohan Kulkarni',
        qualifications: 'MBBS, MD, DM (Cardiology)',
        specialty: 'Cardiology',
        registrationNo: 'TCMC-81209',
        experienceYears: 11,
        languages: ['English', 'Malayalam', 'Hindi'],
        bio: 'Preventive cardiologist specializing in ECG/Echo evaluation, lipid management, and cardiac risk screening.',
        photoKey: 'rohan',
        fee: 1100,
        followupFee: 700,
        followupDays: 14,
        bookingMode: 'slot' as const,
        slotMinutes: 20,
        maxTokens: 12,
        avgConsultMinutes: 20,
        walkinReservePct: 15,
      },
      {
        id: `dc_meera_${user.uid.slice(0, 5)}`,
        clinicId: clinic2Id,
        clinicName: 'Aarogya Family & Child Clinic',
        clinicCity: 'Mumbai',
        doctorName: 'Dr. Meera Iyer',
        qualifications: 'MBBS, DCH, DNB (Pediatrics)',
        specialty: 'Pediatrics',
        registrationNo: 'MMC-2017-0491',
        experienceYears: 9,
        languages: ['English', 'Marathi', 'Hindi', 'Tamil'],
        bio: 'Child specialist covering newborn wellness, immunization schedules, growth monitoring, and acute pediatric care.',
        photoKey: 'meera',
        fee: 750,
        followupFee: 450,
        followupDays: 7,
        bookingMode: 'token' as const,
        slotMinutes: 15,
        maxTokens: 18,
        avgConsultMinutes: 12,
        walkinReservePct: 25,
      },
    ];

    const today = todayISTDate();

    for (const d of doctors) {
      batch3.set(doc(db, 'doctor_clinics', d.id), {
        orgId,
        clinicId: d.clinicId,
        clinicName: d.clinicName,
        clinicCity: d.clinicCity,
        doctorName: d.doctorName,
        qualifications: d.qualifications,
        specialty: d.specialty,
        registrationNo: d.registrationNo,
        experienceYears: d.experienceYears,
        languages: d.languages,
        bio: d.bio,
        photoKey: d.photoKey,
        fee: d.fee,
        followupFee: d.followupFee,
        followupDays: d.followupDays,
        bookingMode: d.bookingMode,
        slotMinutes: d.slotMinutes,
        maxTokens: d.maxTokens,
        avgConsultMinutes: d.avgConsultMinutes,
        walkinReservePct: d.walkinReservePct,
        weeklySchedules: allWeekSchedules,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (let offset = 0; offset < 5; offset++) {
        const dateStr = addDays(today, offset);
        const [y, m, day] = dateStr.split('-').map(Number);
        const weekday = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
        const windows = allWeekSchedules.filter((w) => w.weekday === weekday);

        for (const win of windows) {
          const sid = `${d.id}_${dateStr}_${win.startTime.replace(':', '')}`;
          const slotCap =
            d.bookingMode === 'slot'
              ? Math.max(
                  1,
                  Math.floor(
                    (parseTimeToMinutes(win.endTime) - parseTimeToMinutes(win.startTime)) /
                      d.slotMinutes
                  )
                )
              : d.maxTokens;

          batch3.set(doc(db, 'sessions', sid), {
            orgId,
            clinicId: d.clinicId,
            clinicName: d.clinicName,
            doctorClinicId: d.id,
            doctorName: d.doctorName,
            date: dateStr,
            startTime: win.startTime,
            endTime: win.endTime,
            mode: d.bookingMode,
            capacity: slotCap,
            walkinReservePct: d.walkinReservePct,
            avgConsultMinutes: d.avgConsultMinutes,
            slotMinutes: d.slotMinutes,
            nextTokenNo: 1,
            currentTokenNo: 0,
            bookedCount: 0,
            takenSlots: [],
            status: 'open',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    await batch3.commit();
    return {
      created: true,
      message: asAdmin
        ? 'Loaded 2 verified clinics, 3 doctors, and 5 days of live sessions.'
        : 'Loaded 2 clinics, 3 doctors, and 5 days of sessions. Verify them in Platform Admin to publish in public search.',
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.WRITE, `organizations/${orgId}`);
    }
    throw error;
  }
}
