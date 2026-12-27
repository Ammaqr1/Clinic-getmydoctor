export type UserRole = 'owner' | 'admin' | 'receptionist' | 'doctor';
export type BookingMode = 'token' | 'slot';
export type AppointmentStatus =
  | 'booked'
  | 'checked_in'
  | 'in_consultation'
  | 'completed'
  | 'no_show'
  | 'cancelled';
export type AppointmentChannel = 'web' | 'walkin' | 'phone' | 'whatsapp';
export type FamilyRelation = 'self' | 'spouse' | 'child' | 'parent' | 'friend' | 'other';
export type PaymentMethod = 'cash' | 'upi' | 'card' | 'online';
export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'void';

export interface UserProfile {
  id: string;
  uid: string;
  email?: string;
  fullName: string;
  phone?: string;
  city?: string;
  gender?: 'male' | 'female' | 'other' | 'prefer_not_to_say' | '';
  dob?: string;
  isPlatformAdmin: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FamilyMember {
  id: string;
  ownerUserId: string;
  name: string;
  phone?: string;
  email?: string;
  gender: 'male' | 'female' | 'other';
  dob?: string;
  relation: FamilyRelation;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ConsentRecord {
  id: string;
  userId: string;
  type: 'data_processing' | 'whatsapp_optin' | 'marketing';
  granted: boolean;
  grantedAt?: unknown;
  updatedAt?: unknown;
}

export interface Organization {
  id: string;
  ownerId: string;
  name: string;
  legalName?: string;
  gstin?: string;
  licenseNo?: string;
  slug: string;
  status: 'pending' | 'verified' | 'suspended';
  plan: 'starter' | 'growth' | 'enterprise';
  invoiceCounterYear: number;
  invoiceCounterLastNo: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrgMember {
  id: string;
  orgId: string;
  userId: string;
  email: string;
  fullName: string;
  role: UserRole;
  clinicIds: string[];
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MembershipIndex {
  id: string;
  orgId: string;
  orgName: string;
  userId?: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Clinic {
  id: string;
  orgId: string;
  ownerId: string;
  name: string;
  slug: string;
  address: string;
  city: string;
  area?: string;
  phone: string;
  timezone: string;
  specialties: string[];
  languages: string[];
  openingHours?: string;
  mapUrl?: string;
  website?: string;
  latitude?: number;
  longitude?: number;
  placeId?: string;
  bookingWindowDays: number;
  cutoffMinutes: number;
  walkinReservePct: number;
  imageKey?: string;
  /** Gallery photos in Supabase Storage (max 3, index 0 = cover). */
  photoUrls?: string[];
  isPublished: boolean;
  verificationStatus: 'pending' | 'verified' | 'rejected';
  isClaimed?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClinicClaim {
  id: string;
  clinicId: string;
  userId: string;
  requesterName: string;
  requesterEmail?: string;
  requesterPhone: string;
  roleAtClinic: string;
  notes?: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: string;
  reviewedAt?: string;
}

export type ClinicReportIssueType =
  | 'wrong_phone'
  | 'wrong_hours'
  | 'wrong_address'
  | 'wrong_doctors'
  | 'closed'
  | 'other';

export interface ClinicReport {
  id: string;
  clinicId: string;
  userId?: string;
  reporterName?: string;
  reporterContact?: string;
  issueType: ClinicReportIssueType;
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt?: string;
  resolvedAt?: string;
}

export interface ClinicBookingInterest {
  id: string;
  clinicId: string;
  userId?: string;
  patientName?: string;
  patientContact?: string;
  preferredNote?: string;
  source: 'detail_page' | 'directory_card';
  createdAt?: string;
}

export interface ClinicReview {
  id: string;
  clinicId: string;
  userId: string;
  authorName: string;
  rating: number;
  title?: string;
  comment: string;
  isVerifiedVisit: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface WeeklyScheduleSlot {
  weekday: number; // 0 = Sun ... 6 = Sat
  startTime: string; // "10:00"
  endTime: string; // "13:00"
}

export interface DoctorClinic {
  id: string;
  orgId: string;
  clinicId: string;
  clinicName?: string;
  clinicCity?: string;
  doctorName: string;
  qualifications?: string;
  specialty: string;
  registrationNo?: string;
  experienceYears?: number;
  languages?: string[];
  bio?: string;
  photoKey?: string;
  photoUrl?: string;
  fee: number;
  followupFee?: number;
  followupDays?: number;
  bookingMode: BookingMode;
  slotMinutes: number;
  maxTokens: number;
  avgConsultMinutes: number;
  walkinReservePct: number;
  weeklySchedules: WeeklyScheduleSlot[];
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ScheduleException {
  id: string;
  orgId: string;
  clinicId: string;
  doctorClinicId: string;
  date: string; // YYYY-MM-DD
  type: 'leave' | 'custom_hours' | 'extra';
  startTime?: string;
  endTime?: string;
  reason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Session {
  id: string;
  orgId: string;
  clinicId: string;
  clinicName?: string;
  doctorClinicId: string;
  doctorName?: string;
  date: string; // YYYY-MM-DD
  startTime: string; // "10:00"
  endTime: string; // "13:00"
  mode: BookingMode;
  capacity: number;
  walkinReservePct: number;
  avgConsultMinutes: number;
  slotMinutes: number;
  nextTokenNo: number;
  currentTokenNo: number;
  bookedCount: number;
  takenSlots: string[];
  status: 'open' | 'closed' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Appointment {
  id: string;
  orgId: string;
  clinicId: string;
  clinicName?: string;
  sessionId: string;
  doctorClinicId: string;
  doctorName?: string;
  patientUserId?: string;
  patientProfileId?: string;
  patientName: string;
  patientPhone?: string;
  patientEmail?: string;
  patientRelation?: string;
  channel: AppointmentChannel;
  date: string;
  startTime?: string;
  mode: BookingMode;
  slotTime?: string;
  tokenNo: number;
  status: AppointmentStatus;
  reason?: string;
  cancelReason?: string;
  doctorNotes?: string;
  prescriptionText?: string;
  sharedWithPatient: boolean;
  invoiceId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InvoiceItem {
  description: string;
  qty: number;
  unitPrice: number;
  amount: number;
}

export interface InvoicePayment {
  amount: number;
  method: PaymentMethod;
  reference?: string;
  paidAt: string;
}

export interface Invoice {
  id: string;
  orgId: string;
  clinicId: string;
  clinicName?: string;
  clinicAddress?: string;
  clinicGstin?: string;
  appointmentId: string;
  patientUserId?: string;
  patientName: string;
  patientPhone?: string;
  invoiceNo: string;
  items: InvoiceItem[];
  subtotal: number;
  discount: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  paidAmount: number;
  status: InvoiceStatus;
  payments: InvoicePayment[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLog {
  id: string;
  orgId: string;
  actorUid: string;
  actorEmail?: string;
  action: string;
  entity: string;
  entityId?: string;
  summary: string;
  createdAt?: unknown;
}
