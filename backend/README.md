# GetMyDoctor Python FastAPI Backend

FastAPI + SQLAlchemy 2.0 (async) + `asyncpg` + PostgreSQL backend authenticated with Firebase Auth ID tokens (`firebase-admin`).

> **Note on Firebase & PostgreSQL**: Firebase provides **Authentication** and **Firestore (NoSQL)** rather than a hosted PostgreSQL service. This backend verifies **Firebase Auth** JWTs from your frontend (`Authorization: Bearer <firebase_id_token>`) while storing relational clinic, booking, queue, and GST invoice records in any **PostgreSQL** database (`DATABASE_URL` — e.g., Google Cloud SQL for PostgreSQL, Supabase Postgres, Neon, or local Docker Postgres).

## Quick Start

1. **Create a virtualenv and install dependencies**
   ```bash
   cd backend
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```

2. **Configure environment variables**
   ```bash
   cp .env.example .env
   # Edit .env with your PostgreSQL DATABASE_URL and Firebase Admin credentials path
   ```
   - `FIREBASE_PROJECT_ID` defaults automatically to `projectId` in `../firebase-applet-config.json` (`gen-lang-client-0038906098`).
   - For token verification in production, supply a Firebase service account JSON via `FIREBASE_CREDENTIALS_PATH` or `GOOGLE_APPLICATION_CREDENTIALS`.

3. **Run PostgreSQL migrations**
   ```bash
   alembic upgrade head
   ```

4. **Start the FastAPI server**
   ```bash
   uvicorn app.main:app --reload --port 8000
   ```
   Interactive OpenAPI docs are available at `http://localhost:8000/docs`.

## Architecture Highlights

- **Single Booking Engine (`app/services/booking_engine.py`)**: All booking, rescheduling, cancellation, walk-in admission, queue progression (`call-next`, `skip`), and GST invoice numbering run inside row-locked (`SELECT ... FOR UPDATE`) PostgreSQL transactions.
- **Double-Booking Prevention**: Enforced both in the transaction logic and at the database level via `uq_appt_session_token` and the partial unique index `uq_appt_active_slot` on `(session_id, slot_time) WHERE status <> 'cancelled'`.
- **RBAC & Multi-Tenancy (`app/core/security.py`)**: Verifies Firebase ID tokens on every authenticated route, syncs users into `users` + `org_members`, and enforces `owner`, `admin`, `receptionist`, `doctor`, and platform-admin permissions.
