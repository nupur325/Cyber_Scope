# Cyber_Scope
Security Telemetry Health & Visibility Analytics

A security analytics platform for assessing telemetry health, identifying monitoring gaps, and detecting unusual patterns in security log data.

Project Status: Planning & Initial Development

1. About the Project

Security Telemetry Health & Visibility Analytics aims to help security teams assess the reliability and consistency of security telemetry collected from their systems.

Security telemetry includes authentication logs, system events, and network activity records. Missing logs, delayed data, inactive sources, and unusual changes in log volume can create gaps in security monitoring.

This project focuses on analyzing uploaded telemetry data, identifying potential issues, and presenting insights through an interactive dashboard.


2. Problem Statement
Organizations rely on security logs to monitor their IT environments. However, logging sources may become inactive, records may contain missing or invalid information, and unexpected delays or drops in log volume may go unnoticed.

These issues can reduce an organization's security visibility. The project aims to identify such telemetry-related problems and help security analysts understand potential monitoring gaps.


3. Project Objectives
1. Analyze uploaded security telemetry data.
2. Identify missing fields and invalid timestamps.
3. Detect delayed logs and inactive telemetry sources.
4. Identify unusual log-volume spikes and drops.
5. Highlight potential security visibility gaps.
6. Present findings through visualizations and reports.


4. Key Features
The project is organized into four core modules:

1. Authentication & Access Management
User registration and login.
Google authentication.
Secure access to application features.

2. Telemetry Data Ingestion & Quality Analysis
Upload CSV and JSON telemetry files.
Validate and parse uploaded data.
Identify missing fields and timestamp inconsistencies.
Detect delayed logs and inactive sources.

3. Anomaly Detection & Visibility Analysis
Analyze log-volume patterns.
Detect unusual spikes and drops.
Identify irregular telemetry behavior.
Highlight potential monitoring gaps.

4. Dashboard & Reporting
Display telemetry health summaries.
Visualize data quality issues and anomalies.
Filter analysis results.
Generate and export reports.

5. System Workflow
User authentication.
Upload security telemetry data.
Validate and parse uploaded files.
Perform data quality analysis.
Detect unusual telemetry patterns.
Identify potential visibility gaps.
Display results through the dashboard.
Generate and export reports.

6. Proposed Technology Stack

Frontend -      React.js, Vite

UI -            HTML5, CSS3

Backend -       Python (FastAPI / Flask – to be finalized)

Database -      PostgreSQL

ORM -           SQLAlchemy

Data Processing - Pandas, NumPy

Visualization-  Recharts

Machine Learning -Scikit-learn

The technology stack is subject to finalization during development.


7. Future Scope
1. Real-time security telemetry monitoring.
2. Integration with SIEM and log-management platforms.
3. Advanced time-series anomaly detection.
4. Asset inventory and criticality analysis.
5. Automated recommendations for resolving telemetry issues.
6. Investigation and alert management.


8. Scope & Limitations
The initial version focuses on file-based telemetry ingestion and analysis. The accuracy of findings depends on the quality, completeness, and time coverage of the uploaded data.

The system identifies potential telemetry and monitoring issues; it does not independently confirm cyberattacks or replace existing security monitoring platforms.

Live log streaming and direct SIEM integration are outside the initial implementation scope.


9. Contributors
Academic Group Project – Team of Two.

Nupur Khade - 2601098

Shivam Jaiswal - 2601081

Project: Security Telemetry Health & Visibility Analytics
Domain: Cybersecurity | Data Analytics | Machine Learning

# Working
## Design

Application screens were designed in Figma and implemented in React:
- Login, Forgot Password, Reset Password, and Account Setup Acceptance (`VerifyEmail`)
- Home (Telemetry Health Dashboard)
- Telemetry Sources & Data Ingestion (manual CSV/JSON upload + Google Drive/Sheets/HTTPS feeds)
- Quality Analysis & Anomaly & Visibility
- Reports (archive, upload, preview, download, interactive HTML/CSV/JSON export)
- User Management (company Admin team permissions)
- Org & Admins (Super Admin vendor console)
- Settings & Profile


# Development
## Frontend Development

The frontend is built with **React 19**, **Vite 8**, **React Router 7**, **Recharts**, and **lucide-react**.

- **Auth & Routing:** Protected, guest-only, permission-gated, and Super Admin-only route guards backed by `/api/auth/me` session verification and automatic refresh-token rotation (`src/utils/api.js`).
- **Role-Based UI:**
  - **Super Admin (Product Owner):** Dedicated **Org & Admins** console (`/org-admins`) and **Settings** (`/profile`). Telemetry, reports, and individual client employee pages are hidden and blocked.
  - **Admin (Company Head) & Employees:** Live **Home** dashboard, **Data Ingestion**, **Quality Analysis**, **Anomaly & Visibility**, **Reports**, **Telemetry Sources**, **User Management** (when granted `admin_control`), and **Settings**.
- **Simple, Plain-English Analytics UI:** Dynamic charts with built-in legends, 1-line health takeaway banners, color-coded severity indicators, actionable "What to check" guidance, and persisted `Mark Resolved` / `Reopen` controls.
- **Interactive Reporting:** Generates standalone offline interactive HTML reports (plus CSV and JSON exports) from live dashboard snapshots and archives them to the backend.
- **Remaining Frontend Item:** `TelemetrySources.jsx` currently persists registered sources in `localStorage` and can be moved to PostgreSQL next.

### Frontend Checks
```bash
cd frontend
npm run lint
npm test
npm run build
```

## Backend Development

The backend is built with **FastAPI (Python)** and organized into modular routers and helpers under `backend/app/`:
- `main.py` — FastAPI app, startup migrations, primary Super Admin seeding, 60-second background auto-sync loop for external drives/feeds, JWT middleware, and CORS configuration.
- `auth.py` & `emailer.py` — registration/login, rotating SHA-256-hashed refresh tokens, logout revocation, stateless HMAC-signed 6-digit OTP password reset, two-step email setup confirmation (`preview` → `accept`), profile updates, password changes, and SMTP mail delivery (with safe preview fallback when unconfigured).
- `rbac.py` & `access.py` — 3-tier SaaS role hierarchy (`super_admin` → `admin` → `employee`) with strict tenant privacy isolation, company name tracking, cascade disable (disabling a company Admin disables all employees and revokes sessions), and atomic permanent company deletion.
- `ingestion.py` — CSV/JSON/NDJSON uploads (up to 100 MB), preset Google Drive folder sync, and persistent Google Drive/Sheets/HTTPS external sources with SSRF protection and scheduled auto-sync.
- `analyzer.py` & `analysis.py` — two-layer telemetry analysis (`pandas` + `numpy` data quality rules, Median ± IQR normal baseline, silent-source detection, and optional `scikit-learn` `IsolationForest`), plain-English findings, 0–100 Health Score, and persisted issue status toggles.
- `reports.py` — report archiving, upload (HTML/CSV/JSON up to 10 MB), inline preview/download, and workspace-scoped deletion.

### Database Setup

The project now uses **Neon (hosted PostgreSQL)** as the primary database, managed via SQLAlchemy ORM (`Base.metadata.create_all` plus idempotent startup schema checks via `ensure_schema_migrations()` in `backend/app/database.py`).

Active SQLAlchemy tables (**9 tables**):
| Table | Purpose |
|---|---|
| `cs_users` | User accounts and bcrypt password hashes |
| `cs_user_access` | 3-tier roles, `company_name`, parent Admin link, JSON permissions, active & email-confirmation status |
| `cs_system_settings` | Global platform rules controlled by Super Admin |
| `cs_refresh_tokens` | Hashed refresh tokens for rotation and revocation |
| `cs_external_sources` | Connected Google Drive, Google Sheets, and HTTPS feed configurations |
| `cs_ingestion_uploads` | Uploaded/synced telemetry batch metadata and validation summaries |
| `cs_telemetry_buckets` | Aggregated hourly/daily log volume, normal range bounds, and anomaly flags |
| `cs_findings` | Plain-English quality issues, silent sources, anomalies, and `Open`/`Resolved` status |
| `cs_reports` | Archived and uploaded HTML/CSV/JSON reports (stored as binary) |

### Database Connection

The FastAPI backend connects to Neon PostgreSQL using:
- **SQLAlchemy** (with `pool_pre_ping=True`, `pool_recycle=300`, and `connect_timeout=15` for serverless connections)
- **psycopg2-binary** (auto-normalizes `postgres://` and `postgresql://` URLs to `postgresql+psycopg2://` when `psycopg` v3 is not installed)
- **python-dotenv** (loads credentials from `backend/.env` so secrets stay out of source code)

If `DATABASE_URL` is unset, `database.py` falls back to a local SQLite database for isolated local use. Automated tests also run against an isolated temporary SQLite database so Neon is never touched during CI or test runs.

### Backend Testing

The legacy public debug endpoints (`/test-db` and `/test-tables`) were removed because they are no longer needed and would publicly expose database metadata or error details. Backend availability is checked via `GET /`, and API docs are available at `/docs`.

Implemented API groups:
| Prefix | Purpose |
|---|---|
| `/` | Backend availability health check |
| `/api/auth/*` | Register, login, refresh, logout, OTP password reset, email verification, `/me`, profile & password management |
| `/api/access/*` | Company/Admin onboarding, team CRUD, permissions, cascade disable, permanent delete, global settings, SMTP test, and Super Admin overview |
| `/api/ingestion/*` | Manual CSV/JSON/NDJSON uploads, Google Drive preset sync, external source CRUD/sync, and upload history |
| `/api/analysis/*` | Live workspace overview, health score, time-series buckets, filtered findings, and resolving/reopening issues |
| `/api/reports/*` | Archive, upload, list, preview/download, and delete reports |

Automated backend tests (`backend/tests/`):
- `test_auth.py` — registration rules, JWT/refresh rotation, replay rejection, logout revocation, OTP reset flow
- `test_access_rbac.py` — Super Admin privacy isolation (`403` on telemetry/reports/employees), `company_name` validation, invite acceptance lifecycle, cascade disable, and permanent company deletion
- `test_ingestion.py` — CSV/JSON validation, malformed JSON rejection, Drive preset sync, and history
- `test_analysis.py` — empty state, time-bucket anomalies, silent sources, quality findings, status resolution, and Super Admin `403` isolation
- `test_reports.py` — report archiving, disallowed format rejection, inline preview, listing, and deletion

```bash
cd backend
python -m unittest discover -s tests -p "test_*.py" -v
```

### Current Backend Progress

- Neon PostgreSQL database setup and 9-table SQLAlchemy schema completed (`ensure_schema_migrations()` handles safe additive column updates).
- FastAPI ↔ Neon connection configured with pooling and `.env` isolation.
- JWT authentication, rotating refresh tokens, SMTP OTP password reset, and two-step invite acceptance implemented.
- 3-tier SaaS RBAC (`super_admin` → `admin` → `employee`) with strict tenant privacy isolation, company names, cascade disable, and atomic permanent delete implemented.
- CSV/JSON/NDJSON ingestion, external Drive/Sheets/HTTPS sync with SSRF protection, and background auto-sync scheduler implemented.
- Live two-layer telemetry analyzer (`pandas` + `numpy` + optional `scikit-learn` `IsolationForest`) and `/api/analysis/*` APIs implemented.
- Report archiving, upload, inline preview/download, and deletion implemented.
- Automated backend test suite (8 tests), frontend lint/tests/build, and GitHub Actions CI workflow (`.github/workflows/ci.yml`) configured.
- Legacy public `/test-db` and `/test-tables` endpoints removed.

### Running Locally

**Backend** (from `backend/`):
```bash
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app.main:app --reload
```

**Frontend** (from `frontend/`):
```bash
npm install
npm run dev
```

Development is ongoing — next planned improvements include migrating `TelemetrySources.jsx` to PostgreSQL, adding company name editing in the Super Admin console, and finalizing demo polish.
