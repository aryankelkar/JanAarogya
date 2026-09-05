# Target UI/UX Specification: Human-Centered Design for Rural Public Health

## 1. Design Principles & Anti-Pattern Eliminations
Jan-Aarogya is built for frontline health workers, rural citizens, and public facility clinicians operating under high caseloads, bright sunlight, and low-cost Android hardware (e.g. Redmi 9A, Samsung Galaxy M04 with 2GB-3GB RAM).

### Strict Prohibitions:
1. **Zero Technical Jargon**: Strings like `SQLite`, `Supabase`, `WAL`, `outbox`, `watermark`, `UUID`, `RPC`, `RLS`, `salt`, `hash`, or raw database error codes (e.g. `PGRST204`) must **never** appear in clinical or patient screens.
2. **Zero Fake Information in Empty States**:
   - Instead of *"0 tests"*, display *"No tests currently pending"*.
   - Instead of *"0 beds available"*, display *"Live bed capacity not reported by facility"*.
   - Instead of *"No care history"*, display *"Care history is synchronizing..."* when in-flight.
3. **No Decorative Clutter**: No floating emojis, ungrounded cartoon illustrations, heavy drop-shadows, or complex multi-layer gradients that degrade rendering performance on low-end Android GPUs.

---

## 2. Accessibility & Screen Geometry Standards

### Screen Form Factors & Viewports:
The application layout must be fluidly responsive across standard budget Android display widths:
- **360dp** (Budget Android, e.g., Redmi Go / A-series)
- **390dp** (Standard Android / iPhone 12-14)
- **412dp** (Modern mid-tier Android, e.g., Pixel / Galaxy A-series)

### Edge-to-Edge & Inset Handling:
1. **Status Bar Inset**: Full translucent edge-to-edge support with dynamic light/dark status bar text.
2. **Navigation Bar Inset**: Content and floating action buttons (FABs) must maintain padding bottom equal to `insets.bottom + 16dp` to avoid clipping against gesture pill bars and hardware soft-keys.
3. **Keyboard Inset Management**: All long forms (`RecordVitalsScreen`, `DoctorConsultationWorkspaceScreen`) use keyboard-aware scrolling.
4. **Sticky CTAs**: Primary action buttons (e.g. "Save Visit", "Submit Consultation") remain docked above the soft keyboard when input fields are focused.
5. **Touch Targets**: All interactive touch targets (buttons, checkboxes, selection tiles) adhere to a minimum physical bounding box of **48dp × 48dp**.

---

## 3. Role-Specific User Experience Specifications

### A. Patient Experience: Calm, Reassuring & Actionable
The Patient home screen rejects dense clinical dashboards in favor of three immediate questions:
1. **What do I need to do right now?**
   - e.g., *"Take 1 tablet of Amlodipine after breakfast."*
   - *"Blood test scheduled for tomorrow at Sub-district Hospital."*
2. **What did the doctor tell me?**
   - Clean summary card with doctor's clinical advice in simple, translated language.
3. **What happens next?**
   - Clear milestone tracker: *"Follow-up visit with ASHA Tai on 12 September."*

### B. ASHA Experience: Fast, Structured & Progressive
Field visits occur under challenging conditions (door-to-door in rural hamlets):
- **Today's Work Dashboard**: High-priority triage cards with concise counts. Zero-filled cards are hidden.
  - If nothing is due: *"All tasks completed for today. No pending visits."*
- **Progressive Assessment Workflow ("What are you checking today?")**:
  - Replaces the 40-field monolithic form with targeted modules (BP/NCD, Maternal, Fever, Child).
- **Offline Assurance**:
  - Clear, human-readable indicator: *"Saved on this phone (Offline)"* ──► *"Syncing to health center"* ──► *"Synced securely"*.
- **ASHA Profile**:
  - Displays: Worker Name, Staff ID (`JA-ASHA-401102`), Village Catchment, Assigned PHC, Language Switcher, Security Settings, Helpline, Logout. No database internals or raw technical jargon.

### C. Doctor Experience: High-Efficiency Clinical Workspace
- **10-Second Patient Snapshot**: Above the fold: Key symptoms, vitals, red flags, ASHA handoff notes, and active medications.
- **Direct Intake**: Can immediately commence consultation with one tap on arriving patients, bypassing administrative routing delays.
- **Action Suite**: Direct tabs for Diagnoses (ICD-10 / Common conditions), Investigation Orders, Prescription Builder, and ASHA Task Assignment.

### D. Chemist Experience: Focused Dispensing
- Shows only dispensing-critical information: Prescribed medicine, strength, dosage form, quantity prescribed, batch number, current facility stock, and quantity dispensed.
- Clear distinction between **Full Fulfillment** and **Partial Fulfillment** (emits remaining balance obligation).

---

## 4. Multi-Lingual Localization Specification
The system provides first-class support for English, Hindi, and Marathi (`mr-IN`):
1. **Zero Hardcoded English Strings**: All UI copy references translation keys in `src/i18n/locales/`.
2. **Clinical Terminology Handling**:
   - While technical enums remain constant in code (`HYPERTENSION`), UI labels use culturally accurate Marathi and Hindi equivalents:
     - English: *"Blood Pressure Screening"*
     - Marathi: *"रक्तदाब तपासणी (Blood Pressure Screening)"*
     - Hindi: *"रक्तचाप जांच (Blood Pressure Screening)"*
3. **Formatting**: Dates use localized Indian formats (`DD MMMM YYYY`), numbers and currency use Indian numbering system formatting.

---

## 5. Text-to-Speech (TTS) Natural Speech Architecture
Jan-Aarogya integrates regional voice synthesis for semi-literate and visually impaired patients:
- **Language Codes**:
  - English: `en-IN`
  - Hindi: `hi-IN`
  - Marathi: `mr-IN`
- **Clinical Abbreviation Expansion**: TTS engines must expand clinical shorthand to natural speech:
  - `150/95 mmHg` ──► *"Blood pressure is 150 over 95 millimetres of mercury"*
  - `OD` ──► *"Once daily"*
  - `BD` ──► *"Twice daily"*
  - `TDS` ──► *"Three times daily"*
  - `HbA1c 8.2%` ──► *"Hemoglobin A1c is 8 point 2 percent"*
- **Speech Rules**: Never read UUIDs, IDs, or internal sync status words aloud.
