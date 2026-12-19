# GetMyDoctor Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **Owner & Role Integrity**: No user may grant themselves `isPlatformAdmin: true`, verify their own clinic (`verificationStatus: 'verified'`), or join an organization as staff without an existing owner/admin invite (unless creating their own new organization where they are `owner`).
2. **PII Isolation**: Patient phone numbers, emails, family member records, consents, appointment notes, and invoices are never readable by unrelated signed-in users or public guests. Only the owning patient (`patientUserId == request.auth.uid`), authorized staff of that clinic's organization, or the platform admin may read them.
3. **Public Availability Without PII**: Public slot/token availability reads `sessions` and `doctor_clinics` without accessing `appointments`.
4. **Booking Atomicity & Capacity Bounds**: Patients updating a `session` during booking may only touch `nextTokenNo`, `bookedCount`, `takenSlots`, and `updatedAt`, and may not exceed `capacity` or modify `currentTokenNo`, `status`, or `orgId`.
5. **Terminal State Locking**: Once an appointment reaches `completed`, `no_show`, or `cancelled`, a patient cannot modify or reopen it.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must match `request.time` via `serverTimestamp()`, and `createdAt` / `orgId` / `ownerId` are immutable after creation.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Self-Admin Escalation**: `users/{uid}` create/update with `{ isPlatformAdmin: true }` by a non-admin user.
2. **Unverified Clinic Self-Verification**: `clinics/{clinicId}` create/update by org owner setting `verificationStatus: "verified"`.
3. **Shadow Field Injection**: `appointments/{id}` create with an unexpected field `{ isFree: true }`.
4. **Patient Reading Another Patient's Appointment**: `get(/appointments/{otherId})` where `patientUserId != request.auth.uid` and caller is not an org member.
5. **Blanket Appointment List Scrape**: `list(/appointments)` without a `where('patientUserId', '==', uid)` or `where('orgId', '==', orgId)` filter.
6. **Patient Hijacking Session Queue**: Patient updating `sessions/{id}` to change `currentTokenNo` or `status: "cancelled"`.
7. **Patient Reopening Completed Visit**: Patient updating `appointments/{id}` from `status: "completed"` to `status: "booked"`.
8. **Patient Editing Doctor Notes**: Patient updating `appointments/{id}` field `doctorNotes` or `prescriptionText`.
9. **Unauthorized Walk-in Creation**: Random user creating `appointments/{id}` with `channel: "walkin"` and someone else's `patientUserId`.
10. **Cross-Org Invoice Forgery**: User in Org A creating `invoices/{id}` with `orgId: "org_B"`.
11. **ID Poisoning**: Creating `clinics/{1500_char_junk_id}` failing `isValidId()`.
12. **Client-Forged Timestamp**: Creating `organizations/{id}` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
