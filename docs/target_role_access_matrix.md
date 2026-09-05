# Target Role Access Matrix: Comprehensive Permissions & Screen Access

## 1. Overview
Jan-Aarogya supports five primary user roles, each with strict task-specific scopes of practice. The system maintains clinical integrity and privacy by enforcing distinct boundaries across screens, local SQLite tables, remote Supabase endpoints, and storage objects.

---

## 2. Comprehensive Capability Matrix

| Role | Primary Responsibility | Clinical Scope | Administrative Scope | Prescribing / Dispensing Scope |
| :--- | :--- | :--- | :--- | :--- |
| **PATIENT** | Individual & family health tracking | View own care timeline, vitals, prescriptions, lab results | Manage linked household profiles, update contact info | View medication reminders, track remaining dispensing balance |
| **ASHA** | Community health facilitation & assessment | Register patients, record vitals/symptoms, screening, POC lab tests, emergency escalation | Manage village catchment roster, view Today's work queue | Coordinate medicines, monitor compliance, assist teleconsult |
| **DOCTOR** | Primary clinical decision-maker | Clinical intake, diagnosis, ordering investigations, treatment plans, specialist referral | Manage consultation queue, facility referral inbox | Prescribe medicines, set duration/dosage/instructions, assign ASHA tasks |
| **CHEMIST** | Medication dispensing & pharmacy inventory | Verify prescription details, allergies, and contraindications | Manage facility pharmacy stock, batch numbers, expiry dates | Atomic medicine dispensing, full or partial fulfillment with obligation tracking |
| **ADMIN** | Public health system operations & governance | View aggregate epidemiological trends, facility capacities | Manage staff accounts, facility metadata, capability registries | Monitor system-wide stock levels, audit trail inspection |

---

## 3. Screen & Navigation Matrix by Role

| Screen / Feature | Patient | ASHA | Doctor | Chemist | Admin |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `PatientHomeScreen` (Care Summary) | ✅ | ❌ | ❌ | ❌ | ❌ |
| `PatientTimelineScreen` (Care Episodes) | ✅ | ✅ | ✅ | ❌ | ❌ |
| `PatientPrescriptionViewScreen` | ✅ | ✅ | ✅ | ✅ | ❌ |
| `AshaHomeScreen` (Today's Work) | ❌ | ✅ | ❌ | ❌ | ❌ |
| `RecordVitalsScreen` (Assessment/Screening)| ❌ | ✅ | ❌ | ❌ | ❌ |
| `DirectDoctorReferralScreen` | ❌ | ✅ | ❌ | ❌ | ❌ |
| `FacilityReferralScreen` | ❌ | ✅ | ✅ | ❌ | ❌ |
| `DoctorHomeScreen` (Queue & Handoffs) | ❌ | ❌ | ✅ | ❌ | ❌ |
| `DoctorConsultationWorkspaceScreen` | ❌ | ❌ | ✅ | ❌ | ❌ |
| `OrderDiagnosticScreen` | ❌ | ❌ | ✅ | ❌ | ❌ |
| `DiagnosticOrderDetailScreen` | ✅ (Read) | ✅ (Coord) | ✅ (Review) | ❌ | ❌ |
| `AssignAshaTaskModal` | ❌ | ❌ | ✅ | ❌ | ❌ |
| `ChemistHomeScreen` (Dispense Queue) | ❌ | ❌ | ❌ | ✅ | ❌ |
| `DispenseMedicineScreen` | ❌ | ❌ | ❌ | ✅ | ❌ |
| `AdminHomeScreen` (Dashboard) | ❌ | ❌ | ❌ | ❌ | ✅ |
| `FacilityManagementScreen` | ❌ | ❌ | ❌ | ❌ | ✅ |
| `StaffManagementScreen` | ❌ | ❌ | ❌ | ❌ | ✅ |

---

## 4. Database CRUD Permission Matrix

| Table / Entity | Patient | ASHA | Doctor | Chemist | Admin |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `patients` | R (Self) | C, R, U (Catchment) | R, U (Intake) | R (Active Rx) | C, R, U |
| `care_episodes` | R (Self) | C, R, U (Catchment) | C, R, U | R (Verification) | R (Aggregate) |
| `encounters` | R (Self) | C, R (Visit) | C, R, U (Consult) | ❌ | R (Aggregate) |
| `vitals` & `symptoms` | R (Self) | C, R (Recorded) | C, R | ❌ | ❌ |
| `risk_assessments` | R (Self) | C, R (Automated) | C, R | ❌ | R (Aggregate) |
| `referrals` | R (Self) | C, R (Initiated) | R, U (Receiving) | ❌ | R (Aggregate) |
| `diagnostic_orders` | R (Self) | C, R (Coordination)| C, R, U (Ordering) | ❌ | R (Aggregate) |
| `diagnostic_results` | R (Self) | C (POC), R | C, R, U (Review) | ❌ | R (Aggregate) |
| `prescriptions` | R (Self) | R (Coordination) | C, R, U (Prescribe)| R (Dispense) | R (Audit) |
| `facility_medicines` | ❌ | ❌ | R (Availability) | R, U (Inventory) | C, R, U |
| `dispensing_records` | R (Self) | R (Compliance) | R (Review) | C, R (Dispense) | R (Audit) |
| `asha_tasks` | ❌ | R, U (Assigned) | C, R (Assigning) | ❌ | R (Operational) |
| `facilities` | R | R | R | R | C, R, U |

*Legend: C = Create, R = Read, U = Update, D = Delete (D is strictly prohibited on clinical records; soft-delete via status flag only)*
