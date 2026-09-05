# Jan-Aarogya — Current Prescription Workflow Audit

**Audit Date**: September 5, 2026  
**Scope**: `src/storage/repositories/prescriptionRepository.ts`, `prescriptionSummaryService.ts`, `WritePrescriptionScreen.tsx`, `PrescriptionDetailsScreen.tsx`  

---

## 1. Prescription Data Model

The system enforces a **single canonical prescription record** across all roles:

```text
Prescription (SQLite: prescriptions / Supabase: public.prescriptions)
├── id: string (UUID / prefixed key)
├── encounter_id: string (FK -> encounters.id)
├── patient_id: string (FK -> patients.id)
├── doctor_id: string (FK -> profiles.id)
├── facility_id: string (FK -> facilities.id)
├── items: JSON string of PrescriptionItem[]
│   ├── medicineName: string
│   ├── dosage: string (e.g. "500 mg")
│   ├── frequency: string (e.g. "1-0-1")
│   ├── durationDays: number
│   └── instructions?: string (e.g. "After meals")
├── notes?: string (Clinical instructions)
├── version: number
├── created_at: string
└── synced_at?: string
```

---

## 2. Multi-Role Presentation via `prescriptionSummaryService`

Rather than replicating prescription data into role-specific caches, the read-only service `prescriptionSummaryService.getSummaryForPrescription()` derives a live summary:

```text
                            Prescription Record
                                    │
                                    ├─────────────────────────────┐
                                    ▼                             ▼
                        Dispensing Records History     Clinical Documents
                                    │                             │
                                    ▼                             ▼
                      PharmacyFulfillment State          Document Status
                      (Quantities & Items Status)        (Local cache / Cloud)
                                    │                             │
                                    └──────────────┬──────────────┘
                                                   │
                                                   ▼
                                         PrescriptionSummary
                                         ├── medicines[] (TO_COLLECT / PARTIALLY_GIVEN / DISPENSED)
                                         ├── clinicalInstructions
                                         ├── followUp
                                         ├── referral
                                         └── originalDocument
```

### Presentation by Role:
- **Patient** (`PatientHealthHomeScreen.tsx`, `PrescriptionDetailsScreen.tsx`):
  - Views active medicines, instructions, and photo attachment.
  - Sees clearly whether medicines are "To Collect", "Partially Dispensed", or "Dispensed".
- **ASHA** (`CareJourneyScreen.tsx`):
  - Views active medications for the patient to verify compliance during home visits.
- **Doctor** (`DoctorConsultationWorkspaceScreen.tsx`):
  - Authors medications using quick-add presets (`ESSENTIAL_MED_PRESETS`) or custom entries.
- **Chemist** (`ChemistDispensingScreen.tsx`):
  - Inspects prescribed quantities, remaining balances, and executes physical dispensing.

---

## 3. Audit Findings

- **Data Integrity**: **EXCELLENT**. One canonical prescription is shared across all four roles without divergent copies.
- **Gap Identified**: When a doctor authors a prescription, it is currently tied directly to `encounter_id` and `referral_id`, but has no `care_episode_id` linking it to the wider episode of care.
