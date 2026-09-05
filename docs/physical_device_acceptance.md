# Physical Device Acceptance & Operational Stability Protocol

## 1. Physical Device Testing Standard
Verification on real Android hardware is mandatory for public health software deployment. Emulator testing and Metro bundler HTTP 200 responses do not validate real-world edge cases like memory pressure, aggressive background task termination by OEM battery managers (e.g. Xiaomi MIUI / Samsung OneUI), sunlight legibility, or network interface toggling.

---

## 2. Standard Physical Android Acceptance Flow

```
┌─────────────────────────────────────────────────────────────┐
│ 1. INSTALL PRODUCTION APK ON PHYSICAL ANDROID DEVICE       │
│    (Target: Low-to-Mid Tier Android, e.g. Samsung / Redmi)  │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ 2. FIELD ENCOUNTER WITH FULL NETWORK DISCONNECTION         │
│    - Toggle Wi-Fi: OFF, Mobile Data: OFF (Airplane Mode)    │
│    - Login as ASHA (`JA-ASHA-401102`)                       │
│    - Select Test Patient: "Smt. Sharda Patil"               │
│    - Record Visit -> Select "Blood Pressure / NCD"          │
│    - Enter Vitals: BP 162/98, Pulse 84, Random Sugar 188    │
│    - Confirm Risk Engine outputs "HIGH - Medical Review"    │
│    - Tap "Save Visit & Recommend Doctor Review"             │
│    - Assert screen displays: "Saved on this phone (Offline)"│
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ 3. COLD CRASH & FORCE-CLOSE RESILIENCE TEST                 │
│    - Open Android Recents / App Switcher                    │
│    - Swipe up to forcefully terminate app process           │
│    - Launch Jan-Aarogya from App Drawer                     │
│    - Navigate to Test Patient -> Care Timeline              │
│    - ASSERT: Today's visit record is fully intact in SQLite │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ 4. RECONNECTION & FOREGROUND SYNC VERIFICATION              │
│    - Turn Wi-Fi: ON                                         │
│    - Keep app in foreground for 5 seconds                   │
│    - Observe Sync Status Badge:                             │
│      "Saved on phone" ──► "Syncing..." ──► "Saved securely" │
│    - Inspect Supabase Database:                             │
│      Verify `encounters` and `vitals` rows exist with       │
│      matching `id` and server timestamps                    │
└─────────────────────────────────────────────────────────────┘
```

---

## 3. The Critical 60-Second Medicine Stability Test

### Problem Statement:
In prior buggy implementations, client UI state oscillated back and forth between `TO COLLECT` and `DISPENSED` every 5 seconds because local state and remote polling sync overwrote the prescription status in an asynchronous loop.

### Test Protocol:
1. **Chemist Dispensing Action**:
   - Chemist selects Prescription `Rx-7701` for Patient.
   - Dispenses 30 tablets of Amlodipine 5mg.
   - Tap "Confirm Dispense".
   - Success toast appears: *"30 tablets dispensed successfully."*
2. **Immediate Patient Device Observation**:
   - On a second physical device logged in as the Patient, navigate to **My Medications**.
   - Start a physical 60-second stopwatch.
   - **Continuous Visual Inspection (0 to 60 seconds)**:
     - The item status must read **DISPENSED** (or **PARTIALLY DISPENSED** if partial quantity).
     - **FAILURE CRITERIA**: If the status flips to `TO COLLECT` at any point during foreground sync cycles, the test is an **INSTANT FAIL**.
     - **PASS CRITERIA**: The status remains rock-solid `DISPENSED` across multiple 5-second polling intervals without visual flicker.

---

## 4. Cross-Role Closed-Loop Journey Test

A complete synthetic end-to-end journey executed across all user roles:

| Step | Role | Device / Context | Physical Action | Verification Landmark |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **ASHA** | Physical Android (Field) | Conducts NCD screening, flags High BP, taps "Refer to Doctor" | Referral created; `care_episode` initiated |
| **2** | **Doctor** | Clinic Tablet / Web | Direct Intake of referred patient; reviews ASHA vitals | ASHA handoff note visible; starts consultation |
| **3** | **Doctor** | Clinic Tablet / Web | Orders CBC + HbA1c; prescribes Amlodipine 5mg + Metformin 500mg; assigns ASHA task: "Follow-up BP on Day 3" | Rx, lab orders, and ASHA task committed to database |
| **4** | **Chemist** | Pharmacy Counter | Opens Dispense Queue; dispenses full Amlodipine, partial Metformin (10/30) | Stock decremented; partial obligation emitted |
| **5** | **Patient** | Physical Android (Home) | Opens "My Care" | Shows prescribed medicines, remaining 20 Metformin balance, pending blood tests |
| **6** | **ASHA** | Physical Android (Field) | Opens "Today's Work" -> "Doctor Tasks"; views assigned BP check | Conducts follow-up visit on Day 3; enters BP 128/82 |
| **7** | **Doctor** | Clinic Tablet / Web | Reviews ASHA follow-up update | Sees improved BP; care episode progresses to stable maintenance |

---

## 5. Physical Acceptance Checklist Sign-Off

- [ ] Low-End Device RAM Usage < 180MB during continuous use.
- [ ] No unhandled Promise rejections or fatal Red Screens of Death (RSOD).
- [ ] Keyboard does not obstruct input fields or primary CTA buttons.
- [ ] High-contrast sunlight readability verified in direct outdoor lighting.
- [ ] Offline visit recording verified with zero packet transmission.
- [ ] Exactly one record synchronized to Supabase upon reconnect (zero duplicates).
- [ ] 60-second medication display stability test passed.
