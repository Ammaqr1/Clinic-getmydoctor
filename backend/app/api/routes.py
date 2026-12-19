from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.security import (
    get_or_sync_user,
    require_org_role,
    require_platform_admin,
)
from app.models.models import (
    Appointment,
    Clinic,
    ConsentRecord,
    DoctorClinic,
    FamilyMember,
    Invoice,
    Organization,
    OrgMember,
    Session,
    User,
)
from app.schemas.schemas import (
    AppointmentOut,
    BookAppointmentIn,
    CancelIn,
    ClinicCreate,
    ClinicOut,
    ClinicVerifyIn,
    ConsentOut,
    ConsentToggleIn,
    DoctorCreate,
    DoctorNotesIn,
    DoctorOut,
    FamilyMemberCreate,
    FamilyMemberOut,
    InvoiceCreateIn,
    InvoiceOut,
    OrgCreate,
    OrgOut,
    PaymentRecordIn,
    RescheduleIn,
    SessionOut,
    StaffInviteIn,
    UserOut,
)
from app.services.booking_engine import (
    book_appointment_tx,
    call_next_token_tx,
    cancel_appointment_tx,
    create_invoice_tx,
    generate_sessions_for_doctor,
    log_audit,
    make_id,
    make_slug,
    reschedule_appointment_tx,
    skip_token_tx,
    today_ist_date,
)

router = APIRouter()


@router.get("/health")
async def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "getmydoctor-fastapi"}


@router.get("/auth/me", response_model=UserOut)
async def get_me(user: User = Depends(get_or_sync_user)) -> User:
    return user


# ---------------------------------------------------------------------------
# Public Directory & Clinic Booking Endpoints
# ---------------------------------------------------------------------------


@router.get("/public/clinics", response_model=list[ClinicOut])
async def list_public_clinics(
    city: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> list[Clinic]:
    stmt = select(Clinic).where(
        Clinic.is_published.is_(True),
        Clinic.verification_status == "verified",
    )
    if city:
        stmt = stmt.where(Clinic.city.ilike(city.strip()))
    res = await db.execute(stmt.limit(50))
    return list(res.scalars().all())


@router.get("/public/clinics/{slug}")
async def get_public_clinic(
    slug: str,
    db: AsyncSession = Depends(get_db),
) -> dict:
    res = await db.execute(
        select(Clinic).where(
            Clinic.slug == slug,
            Clinic.is_published.is_(True),
            Clinic.verification_status == "verified",
        )
    )
    clinic = res.scalar_one_or_none()
    if clinic is None:
        raise HTTPException(status_code=404, detail="Verified clinic not found.")

    docs_res = await db.execute(
        select(DoctorClinic).where(
            DoctorClinic.clinic_id == clinic.id,
            DoctorClinic.is_active.is_(True),
        )
    )
    sess_res = await db.execute(
        select(Session)
        .where(
            Session.clinic_id == clinic.id,
            Session.status == "open",
            Session.date >= today_ist_date(),
        )
        .order_by(Session.date.asc(), Session.start_time.asc())
    )
    return {
        "clinic": ClinicOut.model_validate(clinic),
        "doctors": [DoctorOut.model_validate(d) for d in docs_res.scalars().all()],
        "sessions": [SessionOut.model_validate(s) for s in sess_res.scalars().all()],
    }


# ---------------------------------------------------------------------------
# Patient Portal Endpoints
# ---------------------------------------------------------------------------


@router.get("/patient/family", response_model=list[FamilyMemberOut])
async def list_family_members(
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> list[FamilyMember]:
    res = await db.execute(
        select(FamilyMember).where(FamilyMember.owner_user_id == user.uid)
    )
    return list(res.scalars().all())


@router.post(
    "/patient/family",
    response_model=FamilyMemberOut,
    status_code=status.HTTP_201_CREATED,
)
async def add_family_member(
    payload: FamilyMemberCreate,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> FamilyMember:
    member = FamilyMember(
        id=make_id("fam"),
        owner_user_id=user.uid,
        name=payload.name.strip(),
        phone=payload.phone,
        gender=payload.gender,
        dob=payload.dob,
        relation=payload.relation,
    )
    db.add(member)
    await db.commit()
    await db.refresh(member)
    return member


@router.post("/patient/consents", response_model=ConsentOut)
async def upsert_consent(
    payload: ConsentToggleIn,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> ConsentRecord:
    res = await db.execute(
        select(ConsentRecord).where(
            ConsentRecord.user_id == user.uid,
            ConsentRecord.type == payload.type,
        )
    )
    rec = res.scalar_one_or_none()
    if rec is None:
        rec = ConsentRecord(
            id=make_id("cns"),
            user_id=user.uid,
            type=payload.type,
            granted=payload.granted,
        )
        db.add(rec)
    else:
        rec.granted = payload.granted
    await db.commit()
    await db.refresh(rec)
    return rec


@router.get("/patient/visits", response_model=list[AppointmentOut])
async def list_patient_visits(
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> list[Appointment]:
    res = await db.execute(
        select(Appointment)
        .where(Appointment.patient_user_id == user.uid)
        .order_by(Appointment.date.desc(), Appointment.token_no.desc())
        .limit(60)
    )
    return list(res.scalars().all())


@router.post(
    "/patient/appointments",
    response_model=AppointmentOut,
    status_code=status.HTTP_201_CREATED,
)
async def book_patient_appointment(
    payload: BookAppointmentIn,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> Appointment:
    return await book_appointment_tx(db, payload, patient_user_id=user.uid)


@router.post("/patient/appointments/{appointment_id}/cancel", response_model=AppointmentOut)
async def cancel_patient_appointment(
    appointment_id: str,
    payload: CancelIn,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> Appointment:
    res = await db.execute(select(Appointment).where(Appointment.id == appointment_id))
    appt = res.scalar_one_or_none()
    if appt is None or appt.patient_user_id != user.uid:
        raise HTTPException(status_code=404, detail="Appointment not found.")
    return await cancel_appointment_tx(db, appointment_id, payload.reason)


@router.post("/patient/appointments/{appointment_id}/reschedule", response_model=AppointmentOut)
async def reschedule_patient_appointment(
    appointment_id: str,
    payload: RescheduleIn,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> Appointment:
    res = await db.execute(select(Appointment).where(Appointment.id == appointment_id))
    appt = res.scalar_one_or_none()
    if appt is None or appt.patient_user_id != user.uid:
        raise HTTPException(status_code=404, detail="Appointment not found.")
    return await reschedule_appointment_tx(
        db, appointment_id, payload.new_session_id, payload.new_slot_time
    )


@router.get("/patient/invoices", response_model=list[InvoiceOut])
async def list_patient_invoices(
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> list[Invoice]:
    res = await db.execute(
        select(Invoice).where(Invoice.patient_user_id == user.uid).limit(50)
    )
    return list(res.scalars().all())


# ---------------------------------------------------------------------------
# Clinic Organization & Reception Workspace Endpoints
# ---------------------------------------------------------------------------


@router.post("/clinic/orgs", response_model=OrgOut, status_code=status.HTTP_201_CREATED)
async def create_organization(
    payload: OrgCreate,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> Organization:
    org_id = make_id("org")
    org = Organization(
        id=org_id,
        owner_id=user.uid,
        name=payload.name.strip(),
        legal_name=payload.legal_name,
        gstin=payload.gstin,
        license_no=payload.license_no,
        slug=f"{make_slug(payload.name)}-{org_id[-4:]}",
        status="pending",
    )
    owner_member = OrgMember(
        id=f"{org_id}_{user.uid}",
        org_id=org_id,
        user_id=user.uid,
        email=user.email,
        full_name=user.full_name,
        role="owner",
        clinic_ids=[],
        is_active=True,
    )
    db.add(org)
    db.add(owner_member)
    await db.commit()
    await db.refresh(org)
    return org


@router.post("/clinic/clinics", response_model=ClinicOut, status_code=status.HTTP_201_CREATED)
async def create_clinic(
    payload: ClinicCreate,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> Clinic:
    await require_org_role(db, payload.org_id, user, {"owner", "admin"})
    cid = make_id("cln")
    clinic = Clinic(
        id=cid,
        org_id=payload.org_id,
        owner_id=user.uid,
        name=payload.name.strip(),
        slug=f"{make_slug(payload.name)}-{cid[-4:]}",
        address=payload.address.strip(),
        city=payload.city.strip(),
        area=payload.area,
        phone=payload.phone.strip(),
        specialties=payload.specialties,
        languages=payload.languages,
        opening_hours=payload.opening_hours,
        walkin_reserve_pct=payload.walkin_reserve_pct,
        verification_status="verified" if user.is_platform_admin else "pending",
    )
    db.add(clinic)
    await db.commit()
    await db.refresh(clinic)
    return clinic


@router.post("/clinic/doctors", response_model=DoctorOut, status_code=status.HTTP_201_CREATED)
async def add_doctor(
    payload: DoctorCreate,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> DoctorClinic:
    await require_org_role(db, payload.org_id, user, {"owner", "admin"})
    default_sched = [
        {"weekday": wd, "start_time": "10:00", "end_time": "13:00"}
        for wd in range(1, 7)
    ]
    doctor = DoctorClinic(
        id=make_id("dc"),
        org_id=payload.org_id,
        clinic_id=payload.clinic_id,
        doctor_name=payload.doctor_name.strip(),
        qualifications=payload.qualifications,
        specialty=payload.specialty.strip(),
        registration_no=payload.registration_no,
        fee=payload.fee,
        followup_fee=payload.followup_fee,
        booking_mode=payload.booking_mode,
        slot_minutes=payload.slot_minutes,
        max_tokens=payload.max_tokens,
        avg_consult_minutes=payload.avg_consult_minutes,
        walkin_reserve_pct=payload.walkin_reserve_pct,
        weekly_schedules=(
            [s.model_dump() for s in payload.weekly_schedules]
            if payload.weekly_schedules
            else default_sched
        ),
    )
    db.add(doctor)
    await log_audit(
        db,
        payload.org_id,
        user.uid,
        user.email,
        "doctor_added",
        "doctor_clinic",
        doctor.id,
        f"Added {doctor.doctor_name} ({doctor.specialty})",
    )
    await db.commit()
    await db.refresh(doctor)
    return doctor


@router.post("/clinic/doctors/{doctor_clinic_id}/generate-sessions")
async def generate_doctor_sessions(
    doctor_clinic_id: str,
    days_ahead: int = Query(default=14, ge=1, le=30),
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, int]:
    res = await db.execute(select(DoctorClinic).where(DoctorClinic.id == doctor_clinic_id))
    doctor = res.scalar_one_or_none()
    if doctor is None:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    await require_org_role(db, doctor.org_id, user, {"owner", "admin", "receptionist"})
    created = await generate_sessions_for_doctor(db, doctor, days_ahead=days_ahead)
    return {"created": created}


@router.get("/clinic/{org_id}/queue", response_model=list[AppointmentOut])
async def get_clinic_queue(
    org_id: str,
    clinic_id: str,
    date: str = Query(default_factory=today_ist_date),
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> list[Appointment]:
    await require_org_role(db, org_id, user, {"owner", "admin", "receptionist", "doctor"})
    res = await db.execute(
        select(Appointment)
        .where(
            Appointment.org_id == org_id,
            Appointment.clinic_id == clinic_id,
            Appointment.date == date,
        )
        .order_by(Appointment.token_no.asc())
    )
    return list(res.scalars().all())


@router.post(
    "/clinic/{org_id}/walkins",
    response_model=AppointmentOut,
    status_code=status.HTTP_201_CREATED,
)
async def add_walkin(
    org_id: str,
    payload: BookAppointmentIn,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> Appointment:
    await require_org_role(db, org_id, user, {"owner", "admin", "receptionist"})
    payload.channel = "walkin"
    return await book_appointment_tx(db, payload, patient_user_id=None)


@router.post("/clinic/{org_id}/sessions/{session_id}/call-next", response_model=AppointmentOut)
async def call_next(
    org_id: str,
    session_id: str,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> Appointment:
    await require_org_role(db, org_id, user, {"owner", "admin", "receptionist", "doctor"})
    return await call_next_token_tx(db, session_id)


@router.post("/clinic/{org_id}/appointments/{appointment_id}/skip", response_model=AppointmentOut)
async def skip_appointment(
    org_id: str,
    appointment_id: str,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> Appointment:
    await require_org_role(db, org_id, user, {"owner", "admin", "receptionist"})
    return await skip_token_tx(db, appointment_id)


@router.put("/clinic/{org_id}/appointments/{appointment_id}/notes", response_model=AppointmentOut)
async def save_doctor_notes(
    org_id: str,
    appointment_id: str,
    payload: DoctorNotesIn,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> Appointment:
    await require_org_role(db, org_id, user, {"owner", "admin", "doctor"})
    res = await db.execute(
        select(Appointment).where(
            Appointment.id == appointment_id,
            Appointment.org_id == org_id,
        )
    )
    appt = res.scalar_one_or_none()
    if appt is None:
        raise HTTPException(status_code=404, detail="Appointment not found.")
    appt.doctor_notes = payload.doctor_notes.strip()
    appt.prescription_text = payload.prescription_text.strip()
    appt.shared_with_patient = payload.shared_with_patient
    if payload.mark_complete:
        appt.status = "completed"
    await db.commit()
    await db.refresh(appt)
    return appt


@router.post(
    "/clinic/{org_id}/invoices",
    response_model=InvoiceOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_clinic_invoice(
    org_id: str,
    payload: InvoiceCreateIn,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> Invoice:
    await require_org_role(db, org_id, user, {"owner", "admin", "receptionist"})
    return await create_invoice_tx(db, org_id, payload)


@router.post("/clinic/{org_id}/invoices/{invoice_id}/payments", response_model=InvoiceOut)
async def record_invoice_payment(
    org_id: str,
    invoice_id: str,
    payload: PaymentRecordIn,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> Invoice:
    await require_org_role(db, org_id, user, {"owner", "admin", "receptionist"})
    res = await db.execute(
        select(Invoice).where(Invoice.id == invoice_id, Invoice.org_id == org_id)
    )
    inv = res.scalar_one_or_none()
    if inv is None:
        raise HTTPException(status_code=404, detail="Invoice not found.")
    new_paid = min(inv.total, inv.paid_amount + payload.amount)
    inv.paid_amount = new_paid
    inv.status = "paid" if new_paid >= inv.total else "partial"
    payments = list(inv.payments or [])
    payments.append(
        {
            "amount": payload.amount,
            "method": payload.method,
            "reference": payload.reference or "",
            "paidAt": today_ist_date(),
        }
    )
    inv.payments = payments
    await db.commit()
    await db.refresh(inv)
    return inv


@router.post("/clinic/{org_id}/staff/invite", status_code=status.HTTP_201_CREATED)
async def invite_staff(
    org_id: str,
    payload: StaffInviteIn,
    user: User = Depends(get_or_sync_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    await require_org_role(db, org_id, user, {"owner", "admin"})
    clean_email = payload.email.strip().lower()
    member = OrgMember(
        id=make_id("mem"),
        org_id=org_id,
        email=clean_email,
        full_name="",
        role=payload.role,
        clinic_ids=[],
        is_active=True,
    )
    db.add(member)
    await log_audit(
        db,
        org_id,
        user.uid,
        user.email,
        "staff_invited",
        "org_member",
        member.id,
        f"Invited {clean_email} as {payload.role}",
    )
    await db.commit()
    return {"id": member.id, "email": clean_email, "role": payload.role}


# ---------------------------------------------------------------------------
# Platform Admin Endpoints
# ---------------------------------------------------------------------------


@router.post("/admin/clinics/{clinic_id}/verify", response_model=ClinicOut)
async def verify_clinic(
    clinic_id: str,
    payload: ClinicVerifyIn,
    _admin: User = Depends(require_platform_admin),
    db: AsyncSession = Depends(get_db),
) -> Clinic:
    res = await db.execute(select(Clinic).where(Clinic.id == clinic_id))
    clinic = res.scalar_one_or_none()
    if clinic is None:
        raise HTTPException(status_code=404, detail="Clinic not found.")
    clinic.verification_status = payload.verification_status
    clinic.is_published = payload.verification_status == "verified"
    await db.commit()
    await db.refresh(clinic)
    return clinic
