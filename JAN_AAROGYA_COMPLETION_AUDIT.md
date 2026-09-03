# JAN-AAROGYA COMPLETION AUDIT & ARCHITECTURAL BASELINE
**Date:** September 3, 2026  
**Auditor:** Principal Engineer  
**Codebase Root:** `c:\SIH\JanAarogya`  
**Tech Stack:** React Native / Expo SDK 54 | TypeScript 5.9 | expo-sqlite 16.0 | Supabase PostgreSQL + Auth | Zustand  

---

## 1. CURRENT ARCHITECTURAL BASELINE

- **Local SQLite:** Authoritative offline clinical replica with WAL mode, foreign keys, ACID transactions via `withTransaction`, and outbox staging in `sync_queue`.
- **Supabase:** Authoritative cross-device cloud synchronization layer with PostgreSQL RLS, GoTrue Auth for staff, and private Supabase Storage buckets for clinical documents.
- **Sync Engine:** Bidirectional, topological priority ordering (parents before children), persistent inbound timestamp watermarks, exponential backoff, conflict quarantine, and canonical sync-state queries.

---

## 2. CONFIRMED WORKING COMPONENTS

1. **Staff Online Authentication:** Supabase Auth (`supabase.auth.signInWithPassword`) is authoritative when online.
2. **Staff Offline Continuity:** Seamless fallback to cached SQLite profiles using deterministic staff directory mapping without online bypass.
3. **Patient PIN Security:** 1000-round salted SHA-256 hash stretching, 15-minute lockout after 5 failed attempts, zero plaintext PIN storage.
4. **Clinical Triage & Risk Engine:** Deterministic evaluation of physiological vital signs and emergency red flags into 4 clinical tiers (emergency, high, moderate, low).
5. **Referral State Machine:** 6 canonical states (CREATED -> ROUTED -> ACCEPTED -> PATIENT_REACHED -> IN_CONSULTATION -> COMPLETED), preserving originating ASHA attribution and supporting direct doctor intake.
6. **Care Obligation & Next Step Engine:** Single primary NextStep resolution separating clinical urgency from operational delay.
7. **Atomic Pharmacy Dispensing:** Offline inventory debiting, immutable transaction ledger (`medicine_stock_transactions`), and idempotency protection.
8. **Canonical Sync State:** Single-query sync state calculation eliminating UI header vs modal counter discrepancies.
9. **Multilingual Support:** Complete dictionary coverage for English, Hindi, and Marathi.

---

## 3. CONFIRMED DEFECTS & ARCHITECTURAL GAPS

1. **[P0 Defect] Schema Drift for users vs profiles:**
   - Git migrations define `public.profiles`.
   - Runtime code queries `public.users`.
   - Live Supabase has `public.users` manually provisioned, but it lacks `staff_identifier`, `facility_id`, etc.
   - Solution: Create an updatable PostgreSQL compatibility VIEW `public.users` over `public.profiles` with INSTEAD OF triggers.
2. **[P0 Defect] Missing Cloud Migration for clinical_documents:**
   - Exists in live DB and SQLite, but absent in `supabase/migrations/` in git.
3. **[P1 Defect] Missing Cloud Tables for Diagnostics:**
   - `diagnostic_orders`, `diagnostic_tests`, and `facility_diagnostics` exist locally in SQLite, but return PGRST205 on cloud Supabase.
4. **[P1 Defect] Missing Cloud Table for Appointments:**
   - `appointments` exists in SQLite and `appointmentRepository.ts`, but does not exist in Supabase and lacks an explicit sync pull/push serializer.

---

## 4. SCHEMA PARITY MATRIX

| Table Name | Local SQLite | Git SQL Migrations | Live Supabase | Parity Status | Required Action |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `patients` | Yes | Yes | Yes | MATCH | None |
| `encounters` | Yes | Yes | Yes | MATCH | None |
| `vitals` | Yes | Yes | Yes | MATCH | None |
| `symptoms` | Yes | Yes | Yes | MATCH | None |
| `risk_assessments` | Yes | Yes | Yes | MATCH | None |
| `prescriptions` | Yes | Yes | Yes | MATCH | None |
| `referrals` | Yes | Yes | Yes | MATCH | None |
| `referral_status_history` | Yes | Yes | Yes | MATCH | None |
| `medicines` | Yes | Yes | Yes | MATCH | None |
| `facility_medicines` | Yes | Yes | Yes | MATCH | None |
| `medicine_stock_transactions` | Yes | Yes | Yes | MATCH | None |
| `dispensing_records` | Yes | Yes | Yes | MATCH | None |
| `followups` | Yes | Yes | Yes | MATCH | None |
| `care_gaps` | Yes | Yes | Yes | MATCH | None |
| `profiles` | Yes | Yes | Yes | MATCH | Canonical table |
| `users` | No | No | Partial View | DRIFT | Add compatibility VIEW over profiles |
| `clinical_documents` | Yes | No | Yes | DRIFT | Add to git migration & schema.sql |
| `diagnostic_tests` | Yes | No | Missing (PGRST205) | DEFECT | Provision on cloud with RLS |
| `facility_diagnostics` | Yes | No | Missing (PGRST205) | DEFECT | Provision on cloud with RLS |
| `diagnostic_orders` | Yes | No | Missing (PGRST205) | DEFECT | Provision on cloud with RLS |
| `appointments` | Yes | No | Missing (PGRST205) | DEFECT | Provision on cloud with RLS |

---

## 5. LOCAL-VS-REMOTE TABLE MATRIX

| Entity | Storage Scope | Rationale |
| :--- | :--- | :--- |
| `care_obligations` | Intentionally Local | Dynamically derived from clinical evidence on device. |
| `consultation_drafts` | Intentionally Local | Ephemeral clinical notes before consultation sign-off. |
| `sync_queue` / `metadata` | Intentionally Local | Device-private outbox and watermark tracking. |
| `audit_events` | Intentionally Local | Device audit log; synchronized on compliance audit. |
| `notifications_reminders` | Intentionally Local | Native OS alarms and device reminders. |
| `diagnostic_orders` | Remote Required | Cross-facility lab referral coordination. |
| `appointments` | Remote Required | Cross-device OPD scheduling and queue management. |

---

## 6. RECOMMENDED IMPLEMENTATION ORDER

1. **Phase 1:** Git <-> Supabase Schema Parity (Migration 0004 for users view, clinical_documents, storage).
2. **Phase 2:** Cloud Diagnostics & Appointments (Migration 0005 for diagnostic tables & appointments).
3. **Phase 3:** Sync Engine Hardening (appointments serializer, inbound pull, explicit schema allowlists).
4. **Phase 4:** Multi-Device Cross-Role Care Loop Validation (ASHA -> Doctor -> Chemist -> Patient).
5. **Phase 5:** Diagnostic Closed Loop & Appointment Loop.
6. **Phase 6:** Doctor Pharmacy Stock Visibility & Mobile Hardening.
