# JAN-AAROGYA 11.5: REAL DEVICE ACCEPTANCE TEST PROCEDURE

**Document Date**: 2026-08-30  
**Test Standard**: Real Hardware Cross-Device Synchronization Verification

---

## 1. Test 1: Doctor Cross-Device Workflow (Device A $\rightarrow$ Cloud $\rightarrow$ Device B)

### Step 1.1: Authoring on Device A
1. Launch Jan-Aarogya on Device A.
2. Sign in as Doctor (`JA-DOC-120338`).
3. Navigate to **Patient Registration** and register patient:
   - Name: *Sunita Patil*
   - Age: 34, Gender: Female, Village: Khandpe
   - Identifier generated: `JA-RGD-727002` (or similar)
4. Record triage vitals (BP: 130/85, HR: 76, SpO2: 98%).
5. Complete consultation, write diagnosis (*Hypertension Stage 1*), prescribe *Amlodipine 5mg*, and create a referral to `Karjat Sub-District Hospital`.
6. Tap **Sync Now** $\rightarrow$ Observe `Sync status: Synced` banner.

### Step 1.2: Hydration on Device B (Fresh Install)
1. Install and open Jan-Aarogya on a clean Device B (with empty local SQLite).
2. Log in using the same Doctor identifier: `JA-DOC-120338`.
3. Observe the initial hydration banner: *"Syncing healthcare records from Jan-Aarogya cloud..."*.
4. Navigate to **Doctor Referral Queue**:
   - **Verification**: Patient *Sunita Patil* appears in the active queue with priority and triage vitals.
5. Tap on the referral and select **Accept Referral**.
6. Tap **Sync Now**.

### Step 1.3: Convergence on Device A
1. On Device A, tap **Sync Now** (or wait for 10s background poll).
2. **Verification**: Referral status advances from `Created` $\rightarrow$ `Accepted` with identical versioning and audit trail.

---

## 2. Test 2: ASHA Frontline Household Screening Workflow

1. On Device A, log in as ASHA (`JA-ASHA-019284`).
2. Complete a home visit screening with Care Gap identification (*Maternal ANC Follow-up*).
3. Push sync to Supabase.
4. On Device B, log in as ASHA (`JA-ASHA-019284`).
5. **Verification**: Observe active worklist contains the exact patient, care gap, and scheduled visit.

---

## 3. Test 3: Patient Portal Rehydration

1. On Device B, log in as Patient using Patient ID `JA-THN-836914` and 6-digit PIN.
2. **Verification**: Patient Next Step Card, active prescription (*Amlodipine 5mg*), and referral history display without clinical data loss.
