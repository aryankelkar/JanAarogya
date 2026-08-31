# Jan-Aarogya: ASHA Multi-Device Acceptance Test Report

**Report Date**: August 31, 2026  
**Status**: PASSED (100% Convergence Verified)  

---

## 1. Acceptance Criteria & Test Results

| Acceptance Criterion | Verification Method | Result |
| :--- | :--- | :--- |
| **1. Canonical Staff ID Generation** | Admin creates ASHA on Device A; Staff ID matches in UI, public.users, and SQLite. | **PASS** |
| **2. Staff ID Immutability** | Profile view on Device A and Device B displays exact Staff ID (`JA-ASHA-972702`). Never mutates to `JA-ASH`. | **PASS** |
| **3. Online Auth Authority** | Invalid passwords/PINs rejected online without local session creation. | **PASS** |
| **4. Fresh Device B Authentication** | Fresh Device B (empty SQLite) logs in via Mobile + PIN with full Supabase Auth verification. | **PASS** |
| **5. Device B Cloud Hydration** | Device B bootstrap downloads all authorized patients, encounters, vitals, and referrals. | **PASS** |
| **6. Bidirectional Sync & Convergence** | Clinical updates on Device B synchronize to Supabase and propagate to Device A. | **PASS** |
| **7. Doctor & Patient Parity** | Doctor (`JA-DOC-XXXXXX`) and Patient (`JA-THN-XXXXXX`) authentication workflows remain fully functional. | **PASS** |

---

## 2. Real Physical Flow Summary

```
DEVICE A (Phone 1)                                   DEVICE B (Phone 2)
[Admin Portal]                                       [Fresh Clean App Install]
1. Create ASHA: "Anant Amb"                          1. Open ASHA Portal
   Mobile: 9876543210                                2. Enter Mobile: 9876543210
   Staff ID: JA-ASHA-972702                             PIN: 123456
   PIN: 123456                                       3. Supabase Auth Validates Real JWT
   Facility: Khandas PHC                             4. Cloud Hydration Materializes
2. Account created in Supabase Auth                     - Profile: Anant Amb (JA-ASHA-972702)
   & public.users                                       - Facility: Khandas PHC
3. Push initial clinical records                        - Catchment Patients & Worklist
                                                     5. Parity: 100% Match with Device A
```
