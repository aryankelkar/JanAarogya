# Jan-Aarogya — Current Database Map & Parity Matrix

**Audit Date**: September 5, 2026  
**Scope**: SQLite Schema (`src/storage/schema.ts`, `migrations.ts`) vs Live Supabase PostgreSQL Schema  

---

## 1. Complete Database Entity Inventory & Parity Status

| Entity Name | SQLite Table | Supabase Table | In Sync? | Local Only? | Critical Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Facilities** | `facilities` | `public.facilities` | **YES** | No | Reference data, Maharashtra health master |
| **Facility Source Records** | `facility_source_records` | `public.facility_source_records` | **YES** | No | Ingestion provenance & deduplication |
| **Profiles** | `profiles` | `public.profiles` | **YES** | Partial | Local cache; cloud table owned by Supabase Auth |
| **Households** | `households` | `public.households` | **YES** | No | Community household mapping |
| **Patients** | `patients` | `public.patients` | **YES** | No | Full demographics, PIN hash & salt |
| **Account Patients** | `account_patients` | `public.account_patients` | **YES** | Local-Only Sync | Shared family phone mapping |
| **Encounters** | `encounters` | `public.encounters` | **YES** | No | Care events (triage, consult, followup) |
| **Vitals** | `vitals` | `public.vitals` | **YES** | No | BP, Pulse, SpO2, Temp, Glucose |
| **Symptoms** | `symptoms` | `public.symptoms` | **YES** | No | Reported symptoms with severity/duration |
| **Risk Assessments** | `risk_assessments` | `public.risk_assessments` | **YES** | No | Canonical risk tier outputs |
| **Prescriptions** | `prescriptions` | `public.prescriptions` | **YES** | No | Immutable doctor orders |
| **Clinical Documents** | `clinical_documents` | `public.clinical_documents` | **YES** | No | Prescription photos, discharge summaries |
| **Referrals** | `referrals` | `public.referrals` | **YES** | No | Active referral state & routing |
| **Referral Status History**| `referral_status_history`| `public.referral_status_history`| **YES** | Local-Only Sync | Append-only status change ledger |
| **Follow-ups** | `followups` | `public.followups` | **YES** | No | Scheduled patient review dates |
| **Care Gaps** | `care_gaps` | `public.care_gaps` | **YES** | No | Stalled referrals & missed followups |
| **Audit Events** | `audit_events` | `public.audit_events` | **YES** | Local-Only Sync | Clinical audit trail |
| **Notifications** | `notifications_reminders` | `public.notifications_reminders`| **YES** | Local-Only Sync | In-app alerts |
| **Sync Queue** | `sync_queue` | N/A | N/A | Local Device | Outbox table with retry metadata |
| **Sync Metadata** | `sync_metadata` | N/A | N/A | Local Device | High-watermarks (`last_pulled_at`) |
| **Sync Audit** | `sync_reconciliation_audit`| N/A | N/A | Local Device | Quarantined conflict ledger |
| **Sync Log** | `sync_log` | N/A | N/A | Local Device | Operation log |
| **Consultation Drafts** | `consultation_drafts` | N/A | N/A | Local Device | Interruption recovery drafts |
| **Visit Drafts** | `visit_drafts` | N/A | N/A | Local Device | Field visit recovery drafts |
| **Medicines** | `medicines` | `public.medicines` | **YES** | No | Global drug catalog |
| **Facility Medicines** | `facility_medicines` | `public.facility_medicines` | **YES** | No | Inventory per hospital/PHC |
| **Stock Transactions** | `medicine_stock_transactions`| `public.medicine_stock_transactions`| **YES** | No | Auditable inventory movements |
| **Dispensing Records** | `dispensing_records` | `public.dispensing_records` | **YES** | No | Prescription fulfillment |
| **Diagnostic Tests** | `diagnostic_tests` | `public.diagnostic_tests` | **YES** | No | Lab catalog (LOINC aligned) |
| **Facility Diagnostics**| `facility_diagnostics` | `public.facility_diagnostics` | **YES** | No | Test availability per hospital |
| **Diagnostic Orders** | `diagnostic_orders` | `public.diagnostic_orders` | **YES** | No | Ordered lab investigations |
| **Patient Consents** | `patient_consents` | `public.patient_consents` | **YES** | No | ABDM-aligned consent records |
| **Appointments** | `appointments` | `public.appointments` | **YES** | No | Clinic appointments & queues |
| **Care Obligations** | `care_obligations` | N/A | N/A | Local Device | Dynamic care obligations cache |
| **Referral Communications**| `referral_communications`| N/A | N/A | Local Device | Hospital communication log |
| **Facility Capabilities** | `facility_capabilities` | `public.facility_capabilities` | **YES** | No | Specialty & service capabilities |
| **Facility Capacity** | `facility_capacity` | `public.facility_capacity` | **YES** | No | Bed availability & intake status |
| **Facility Capacity Updates**| `facility_capacity_updates`| `public.facility_capacity_updates`| **YES** | No | Historical capacity updates |
| **Care Needs** | `care_needs` | `public.care_needs` | **YES** | No | Matched patient care requirements |
| **Consultation Messages**| `consultation_messages` | `public.consultation_messages` | **YES** | No | Telemedicine chat notes |
| **Teleconsultation Sessions**| `teleconsultation_sessions`| N/A | N/A | Local Device | Video/voice call metadata |
| **Care Episodes** | **MISSING** | **MISSING** | N/A | N/A | **Critical Gap: Does not exist** |
| **ASHA Tasks** | **MISSING** | **MISSING** | N/A | N/A | **Critical Gap: Does not exist** |

---

## 2. Foreign Key Topology & Dependency Order

```text
Households ──────┐
Facilities ──────┼──► Patients ──► Encounters ──► Vitals
                 │                   │         ──► Symptoms
                 │                   │         ──► Risk Assessments
                 │                   │
                 │                   ├──► Referrals
                 │                   ├──► Diagnostic Orders
                 │                   └──► Prescriptions ──► Dispensing Records
                 │                                      ──► Stock Transactions
                 └──────► Facility Medicines ───────────┘
```

### Dependency Invariants:
1. **Never fabricate missing parents**: If an encounter row does not exist locally, child vitals or prescriptions must be held in `DEPENDENCY_BLOCKED` state.
2. **Never use SQLite `INSERT OR REPLACE` for relational clinical parents**: `INSERT OR REPLACE` translates to `DELETE` followed by `INSERT`, which fires cascading deletes on child tables. All repositories must use:
   ```sql
   INSERT INTO <table> (...) VALUES (...)
   ON CONFLICT(id) DO UPDATE SET ...;
   ```
