# Jan-Aarogya — Target System Architecture

**Document Version**: 2.0 (Target Architecture)  
**Status**: Approved Specification  
**Design Philosophy**: Closed-Loop Public-Health Care Coordination without duplicate subsystems  

---

## 1. High-Level Target Architecture

```text
┌────────────────────────────────────────────────────────────────────────┐
│                            USER EXPERIENCE                             │
│                                                                        │
│   Patient              ASHA               Doctor     Chemist   Admin   │
│   (My Care)     (Today's Work / Visits)   (Queue)   (Dispense)         │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│                       CARE COORDINATION DOMAIN                         │
│                                                                        │
│   • Care Episode (The Central Health Continuity Anchor)                │
│   • Care Obligations (Dynamic Patient Action Tracker)                  │
│   • ASHA Tasks (Doctor -> ASHA Closed Loop)                            │
│   • Investigation Coordination (Order -> Collect -> Result -> Review)  │
│   • Situation-Dependent Escalation (Local Care / Review / Referral)    │
│   • Patient Care Summary (What do I do? What did doctor say? What next)│
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│                        EXISTING CORE SERVICES                          │
│                                                                        │
│   • Authentication & Keyring Session Storage (SecureStore)             │
│   • Local SQLite Database & Versioned Migrations (v1–v19)              │
│   • Outbound Sync Queue & Persistent Watermark Pull Engine             │
│   • Deterministic Clinical Risk Engine (riskEngine.ts)                 │
│   • Facility Capability Matching & Availability                        │
│   • Medicine Inventory & Row-Locked Dispensing RPC                     │
│   • Trilingual Localization (i18n) & Clinical TTS (voiceService)       │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
                         5-Second Foreground Sync
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│                         SUPABASE CLOUD BACKEND                         │
│                                                                        │
│   • PostgreSQL Database with Row-Level Security (RLS)                  │
│   • Canonical Identity Chain (auth.users = profiles.id)                │
│   • Storage Buckets (Clinical documents: prescriptions & lab results)  │
│   • Authoritative RPC Functions (dispense_prescription_medicine)       │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Invariant Rules: Zero Duplicate Subsystems

1. **One Canonical Referral Engine**: Do not create a second referral service. Extend `referralRepository` and `referralStateMachine`.
2. **One Canonical Sync Engine**: Do not create a second sync service or introduce Supabase Realtime. Refine `syncEngine.ts`.
3. **One Canonical Prescription System**: Do not create separate prescription copies. Prescriptions, medicine inventory, and dispensing records remain unified through `prescriptionSummaryService`.
4. **One Canonical Patient Record & Timeline**: Encounters, vitals, diagnostics, referrals, and prescriptions all attach to the same patient and care episode.
5. **No Synthetic Parent Records**: If a parent encounter or episode is missing during synchronization, child records enter `DEPENDENCY_BLOCKED` state until the parent arrives.
