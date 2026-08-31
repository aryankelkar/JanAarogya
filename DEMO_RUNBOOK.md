# Jan-Aarogya (जन-आरोग्य) — Hackathon Demo Runbook & APK Guide

**Jan-Aarogya** is a resilient, offline-first rural health platform connecting ASHA community health workers, doctors, and rural patients with AI-assisted clinical decision support and closed-loop care tracking.

---

## 1. Official Staff & Admin Demo Credentials

For testing and offline live evaluation, use the following credentials under the **Healthcare Staff / आरोग्य कर्मचारी** portal:

| Role | Official Email ID | Password | Scope / Jurisdiction |
| :--- | :--- | :--- | :--- |
| **Administrator** | `admin@gov.in` *(or `dho.pune@gov.in`)* | `Password@123` | Maharashtra State Healthcare Network (Admin Console) |
| **Doctor** | `doctor@hospital.gov.in` *(or `dr.deshmukh@gov.in`)* | `Password@123` | Karjat Sub-District Hospital (`fac_karjat_sdh`) |
| **ASHA Worker** | `asha@village.gov.in` *(or `asha.sunita@gov.in`)* | `Password@123` | Shivajinagar Catchment (`fac_shivajinagar_sc`) |

### Patient Credentials (Patient Portal):
- **Patient ID**: `JA-RG-482917` (or `JA-PUN-716165` / `JA-RGD-157190`)
- **Or Mobile Number**: `+91 98200 11223` *(Shared Jadhav Family Account)*
- **6-digit PIN**: `556677` (or `123456`)

---

## 2. Standalone Android APK Build Guide

The application is configured to build a standalone Android `.apk` file that can be side-loaded onto any Android phone or tablet, completely eliminating dependency on venue Wi-Fi or Metro bundler during live judging.

### Step 1: Install EAS CLI (if not already installed)
```bash
npm install -g eas-cli
```

### Step 2: Build Preview Standalone APK
```bash
eas build --profile preview --platform android
```
*(EAS build uses the configured `preview` profile in `eas.json` with `android.buildType: "apk"` to produce a direct installable `.apk` file).*

### Step 3: Sideload onto Android Device
1. Download the generated `.apk` file from the EAS build URL.
2. Transfer to your Android phone via USB, Google Drive, or local storage.
3. Tap the `.apk` file and select **Install** (allow *Install from unknown sources* if prompted).

---

## 2. 5-Minute Live Judging Presentation Script

### Setup Before Judging
1. Open the app on the demonstration device.
2. Navigate to **Profile** ➔ Tap **⚡ Load Demo Dataset** (preloads Sunita Patil, Ramesh Jadhav, and Laxmi Shinde cases into local SQLite).
3. **Turn Airplane Mode ON** (disable all Wi-Fi and Mobile Data to prove zero-connectivity capability).

---

### Act 1: Zero-Connectivity Field Registration & AI Decision Support
**Role**: ASHA Worker (Anita) | **Mode**: ✈️ Airplane Mode (Offline)
1. Show the **Sync Status Bar** at the top displaying `Offline Mode (Sync Pending)`.
2. Navigate to **Patients List** ➔ Select **Sunita Patil** (or register a new patient offline).
3. Tap **+ Record Vitals & Symptoms**:
   - Enter BP `165/105` mmHg, Pulse `92`, SpO2 `96%`, Symptoms: `Severe headache and dizziness`.
4. Observe the instant **AI Clinical Decision Support Card**:
   - Real-time rule evaluation flags **HIGH CLINICAL RISK** (Stage 2 Hypertension).
   - Explains the exact clinical triggers with medical disclaimers.
5. Tap **Save Vitals (Offline)**. The visit is atomically saved into local SQLite and staged in `sync_queue`.

---

### Act 2: Closed-Loop Referral Creation
**Role**: ASHA Worker (Anita)
1. On Sunita Patil's **Care Journey**, tap **Create Referral**.
2. Select destination: **Karjat Sub-District Hospital**, Priority: **Urgent**, Reason: `Severe Stage 2 HTN with headache`.
3. Tap **Create Referral (Offline)**.
4. Highlight that the referral status is initialized to `Created` with an immutable, append-only status audit trail.

---

### Act 3: Doctor Intake & Structured Digital Prescription
**Role**: Doctor (Dr. Sharma) | Switch to Doctor role via Profile or Dev Role Switcher
1. Open the **Doctor Referral Queue** (`ConsultQueue` tab).
2. Filter by `Pending Intake` ➔ Sunita Patil's urgent referral is immediately visible.
3. Tap **Advance to: Accepted** ➔ Observe visual status progression on the **ReferralStatusStepper**.
4. Tap **📝 Issue Rx**:
   - Tap preset chips: **Amlodipine (5mg, 1-0-0 for 30 days)** + **Paracetamol (500mg, 1-0-1 for 3 days)**.
   - Add clinical advice: `Low salt diet, monitor BP weekly`.
   - Tap **Issue Digital Prescription (Rx)**.

---

### Act 4: Low-Literacy Audio Guidance & Multilingual Interface
**Role**: Patient (Sunita) / ASHA
1. Switch language instantly using the **Language Switcher** (`English` ➔ `हिंदी` ➔ `मराठी`).
2. Show that the entire Care Journey, vitals, and prescription translate dynamically without page reload.
3. Open Sunita's **Care Journey** ➔ Look at the **Digital Prescription Card**.
4. Tap **🔊 Listen to Rx Instructions**:
   - The on-device Text-to-Speech (`expo-speech`) speaks out the medication names, timings, and dosages aloud in clear Marathi/Hindi.
   - Point out this empowers illiterate rural patients to safely take medications.

---

### Act 5: Proactive Care-Gap Resolution & Background Cloud Sync
**Role**: ASHA Worker (Anita)
1. Open the **Care Gaps** tab (`CareGaps`):
   - Notice Ramesh Jadhav's **STALLED REFERRAL** task (referral pending > 3 days).
   - Notice Laxmi Shinde's **MISSED FOLLOW-UP** task (postnatal checkup due).
2. Tap **Mark Resolved** on a task to demonstrate closed-loop completion.
3. **Turn Airplane Mode OFF** (re-enable Wi-Fi / Data):
   - Watch the **Sync Status Bar** detect connectivity, process the offline mutation queue in chronological order, and transition to `🟢 Online • All Synced`.

---

## 3. Architecture Highlights for Technical Q&A

| Capability | Implementation | Technical Advantage |
| :--- | :--- | :--- |
| **Local Database** | `expo-sqlite` (v15+) with WAL mode | Fast transactional ACID storage on device |
| **Offline Sync** | Custom FIFO `sync_queue` with idempotency keys | Zero data loss; resilient to intermittent 2G/edge connections |
| **Rule Engine** | Pure deterministic TypeScript heuristics | Instant zero-latency execution with 0 API cost |
| **Closed-Loop Audit** | Append-only JSON history in SQLite & Postgres | Tamper-evident referral accountability |
| **Accessibility** | On-device `expo-speech` + `i18n` (EN, HI, MR) | High accessibility for illiterate rural populations |
