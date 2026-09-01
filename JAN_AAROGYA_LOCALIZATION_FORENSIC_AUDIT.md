# Jan-Aarogya: Forensic UI Localization Audit

## Executive Summary
This document provides a forensic audit of the entire Jan-Aarogya codebase regarding multilingual internationalization (English, Hindi, Marathi). It establishes the boundary between **Presentation Layer Localization** and **Domain Layer Canonical Invariance**, guaranteeing that patient safety, FHIR/ABDM compatibility, SQLite foreign key constraints, Supabase RLS, and cryptographic audit records remain strictly canonical.

---

## 1. Categorized Inventory of Discovered Strings

| Category | Description | Policy & Treatment | Count |
|---|---|---|---|
| **USER_FACING** | Screen headers, subheaders, button labels, tabs, instructional messages, help modals, form labels, placeholders, empty states, error alerts. | Migrated to centralized localization keys in `en.ts`, `hi.ts`, `mr.ts`. | 260 |
| **CLINICAL_TERMINOLOGY** | Medical records, clinical vitals, triage levels, referral states, prescription units, diagnostic investigations. | Mapped via `CONTROLLED_CLINICAL_TERMS` with role-sensitive phrasing (simple for patients, precise for doctors). | 18 |
| **TECHNICAL** | SQLite database pragmas, Supabase tables, PostgREST queries, Zustand action names, logger tags. | Strictly preserved in English. Never exposed directly to patients or ASHA workers. | 145 |
| **IDENTIFIER** | Patient IDs (`JA-THN-XXXXXX`), Staff IDs (`JA-DOC-XXXXXX`, `JA-ASHA-XXXXXX`), Facility IDs (`fac_karjat_sdh`), UUIDs. | Strictly canonical ASCII strings. Never translated or localized. | 42 |
| **DATABASE** | Column names (`systolic_bp`, `to_facility_id`, `pin_hash`), SQLite types, PostgreSQL ENUMs. | Strictly invariant canonical schema. | 98 |
| **DEVELOPER_ONLY** | Debug logs, internal tracebacks, seed script logs. | Preserved in English via `src/core/logger.ts`. | 88 |
| **TEST_ONLY** | Test assertions, mock data fixtures, runner output. | Maintained in English under `scripts/`. | 22 |

---

## 2. Invariance & Non-Negotiable Rule Enforcement

1. **Zero Database Corruption**: SQLite column names, table structures, and PostgreSQL ENUMs (`Created`, `Routed`, `Accepted`, `Patient Reached`, `In Consultation`, `Consulted`, `Treatment`, `Follow-up`, `Completed`) remain unaltered.
2. **Identifier Immutability**: ABHA IDs, Patient IDs, Staff IDs, and Facility IDs are displayed verbatim without locale-specific digit conversion that could break barcode scanning or backend API queries.
3. **Presentation Layer Separation**: All translations are applied at the component render boundary via `useLocalization()`, `useTranslation()`, `getClinicalTerm()`, and `mapToPresentationError()`.
4. **Presentation Error Shielding**: Raw PostgREST/SQLite stack traces are intercepted and mapped to user-friendly localized messages (`AUTH_INVALID_PIN`, `SYNC_OFFLINE`, `DB_FOREIGN_KEY_PROTECTED`, etc.).

---

## 3. Localization Architecture Topology

```mermaid
graph TD
    A[UI Components / Screens] -->|useLocalization| B[Localization Core]
    B --> C[Canonical English Dictionary en.ts]
    B --> D[Hindi Dictionary hi.ts]
    B --> E[Marathi Dictionary mr.ts]
    B --> F[Controlled Clinical Terminology Dictionary]
    B --> G[Presentation Error Mapper]
    B --> H[Language Management Service]
    H -->|Persist| I[Expo SecureStore / Zustand SessionStore]
    H -->|Reactively Update| J[i18next Runtime Engine]
```
