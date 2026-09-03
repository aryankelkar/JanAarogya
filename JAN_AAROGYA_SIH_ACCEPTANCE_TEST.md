# JAN-AAROGYA: SIH MULTI-DEVICE ACCEPTANCE TEST SPECIFICATION

**Objective:** Validate the complete rural healthcare lifecycle across 4 distinct physical roles/devices with offline execution, network recovery, atomic transactions, and cross-device convergence.

---

## Hardware Roles Under Test
- **Device A:** ASHA Worker (Village Catchment)
- **Device B:** Medical Officer / Doctor (Primary Health Centre / Sub-District Hospital)
- **Device C:** Pharmacist / Chemist (PHC Dispensary)
- **Device D:** Rural Patient (Shared Android Handset)

---

## Acceptance Test Flow & Checklist

### Step 1: Offline Field Registration & Intake (Device A - ASHA)
- [ ] Put Device A into Airplane Mode.
- [ ] Register new patient: Savita Gaikwad, 28y F, Village: Shivajinagar, Mobile: +919820011223.
- [ ] Set 6-digit Patient PIN: `482917`.
- [ ] Record clinical vitals: BP: 148/96 mmHg, Pulse: 88 bpm, SpO2: 97%, Temp: 98.6°F, Glucose: 160 mg/dL.
- [ ] Record symptoms: "Persistent severe headache, blurred vision, dizziness for 3 days".
- [ ] Triage evaluation triggers tier: **HIGH RISK / EMERGENCY** (Severe Gestational Hypertension flag).
- [ ] Create Emergency Referral to Karjat Sub-District Hospital.
- [ ] Verify outbox: `sync_queue` records 4 items pending (`patients`, `encounters`, `vitals`, `symptoms`, `referrals`).
- [ ] Verify local UI displays: "Offline · 5 items waiting to sync".

### Step 2: Connectivity Restoration & Outbound Push (Device A - ASHA)
- [ ] Disable Airplane Mode.
- [ ] Background network listener or foreground trigger initiates sync.
- [ ] Outbox processes topologically: `patients` -> `encounters` -> `vitals`/`symptoms` -> `referrals`.
- [ ] Queue count decrements smoothly to 0.
- [ ] UI changes truthfully to: `"✓ All data synced · Synced just now"`.

### Step 3: Referral Receipt & Intake (Device B - Doctor)
- [ ] Doctor logs in on Device B at Karjat SDH.
- [ ] Inbound watermark sync pulls newly created patient, triage evaluation, and referral.
- [ ] Doctor opens Referral Queue; sees Savita Gaikwad with High Risk badge and clinical rationale.
- [ ] Doctor executes direct intake (`CREATED` -> `PATIENT_REACHED` -> `IN_CONSULTATION`).
- [ ] Originating ASHA identity is strictly preserved in `created_by`.

### Step 4: Consultation, Prescription & Order (Device B - Doctor)
- [ ] Doctor reviews longitudinal vitals and symptoms.
- [ ] Enters provisional diagnosis: "Severe Pregnancy-Induced Hypertension (Pre-eclampsia concern)".
- [ ] Prescribes:
  - Tab. Labetalol 100mg (1 tab PO BD x 7 days - Qty: 14)
  - Tab. Calcium Carbonate 500mg (1 tab PO OD x 30 days - Qty: 30)
- [ ] Orders Diagnostic Test: Complete Blood Count & Urine Protein test.
- [ ] Schedules Follow-Up: Exactly 7 days from today.
- [ ] Signs and finalizes consultation. Staged mutations sync to Supabase.

### Step 5: Pharmacy Dispensing & Stock Debit (Device C - Chemist)
- [ ] Chemist logs in on Device C (Facility: Karjat SDH).
- [ ] Inbound sync pulls prescription for Savita Gaikwad.
- [ ] Chemist searches Patient ID or phone; opens dispensing workspace.
- [ ] Chemist dispenses 14 tabs Labetalol and 30 tabs Calcium.
- [ ] Atomic verification:
  - `facility_medicines.quantity_on_hand` decreases by exact amounts.
  - `medicine_stock_transactions` appends immutable ledger rows with chemist ID.
  - Zero negative stock violation.
- [ ] Chemist syncs changes to cloud.

### Step 6: Patient Visibility & Care Journey (Device D - Patient)
- [ ] Patient logs in on Device D using Patient ID + PIN `482917`.
- [ ] Inbound sync hydrates profile, prescriptions, and follow-ups.
- [ ] Patient HomeScreen displays Next Step: "Medications Dispensed - Take Labetalol 100mg as prescribed".
- [ ] Medicines tab shows: **"DISPENSED"** (NOT "To Collect").
- [ ] Reminders tab shows: "Follow-up at Karjat SDH on [Date]".
- [ ] My Health Journey shows chronological care events from ASHA intake to medicine dispensing.

### Step 7: Post-Restart Integrity
- [ ] Hard close (kill) all 4 applications.
- [ ] Reopen all 4 applications.
- [ ] Re-run sync cycle on all devices.
- [ ] Verify zero duplicate records, zero queue drift, and zero contradictory UI counters.
