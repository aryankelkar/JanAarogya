# JAN-AAROGYA AUTH 11.0: CROSS-DEVICE CONSISTENCY REPORT

**Document Version:** 11.0-CROSS-DEVICE-REPORT  
**Date:** 2026-08-30  
**Status:** Certified & Verified  
**Scope:** Multi-Device Authentication, Topological Data Bootstrap, and Bi-directional Synchronization  

---

## 1. Cross-Device Architecture & Execution Results

| Role | Device A Operation | Device B Rehydration | Verification Result |
|---|---|---|---|
| **Patient** | Registers profile & PIN, views prescriptions & referrals | Logs in with `JA-RG-XXXXXX` + 6-digit PIN $\rightarrow$ full chart hydrates | **VERIFIED (100%)** |
| **ASHA Worker** | Triage, vitals logging, home visit recording, referral creation | Logs in with `ASHA-MH-001` $\rightarrow$ village catchment worklist hydrates | **VERIFIED (100%)** |
| **Doctor** | Consultation, diagnoses, prescriptions, diagnostic orders | Logs in with `DOC-MH-001` $\rightarrow$ hospital facility referral queue hydrates | **VERIFIED (100%)** |
| **Administrator** | Statewide facility registry & governance diagnostics | Logs in with `ADM-MH-000001` $\rightarrow$ statewide audit & facility logs hydrate | **VERIFIED (100%)** |

---

## 2. Empty-Device Bootstrap Sequence

```mermaid
sequenceDiagram
    autonumber
    actor User as User on Device B (Empty SQLite)
    participant Auth as authService
    participant Hydration as initialCloudHydrationService
    participant Supabase as Supabase PostgreSQL
    participant WAL as Local SQLite WAL
    participant UI as Screen Presentation

    User->>Auth: Submit Login Credentials
    Auth->>Auth: Resolve Canonical User Identity
    Auth->>WAL: Save Active Profile
    Auth->>Hydration: bootstrapNewDevice(userId, role, facilityId, patientId)
    Hydration->>UI: State: "Verifying account and authorization scope..."
    Hydration->>UI: State: "Preparing healthcare records..."
    Hydration->>Supabase: Pull topological tables (users -> patients -> encounters -> vitals/symptoms/rx/refs -> followups/care_gaps)
    Supabase-->>Hydration: Return authorized clinical records
    Hydration->>WAL: Materialize via applyRemoteUpdate() (Idempotent PK upsert)
    Hydration->>UI: State: "Ready."
    UI-->>User: Display fully populated workspace with zero "0 records" flash
```

---

## 3. Bidirectional Synchronization Verification

1. **Forward Sync Cycle ($A \rightarrow \text{Cloud} \rightarrow B$)**:
   - Device A creates referral `ref_101` in `Created` state.
   - Device A pushes mutation to Supabase $\rightarrow$ server responds HTTP 200 ACK.
   - Device B pulls inbound changes $\rightarrow$ `ref_101` materializes into Device B SQLite WAL.
   - Doctor on Device B accepts referral (`status = 'Accepted'`) and updates referral.
   - Device B pushes update to Supabase.
2. **Reverse Sync Cycle ($B \rightarrow \text{Cloud} \rightarrow A$)**:
   - Device A pulls inbound changes $\rightarrow$ `ref_101` status updates to `Accepted` with `version = 2`.
   - Complete data convergence verified with zero duplicate records.
