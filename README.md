# KhataGST (खाताजीएसटी)

> **Assisted GST Compliance & Filing Preparation for Indian Micro-Traders**  
> Mobile-first Progressive Web App (PWA) with a 100% deterministic, bilingual statutory rules engine and zero LLM tax logic.

---

## 📌 Executive Summary & Non-Negotiable Principles

KhataGST is built for Indian micro-retailers, kirana owners, and small suppliers. It bridges the gap between messy paper vouchers and statutory compliance (GSTR-1, GSTR-3B, and CMP-08).

1. **Zero LLM Tax Calculation**: Multimodal AI (Gemini) is used **exclusively as a visual transcriber** to read handwriting, crumpled bills, and photos. It is strictly forbidden from computing taxes or guessing missing values.
2. **Deterministic Rules Engine (R01–R10)**: All statutory validation, tax arithmetic, place-of-supply checks, duplicate detection, and threshold warnings are executed by deterministic Python rules.
3. **Bilingual by Design**: Full English and Hindi translations for all UI screens, forms, tooltips, and rule explanations with a live one-click toggle.
4. **Export Safety (HTTP 409 Guardrail)**: Filing exports (.xlsx / .json) are blocked with an explicit HTTP 409 conflict whenever any statutory BLOCKING errors remain.
5. **Full Offline Readiness**: Out-of-the-box offline execution via seeded mock demo fixtures (`/seed/demo_data.json`).

---

## 🏛 Architecture & Tech Stack

```mermaid
flowchart TD
    User["Micro-Trader (Mobile PWA)"] -->|Upload Photo / Camera| FE["Frontend (React + Vite + TS + Tailwind)"]
    FE -->|Bilingual UI & Live Toggle| FE
    FE -->|REST API Requests| API["FastAPI Backend (/api/v1)"]
    
    subgraph OCR & Ingestion
        API -->|Raw Bytes & MIME Check| Storage["Local Storage (Outside Web Root)"]
        API -->|Pluggable OCR| ExtProvider{"Extraction Provider"}
        ExtProvider -->|EXTRACTION_PROVIDER=gemini| Gemini["Gemini 3.5 Flash (Vision Only)"]
        ExtProvider -->|EXTRACTION_PROVIDER=mock| Mock["Mock Provider (/seed/demo_data.json)"]
    end
    
    subgraph Deterministic Compliance Core
        API -->|Promote to Human Verified| DB[("SQLAlchemy / SQLite / PostgreSQL")]
        API --> RulesEngine["Rules Engine (R01..R10)"]
        RulesEngine --> R01["R01: GSTIN Format & Mod-36 Checksum"]
        RulesEngine --> R02["R02: Tax Arithmetic (±Rs 1.00 tolerance)"]
        RulesEngine --> R03["R03: Intra/Inter-State Tax Type"]
        RulesEngine --> R04["R04: Rate Table Lookup & Unverified Warning"]
        RulesEngine --> R05["R05: Duplicate Invoice & Transaction Check"]
        RulesEngine --> R06["R06: Date Validation & Future Date Guard"]
        RulesEngine --> R07["R07: Mandatory B2B Invoice Fields"]
        RulesEngine --> R08["R08: Composition Scheme Restrictions"]
        RulesEngine --> R09["R09: Negative & Outlier Values"]
        RulesEngine --> R10["R10: Composition Turnover Limit Proximity"]
    end
    
    subgraph Export Engine
        API --> ExportValidator{"Any BLOCKING Errors?"}
        ExportValidator -->|Yes| BlockExport["HTTP 409 Conflict (Export Blocked)"]
        ExportValidator -->|No| Builder["openpyxl Workbook / JSON Builder"]
        Builder --> Sheets["Scheme-Aware Sheets (Header, B2B, B2C, ITC, Tax)"]
    end
```

---

## 🚀 Quickstart: Local Development

### 1. Backend Setup

```bash
# Navigate to backend directory
cd backend

# Create virtual environment
python -m venv venv
# Windows:
.\venv\Scripts\Activate.ps1
# Linux / macOS:
source venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Run migrations and seed rate tables
python -m alembic upgrade head
python -m app.seed_data

# Run API server
uvicorn app.main:app --reload --port 8000
```
Interactive API docs are available at: `http://localhost:8000/docs`.

### 2. Frontend Setup

```bash
# Navigate to frontend directory
cd frontend

# Install packages
npm install

# Start Vite development server
npm run dev
```
Open `http://localhost:5173` in your browser or mobile emulator.

---

## 🐳 Docker Compose Deployment

To run the entire multi-container production stack (PostgreSQL 16 + FastAPI + Nginx React PWA):

```bash
# 1. Copy environment template
cp .env.example .env

# 2. Build and run containers
docker compose up --build
```

- **Web Application**: `http://localhost:3000`
- **Backend API**: `http://localhost:8000`
- **PostgreSQL Database**: `localhost:5432`

---

## 📱 Offline Demo Walkthrough Script

You can experience the complete compliance workflow offline without requiring an internet connection or an active Gemini API key:

1. **Sign Up / Login**:
   - Open `http://localhost:3000` (or `http://localhost:5173`).
   - Switch to **Create Account**:
     - Email: `trader@example.com`
     - Password: `Password123!`
     - GSTIN: `07AAAAA0000A1Z5` (Delhi state `07`)
     - Scheme: `REGULAR`
     - Language: `en` (or `hi`)
2. **Upload Invoice**:
   - Select **Upload** in the bottom tab bar.
   - Choose `SALES` doc type and click **Select File** (pick any sample receipt or image).
   - Click **Upload & Extract Entries**.
   - With `EXTRACTION_PROVIDER=mock`, the app ingests the offline fixtures from `/seed/demo_data.json` and promotes them to the Review Table.
   - A persistent yellow **DEMO DATA** banner appears indicating test records are loaded.
3. **Review Table & Uncertain OCR Highlighting**:
   - Click **Review Table**.
   - Notice the amber highlighting on fields with OCR confidence `< 85%` with the `⚠️` icon and tooltip, prompting the shopkeeper to verify digits.
   - Click on the **Languages** button in the header or drawer to see all UI text and validation findings switch live to **हिंदी**.
4. **Trigger Statutory Error & 409 Blocking**:
   - In the table, edit the invoice GSTIN to an invalid checksum (e.g. `07AAAAA0000A1Z9`) and click **Save**.
   - Click **Re-Validate**: the row status turns into a red **BLOCKING** badge.
   - Click the red badge to inspect the explanation drawer.
   - Navigate to the **Summary & Export** tab: notice that the Excel and JSON download buttons are **disabled** with an alert: *"Filing Export Blocked (HTTP 409 Constraint)"*.
5. **Resolve Error & Export**:
   - Return to the Review Table, correct the GSTIN to `07AAAAA0000A1Z4` (or `27AABCG1234F1Z8`), and save.
   - Click **Re-Validate**: badge switches to green **Compliant**.
   - Return to **Summary & Export**: export buttons are enabled!
   - Download the generated `.xlsx` file. Inspect the sheets: `Header` with `"DRAFT: review before filing"`, `B2B`, `B2C Summary`, `Purchases`, and `Tax Summary`.

---

## 🎙 Bilingual Voice Assistant (Hindi / English)

The shopkeeper can **ask a question out loud or type it** and see and hear the answer in Hindi or English. Every answer is read from data the rules engine already produced for that owner and that period — the assistant never calculates tax, never edits an entry and never files anything.

### How it stays inside the project's non-negotiables

| Concern | Treatment |
| :--- | :--- |
| Tax logic | Never in the assistant. Answers are built from `compute_dashboard_data()` + `validate_user_entries()`, the same single source of truth the Review and Summary screens use. |
| Invented figures | The default `rule` provider composes sentences from `AssistantFacts`, whose every field is copied from those engine results. An empty period says zero instead of guessing. |
| Optional LLM | `ASSISTANT_PROVIDER=groq\|gemini` only rephrases an answer for a question the deterministic classifier could not place. The reply is discarded unless **every number in it already appears in the grounded facts** (`is_grounded()`), so a hallucinated figure never reaches the owner. |
| Audio | Recognition and speech synthesis run in the browser (Web Speech API). Audio never leaves the phone; only the transcript text reaches the API. |
| Missing device support | With no `SpeechRecognition`, the mic button is hidden and the typed input is offered as the alternative. With no voice installed for the language, the "speak replies" toggle is hidden rather than faking it. |
| Authorization | `/assistant/*` requires JWT and grounds on `current_user` only — a second account sees its own zeros, never another shop's entries. Rate limited to 30 requests/minute. |

### What it can answer

Blocking/warning counts · readiness percentage · what to do next · sales, tax collected and purchase totals · the explanation for any rule (`R01`–`R10`, or "rule 2") · current scheme obligations · next filing deadline · whether export is unlocked · whether the rate table is verified. Anything else returns an honest "I could not match that" plus suggestions.

Intent matching is a fixed bilingual phrase table (`backend/app/services/assistant/intents.py`) covering English, Hindi and common Hinglish spellings — deterministic, offline and unit-tested.

### Try it

After the walkthrough above, tap **Ask by voice** (bottom right):

1. Tap the mic and say **"कितनी रोकने वाली गलतियाँ हैं?"** (or type `how many blocking errors`).
2. The answer states the real count for the selected period and offers **Open review**, which jumps to Review filtered to the blocking rows.
3. Flip the language toggle in the header and ask again — dictation switches to `hi-IN` and the reply comes back in Devanagari.
4. Ask **"what is R02"** to hear the exact rule message the Review screen shows.

### Configuration

```bash
# Offline, deterministic, no key needed (default)
ASSISTANT_PROVIDER=rule

# Optional: LLM rephrasing for unmatched questions, still number-guarded
# ASSISTANT_PROVIDER=groq     # reuses GROQ_API_KEY
# ASSISTANT_PROVIDER=gemini   # reuses GEMINI_API_KEY
# ASSISTANT_MODEL=
```

### API

```bash
# Ask (JWT required)
POST /api/v1/assistant/query
{ "text": "kitni galtiyan hain", "locale": "hi", "period": "2026-11" }

# Ready-made questions in the UI language
GET /api/v1/assistant/suggestions?locale=hi
```

> **Scope note:** `PROJECT_SPEC.md` and `UI_SPEC.md` listed "chatbot" and "voice entry" as out of scope for the original MVP. This assistant is a later, explicit addition, built under the same hard rule as everything else: **AI is used only to read images and rephrase — tax logic, totals and validation stay deterministic.**

---

## 🔒 Privacy & Image Retention Treatment

- **Storage Location**: Uploaded source images are stored outside the web root (`./storage`) with random hex UUID filenames, preventing path traversal and unauthorized public direct access.
- **Access Authorization**: Every document and reviewed entry checks `document.user_id == current_user.id`. Cross-user data reading is strictly blocked.
- **Source Image Deletion Option**:
  - In compliance with Indian micro-business privacy concerns, users can check:  
    `[x] Delete raw source invoice images after successful export`
  - When enabled, the backend permanently deletes the source image file from disk and updates the audit log once the spreadsheet has been downloaded.
- **GSTIN Masking**: Full GSTINs are never logged in plain text in production logs; they are masked to first 2 and last 3 characters (`07**********1Z5`).

---

## 📐 Assumptions & Statutory Grounding

The following explicit design decisions and statutory assumptions are grounded in official CBIC / GSTN documentation:

| Component | Assumption / Statutory Baseline | Official Reference |
| :--- | :--- | :--- |
| **GSTIN Validation (R01)** | Uses standard 15-character format `[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}` and Mod-36 Luhn-like checksum. | GST Act Section 22-25 / GSTN Schema |
| **Tax Rounding Tolerance (R02)** | A tolerance of **±₹1.00** is permitted on tax arithmetic calculations to accommodate fractional rounding on paper invoices. | Section 170 of the CGST Act |
| **Place of Supply (R03)** | If counterparty state matches user business state -> intra-state supply (**CGST + SGST**). If state codes differ -> inter-state supply (**IGST**). | IGST Act Section 7 & 8 |
| **Rate Table Verification (R04)** | Rates in `seed/rate_table_seed.json` are seeded with `verified=false` to reflect draft status until confirmed against official notifications. | CBIC Rate Schedule (Notification No. 01/2017-CT) |
| **Duplicate Prevention (R05)** | Duplicate checks match on `(party_gstin, invoice_no)` or `(party_name, date, total)`. | GSTN Duplicate Invoice Ingestion Rules |
| **Date Boundaries (R06)** | Invoices cannot be dated in the future and must fall within the selected return filing period (`YYYY-MM`). | CGST Rules 2017 |
| **Composition Restrictions (R08)** | Composition dealers cannot charge separate taxes to customers and cannot make inter-state outward supplies. | Section 10 of CGST Act |
| **Composition Limits (R10)** | Presumptive annual turnover limit set to **₹1.5 Crore** for goods traders and **₹50 Lakhs** for service providers. Warns at 85% proximity. | Notification No. 14/2019-CT |
| **Vision Model Downscaling** | Large camera photos (>3000px) are automatically resized in memory to `max_dimension=2048` with Pillow before calling Gemini to prevent payload timeouts. | Google Gemini API Vision Best Practices |
| **Voice Assistant** | The bilingual assistant is a deliberate addition beyond the original MVP scope (which excluded chat/voice). It answers only from deterministic validation output and ships offline by default (`ASSISTANT_PROVIDER=rule`). | This README, "Bilingual Voice Assistant" section |

---

## 🧪 Testing & Verification

### Running All Test Suites

```bash
# 1. Run Backend Pytest Suite (128 tests including unit & E2E)
$env:PYTHONPATH="backend"; python -m pytest backend/tests/ -v

# 2. Run Frontend Vitest Component Suite (56 tests)
cd frontend
npm test

# 3. Verify Frontend Production Build
npm run build

# 4. Run Real Dev Invoice Extraction Evaluation
python eval/eval_extraction.py --split dev
```

---

## 📄 License & Compliance Notice

This software is designed as an assisted compliance tool for Indian micro-traders. All generated spreadsheets and JSON files are marked with **"DRAFT: review before filing"** and must be reviewed against physical vouchers and verified with official CBIC / GSTN portal notifications before submission.

