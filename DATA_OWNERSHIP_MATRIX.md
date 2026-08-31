# JAN-AAROGYA DATA OWNERSHIP & ACCESS CONTROL MATRIX
## Clinical Record Governance, Multi-Tenant Facility Isolation & Consent Specification

**Standard**: Data Privacy, Role-Based Access Control (RBAC) & ABDM Federated Sharing  
**Audit Date**: August 30, 2026  
**Auditor**: Antigravity Forensic Engineering  

---

## 1. Domain Data Ownership & Security Boundaries

| Domain Entity | Creator Role | Read Authorization | Mutation / Edit Authorization | Facility Ownership | Required Consent Scope | Audit Event Emitted |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`patients`** | ASHA / MO / ANM | Assigned ASHA, Facility Doctors, Patient | Registered ASHA, Primary MO | Originating Sub-Centre / PHC | Verbal / Digital Enrollment | `PATIENT_ENROLLED`<br>`PATIENT_UPDATED` |
| **`vitals`** | ASHA / ANM / MO | Assigned ASHA, Treating Doctors, Patient | Authoring Worker within 24h | Encounter Facility | `vitals` or `all` | `VITALS_RECORDED` |
| **`symptoms`** | ASHA / ANM / MO | Assigned ASHA, Treating Doctors, Patient | Authoring Worker within 24h | Encounter Facility | `encounters` or `all` | `SYMPTOMS_RECORDED` |
| **`risk_assessments`** | CDS Engine / MO | Assigned ASHA, Treating Doctors, MO | System / MO | Encounter Facility | `all` | `TRIAGE_EVALUATED` |
| **`referrals`** | ASHA / MO | Originating Facility, Destination Facility, Admin | Destination MO (`Accept`/`Reject`), ASHA (`Cancel`) | Shared: From $\rightarrow$ To Facility | `referrals` or `all` | `REFERRAL_CREATED`<br>`REFERRAL_STATUS_CHANGED` |
| **`prescriptions`** | Medical Officer / Specialist | Treating Doctors, Assigned ASHA, Patient | Authoring Doctor only | Issuing Facility (PHC/SDH/DH) | `prescriptions` or `all` | `PRESCRIPTION_ISSUED` |
| **`diagnostic_orders`** | Medical Officer / ASHA | Ordering MO, Destination Lab Tech, Patient | Lab Tech (`Results`), Doctor (`Review`) | Destination Lab Facility | `diagnostics` or `all` | `DIAGNOSTIC_ORDERED`<br>`DIAGNOSTIC_RESULT_SAVED`<br>`DIAGNOSTIC_REVIEWED` |
| **`facility_medicines`** | Pharmacist / Facility Admin | All Roles (Read), Pharmacist (Write) | Facility Pharmacist / MO | Facility Dispensary | Public / Informational | `STOCK_UPDATED` |
| **`patient_consents`** | Patient / Authorizing Clinician | Patient, Requesting Doctor, Admin | Patient (`Revoke`), MO (`Request`) | Patient Domain | Self-governing | `CONSENT_GRANTED`<br>`CONSENT_REVOKED` |
| **`care_gaps`** | CDS Engine | Assigned ASHA, Monitoring MO | CDS Engine (Auto-close on qualifying encounter) | Catchment Village / PHC | Clinical Obligation | `CARE_GAP_DETECTED`<br>`CARE_GAP_RESOLVED` |
| **`audit_events`** | System Security Layer | System Admin, Security Auditor | Append-Only (Zero Mutation Allowed) | System Global | Regulatory Invariant | None (Immutable Log) |

---

## 2. Adversarial Security Invariants Enforced

1. **Cross-Facility Doctor Isolation**:
   - Clinicians at Khandas PHC cannot claim, view, or mutate referrals routed to Thane District Hospital or Alibag Civil Hospital without active consent or mutual routing relationships.
2. **Citizen Privacy Isolation**:
   - A patient logged into the citizen portal can strictly access records where `patient_id` matches their authenticated account token.
3. **ABHA Identity != Universal Access**:
   - Possession of an ABHA ID does not grant blanket access; access requires an active, unexpired `patient_consents` artifact in `status: 'GRANTED'`.
4. **Emergency Clinical Override**:
   - In verified acute emergency life-threatening encounters, clinicians can bypass consent blocks with an immutable high-priority `EMERGENCY_OVERRIDE_ACCESS` audit event stamped in the database.
