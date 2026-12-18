from datetime import datetime, timedelta, timezone
import math
import re
import uuid
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.models import (
    Appointment,
    AuditLog,
    DoctorClinic,
    Invoice,
    Organization,
    ScheduleException,
    Session,
)
from app.schemas.schemas import BookAppointmentIn, InvoiceCreateIn

IST = timezone(timedelta(hours=5, minutes=30))


def make_id(prefix: str = "id") -> str:
    return f"{prefix}_{uuid.uuid4().hex[:14]}"


def make_slug(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:64]
    return slug or "clinic"


def today_ist_date() -> str:
    return datetime.now(IST).strftime("%Y-%m-%d")


def parse_hhmm_to_minutes(hhmm: str) -> int:
    parts = hhmm.split(":")
    return int(parts[0]) * 60 + int(parts[1])


def minutes_to_hhmm(total_minutes: int) -> str:
    norm = total_minutes % 1440
    return f"{norm // 60:02d}:{norm % 60:02d}"


def compute_slots_for_session(start_time: str, end_time: str, slot_minutes: int) -> list[str]:
    start = parse_hhmm_to_minutes(start_time)
    end = parse_hhmm_to_minutes(end_time)
    step = max(5, slot_minutes)
    slots: list[str] = []
    cur = start
    while cur + step <= end:
        slots.append(minutes_to_hhmm(cur))
        cur += step
    return slots


def get_online_capacity_limit(capacity: int, walkin_reserve_pct: int) -> int:
    reserve = max(0, min(80, walkin_reserve_pct))
    return max(0, math.floor(capacity * (1 - reserve / 100)))


async def log_audit(
    db: AsyncSession,
    org_id: str,
    actor_uid: str,
    actor_email: str,
    action: str,
    entity: str,
    entity_id: str,
    summary: str,
) -> None:
    db.add(
        AuditLog(
            id=make_id("log"),
            org_id=org_id,
            actor_uid=actor_uid,
            actor_email=actor_email,
            action=action,
            entity=entity,
            entity_id=entity_id,
            summary=summary[:300],
        )
    )


async def book_appointment_tx(
    db: AsyncSession,
    payload: BookAppointmentIn,
    patient_user_id: str | None = None,
) -> Appointment:
    async with db.begin():
        sess_res = await db.execute(
            select(Session).where(Session.id == payload.session_id).with_for_update()
        )
        session = sess_res.scalar_one_or_none()
        if session is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
        if session.status != "open":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This session is no longer open for bookings.",
            )

        is_online = payload.channel in ("web", "whatsapp")
        max_allowed = (
            get_online_capacity_limit(session.capacity, session.walkin_reserve_pct)
            if is_online
            else session.capacity
        )
        if session.booked_count >= max_allowed:
            if is_online and session.booked_count < session.capacity:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Online quota is full. Remaining slots are held for walk-ins.",
                )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This session has reached full capacity.",
            )

        taken_slots = list(session.taken_slots or [])
        chosen_slot = (payload.slot_time or "").strip()

        if session.mode == "slot":
            all_slots = compute_slots_for_session(
                session.start_time, session.end_time, session.slot_minutes
            )
            if not chosen_slot:
                free = next((s for s in all_slots if s not in taken_slots), None)
                if free is None:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail="No free time slots remain in this session.",
                    )
                chosen_slot = free
            if chosen_slot not in all_slots:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid slot time for this session.",
                )
            if chosen_slot in taken_slots:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Slot {chosen_slot} is already booked.",
                )
            taken_slots.append(chosen_slot)

        token_no = session.next_token_no
        session.next_token_no = token_no + 1
        session.booked_count = session.booked_count + 1
        session.taken_slots = taken_slots

        appt = Appointment(
            id=make_id("appt"),
            org_id=session.org_id,
            clinic_id=session.clinic_id,
            session_id=session.id,
            doctor_clinic_id=session.doctor_clinic_id,
            patient_user_id=patient_user_id,
            patient_profile_id=payload.patient_profile_id,
            patient_name=payload.patient_name.strip()[:120],
            patient_phone=(payload.patient_phone or "").strip()[:24] or None,
            patient_relation=payload.patient_relation or "self",
            channel=payload.channel,
            date=session.date,
            start_time=session.start_time,
            mode=session.mode,
            slot_time=chosen_slot or None,
            token_no=token_no,
            status="booked",
            reason=(payload.reason or "").strip()[:300] or None,
            shared_with_patient=False,
        )
        db.add(appt)

    await db.refresh(appt)
    return appt


async def cancel_appointment_tx(
    db: AsyncSession,
    appointment_id: str,
    cancel_reason: str,
) -> Appointment:
    async with db.begin():
        appt_res = await db.execute(
            select(Appointment).where(Appointment.id == appointment_id).with_for_update()
        )
        appt = appt_res.scalar_one_or_none()
        if appt is None:
            raise HTTPException(status_code=404, detail="Appointment not found.")
        if appt.status in ("completed", "no_show", "cancelled"):
            raise HTTPException(
                status_code=409,
                detail=f"Cannot cancel an appointment that is already {appt.status}.",
            )

        sess_res = await db.execute(
            select(Session).where(Session.id == appt.session_id).with_for_update()
        )
        session = sess_res.scalar_one_or_none()

        appt.status = "cancelled"
        appt.cancel_reason = (cancel_reason or "Cancelled").strip()[:300]

        if session is not None and session.status == "open":
            session.booked_count = max(0, session.booked_count - 1)
            if appt.mode == "slot" and appt.slot_time:
                session.taken_slots = [
                    s for s in (session.taken_slots or []) if s != appt.slot_time
                ]

    await db.refresh(appt)
    return appt


async def reschedule_appointment_tx(
    db: AsyncSession,
    old_appointment_id: str,
    new_session_id: str,
    new_slot_time: str | None = None,
) -> Appointment:
    async with db.begin():
        old_res = await db.execute(
            select(Appointment).where(Appointment.id == old_appointment_id).with_for_update()
        )
        old_appt = old_res.scalar_one_or_none()
        if old_appt is None:
            raise HTTPException(status_code=404, detail="Original appointment not found.")
        if old_appt.status in ("completed", "no_show", "cancelled"):
            raise HTTPException(
                status_code=409,
                detail="Cannot reschedule a completed or cancelled appointment.",
            )

        old_sess_res = await db.execute(
            select(Session).where(Session.id == old_appt.session_id).with_for_update()
        )
        old_sess = old_sess_res.scalar_one_or_none()

        if new_session_id == old_appt.session_id:
            target_sess = old_sess
        else:
            target_res = await db.execute(
                select(Session).where(Session.id == new_session_id).with_for_update()
            )
            target_sess = target_res.scalar_one_or_none()

        if target_sess is None or target_sess.status != "open":
            raise HTTPException(status_code=409, detail="Target session is not open.")

        is_same = target_sess.id == old_appt.session_id
        effective_booked = (
            max(0, target_sess.booked_count - 1) if is_same else target_sess.booked_count
        )
        max_online = get_online_capacity_limit(
            target_sess.capacity, target_sess.walkin_reserve_pct
        )
        if effective_booked >= max_online:
            raise HTTPException(
                status_code=409, detail="Target session has reached online capacity."
            )

        old_taken = list(old_sess.taken_slots or []) if old_sess else []
        if old_appt.mode == "slot" and old_appt.slot_time:
            old_taken = [s for s in old_taken if s != old_appt.slot_time]

        target_taken = list(old_taken) if is_same else list(target_sess.taken_slots or [])
        chosen_slot = (new_slot_time or "").strip()

        if target_sess.mode == "slot":
            all_slots = compute_slots_for_session(
                target_sess.start_time, target_sess.end_time, target_sess.slot_minutes
            )
            if not chosen_slot:
                free = next((s for s in all_slots if s not in target_taken), None)
                if free is None:
                    raise HTTPException(status_code=409, detail="No free slots left.")
                chosen_slot = free
            if chosen_slot not in all_slots or chosen_slot in target_taken:
                raise HTTPException(status_code=409, detail="Selected slot is unavailable.")
            target_taken.append(chosen_slot)

        old_appt.status = "cancelled"
        old_appt.cancel_reason = "Rescheduled to another session"

        if not is_same and old_sess is not None and old_sess.status == "open":
            old_sess.booked_count = max(0, old_sess.booked_count - 1)
            old_sess.taken_slots = old_taken

        assigned_token = target_sess.next_token_no
        target_sess.next_token_no = assigned_token + 1
        target_sess.booked_count = effective_booked + 1
        target_sess.taken_slots = target_taken

        new_appt = Appointment(
            id=make_id("appt"),
            org_id=target_sess.org_id,
            clinic_id=target_sess.clinic_id,
            session_id=target_sess.id,
            doctor_clinic_id=target_sess.doctor_clinic_id,
            patient_user_id=old_appt.patient_user_id,
            patient_profile_id=old_appt.patient_profile_id,
            patient_name=old_appt.patient_name,
            patient_phone=old_appt.patient_phone,
            patient_relation=old_appt.patient_relation,
            channel=old_appt.channel,
            date=target_sess.date,
            start_time=target_sess.start_time,
            mode=target_sess.mode,
            slot_time=chosen_slot or None,
            token_no=assigned_token,
            status="booked",
            reason=old_appt.reason,
            shared_with_patient=False,
        )
        db.add(new_appt)

    await db.refresh(new_appt)
    return new_appt


async def call_next_token_tx(db: AsyncSession, session_id: str) -> Appointment:
    async with db.begin():
        sess_res = await db.execute(
            select(Session).where(Session.id == session_id).with_for_update()
        )
        session = sess_res.scalar_one_or_none()
        if session is None or session.status != "open":
            raise HTTPException(status_code=404, detail="Open session not found.")

        appts_res = await db.execute(
            select(Appointment)
            .where(Appointment.session_id == session_id)
            .order_by(Appointment.token_no.asc())
            .with_for_update()
        )
        appts = list(appts_res.scalars().all())

        for a in appts:
            if a.status == "in_consultation":
                a.status = "completed"

        next_appt = next(
            (a for a in appts if a.status == "checked_in"),
            next((a for a in appts if a.status == "booked"), None),
        )
        if next_appt is None:
            raise HTTPException(
                status_code=409, detail="No waiting or checked-in patients left."
            )

        next_appt.status = "in_consultation"
        session.current_token_no = next_appt.token_no

    await db.refresh(next_appt)
    return next_appt


async def skip_token_tx(db: AsyncSession, appointment_id: str) -> Appointment:
    async with db.begin():
        appt_res = await db.execute(
            select(Appointment).where(Appointment.id == appointment_id).with_for_update()
        )
        appt = appt_res.scalar_one_or_none()
        if appt is None:
            raise HTTPException(status_code=404, detail="Appointment not found.")

        sess_res = await db.execute(
            select(Session).where(Session.id == appt.session_id).with_for_update()
        )
        session = sess_res.scalar_one_or_none()
        if session is None:
            raise HTTPException(status_code=404, detail="Session not found.")

        new_token = session.next_token_no
        session.next_token_no = new_token + 1
        appt.token_no = new_token
        appt.status = "checked_in"

    await db.refresh(appt)
    return appt


async def generate_sessions_for_doctor(
    db: AsyncSession,
    doctor: DoctorClinic,
    days_ahead: int = 14,
) -> int:
    start_date = datetime.now(IST).date()
    exc_res = await db.execute(
        select(ScheduleException).where(ScheduleException.doctor_clinic_id == doctor.id)
    )
    exceptions = list(exc_res.scalars().all())

    sess_res = await db.execute(
        select(Session.id).where(Session.doctor_clinic_id == doctor.id)
    )
    existing_ids = set(sess_res.scalars().all())

    created = 0
    for offset in range(days_ahead):
        dt = start_date + timedelta(days=offset)
        date_str = dt.strftime("%Y-%m-%d")
        # Convert Python weekday (Mon=0..Sun=6) to JS weekday (Sun=0..Sat=6)
        js_weekday = (dt.weekday() + 1) % 7

        day_excs = [e for e in exceptions if e.date == date_str]
        if any(e.type == "leave" for e in day_excs):
            continue

        custom = [e for e in day_excs if e.type in ("custom_hours", "extra")]
        if custom:
            windows = [
                {
                    "start_time": e.start_time or "10:00",
                    "end_time": e.end_time or "13:00",
                }
                for e in custom
            ]
        else:
            windows = [
                w
                for w in (doctor.weekly_schedules or [])
                if int(w.get("weekday", -1)) == js_weekday
            ]

        for win in windows:
            start_t = win["start_time"]
            end_t = win["end_time"]
            sid = f"{doctor.id}_{date_str}_{start_t.replace(':', '')}"
            if sid in existing_ids:
                continue

            if doctor.booking_mode == "slot":
                cap = max(
                    1,
                    (parse_hhmm_to_minutes(end_t) - parse_hhmm_to_minutes(start_t))
                    // max(5, doctor.slot_minutes),
                )
            else:
                cap = doctor.max_tokens

            db.add(
                Session(
                    id=sid,
                    org_id=doctor.org_id,
                    clinic_id=doctor.clinic_id,
                    doctor_clinic_id=doctor.id,
                    date=date_str,
                    start_time=start_t,
                    end_time=end_t,
                    mode=doctor.booking_mode,
                    capacity=min(200, max(1, cap)),
                    walkin_reserve_pct=doctor.walkin_reserve_pct,
                    avg_consult_minutes=doctor.avg_consult_minutes,
                    slot_minutes=doctor.slot_minutes,
                    next_token_no=1,
                    current_token_no=0,
                    booked_count=0,
                    taken_slots=[],
                    status="open",
                )
            )
            created += 1

    if created > 0:
        await db.commit()
    return created


async def create_invoice_tx(
    db: AsyncSession,
    org_id: str,
    payload: InvoiceCreateIn,
) -> Invoice:
    async with db.begin():
        org_res = await db.execute(
            select(Organization).where(Organization.id == org_id).with_for_update()
        )
        org = org_res.scalar_one_or_none()
        if org is None:
            raise HTTPException(status_code=404, detail="Organization not found.")

        appt_res = await db.execute(
            select(Appointment)
            .where(
                Appointment.id == payload.appointment_id,
                Appointment.org_id == org_id,
            )
            .with_for_update()
        )
        appt = appt_res.scalar_one_or_none()
        if appt is None:
            raise HTTPException(status_code=404, detail="Appointment not found.")
        if appt.invoice_id:
            raise HTTPException(status_code=409, detail="Invoice already exists for visit.")

        year = datetime.now(IST).year
        last_no = org.invoice_counter_last_no if org.invoice_counter_year == year else 0
        next_no = last_no + 1
        org.invoice_counter_year = year
        org.invoice_counter_last_no = next_no
        invoice_no = f"CLQ-{year}-{next_no:06d}"

        items_data = [
            {
                "description": it.description,
                "qty": it.qty,
                "unitPrice": it.unit_price,
                "amount": it.qty * it.unit_price,
            }
            for it in payload.items
        ]
        subtotal = sum(it["amount"] for it in items_data)
        taxable = max(0, subtotal - payload.discount)
        tax_amount = round((taxable * payload.tax_rate) / 100)
        total = taxable + tax_amount
        paid = max(0, min(total, payload.paid_amount))
        inv_status = "paid" if paid >= total else ("partial" if paid > 0 else "unpaid")

        payments = (
            [
                {
                    "amount": paid,
                    "method": payload.payment_method,
                    "reference": payload.payment_reference or "",
                    "paidAt": datetime.now(IST).isoformat(),
                }
            ]
            if paid > 0 and payload.payment_method
            else []
        )

        inv = Invoice(
            id=make_id("inv"),
            org_id=org.id,
            clinic_id=appt.clinic_id,
            appointment_id=appt.id,
            patient_user_id=appt.patient_user_id,
            patient_name=appt.patient_name,
            patient_phone=appt.patient_phone,
            invoice_no=invoice_no,
            items=items_data,
            subtotal=subtotal,
            discount=payload.discount,
            tax_rate=payload.tax_rate,
            tax_amount=tax_amount,
            total=total,
            paid_amount=paid,
            status=inv_status,
            payments=payments,
        )
        db.add(inv)
        appt.invoice_id = inv.id

    await db.refresh(inv)
    return inv
