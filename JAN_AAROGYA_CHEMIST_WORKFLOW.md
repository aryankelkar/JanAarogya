# Jan-Aarogya Pharmacist & Chemist Operational Workflow

**Role Title**: Pharmacist / Chemist (`chemist`)  
**Staff Identifier Format**: `JA-CHM-XXXXXX` (e.g. `JA-CHM-000001`)  
**Interface Accent**: Emerald Green (`#059669` / `#ECFDF5`)  
**Navigation Hierarchy**: Bottom Tab Console (Dashboard, Dispense, Inventory, Profile)

---

## 1. Role Provisioning & Onboarding

1. **Admin Creation**:
   - System Administrator opens Admin Console ➔ "Provision Pharmacist".
   - 3-Step Wizard:
     - Step 1: Personal Details (Pharmacist Name, Official Email, Mobile).
     - Step 2: Facility Assignment (Hospital/PHC) & Temporary Password.
     - Step 3: Review & Confirm.
   - Generates immutable `JA-CHM-XXXXXX` staff identifier and provisions Supabase Auth account.

2. **Authentication & Session**:
   - Chemist logs in via Staff Login screen using official email and password.
   - Authoritative profile hydrations derive role=`chemist`, facilityId=`fac_karjat_sdh`, and load local SQLite database.

---

## 2. Daily Operational Workflow

### 2.1 Morning Queue Inspection (Chemist Dashboard)
- Pharmacist reviews operational KPI metrics:
  - **Pending Prescriptions**: Prescriptions awaiting first fulfillment.
  - **Partial Dispenses**: Patients with split dispensations awaiting remainder.
  - **Low Stock Alerts**: Medicines at or below reorder threshold.
  - **Out of Stock**: Depleted medications requiring supply inward.
- Search and filter prescriptions by patient name, Patient ID (`JA-RG-XXXXXX`), or village.

### 2.2 Dispensing Execution Workflow
```
[Select Prescription from Queue]
               │
               ▼
[Verify Patient Identity Banner] (Photo, Name, Age, Gender, Village, Patient ID)
               │
               ▼
[Inspect Doctor Clinical Notes] (Diagnosis, Clinician, Date issued)
               │
               ▼
[Review Prescribed Medicine Items]
  - Live Facility Stock Check (e.g. "In Stock: 85 tablets")
  - Set Dispense Quantity (Full or Partial)
  - Tap "Speak" for Multilingual Dosage Audio (EN / HI / MR)
               │
               ▼
[Confirm & Dispense]
  - Idempotency token generated
  - Atomic inventory deduction & ledger recording
  - Real-time auditory confirmation feedback
```

### 2.3 Partial Dispensing & Split Fulfillments
- If facility stock is less than prescribed quantity:
  - Pharmacist enters available quantity.
  - Dispenses partial amount; record is saved with status `PARTIALLY_DISPENSED`.
  - System automatically stages `CareObligation` for follow-up.
  - When new stock arrives, pharmacist completes remaining balance; status updates to `DISPENSED`.

---

## 3. Physical Inventory Management (Chemist Inventory)

1. **Stock Inward (Supply Delivery)**:
   - Pharmacist receives consignment from District Warehouse / NHM supply.
   - Taps "+ Receive Stock" on target medication.
   - Enters quantity received and PO / Batch reference.
   - Atomically increments balance and writes `RECEIPT` ledger entry.

2. **Stock Adjustments & Audits**:
   - Allows recording physical counts, patient returns, damaged units, or expired disposals.
   - Every movement records actor identity, timestamp, before/after balances, and reason notes.

3. **Immutable Stock Ledger Inspection**:
   - Tap "View Stock Ledger" to view chronological, tamper-evident audit history of all movements at the facility.
