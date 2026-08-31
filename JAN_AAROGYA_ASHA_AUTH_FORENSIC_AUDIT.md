# Jan-Aarogya: ASHA Authentication & Identity Forensic Audit Report

**Audit Date**: August 31, 2026  
**Status**: COMPLETE & VERIFIED  
**Auditor**: Antigravity Core Clinical Architecture Team  

---

## 1. Executive Summary

This forensic audit investigates the physical discrepancy where an ASHA worker provisioned as `JA-ASHA-972702` (Anant Amb) resulted in profile displays of `JA-ASH-109283` and authentication failures falling back to synthetic sessions.

The audit identified three distinct root causes across the presentation layer, the admin provisioning service, and the online authentication gateway, and verified that all three have been authoritatively resolved.

---

## 2. Forensic Trace & Identity Graph

### Phase Trace: From Creation to Profile Display

```
┌──────────────────────────────────────────────┐
│        CreateASHAWorkerScreen.tsx            │
│  • Generates Staff ID: JA-ASHA-972702        │
│  • Displays JA-ASHA-972702 to Administrator  │
└──────────────────────┬───────────────────────┘
                       │ ❌ Omitted staffIdentifier in input call
                       ▼
┌──────────────────────────────────────────────┐
│              adminService.ts                 │
│  • Previously generated 2nd ID: JA-ASHA-790416│
│  • Defaulted password to 'Password@123'      │
│  • Upserted into public.users and SQLite     │
└──────────────────────┬───────────────────────┘
                       │
                       ▼
┌──────────────────────────────────────────────┐
│              useProfileData.ts               │
│  • Line 227 previously hardcoded:            │
│    staffIdentifier: 'JA-ASH-109283'          │
│  • Displayed 3rd distinct ID on Profile view! │
└──────────────────────────────────────────────┘
```

---

## 3. Root Causes Analysis

| # | Component | Root Cause | Impact |
| :--- | :--- | :--- | :--- |
| **1** | [CreateASHAWorkerScreen.tsx](file:///c:/SIH/JanAarogya/src/features/admin/screens/CreateASHAWorkerScreen.tsx) | `staffIdentifier` was in local state but omitted from the `createASHAWorker` invocation. | Admin saw `JA-ASHA-972702`, but the backend generated a second ID `JA-ASHA-790416`. |
| **2** | [useProfileData.ts](file:///c:/SIH/JanAarogya/src/features/profile/hooks/useProfileData.ts) | Line 227 contained hardcoded `'JA-ASH-109283'` instead of fetching the logged-in profile. | User profile screen showed a third mutated ID `JA-ASH-109283`. |
| **3** | [authService.ts](file:///c:/SIH/JanAarogya/src/services/authService.ts) | Lines 393–527 manufactured a synthetic local session when Supabase Auth rejected credentials online. | Allowed fake local login, but cloud hydration failed with 0 records due to RLS rejection of invalid token. |
| **4** | [adminService.ts](file:///c:/SIH/JanAarogya/src/services/adminService.ts) | `initialPassword` was hardcoded to `'Password@123'` instead of using the admin's `initialPin`. | ASHA workers typing their 6-digit PIN were rejected by Supabase Auth with `"Invalid login credentials"`. |

---

## 4. Architecture Fixes Implemented

1. **Staff ID End-to-End Immutability**:
   - `CreateASHAInput` and `CreateDoctorInput` now explicitly receive `staffIdentifier`.
   - `adminService` stores the exact `staff_identifier` in Supabase Auth metadata, `public.users`, and SQLite.
   - `useProfileData` loads the profile from `profileRepository.getById(userId)` and returns `staffProfile.staffIdentifier`.
2. **Strict Online Supabase Auth Authority**:
   - When online (`isOnline = true`), if `supabase.auth.signInWithPassword` returns an error or no session, `signInStaff` stops immediately and returns `INVALID_CREDENTIALS`.
   - No synthetic or local sessions are ever constructed during online authentication.
3. **PIN-Based ASHA Authentication**:
   - [AshaLoginScreen.tsx](file:///c:/SIH/JanAarogya/src/features/auth/screens/AshaLoginScreen.tsx) accepts **Registered Mobile Number / Staff ID** + **6-Digit PIN** (`keyboardType="numeric"`, `maxLength={6}`).
   - Provisioning registers Supabase Auth user with the 6-digit PIN as password.
4. **Cloud Hydration with Real JWT Token**:
   - `bootstrapNewDevice()` is triggered only after receiving a genuine Supabase Auth JWT access token, allowing RLS to authorize full clinical hydration.
