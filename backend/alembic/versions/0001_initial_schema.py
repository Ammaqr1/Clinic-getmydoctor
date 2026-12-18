"""Initial ClinicQ PostgreSQL schema

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-17 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("uid", sa.String(length=128), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("full_name", sa.String(length=120), nullable=False),
        sa.Column("phone", sa.String(length=24), nullable=True),
        sa.Column("city", sa.String(length=80), nullable=True),
        sa.Column("gender", sa.String(length=32), nullable=True),
        sa.Column("dob", sa.String(length=16), nullable=True),
        sa.Column("is_platform_admin", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("uid"),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=False)

    op.create_table(
        "family_members",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("owner_user_id", sa.String(length=128), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("phone", sa.String(length=24), nullable=True),
        sa.Column("gender", sa.String(length=16), nullable=False, server_default="other"),
        sa.Column("dob", sa.String(length=16), nullable=True),
        sa.Column("relation", sa.String(length=24), nullable=False, server_default="self"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.uid"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_family_members_owner_user_id", "family_members", ["owner_user_id"], unique=False)

    op.create_table(
        "consents",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("user_id", sa.String(length=128), nullable=False),
        sa.Column("type", sa.String(length=32), nullable=False),
        sa.Column("granted", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("granted_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.uid"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "type", name="uq_consent_user_type"),
    )
    op.create_index("ix_consents_user_id", "consents", ["user_id"], unique=False)

    op.create_table(
        "organizations",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("owner_id", sa.String(length=128), nullable=False),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("legal_name", sa.String(length=200), nullable=True),
        sa.Column("gstin", sa.String(length=24), nullable=True),
        sa.Column("license_no", sa.String(length=80), nullable=True),
        sa.Column("slug", sa.String(length=80), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="pending"),
        sa.Column("plan", sa.String(length=24), nullable=False, server_default="starter"),
        sa.Column("invoice_counter_year", sa.Integer(), nullable=False, server_default="2026"),
        sa.Column("invoice_counter_last_no", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["owner_id"], ["users.uid"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug"),
    )
    op.create_index("ix_organizations_owner_id", "organizations", ["owner_id"], unique=False)

    op.create_table(
        "org_members",
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("org_id", sa.String(length=64), nullable=False),
        sa.Column("user_id", sa.String(length=128), nullable=True),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("full_name", sa.String(length=120), nullable=False, server_default=""),
        sa.Column("role", sa.String(length=24), nullable=False),
        sa.Column("clinic_ids", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["org_id"], ["organizations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.uid"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("org_id", "email", name="uq_org_member_email"),
    )
    op.create_index("ix_org_members_email", "org_members", ["email"], unique=False)
    op.create_index("ix_org_members_org_id", "org_members", ["org_id"], unique=False)
    op.create_index("ix_org_members_user_id", "org_members", ["user_id"], unique=False)

    op.create_table(
        "clinics",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("org_id", sa.String(length=64), nullable=False),
        sa.Column("owner_id", sa.String(length=128), nullable=False),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("slug", sa.String(length=96), nullable=False),
        sa.Column("address", sa.String(length=300), nullable=False),
        sa.Column("city", sa.String(length=80), nullable=False),
        sa.Column("area", sa.String(length=80), nullable=True),
        sa.Column("phone", sa.String(length=24), nullable=False),
        sa.Column("timezone", sa.String(length=64), nullable=False, server_default="Asia/Kolkata"),
        sa.Column("specialties", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("languages", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("opening_hours", sa.String(length=200), nullable=True),
        sa.Column("booking_window_days", sa.Integer(), nullable=False, server_default="14"),
        sa.Column("cutoff_minutes", sa.Integer(), nullable=False, server_default="30"),
        sa.Column("walkin_reserve_pct", sa.Integer(), nullable=False, server_default="20"),
        sa.Column("image_key", sa.String(length=64), nullable=True),
        sa.Column("is_published", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("verification_status", sa.String(length=24), nullable=False, server_default="pending"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["org_id"], ["organizations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["owner_id"], ["users.uid"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug"),
    )
    op.create_index("ix_clinics_city", "clinics", ["city"], unique=False)
    op.create_index("ix_clinics_org_id", "clinics", ["org_id"], unique=False)
    op.create_index("ix_clinics_slug", "clinics", ["slug"], unique=True)
    op.create_index("ix_clinics_verification_status", "clinics", ["verification_status"], unique=False)

    op.create_table(
        "doctor_clinics",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("org_id", sa.String(length=64), nullable=False),
        sa.Column("clinic_id", sa.String(length=64), nullable=False),
        sa.Column("doctor_name", sa.String(length=120), nullable=False),
        sa.Column("qualifications", sa.String(length=120), nullable=True),
        sa.Column("specialty", sa.String(length=80), nullable=False),
        sa.Column("registration_no", sa.String(length=64), nullable=True),
        sa.Column("experience_years", sa.Integer(), nullable=True),
        sa.Column("languages", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("bio", sa.Text(), nullable=True),
        sa.Column("photo_key", sa.String(length=64), nullable=True),
        sa.Column("fee", sa.Integer(), nullable=False, server_default="600"),
        sa.Column("followup_fee", sa.Integer(), nullable=True),
        sa.Column("followup_days", sa.Integer(), nullable=True),
        sa.Column("booking_mode", sa.String(length=16), nullable=False, server_default="token"),
        sa.Column("slot_minutes", sa.Integer(), nullable=False, server_default="15"),
        sa.Column("max_tokens", sa.Integer(), nullable=False, server_default="20"),
        sa.Column("avg_consult_minutes", sa.Integer(), nullable=False, server_default="10"),
        sa.Column("walkin_reserve_pct", sa.Integer(), nullable=False, server_default="20"),
        sa.Column("weekly_schedules", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["clinic_id"], ["clinics.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["org_id"], ["organizations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_doctor_clinics_clinic_id", "doctor_clinics", ["clinic_id"], unique=False)
    op.create_index("ix_doctor_clinics_org_id", "doctor_clinics", ["org_id"], unique=False)

    op.create_table(
        "schedule_exceptions",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("org_id", sa.String(length=64), nullable=False),
        sa.Column("clinic_id", sa.String(length=64), nullable=False),
        sa.Column("doctor_clinic_id", sa.String(length=64), nullable=False),
        sa.Column("date", sa.String(length=10), nullable=False),
        sa.Column("type", sa.String(length=24), nullable=False),
        sa.Column("start_time", sa.String(length=8), nullable=True),
        sa.Column("end_time", sa.String(length=8), nullable=True),
        sa.Column("reason", sa.String(length=240), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["clinic_id"], ["clinics.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["doctor_clinic_id"], ["doctor_clinics.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["org_id"], ["organizations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_schedule_exceptions_date", "schedule_exceptions", ["date"], unique=False)
    op.create_index("ix_schedule_exceptions_doctor_clinic_id", "schedule_exceptions", ["doctor_clinic_id"], unique=False)
    op.create_index("ix_schedule_exceptions_org_id", "schedule_exceptions", ["org_id"], unique=False)

    op.create_table(
        "sessions",
        sa.Column("id", sa.String(length=96), nullable=False),
        sa.Column("org_id", sa.String(length=64), nullable=False),
        sa.Column("clinic_id", sa.String(length=64), nullable=False),
        sa.Column("doctor_clinic_id", sa.String(length=64), nullable=False),
        sa.Column("date", sa.String(length=10), nullable=False),
        sa.Column("start_time", sa.String(length=8), nullable=False),
        sa.Column("end_time", sa.String(length=8), nullable=False),
        sa.Column("mode", sa.String(length=16), nullable=False),
        sa.Column("capacity", sa.Integer(), nullable=False),
        sa.Column("walkin_reserve_pct", sa.Integer(), nullable=False, server_default="20"),
        sa.Column("avg_consult_minutes", sa.Integer(), nullable=False, server_default="10"),
        sa.Column("slot_minutes", sa.Integer(), nullable=False, server_default="15"),
        sa.Column("next_token_no", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("current_token_no", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("booked_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("taken_slots", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="open"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["clinic_id"], ["clinics.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["doctor_clinic_id"], ["doctor_clinics.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["org_id"], ["organizations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("doctor_clinic_id", "date", "start_time", name="uq_session_window"),
    )
    op.create_index("ix_sessions_clinic_id", "sessions", ["clinic_id"], unique=False)
    op.create_index("ix_sessions_date", "sessions", ["date"], unique=False)
    op.create_index("ix_sessions_doctor_clinic_id", "sessions", ["doctor_clinic_id"], unique=False)
    op.create_index("ix_sessions_org_id", "sessions", ["org_id"], unique=False)

    op.create_table(
        "appointments",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("org_id", sa.String(length=64), nullable=False),
        sa.Column("clinic_id", sa.String(length=64), nullable=False),
        sa.Column("session_id", sa.String(length=96), nullable=False),
        sa.Column("doctor_clinic_id", sa.String(length=64), nullable=False),
        sa.Column("patient_user_id", sa.String(length=128), nullable=True),
        sa.Column("patient_profile_id", sa.String(length=64), nullable=True),
        sa.Column("patient_name", sa.String(length=120), nullable=False),
        sa.Column("patient_phone", sa.String(length=24), nullable=True),
        sa.Column("patient_relation", sa.String(length=24), nullable=True),
        sa.Column("channel", sa.String(length=16), nullable=False, server_default="web"),
        sa.Column("date", sa.String(length=10), nullable=False),
        sa.Column("start_time", sa.String(length=8), nullable=True),
        sa.Column("mode", sa.String(length=16), nullable=False),
        sa.Column("slot_time", sa.String(length=8), nullable=True),
        sa.Column("token_no", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="booked"),
        sa.Column("reason", sa.String(length=300), nullable=True),
        sa.Column("cancel_reason", sa.String(length=300), nullable=True),
        sa.Column("doctor_notes", sa.Text(), nullable=True),
        sa.Column("prescription_text", sa.Text(), nullable=True),
        sa.Column("shared_with_patient", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("invoice_id", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["clinic_id"], ["clinics.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["doctor_clinic_id"], ["doctor_clinics.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["org_id"], ["organizations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["patient_user_id"], ["users.uid"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["session_id"], ["sessions.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("session_id", "token_no", name="uq_appt_session_token"),
    )
    op.create_index("ix_appointments_clinic_id", "appointments", ["clinic_id"], unique=False)
    op.create_index("ix_appointments_date", "appointments", ["date"], unique=False)
    op.create_index("ix_appointments_org_id", "appointments", ["org_id"], unique=False)
    op.create_index("ix_appointments_patient_user_id", "appointments", ["patient_user_id"], unique=False)
    op.create_index("ix_appointments_session_id", "appointments", ["session_id"], unique=False)
    op.create_index("ix_appointments_status", "appointments", ["status"], unique=False)
    op.create_index(
        "uq_appt_active_slot",
        "appointments",
        ["session_id", "slot_time"],
        unique=True,
        postgresql_where=sa.text("slot_time IS NOT NULL AND slot_time <> '' AND status <> 'cancelled'"),
    )

    op.create_table(
        "invoices",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("org_id", sa.String(length=64), nullable=False),
        sa.Column("clinic_id", sa.String(length=64), nullable=False),
        sa.Column("appointment_id", sa.String(length=64), nullable=False),
        sa.Column("patient_user_id", sa.String(length=128), nullable=True),
        sa.Column("patient_name", sa.String(length=120), nullable=False),
        sa.Column("patient_phone", sa.String(length=24), nullable=True),
        sa.Column("invoice_no", sa.String(length=32), nullable=False),
        sa.Column("items", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("subtotal", sa.Integer(), nullable=False),
        sa.Column("discount", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("tax_rate", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("tax_amount", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("total", sa.Integer(), nullable=False),
        sa.Column("paid_amount", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="unpaid"),
        sa.Column("payments", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["appointment_id"], ["appointments.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["clinic_id"], ["clinics.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["org_id"], ["organizations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["patient_user_id"], ["users.uid"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("appointment_id"),
        sa.UniqueConstraint("invoice_no"),
    )
    op.create_index("ix_invoices_clinic_id", "invoices", ["clinic_id"], unique=False)
    op.create_index("ix_invoices_org_id", "invoices", ["org_id"], unique=False)
    op.create_index("ix_invoices_patient_user_id", "invoices", ["patient_user_id"], unique=False)

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("org_id", sa.String(length=64), nullable=False),
        sa.Column("actor_uid", sa.String(length=128), nullable=False),
        sa.Column("actor_email", sa.String(length=255), nullable=True),
        sa.Column("action", sa.String(length=64), nullable=False),
        sa.Column("entity", sa.String(length=64), nullable=False),
        sa.Column("entity_id", sa.String(length=64), nullable=True),
        sa.Column("summary", sa.String(length=300), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["org_id"], ["organizations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_audit_logs_org_id", "audit_logs", ["org_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_audit_logs_org_id", table_name="audit_logs")
    op.drop_table("audit_logs")

    op.drop_index("ix_invoices_patient_user_id", table_name="invoices")
    op.drop_index("ix_invoices_org_id", table_name="invoices")
    op.drop_index("ix_invoices_clinic_id", table_name="invoices")
    op.drop_table("invoices")

    op.drop_index("uq_appt_active_slot", table_name="appointments")
    op.drop_index("ix_appointments_status", table_name="appointments")
    op.drop_index("ix_appointments_session_id", table_name="appointments")
    op.drop_index("ix_appointments_patient_user_id", table_name="appointments")
    op.drop_index("ix_appointments_org_id", table_name="appointments")
    op.drop_index("ix_appointments_date", table_name="appointments")
    op.drop_index("ix_appointments_clinic_id", table_name="appointments")
    op.drop_table("appointments")

    op.drop_index("ix_sessions_org_id", table_name="sessions")
    op.drop_index("ix_sessions_doctor_clinic_id", table_name="sessions")
    op.drop_index("ix_sessions_date", table_name="sessions")
    op.drop_index("ix_sessions_clinic_id", table_name="sessions")
    op.drop_table("sessions")

    op.drop_index("ix_schedule_exceptions_org_id", table_name="schedule_exceptions")
    op.drop_index("ix_schedule_exceptions_doctor_clinic_id", table_name="schedule_exceptions")
    op.drop_index("ix_schedule_exceptions_date", table_name="schedule_exceptions")
    op.drop_table("schedule_exceptions")

    op.drop_index("ix_doctor_clinics_org_id", table_name="doctor_clinics")
    op.drop_index("ix_doctor_clinics_clinic_id", table_name="doctor_clinics")
    op.drop_table("doctor_clinics")

    op.drop_index("ix_clinics_verification_status", table_name="clinics")
    op.drop_index("ix_clinics_slug", table_name="clinics")
    op.drop_index("ix_clinics_org_id", table_name="clinics")
    op.drop_index("ix_clinics_city", table_name="clinics")
    op.drop_table("clinics")

    op.drop_index("ix_org_members_user_id", table_name="org_members")
    op.drop_index("ix_org_members_org_id", table_name="org_members")
    op.drop_index("ix_org_members_email", table_name="org_members")
    op.drop_table("org_members")

    op.drop_index("ix_organizations_owner_id", table_name="organizations")
    op.drop_table("organizations")

    op.drop_index("ix_consents_user_id", table_name="consents")
    op.drop_table("consents")

    op.drop_index("ix_family_members_owner_user_id", table_name="family_members")
    op.drop_table("family_members")

    op.drop_index("ix_users_email", table_name="users")
    op.drop_table("users")
