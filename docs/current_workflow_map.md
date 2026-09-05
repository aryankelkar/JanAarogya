# Jan-Aarogya — Current Clinical Workflow Map

**Audit Date**: September 5, 2026  
**Scope**: Patient Registration, ASHA Visits, Referral Routing, Doctor Consultation, Pharmacy Dispensing  

---

## 1. Current As-Built Patient Registration Workflow

```text
[ASHA / Admin Screen]
       │
       ▼
Enter Demographics (Name, Age, Gender, Village, Block, Phone, ABHA)
       │
       ▼
Set Initial 6-Digit PIN
       │
       ▼
Generate Unique Human-Readable Patient Identifier (JA-RG-XXXXXX)
       │
       ▼
Hash PIN with random 16-byte Salt (1,000 rounds SHA-256)
       │
       ▼
Atomic SQLite Transaction:
  1. INSERT INTO patients (...)
  2. INSERT INTO account_patients (...)
  3. Enqueue 'patients' insert in sync_queue
       │
       ▼
Background Sync -> Supabase public.patients
```

---

## 2. Current As-Built ASHA Visit Workflow (`RecordVitalsScreen.tsx`)

```text
[ASHA Selects Patient] ──► Opens "Record Vitals & Clinical Assessment"
                                    │
                                    ▼
       Monolithic Form Loaded (All physiological inputs shown at once)
       ├── Systolic & Diastolic BP (mmHg) + Repeat BP section
       ├── Heart Rate (bpm)
       ├── SpO2 (%)
       ├── Temperature (°F or °C)
       ├── Blood Glucose (mg/dL)
       ├── Common Symptom Chips (Fever, Headache, Chest Pain, etc.)
       └── Free-text ASHA Observation Notes
                                    │
                                    ▼
       Real-time CDSS Evaluation (`riskEngine.evaluateRisk`)
       ├── Computes Score & Risk Tier: LOW / MEDIUM / HIGH / EMERGENCY
       ├── Flags Red Flag Keywords (e.g. Chest pain, breathlessness)
       └── Generates TTS text
                                    │
                                    ▼
                          [ASHA Presses Save]
                                    │
       ┌────────────────────────────┴────────────────────────────┐
       ▼                                                         ▼
Ordinary Save                                    Save & Route Referral
├── Creates Encounter (type: 'triage')           ├── Creates Encounter
├── Inserts Vitals & Symptoms                    ├── Inserts Vitals & Symptoms
├── If Tier >= High: Creates CareNeed            ├── Creates CareNeed
├── Deletes Local Draft                          ├── Opens CreateReferralScreen
└── Alert: "Saved on device"                     └── Forces facility selection
```

### Critical Flaws Identified:
1. **No Progressive Disclosure**: No initial triage question ("What are you checking today?"). The ASHA is greeted with an overwhelming wall of input fields.
2. **Referral Bias**: An elevated blood pressure reading immediately pushes the ASHA into generating a facility referral, ignoring local care, observation, or doctor review options.

---

## 3. Current As-Built Referral & Doctor Consultation Workflow

```text
ASHA Creates Referral
(fromFacility -> toFacility, Reason, Urgency)
       │
       ▼
Referral Created in SQLite (status: 'Created')
Staged in sync_queue
       │
       ▼
[Sync Cycle] ──► Supabase public.referrals
       │
       ▼
[Doctor Queue Screen]
Doctor sees incoming referral in queue
       │
       ▼
Doctor clicks referral ──► DoctorReferralDetailScreen
       │
       ▼
Doctor clicks "Start Consultation" ──► DoctorConsultationWorkspaceScreen
(Requires referral object!)
       │
       ▼
Progressive Accordion:
  1. 10-Second Case Snapshot (Vitals, ASHA notes)
  2. Clinical Assessment (Free-text notes)
  3. Diagnosis (Common Presets or Custom)
  4. Treatment & Medications (Prescription items authoring)
  5. Follow-up Interval & Notes
  6. Review & Complete
       │
       ▼
consultationService.completeConsultation (Single Atomic Transaction):
  1. Verify Patient & Referral exist
  2. Insert Encounter (type: 'consultation')
  3. Insert Prescription (items JSON)
  4. Insert Follow-up (status: 'pending')
  5. Transition Referral to 'Completed'
  6. Enqueue all mutations in sync_queue
```

### Critical Flaws Identified:
1. **Mandatory Referral Precondition**: A doctor cannot open the consultation workspace without an existing referral. Walk-in clinic patients have no pathway.
2. **No Diagnostic Orders**: The doctor workspace has no capability to order lab investigations (CBC, Glucose, HbA1c).
3. **No ASHA Tasks**: The doctor cannot assign specific field tasks to the ASHA worker.

---

## 4. Current As-Built Medicine Dispensing Workflow

```text
Doctor Consultation Completes Prescription
       │
       ▼
Sync pushes Prescription to Supabase public.prescriptions
       │
       ▼
[Chemist Login at Assigned Facility]
Chemist views Dispensing Screen
       │
       ▼
Selects Patient Prescription -> Selects Medicine Item
       │
       ▼
Enters Quantity to Dispense (Full or Partial)
       │
       ▼
Executes Authoritative Supabase RPC: dispense_prescription_medicine
  1. Row lock on public.facility_medicines (FOR UPDATE)
  2. Asserts stock >= requested quantity (prevents negative stock)
  3. Deducts stock quantity
  4. Inserts into medicine_stock_transactions
  5. Inserts into dispensing_records (status: DISPENSED or PARTIALLY_DISPENSED)
       │
       ▼
Returns Updated Fulfillment State to App
```
