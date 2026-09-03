# JAN-AAROGYA: CAPACITY-AWARE CLOSED-LOOP REFERRAL & FACILITY NAVIGATION

## 1. Product Philosophy
Jan-Aarogya is **not** a hospital directory, a bed reservation system, or an ambulance dispatch tool. It is a **rural healthcare continuity and care coordination platform**.

The Capacity-Aware Referral layer solves the critical rural healthcare failure mode: **blind referrals to facilities lacking required capabilities or experiencing severe resource saturation**.

```
Community / Primary Intake (ASHA / PHC)
        ↓
Clinical Assessment & Triage
        ↓
Structured Care Need (Operational Abstraction)
        ↓
Facility Capability Matching (Services, Specialties, Bed Types, Resources)
        ↓
Reported Operational Capacity (General Beds, ICU, Emergency)
        ↓
Freshness & Confidence (Fresh < 30m, Aging 30-120m, Stale > 120m, Unknown)
        ↓
Distance & Accessibility (Straight-line km where verified coordinates exist)
        ↓
Explainable Facility Ranking & Recommendation
        ↓
Human Selection (ASHA Worker / Medical Officer)
        ↓
Referral Routing (linked to care_need_id)
        ↓
Facility Acceptance or Clinical Redirect (FSM preserved)
        ↓
Patient Arrival & Direct Intake
        ↓
Consultation, Prescription & Dispensing
        ↓
Follow-Up & Care Completion
```

---

## 2. Core Entities & Database Design

### A. Stable Facility Master (`facilities`)
Maintains immutable geographical, administrative, and provenance identity:
- `id`, `name`, `type`, `ownership`, `district`, `taluka`, `block`, `address`, `latitude`, `longitude`, `phone`, `source_name`, `source_url`, `verified_at`.
- Constantly fluctuating operational metrics are strictly excluded from this table.

### B. Normalized Facility Capabilities (`facility_capabilities`)
Models clinical services, specialties, equipment, and bed types:
- `facility_id`, `capability_type` (`SERVICE`, `RESOURCE`, `DIAGNOSTIC`, `SPECIALTY`, `BED_TYPE`, `EMERGENCY`), `capability_code`, `available`.

### C. Operational Reported Capacity (`facility_capacity`)
Models reported bed availability with mandatory timestamps:
- `facility_id`, `capacity_type` (`GENERAL_BED`, `ICU_BED`, `EMERGENCY_CAPACITY`, `OXYGEN_BED`), `total`, `occupied`, `reserved`, `blocked`, `reported_available`, `status`, `receiving_status`, `reported_at`, `reported_by`, `source`.

### D. Capacity Updates Audit Ledger (`facility_capacity_updates`)
Immutable operational history:
- `facility_id`, `capacity_type`, `previous_value`, `new_value`, `reported_by`, `reported_at`, `source`.

### E. Structured Care Need (`care_needs`)
Operational abstraction describing required care:
- `patient_id`, `encounter_id`, `referral_id`, `urgency`, `care_level`, `required_service`, `required_specialty`, `inpatient_required`, `required_bed_type`, `oxygen_required`, `ventilator_required`, `dialysis_required`, `emergency_required`, `diagnostic_requirements`.

---

## 3. Freshness & Confidence Model

Hospital capacity reports decay over time. The system categorizes timestamps into 4 explicit tiers:
- **FRESH** (`< 30 minutes`): High confidence; displayed as `"Updated 18 min ago"`.
- **AGING** (`30 – 120 minutes`): Moderate confidence; displayed as `"Updated 1 hr 15 min ago"` with aging warning.
- **STALE** (`> 120 minutes`): Low confidence; displayed as `"Updated 3 hr ago"` with warning to confirm before travel.
- **UNKNOWN**: Missing report; displayed as `"Availability unavailable"`.

> [!IMPORTANT]
> **Unknown != Available**: Missing capacity is never treated as 0 or available. It generates an explicit clinical warning.

---

## 4. Deterministic Facility Matching Algorithm

Facility matching is strictly deterministic, rule-based, and human-reviewable. LLMs are prohibited from autonomously choosing destination hospitals.

**Priority Order:**
1. **Emergency Capability**: Verified emergency unit when clinical urgency is emergency.
2. **Required Service Match**: Matching general inpatient, maternity, ICU, etc.
3. **Required Specialty Match**: Medicine, surgery, pediatrics, gynecology, orthopedics.
4. **Required Resources**: Medical oxygen, ventilator, dialysis.
5. **Required Bed Type**: General bed, ICU bed, oxygen bed.
6. **Receiving Status**: `ACCEPTING` > `LIMITED` > `UNKNOWN` > `NOT_ACCEPTING`.
7. **Capacity Freshness & Confidence**: `FRESH` > `AGING` > `STALE` > `UNKNOWN`.
8. **Geographic Distance**: Closer facilities rank higher among clinically equivalent candidates.

**Clinical Capability Outranks Physical Distance:**
A hospital 14 km away with verified emergency, specialist, oxygen, and fresh bed capacity will always outrank an incapable primary clinic 2 km away.

---

## 5. Referral Lifecycle & Redirect Flow

The existing 6-state canonical FSM (`CREATED` -> `ROUTED` -> `ACCEPTED` -> `PATIENT_REACHED` -> `IN_CONSULTATION` -> `COMPLETED`) is fully preserved.

- **Acceptance:** When receiving facility staff confirms readiness, referral updates to `ACCEPTED`, recording `accepted_by` and `accepted_at`.
- **Redirect:** If a receiving facility experiences sudden resource depletion (e.g. oxygen failure), the facility triggers **Redirect**:
  - `status` returns to `Routed` addressed to an alternative matched facility.
  - `to_facility_id` and `to_facility` are updated.
  - `redirected_by`, `redirected_at`, and `redirect_reason` are recorded.
  - **Originating ASHA identity (`created_by`) and original referral ID are strictly immutable.**
- **Direct Doctor Intake:** If a patient arrives directly before administrative acceptance, direct intake (`CREATED` -> `PATIENT_REACHED`) remains 100% valid.

---

## 6. Offline & Sync Reliability

1. **Local SQLite Execution:** Facilities, capabilities, last-known capacities, Care Needs, and referral actions are executed locally in SQLite WAL mode.
2. **Topological Order:** `care_needs` (weight 28) syncs before `referrals` (weight 40).
3. **Serializer Allowlists:** `syncEngine.ts` enforces strict column allowlists for `care_needs`, `facility_capabilities`, `facility_capacity`, and `referrals`, stripping transient UI state.
4. **Inbound Watermarks:** Cloud updates hydrate locally via `careNeedRepository.applyRemoteUpdate()`, `facilityCapabilityRepository.applyRemoteUpdate()`, and `facilityCapacityRepository.applyRemoteUpdate()`.
