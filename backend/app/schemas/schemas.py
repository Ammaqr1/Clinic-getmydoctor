from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


BookingMode = Literal["token", "slot"]
AppointmentStatus = Literal[
    "booked", "checked_in", "in_consultation", "completed", "no_show", "cancelled"
]
AppointmentChannel = Literal["web", "walkin", "phone", "whatsapp"]
PaymentMethod = Literal["cash", "upi", "card", "online"]
UserRole = Literal["owner", "admin", "receptionist", "doctor"]


class OrmSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class UserOut(OrmSchema):
    uid: str
    email: str
    full_name: str
    phone: str | None = None
    city: str | None = None
    is_platform_admin: bool


class FamilyMemberCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str | None = Field(default=None, max_length=24)
    gender: Literal["male", "female", "other"] = "other"
    dob: str | None = Field(default=None, max_length=16)
    relation: Literal["self", "spouse", "child", "parent", "other"] = "other"


class FamilyMemberOut(OrmSchema):
    id: str
    owner_user_id: str
    name: str
    phone: str | None = None
    gender: str
    relation: str


class ConsentToggleIn(BaseModel):
    type: Literal["data_processing", "whatsapp_optin", "marketing"]
    granted: bool


class ConsentOut(OrmSchema):
    id: str
    user_id: str
    type: str
    granted: bool
    updated_at: datetime


class OrgCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    legal_name: str | None = Field(default=None, max_length=200)
    gstin: str | None = Field(default=None, max_length=24)
    license_no: str | None = Field(default=None, max_length=80)


class OrgOut(OrmSchema):
    id: str
    owner_id: str
    name: str
    legal_name: str | None = None
    gstin: str | None = None
    slug: str
    status: str


class ClinicCreate(BaseModel):
    org_id: str
    name: str = Field(min_length=2, max_length=160)
    address: str = Field(min_length=3, max_length=300)
    city: str = Field(min_length=2, max_length=80)
    area: str | None = Field(default=None, max_length=80)
    phone: str = Field(min_length=6, max_length=24)
    specialties: list[str] = Field(default_factory=lambda: ["General Medicine"])
    languages: list[str] = Field(default_factory=lambda: ["English"])
    opening_hours: str | None = None
    walkin_reserve_pct: int = Field(default=20, ge=0, le=80)


class ClinicOut(OrmSchema):
    id: str
    org_id: str
    name: str
    slug: str
    address: str
    city: str
    area: str | None = None
    phone: str
    specialties: list[str]
    languages: list[str]
    opening_hours: str | None = None
    walkin_reserve_pct: int
    verification_status: str
    is_published: bool


class WeeklySlotIn(BaseModel):
    weekday: int = Field(ge=0, le=6)
    start_time: str
    end_time: str


class DoctorCreate(BaseModel):
    org_id: str
    clinic_id: str
    doctor_name: str = Field(min_length=2, max_length=120)
    qualifications: str | None = "MBBS, MD"
    specialty: str = "General Medicine"
    registration_no: str | None = None
    fee: int = Field(default=600, ge=0)
    followup_fee: int | None = Field(default=400, ge=0)
    booking_mode: BookingMode = "token"
    slot_minutes: int = Field(default=15, ge=5, le=60)
    max_tokens: int = Field(default=20, ge=1, le=200)
    avg_consult_minutes: int = Field(default=10, ge=2, le=60)
    walkin_reserve_pct: int = Field(default=20, ge=0, le=80)
    weekly_schedules: list[WeeklySlotIn] = Field(default_factory=list)


class DoctorOut(OrmSchema):
    id: str
    org_id: str
    clinic_id: str
    doctor_name: str
    qualifications: str | None = None
    specialty: str
    fee: int
    followup_fee: int | None = None
    booking_mode: str
    slot_minutes: int
    max_tokens: int
    walkin_reserve_pct: int
    is_active: bool


class SessionOut(OrmSchema):
    id: str
    org_id: str
    clinic_id: str
    doctor_clinic_id: str
    date: str
    start_time: str
    end_time: str
    mode: str
    capacity: int
    walkin_reserve_pct: int
    next_token_no: int
    current_token_no: int
    booked_count: int
    taken_slots: list[str]
    status: str


class BookAppointmentIn(BaseModel):
    session_id: str
    patient_name: str = Field(min_length=1, max_length=120)
    patient_phone: str | None = Field(default=None, max_length=24)
    patient_profile_id: str | None = None
    patient_relation: str = "self"
    channel: AppointmentChannel = "web"
    slot_time: str | None = None
    reason: str | None = Field(default=None, max_length=300)


class RescheduleIn(BaseModel):
    new_session_id: str
    new_slot_time: str | None = None


class CancelIn(BaseModel):
    reason: str = Field(default="Cancelled by user", max_length=300)


class DoctorNotesIn(BaseModel):
    doctor_notes: str = Field(default="", max_length=2000)
    prescription_text: str = Field(default="", max_length=2000)
    shared_with_patient: bool = True
    mark_complete: bool = False


class AppointmentOut(OrmSchema):
    id: str
    org_id: str
    clinic_id: str
    session_id: str
    doctor_clinic_id: str
    patient_user_id: str | None = None
    patient_name: str
    patient_phone: str | None = None
    patient_relation: str | None = None
    channel: str
    date: str
    start_time: str | None = None
    mode: str
    slot_time: str | None = None
    token_no: int
    status: str
    reason: str | None = None
    doctor_notes: str | None = None
    prescription_text: str | None = None
    shared_with_patient: bool
    invoice_id: str | None = None


class InvoiceItemIn(BaseModel):
    description: str
    qty: int = Field(default=1, ge=1)
    unit_price: int = Field(ge=0)


class InvoiceCreateIn(BaseModel):
    appointment_id: str
    items: list[InvoiceItemIn]
    discount: int = Field(default=0, ge=0)
    tax_rate: int = Field(default=0, ge=0, le=28)
    payment_method: PaymentMethod | None = None
    paid_amount: int = Field(default=0, ge=0)
    payment_reference: str | None = None


class PaymentRecordIn(BaseModel):
    amount: int = Field(gt=0)
    method: PaymentMethod
    reference: str | None = None


class InvoiceOut(OrmSchema):
    id: str
    org_id: str
    clinic_id: str
    appointment_id: str
    patient_name: str
    invoice_no: str
    items: list[dict]
    subtotal: int
    discount: int
    tax_rate: int
    tax_amount: int
    total: int
    paid_amount: int
    status: str
    payments: list[dict]


class StaffInviteIn(BaseModel):
    email: str
    role: UserRole


class ClinicVerifyIn(BaseModel):
    verification_status: Literal["verified", "rejected"]
