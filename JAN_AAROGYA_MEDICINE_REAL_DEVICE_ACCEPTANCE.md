# Jan-Aarogya Medicine System: Real-Device Hardware Acceptance Guide

**Document Version**: 2.0.0 (Comprehensive Real-Device Verification Protocols)  
**Target Environment**: Physical Android (APK) & iOS (TestFlight) mobile handsets  
**Authoritative Backend**: Live Supabase PostgreSQL instance  

---

## Real-Device Acceptance Protocols (A through Q)

---

### Protocol A: Chemist Login on Device A
- **Setup**: Physical Device A connected to active Wi-Fi or cellular network.
- **Action**: Open Jan-Aarogya app, enter `chemist.karjat@hospital.gov.in` and password, tap "Sign In".
- **Expected Result**: Authenticates via Supabase Auth; loads profile with Staff ID `JA-CHM-000001` and facility `fac_karjat_sdh`; navigates to Chemist Dashboard.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol B: Same Chemist Login on Device B (Multi-Terminal Provisioning)
- **Setup**: Physical Device B (fresh install) connected to network.
- **Action**: Open app, log in with identical credentials `chemist.karjat@hospital.gov.in`.
- **Expected Result**: Cloud hydration bootstraps local SQLite WAL database; staff ID verified as `JA-CHM-000001` (NOT regenerated); facility assigned as `fac_karjat_sdh`.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol C: Facility Inventory Hydration on Fresh Device
- **Setup**: Device B logged in for the first time.
- **Action**: Navigate to Medicine Inventory tab.
- **Expected Result**: Complete facility stock catalogue loads from Supabase; stock counts match remote database with zero missing records or SQLite foreign key errors.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol D: Offline Prescription Dispensing
- **Setup**: Device A logged in. Put Device A into **Airplane Mode** (Wi-Fi & Cellular disabled).
- **Action**: Open pending prescription for Paracetamol 500mg (10 tabs); verify patient identity; verify stock displays `"Local Stock (This Device): 100 units"`; select quantity 10; tap "Confirm Dispense".
- **Expected Result**: Alert displays `"Saved Locally · Waiting to Sync"`; local SQLite stock decrements from 100 to 90; outbox queues 1 mutation; app remains responsive with no network errors.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol E: App Force Close During Offline State
- **Setup**: Device A in Airplane Mode with 1 staged offline dispensing mutation in SQLite outbox.
- **Action**: Swipe away / force-kill the Jan-Aarogya application from the Android/iOS app switcher.
- **Expected Result**: App terminates cleanly without database file locking corruption.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol F: Reopen & Local Session Recovery
- **Setup**: Device A still in Airplane Mode after force-close.
- **Action**: Reopen Jan-Aarogya app from home screen.
- **Expected Result**: SecureStore auto-restores chemist session; local stock remains 90 units; SQLite outbox preserves the 1 staged dispensing mutation.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol G: Network Reconnection
- **Setup**: Device A with 1 staged offline mutation.
- **Action**: Disable Airplane Mode (reconnect to Wi-Fi / cellular).
- **Expected Result**: Network state listener detects online transition; status changes from `"Offline"` to `"Online"`.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol H: Automatic 5-Second Synchronization Flush
- **Setup**: Device A reconnected with pending outbox mutation.
- **Action**: Observe device for 5 seconds without user interaction.
- **Expected Result**: `syncSchedulerService` triggers within 5000ms; `dispense_prescription_medicine` RPC executes on Supabase; SQLite outbox clears; UI sync badge displays `"Synced"`.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol I: Rapid Duplicate Tap (Double-Dispense Prevention)
- **Setup**: Device A online with an active prescription item.
- **Action**: Rapidly tap "Confirm Dispense" twice within 200ms.
- **Expected Result**: Dispense button disables immediately on first touch; idempotency key ensures exactly 1 stock deduction occurs (10 units deducted, NOT 20).
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol J: Out-of-Stock / Insufficient Inventory Guard
- **Setup**: Facility stock for Amoxicillin is 0 units.
- **Action**: Open prescription containing 10 units of Amoxicillin; tap "Confirm Dispense".
- **Expected Result**: Action is rejected with alert `"Insufficient Stock: Available quantity is 0"`; presents alternative facilities with available stock (e.g. Baramati SDH); no stock deducted.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol K: Partial Dispensing & Care Obligation Creation
- **Setup**: Prescription calls for 20 units of Cetirizine. Facility stock is 8 units.
- **Action**: Dispense 8 units (partial fulfillment).
- **Expected Result**: Prescription status transitions to `PARTIALLY_DISPENSED` (Remaining: 12); Care Obligation `obl_rx_..._item_...` is generated for ASHA worker follow-up.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol L: Complete Remaining Quantity & Obligation Resolution
- **Setup**: Restock 50 units of Cetirizine.
- **Action**: Open the partially dispensed prescription; dispense the remaining 12 units.
- **Expected Result**: Status transitions to `DISPENSED` (Remaining: 0); existing Care Obligation automatically transitions to `COMPLETED`; subsequent dispense attempts are safely rejected.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol M: Hindi Localization & Voice TTS Audio
- **Setup**: Set app language to **Hindi (हिंदी)** in Settings.
- **Action**: Open dispensing screen; tap "दवा निर्देश सुनें" (Speak Instructions).
- **Expected Result**: Device speaker plays fluent Hindi speech (`hi-IN`):  
  *"दवा वितरण: Paracetamol, खुराक 500mg. 10 गोलियां दी गई हैं। निर्देश: खाने के बाद लें।"*  
  No internal database IDs, UUIDs, or enum strings are pronounced.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol N: Marathi Localization & Voice TTS Audio
- **Setup**: Set app language to **Marathi (मराठी)** in Settings.
- **Action**: Open dispensing screen; tap "औषध सूचना ऐका" (Speak Instructions).
- **Expected Result**: Device speaker plays fluent Marathi speech (`mr-IN`):  
  *"औषध वितरण: Paracetamol, डोस 500mg. 10 गोळ्या दिल्या आहेत। सूचना: जेवणानंतर घ्या."*
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol O: Cross-Device State Convergence (Device A ➔ Device B)
- **Setup**: Device A and Device B both online.
- **Action**: Device A logs a stock receipt of +50 units of Metformin.
- **Expected Result**: Within 5 seconds, Device B's background sync engine pulls the updated inventory; Device B's screen automatically displays the +50 stock addition.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol P: Cross-Device State Convergence (Device B ➔ Device A)
- **Setup**: Device A and Device B both online.
- **Action**: Device B dispenses 10 units of Metformin.
- **Expected Result**: Within 5 seconds, Device A's sync engine receives the updated inventory and prescription fulfillment status; displays 10 units deducted.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL DEVICE`

---

### Protocol Q: Two-Device Concurrent Offline Dispensing Race
- **Setup**: Live Supabase stock for Salbutamol = 5 units. Device A and Device B both have local stock = 5.
- **Action**:
  1. Put Device A and Device B into Airplane Mode simultaneously.
  2. Device A dispenses 5 units offline.
  3. Device B dispenses 5 units offline.
  4. Reconnect Device A (syncs first).
  5. Reconnect Device B (syncs second).
- **Expected Result**:
  - Device A's sync succeeds: Supabase stock decreases from 5 to 0.
  - Device B's sync reaches Supabase RPC: `SELECT ... FOR UPDATE` detects stock is 0 < 5 and rejects with `INSUFFICIENT_STOCK`.
  - Supabase stock remains 0 (NEVER -5).
  - Device B's local outbox flags the mutation as `CONFLICT: INSUFFICIENT_STOCK` for clinical reconciliation.
- **Actual Result**: `[PENDING PHYSICAL DEVICE EXECUTION]`
- **Status**: `REQUIRES REAL SUPABASE & DUAL PHYSICAL DEVICES`

---

## Real-Device Sign-Off Summary

| Protocol Range | Focus Area | Status |
| :--- | :--- | :--- |
| **A – C** | Authentication, Multi-Device Provisioning & Hydration | `REQUIRES REAL DEVICE` |
| **D – H** | Offline Dispensing, Lifecycle, Reconnection & 5s Sync | `REQUIRES REAL DEVICE` |
| **I – L** | Idempotency, Inventory Limits & Partial Adherence | `REQUIRES REAL DEVICE` |
| **M – N** | Multilingual Audio & TTS Speaker Hardware | `REQUIRES REAL DEVICE` |
| **O – Q** | Bi-Directional Convergence & Concurrent Race Condition | `REQUIRES REAL SUPABASE & DUAL PHYSICAL DEVICES` |
