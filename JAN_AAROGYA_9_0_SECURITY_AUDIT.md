# JAN-AAROGYA 9.0: SECURITY, PRIVACY & PATIENT IDENTITY DEFENSE AUDIT
## Role-Based Access Controls, Cryptographic Hardening, Wrong-Patient Defense & Facility Scoping

**Execution Date**: August 30, 2026  
**Auditor**: Lead Security Architect & Privacy Officer (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: DISHA, ISO 27799 (Health Informatics Security), ABDM Security Architecture Guidelines  

---

## 1. Wrong-Patient Defense & Identity Resolution Matrix

| Adversarial Attack Scenario | Injected Vector | Defense Mechanism | System Outcome | Status |
| :--- | :--- | :--- | :--- | :---: |
| **Identical Name in Same Village** | Two patients named "Sunita Patil" in Kashele | Primary Key `id` + Unique `patient_identifier` + Demographics Age/Photo | Disambiguated in search; distinct clinical records | **DEFENDED** |
| **Shared Family Mobile Phone** | 4 family members sharing single SIM card | Individual 6-digit PIN + Household Family Member Selector | Requires individual PIN entry per family record | **DEFENDED** |
| **Rapid Patient Switching** | Rapidly clicking between patient records | Route parameters lock context; unmount clears active state | Clean state initialization; zero cross-talk | **DEFENDED** |
| **Stale Consultation Screen** | Doctor attempts consultation after patient was soft-deleted | Pre-transaction existence check (`is_deleted === 0`) | Transaction immediately rejected | **DEFENDED** |
| **Duplicate Form Submission** | Double-tapping [ Save Encounter ] | Action debounce state (`isSaving: true`) | Exactly one record created; zero duplicates | **DEFENDED** |

---

## 2. Role-Based Access Control (RBAC) & Facility Scoping

The application enforces strict authorization barriers across 4 user personas:

```
+-------------------------------------------------------------------------------------------------------------------------+
|                                           ROLE-BASED AUTHORIZATION BOUNDARIES                                           |
|                                                                                                                         |
|  [ROLE: ASHA WORKER]                                                                                                    |
|  • Permitted: Register patient, record community screening, view care gaps, author referral, view basic Rx notes.       |
|  • DENIED: Finalize doctor consultation, authorize clinical diagnosis, dispense scheduled drugs, edit facility master. |
|                                                                                                                         |
|  [ROLE: MEDICAL OFFICER / DOCTOR]                                                                                       |
|  • Permitted: Accept referral, write digital prescription, order diagnostic lab, sign review, atomic consultation save. |
|  • DENIED: Edit other doctors' signed consults, view unassigned catchments without explicit patient consent.            |
|                                                                                                                         |
|  [ROLE: CITIZEN PATIENT]                                                                                                |
|  • Permitted: View personal care timeline, family member records, active referrals, reminders, consent manager.         |
|  • DENIED: Modify clinical observations, edit doctor prescriptions, view internal operational triage queues.            |
|                                                                                                                         |
|  [ROLE: HEALTHCARE ADMINISTRATOR]                                                                                       |
|  • Permitted: Facility management, staff onboarding, aggregate operational dashboards, immutable audit log inspection.  |
|  • DENIED: Create clinical encounters, author prescriptions, modify patient medical records.                             |
+-------------------------------------------------------------------------------------------------------------------------+
```

---

## 3. Cryptographic Hardening & Session Security
- **Authentication**: PBKDF2 with SHA-256 (10,000 iterations + unique per-user cryptographic salt).
- **Brute-Force Lockout**: 5 failed PIN attempts trigger automatic 15-minute credential lockout.
- **Session Purge on Logout**: SecureStore session tokens cleared immediately; local in-memory stores reset to prevent data leakage on shared public health tablets.
- **Audit Trails**: Encrypted append-only SQLite `audit_events` log records Actor ID, Role, Event Type, Entity ID, and Facility ID.
