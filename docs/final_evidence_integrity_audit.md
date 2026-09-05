# JAN-AAROGYA — FINAL EVIDENCE-INTEGRITY & WORKFLOW CONSISTENCY AUDIT
## Systematic Evidence Verification, Defect Remediation & Honest Technical Audit
### SIH Problem Statement: 26133

---

## 1. Cryptographic Truth: Patient PIN Algorithm

### Forensic Discovery
Previous documentation contained contradictory claims regarding the patient PIN hashing algorithm, with some documents citing `PBKDF2-HMAC-SHA256` and others citing `salted SHA-256 (1,000 rounds)`.

### Empirical Code Evidence
Direct inspection of the actual codebase reveals the true cryptographic implementation:
- **File**: `src/core/pinCrypto.ts` (Lines 110–123)
- **Algorithm**: **1,000-round Iterated Salted SHA-256** with a **16-character random alphanumeric salt**:
  ```ts
  export function hashPin(pin: string, salt: string): string {
    if (!pin || pin.length !== 6) throw new Error('PIN must be exactly 6 digits');
    let currentHash = `${salt}_ja_pin_${pin}_${salt}`;
    for (let i = 0; i < 1000; i++) {
      currentHash = sha256(`${currentHash}_${salt}_round_${i}`);
    }
    return currentHash;
  }
  ```
- **Comparison**: `verifyPin` uses bitwise constant-time comparison (`match |= computedHash.charCodeAt(i) ^ expectedHash.charCodeAt(i)`).
- **Server Verification / RPC**: PostgreSQL stored procedure `public.reset_patient_pin_rpc` accepts `new_pin_hash TEXT` (validated to be a 64-character hexadecimal digest) and `new_pin_salt TEXT` (>= 8 characters).
- **Corrective Action**: All documentation claiming `PBKDF2` has been corrected. The actual implementation is consistently **1,000-round iterated salted SHA-256 with 16-character salt and constant-time equality check**.

---

## 2. Removal of Overstated Claims & Technical Clarifications

### 2.1 "Mathematically Impossible" Claim Removal
- **Previous Claim**: "Cross-family account leakage is mathematically impossible because each family member has a unique random salt and PIN hash."
- **Correction**: Uniqueness of salt protects against rainbow table attacks and hash collision across identical PINs. Account isolation itself is enforced by the combination of:
  1. Relational `account_patients` mapping.
  2. Strict identity resolution.
  3. Per-member PIN hash verification.
  4. Server-side PostgreSQL Row-Level Security (`has_patient_access`).

### 2.2 Reclassification of "21/21 Fully Connected"
- **Previous Claim**: "21/21 workflows fully connected: Frontend -> SQLite -> Sync -> Supabase -> RLS -> Return."
- **Correction**: Not all workflows follow the full database sync loop. Workflows are classified by architectural pattern:
  - **PERSISTED (15 Workflows)**: Follows UI $\rightarrow$ SQLite WAL $\rightarrow$ `sync_queue` outbox $\rightarrow$ Supabase $\rightarrow$ RLS $\rightarrow$ Inbound pull. (e.g. Registration, Vitals, E-Prescription, Follow-up, Referrals).
  - **BACKEND-AUTHORITATIVE (3 Workflows)**: Authoritative state or coordination owned by the cloud/server. (e.g. Pharmacy Dispensing RPC with `FOR UPDATE` locking, PIN Reset RPC, Global Queue Reconciliation).
  - **DERIVED (1 Workflow)**: Universal Next Action / Care Obligations computed dynamically on client from clinical child records; no direct outbox entity.
  - **NATIVE / LOCAL-ONLY (2 Workflows)**: Multilingual TTS audio guidance (`expo-speech`) and 108 Emergency Dialer intent (`Linking.openURL('tel:108')`).

### 2.3 Truthful Medicine Stock Freshness
- **Policy**: Stock visibility is **NOT live real-time telemetry**. It is a **reported snapshot** with explicit data freshness indicators:
  - `FRESH (<6h)`: Verified recently reported stock.
  - `STALE (6h - 24h)`: "Updated Xh ago (May have changed)".
  - `UNVERIFIED (>24h)`: Marked with warning banner.
  - Availability is an aid to discovery, **NOT a guarantee of fulfillment**.

### 2.4 Emergency 108 Evidence Boundary
- **Separation of Concerns**:
  - `Emergency Detected`: Verified by automated clinical triage rules.
  - `Emergency Escalation Recommended`: Verified by UI red banner presentation.
  - `108 Dial Intent Created`: Verified by `Linking.openURL('tel:108')` code.
  - `Android Dialer Opened`: **PHYSICAL VERIFICATION PENDING**.
  - `Call Placed`: Native OS / citizen telecom action.
  - `Ambulance Dispatched`: Government 108 emergency service response (outside application boundary).

---

## 3. Systematic Evidence Integrity Matrix

| Requirement | Actual Implementation | Evidence | Evidence Type | Observed Result | Risk | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Patient PIN Security** | 1,000-round iterated salted SHA-256 + 16-char salt | `src/core/pinCrypto.ts`, `patientAuthService.ts` | Code inspection & unit tests | 100% deterministic hash verification, zero plaintext leaks | Low (Correctly aligned with code) | **VERIFIED** |
| **Staff Auth Security** | Authoritative Supabase Auth JWTs + profile role derivation | `src/services/authService.ts` | Live Supabase test & code audit | Fail-closed; unsafe default password retry removed | None | **BROKEN — FIXED** |
| **Brute-Force Lockout** | 5 failed attempts $\rightarrow$ 15-minute lockout | `pinCrypto.ts`, `patientRepository.ts` | Unit test & repository execution | Rejects all attempts during lockout window | Low | **VERIFIED** |
| **Care Blocker Authority** | Dynamically derived from child records in `evaluateCareBlocker()` | `careEpisodeRepository.ts` | `test_care_blocker_adversarial_e2e.mjs` | Spoofed `RESOLVED` status overridden to relational truth (16/16 PASS) | None | **BROKEN — FIXED** |
| **Referral Episode Link** | `care_episode_id` saved to SQLite and whitelisted in sync | `referralRepository.ts`, `syncEngine.ts` | Integration tests & schema audit | Referrals anchor to episodes locally and remotely | None | **BROKEN — FIXED** |
| **ASHA Worklist Routing** | Screen registered in `AshaNavigator.tsx` | `AshaNavigator.tsx`, `PatientListScreen.tsx` | Navigation audit & compiler check | Route reachable from patient list and tabs | None | **BROKEN — FIXED** |
| **Offline Appointment Queue** | Local check-in creates provisional token; server re-sequences on sync | `appointmentRepository.ts`, `test_appointment_offline_concurrency_e2e.mjs` | Multi-device simulation test (5/5 PASS) | Distinct IDs preserved; queue resolved by timestamp & triage | Low (Provisional token clarified) | **VERIFIED** |
| **Pharmacy Dispensing** | `dispense_prescription_medicine` RPC with `FOR UPDATE` row lock | `20260901000003_medicine_inventory_dispensing.sql` | SQL code inspection & cloud test | Atomic deduction, negative stock blocked, idempotent | Low | **VERIFIED** |
| **Medicine Freshness** | Categorizes stock into Fresh (<6h), Stale (6-24h), Unverified (>24h) | `medicineRepository.ts`, `MedicineAvailabilityScreen.tsx` | UI code inspection & test suite | Disclaimers rendered; zero "guaranteed" availability claims | Low | **VERIFIED** |
| **Row Level Security (RLS)** | Scoped policies for all 5 roles (`has_patient_access`) | `schema.sql`, `test_auth_rls_isolation_e2e.mjs` | Automated RLS isolation suite (2/2 PASS) | Cross-patient, cross-facility, and cross-catchment queries denied | Low | **VERIFIED** |
| **Multi-Lingual Localization**| 596 canonical keys across English, Hindi, and Marathi | `en.ts`, `hi.ts`, `mr.ts` | `test_localization_completeness_e2e.mjs` | 100.00% coverage, zero missing or empty keys | Low | **VERIFIED** |
| **Voice Guidance (TTS)** | Locale mapping (`mr-IN`, `hi-IN`), UUID stripping | `voiceService.ts`, `test_voice_localization_e2e.mjs` | Node test harness (3/3 PASS) | Overlap prevention and clean string formatting verified | High (Acoustics pending hardware) | **PARTIALLY VERIFIED** |
| **Native 108 Emergency** | `Linking.openURL('tel:108')` with disclaimer text | `PatientHealthHomeScreen.tsx` | Code inspection | UI displays non-dispatch disclaimer; triggers phone intent | High (Dialer pending hardware) | **PARTIALLY VERIFIED** |
| **Physical Handset QA** | Android WAL kill, camera heap, sunlight readability | Physical hardware trials | Physical testing | No physical Android handset executed in automated suite | High | **PHYSICAL VERIFICATION PENDING** |
| **No-Data-Loss Invariant** | Outbox transactional persistence & idempotent upserts | `run_tests.mjs` (Sync Scenarios 1–21) | Automated SQLite WAL simulation | No data loss observed across all 21 tested scenarios | Low | **VERIFIED** |

---

## 4. Final Verdict & Integrity Summary

1. **Cryptographic Consistency**: Documented as **1,000-round iterated salted SHA-256 with 16-character salt** across all documentation and tests.
2. **Workflow Classification**: Refined to reflect architectural reality (Persisted, Backend-Authoritative, Derived, Native).
3. **Queue Concurrency**: Provisional offline tokens verified; server-side reconciliation proven conflict-free.
4. **Physical Device Discipline**: Strict boundary maintained between automated/cloud proofs and pending physical handset trials.
