# JAN-AAROGYA 13.0: MASTER ARCHITECTURE CONSOLIDATION & FORENSIC AUDIT

**Application**: Jan-Aarogya Rural Healthcare Platform  
**Architecture Classification**: Offline-First Local SQLite WAL + Authoritative Supabase Cloud Sync  
**Version**: 13.0 Consolidated Architecture  
**Status**: VERIFIED & HARDENED  
**Date**: 2026-09-01  

---

## 1. Architectural Foundations & Product Principles

Jan-Aarogya operates under a strict three-tier architecture:
```
           ┌─────────────────────────────┐
           │        SUPABASE CLOUD       │  <- Authoritative Cloud State & Identity
           └──────────────┬──────────────┘
                          │ (HTTPS / WSS / REST)
           ┌──────────────▼──────────────┐
           │     SYNC ENGINE & QUEUE     │  <- 5-Second Singleton Sync Scheduler
           └──────────────┬──────────────┘
                          │ (Atomic Transactions)
           ┌──────────────▼──────────────┐
           │       SQLITE LOCAL WAL      │  <- Fast Local Operational Replica
           └──────────────┬──────────────┘
                          │ (Reactive Subscriptions)
           ┌──────────────▼──────────────┐
           │       ROLE-SPECIFIC UI      │  <- Doctor / ASHA / Patient / Admin
           └─────────────────────────────┘
```

1. **Supabase Cloud**: Authoritative for cloud identity (`auth.users`), staff directory (`public.users`), and shared multi-device clinical state.
2. **SQLite WAL (Local Database)**: Local operational replica. All user interactions (consultations, triage, vitals, referrals, care obligations) write locally first with guaranteed durability.
3. **Synchronization**: Automatic, non-blocking 5-second scheduler running in the foreground when online. The user never needs to understand or trigger manual sync in standard workflows.

---

## 2. Identity Authority Contract

| Entity | Cloud Target | Application Key | Canonical Format | Duplication / Generation Rule |
| :--- | :--- | :--- | :--- | :--- |
| **ASHA** | `auth.users.id` = `public.users.id` | `staff_identifier` | `JA-ASHA-XXXXXX` | Never regenerated on login, hydration, or device change. |
| **Doctor** | `auth.users.id` = `public.users.id` | `staff_identifier` | `JA-DOC-XXXXXX` | Exactly one identity across all authorized devices. |
| **Admin** | `auth.users.id` = `public.users.id` | `staff_identifier` | `JA-ADM-XXX` | Central authority for facility & staff provisioning. |
| **Patient** | `patients.id` (Relational PK) | `patient_identifier` | `JA-THN-XXXXXX` | `patients.id` and `patient_identifier` remain immutable. Never synthesize local duplicates. |
| **Referral** | `referrals.id` (Relational PK) | `referrals.id` | `ref_<timestamp>_<random>` | Immutable ID preserved across all routing and intake steps. |

---

## 3. Canonical Referral Lifecycle & Doctor Direct Intake

The platform enforces a single canonical finite state machine across SQLite, Supabase triggers, and UI action engines:

```
                  ┌──────────────┐
                  │   CREATED    │
                  └──────┬───────┘
                         │
         ┌───────────────┼───────────────┐
         │ (Route)       │ (Direct)      │ (Accept)
         ▼               │               ▼
  ┌──────────────┐       │        ┌──────────────┐
  │    ROUTED    │       │        │   ACCEPTED   │
  └──────┬───────┘       │        └──────┬───────┘
         │ (Direct)      │               │
         ▼               ▼               ▼
  ┌──────────────────────────────────────────────┐
  │               PATIENT_REACHED                │  <- Intake confirmed
  └──────────────────────┬───────────────────────┘
                         │ (Start Consultation)
                         ▼
  ┌──────────────────────────────────────────────┐
  │               IN_CONSULTATION                │
  └──────────────────────┬───────────────────────┘
                         │ (Treatment / Prescription)
                         ▼
  ┌──────────────────────────────────────────────┐
  │                  COMPLETED                   │
  └──────────────────────────────────────────────┘
```

### Direct Intake vs. Administrative Routing:
- **Routing**: Answers *"Which facility has specialized capacity for this patient?"* Records originating ASHA, routing doctor, target facility, and clinical reason.
- **Intake**: Answers *"The patient is physically present in my clinic and I am taking clinical ownership."* Atomically transitions `Created` or `Routed` $\rightarrow$ `Patient Reached` without requiring routing when the patient is already at the facility.

---

## 4. Foreign Key Safe Inbound Hydration Graph

Inbound hydration strictly follows topological dependency tiers:
1. **Tier 0**: `facilities`, `users`, `households`
2. **Tier 1**: `patients`
3. **Tier 2**: `encounters`
4. **Tier 3**: `vitals`, `symptoms`, `risk_assessments`
5. **Tier 4**: `prescriptions`, `referrals`, `diagnostic_orders`, `followups`, `patient_consents`
6. **Tier 5**: `care_gaps`, `referral_status_history`, `clinical_documents`

If an incremental watermark query returns a child whose parent was created earlier outside the watermark window:
- The repository proactively fetches and materializes the parent from Supabase.
- If unresolvable, the child is staged with `BLOCKED_BY_DEPENDENCY` without throwing fatal SQLite FK constraint errors.

---

## 5. 5-Second Automatic Cloud Synchronization Architecture

- Centralized singleton service: [`syncSchedulerService.ts`](file:///c:/SIH/JanAarogya/src/features/sync/services/syncSchedulerService.ts).
- Runs every 5000ms while app is active in foreground.
- Concurrency lock guard drops overlapping ticks if a sync is already executing.
- Automatically pauses on AppState background transition, resumes immediately on active foreground.
- Listens to network connectivity and triggers immediate sync upon reconnection.
