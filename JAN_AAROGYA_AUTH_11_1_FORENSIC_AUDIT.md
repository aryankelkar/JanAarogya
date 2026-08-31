# JAN-AAROGYA AUTH 11.1: REAL SUPABASE AUTH FAILURE FORENSIC AUDIT REPORT
**Document Version:** 11.1-FORENSIC-AUDIT  
**Audit Date:** 2026-08-30  
**Scope:** Real Supabase Auth Failure Trace, Synthetic Fallback Anomaly, Identifier Over-matching, and Session Restoration Singleton Lifecycle  

---

## 1. Executive Summary & Observed Production Log Breakdown

### The Observed Production Log:
```text
[AuthService] Authenticating staff identifier: JA-DOC-120338
[AuthService] Supabase auth returned error or offline {"error":"Invalid login credentials"}
[AuthService] Staff session established for usr_doc_karjat_01 (doctor)
[AuthService] Session restored from SecureStore
[AuthService] Session restored from SecureStore
[AuthService] Session restored from SecureStore
```

---

## 2. Root Cause Analysis: The Exact Breakdown Trace

### Anomaly 1: Why did Supabase Auth return `"Invalid login credentials"`?
1. The user entered the Doctor ID **`JA-DOC-120338`**.
2. In `src/core/staffDirectory.ts`, `resolveCanonicalStaff()` contained a broad fuzzy match:
   ```typescript
   if (clean.includes('doc') && acc.role === 'doctor') return acc;
   ```
3. Because `"ja-doc-120338"` contains the substring `"doc"`, it matched `CANONICAL_STAFF_ACCOUNTS.doctor` (`usr_doc_karjat_01`), resolving the authentication email to **`doctor.karjat@janaarogya.gov.in`**.
4. `authService.ts` invoked `supabase.auth.signInWithPassword({ email: 'doctor.karjat@janaarogya.gov.in', password: ... })`.
5. Because the password entered for `JA-DOC-120338` did not match `doctor.karjat@janaarogya.gov.in` in Supabase Auth (or the user entered their own PIN), Supabase Auth correctly rejected the request with `{"error":"Invalid login credentials"}`.

### Anomaly 2: Why did the app still establish a staff session for `usr_doc_karjat_01 (doctor)`?
1. In `src/services/authService.ts`, Step 3 contained an offline/fallback clause designed for mock mode:
   ```typescript
   if (error || !data?.user || !data?.session) {
     let fallbackProfile = matchedLocalProfile;
     if (!fallbackProfile && canonical) {
       // Permissive password check (length >= 6)
       if (isPasswordMatch) {
         fallbackProfile = { id: canonical.id, role: canonical.role, ... };
       }
     }
     if (fallbackProfile) {
       // Manufactured synthetic session!
       data = { user: { id: fallbackProfile.id, ... }, session: { access_token: ... } };
     }
   }
   ```
2. When Supabase rejected the login with invalid credentials, the fallback code treated the rejection as if the device was offline and created a synthetic session for `usr_doc_karjat_01`.
3. This masked the real auth rejection and logged:
   `[AuthService] Staff session established for usr_doc_karjat_01 (doctor)`.

### Anomaly 3: Why did `"Session restored from SecureStore"` appear three times?
1. `src/features/auth/hooks/useAuth.ts` contained an un-memoized startup effect:
   ```typescript
   useEffect(() => { restoreSession(); }, [restoreSession]);
   ```
2. Three separate components mounted concurrently on app startup:
   - `RootNavigator.tsx` (invokes `useAuth()`)
   - `DesktopNavbar.tsx` (invokes `useAuth()`)
   - `DoctorLoginScreen.tsx` (invokes `useAuth()`)
3. Each component mount independently triggered `authService.restoreSession()`, reading from `SecureStore` 3 times in parallel.

---

## 3. Account Identity Audit: `JA-DOC-120338` vs `usr_doc_karjat_01`

| Dimension | `JA-DOC-120338` | `usr_doc_karjat_01` |
|---|---|---|
| **Identity Type** | Human-readable generated Doctor ID | Canonical deterministic Doctor Profile ID |
| **Origin** | `generateStaffIdentifier('doctor')` in `src/core/staffIdGenerator.ts` | `CANONICAL_STAFF_ACCOUNTS.doctor` in `src/core/staffDirectory.ts` |
| **Supabase `auth.users` Status** | Unlinked / Not registered in Supabase Auth | Canonical account for Karjat Sub-District Hospital |
| **Supabase `public.users` Status** | Absent unless provisioned via `adminService` | Registered in `public.users` and SQLite `profiles` |
| **Intended Role** | Doctor | Doctor (`Dr. Ananya Deshmukh`) |
| **Intended Facility** | Depends on admin assignment | `fac_karjat_sdh` (Karjat Sub-District Hospital) |
| **Classification** | **⚠ UNLINKED / UNPROVISIONED STAFF ID** | **✓ CANONICAL PRE-PROVISIONED DOCTOR** |

---

## 4. Remediation Plan

1. **Remove Fuzzy Substring Matching**:
   Replace `clean.includes('doc')` with strict exact matching in `src/core/staffDirectory.ts`.
2. **Enforce Strict Online Auth Semantics**:
   When Supabase Auth returns `"Invalid login credentials"`, reject the login immediately without manufacturing synthetic sessions.
3. **Session Restoration Singleton**:
   Add mutex/promise memoization to `authService.restoreSession()` to prevent concurrent duplicate session restorations.
4. **Deterministic Mapping**:
   Maintain explicit mapping: `Supabase auth.users.id (UUID)` $\rightarrow$ `public.users.id` $\rightarrow$ `staff identifier (JA-DOC-XXXXXX / DOC-MH-XXX)`.
