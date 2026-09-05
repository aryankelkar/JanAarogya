# Target Referral Workflow: Situation-Dependent Escalation & Closed-Loop Transition

## 1. Core Architectural Philosophy
Referral is a **care transition**, not the definition of care.
The prior anti-pattern forced every patient interaction to originate as a referral. Under the refined Jan-Aarogya architecture:
1. **ASHA can work completely independently** (home visits, screening, BP/sugar monitoring, maternal follow-up).
2. **Referral is an escalation mechanism** triggered only when clinical needs exceed local community-level scope.
3. **Patients can enter directly**:
   - `ASHA -> Doctor` (Direct clinic review)
   - `ASHA -> Facility` (Facility-based specialized referral)
   - `Patient -> Doctor` (Direct clinic walk-in / OPD)
   - `Patient -> Facility` (Direct emergency or hospital walk-in)
4. **Care continuity is anchored to `care_episode_id`**, not the referral entity. A referral is merely one child component of a care episode.

---

## 2. Referral State Machine & Direct Intake Bypass

### Canonical Lifecycle
```
[ CREATED ]
    │
    ▼
[ ROUTED ]        (Administrative assignment to receiving facility)
    │
    ▼
[ ACCEPTED ]      (Receiving facility desk / doctor acknowledges transfer)
    │
    ▼
[ PATIENT_REACHED ] (Patient arrives physically at the consultation facility)
    │
    ▼
[ IN_CONSULTATION ] (Doctor initiates consultation workspace)
    │
    ▼
[ COMPLETED ]     (Consultation concluded, Rx/investigations/follow-up generated)
```

### Critical Clinical Rule: The Direct Intake Bypass
Administrative routing or prior acknowledgment must **never** delay emergency or immediate clinical attention:
- When a patient physically walks into a PHC/CHC/Hospital holding an ASHA referral card, QR code, or Patient ID, the doctor can immediately perform **Start Patient Intake**.
- The state transition transitions directly:
  `CREATED` ──► `PATIENT_REACHED` ──► `IN_CONSULTATION`
- The system logs an audit trace noting direct clinical intake, preventing administrative bottlenecks from blocking patient care.

```
       ┌───────────┐
       │  CREATED  │
       └─────┬─────┘
             │
      ───────┼───────────────────────────┐ (Physical Arrival Bypass)
             │                           │
             ▼                           ▼
       ┌───────────┐             ┌─────────────────┐
       │  ROUTED   │             │ PATIENT_REACHED │
       └─────┬─────┘             └────────┬────────┘
             │                            │
             ▼                            ▼
       ┌───────────┐             ┌─────────────────┐
       │ ACCEPTED  │             │ IN_CONSULTATION │
       └─────┬─────┘             └────────┬────────┘
             │                            │
             ▼                            │
      (Normal Flow)───────────────────────┘
```

---

## 3. Immutable Destination Guarantee
A critical integrity failure identified in the audit was stale UI state selecting a default or fallback facility different from the user's intent.

### Enforcement Invariants:
1. **Zero Silent Fallbacks**: If facility availability data is missing or out of date, the system displays *"Capacity / availability not reported"*; it **never** silently swaps to a default facility.
2. **Pre-Submission Invariant Check**:
   ```typescript
   if (!selectedFacilityId || selectedFacilityId !== formState.to_facility_id) {
     throw new ValidationError('Selected facility ID does not match persisted destination.');
   }
   ```
3. **Post-Submission Verification**:
   The SQLite write and sync outbox payload assert that `referral.to_facility_id` strictly equals `selectedFacilityId`.
4. **Referral Destination Immutability**:
   Once created, `to_facility_id` cannot be overwritten by subsequent local updates. A change of facility requires an explicit `RE-ROUTED` transition event with `transferred_from_facility_id`.

---

## 4. Facility Matching Engine (Capability-Based)
When an ASHA or Doctor initiates a facility referral, facilities are recommended based on deterministic capability matching:
1. **Required Capability**:
   - Matches clinical need (e.g. `OBGYN_EMERGENCY`, `SNCU`, `SICKLE_CELL_MGMT`, `TRAUMA_CARE`, `COLD_CHAIN_STORAGE`).
2. **Facility Level & Public Sector Hierarchy**:
   - Sub-Centre (SC/HWC) ──► Primary Health Centre (PHC) ──► Community Health Centre (CHC) ──► Sub-District Hospital (SDH) ──► District Hospital (DH) ──► Tertiary / Government Medical College (GMC).
3. **Geography & Real Transit Distance**:
   - Calculated from verified coordinates using haversine / road distance estimates within the district/taluka.
4. **Operational Freshness**:
   - Operational data (beds, doctors on duty) is displayed with an explicit timestamp:
     - *"Updated 2 hours ago by Medical Superintendent"*
     - Or *"Live capacity not reported — verified capabilities only"*.
   - Never displays `"0 beds"` as an assumed fact when the facility simply has not submitted an evening bed census.

---

## 5. Distinct Emergency Escalation Path
Emergency cases are not processed as routine referrals:

```
┌─────────────────────────────────────────────────────────┐
│              RED FLAG DETECTED BY ASHA                  │
│ (e.g., Systolic BP > 180 + Altered Sensorium, Postpartum│
│  Hemorrhage, Severe Respiratory Distress, Cyanosis)     │
└────────────────────────────┬────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────┐
│             EMERGENCY PROTOCOL TRIGGERED                │
│                                                         │
│ 1. High-Contrast Red Protocol Card                      │
│ 2. Immediate Field Stabilization Instructions           │
│    (e.g., Left lateral position, keep warm, oral fluids │
│     restrictions)                                       │
│ 3. 108 Ambulance Dispatch Prompt                        │
│ 4. Designated 24x7 Emergency Facility Selection         │
│ 5. Emergency Care Episode Created with Severity: RED    │
└─────────────────────────────────────────────────────────┘
```

The emergency record bypasses standard queue prioritization and triggers an instant high-priority badge in the receiving facility doctor dashboard.

---

## 6. Closed-Loop Completion & Post-Referral Feedback
The referral lifecycle is only marked `COMPLETED` when the receiving doctor concludes the consultation:
1. Doctor records clinical assessment and discharge/care plan.
2. System automatically generates:
   - Updated `CareEpisode` summary.
   - Prescriptions & investigation orders.
   - **ASHA Follow-up Task**: Automatically routed to the referring ASHA's dashboard:
     - *"Patient Mrs. Sunita G. completed consultation at SDH Baramati. Prescribed anti-hypertensive. Conduct home BP check on Day 3."*
3. The ASHA conducts the home visit and marks the task complete, closing the clinical loop.
