# Jan-Aarogya — Current Role-Based Access Matrix

**Audit Date**: September 5, 2026  
**Scope**: Client Screens, Repository Methods, PostgreSQL RLS Boundaries  

---

## 1. Role Definitions

- **`patient`**: Citizen seeking care, accessing personal prescriptions, test results, active referrals, and instructions.
- **`asha`**: Accredited Social Health Activist performing village-level registration, community screening, vitals recording, and care facilitation.
- **`doctor`**: Medical Officer diagnosing conditions, authoring treatment plans and prescriptions, and conducting consultations.
- **`chemist`**: Pharmacist dispensing prescribed medications and managing facility inventory.
- **`admin`**: System administrator provisioning staff, managing facility master records, and monitoring health system diagnostics.

---

## 2. Screen Access Matrix

| Screen / Feature | Patient | ASHA Worker | Doctor | Chemist | Admin |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Auth & Role Selection** | YES | YES | YES | YES | YES |
| **Patient Health Home (My Care)** | **YES** | NO | NO | NO | NO |
| **Care Journey Timeline** | **YES** | **YES** | **YES** | NO | NO |
| **Patient Reminders** | **YES** | NO | NO | NO | NO |
| **Register New Patient** | NO | **YES** | NO | NO | **YES** |
| **Patient List / Search** | NO | **YES** | **YES** | NO | **YES** |
| **Record Vitals & Visit** | NO | **YES** | NO | NO | NO |
| **Care Gaps Worklist** | NO | **YES** | NO | NO | NO |
| **Create Referral** | NO | **YES** | **YES** | NO | NO |
| **Facility Match / Discovery** | **YES** | **YES** | **YES** | NO | **YES** |
| **Facility Details & Directions**| **YES**| **YES** | **YES** | NO | **YES** |
| **Doctor Referral Queue** | NO | NO | **YES** | NO | NO |
| **Doctor Referral Detail** | NO | NO | **YES** | NO | NO |
| **Clinical Consultation Workspace**| NO | NO | **YES** | NO | NO |
| **Teleconsultation Workspace** | **YES** | NO | **YES** | NO | NO |
| **Chemist Dispensing Queue** | NO | NO | NO | **YES** | NO |
| **Facility Pharmacy Inventory** | NO | NO | NO | **YES** | **YES** |
| **Staff Provisioning (Users)** | NO | NO | NO | NO | **YES** |
| **Facility Master Management** | NO | NO | NO | NO | **YES** |
| **System Health & Sync Diagnostics**| NO | NO | NO | NO | **YES** |
| **Audit Logs** | NO | NO | NO | NO | **YES** |
| **Order Diagnostics (Orphaned)**| NO | NO | NO | NO | NO |
| **Diagnostic Order Detail (Orphaned)**| NO | NO | NO | NO | NO |

---

## 3. Database & Repository Access Matrix

| Domain Entity | Patient | ASHA Worker | Doctor | Chemist | Admin |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `patients` | Own Record Only | Registered/Catchment | Assigned/Referred | With Active Rx | Full Directory |
| `encounters` | Own Only | Catchment/Created | Facility/Patient | None | Audit aggregates |
| `vitals` | Own Only | Recorded/Catchment | Facility/Patient | None | None |
| `symptoms` | Own Only | Recorded/Catchment | Facility/Patient | None | None |
| `risk_assessments` | Own Only | Evaluated/Catchment | Facility/Patient | None | None |
| `referrals` | Own (View) | Created/Catchment | Destination Facility | None | Operational view |
| `prescriptions` | Own (View) | Catchment (View) | Author/Facility | Facility Dispense | None |
| `dispensing_records` | Own (View) | Catchment (View) | Facility/Patient | Facility (Create/View)| Aggregate metrics |
| `facility_medicines` | Availability | Availability | Availability | Facility Inventory | Full Stock Ledger |
| `diagnostic_orders` | Own (View) | Catchment (View) | Ordering/Destination | None | Aggregate metrics |
| `clinical_documents` | Own (View) | Catchment (View) | Patient/Facility | None | Storage metrics |
| `audit_events` | None | None | None | None | Full Access |
