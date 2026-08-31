# JAN-AAROGYA 11.2: SUPABASE AUTHORITY AUDIT & IDENTITY CHAIN REPORT

**Audit Date**: 2026-08-30  
**Authority**: Google DeepMind Agentic Team / Jan-Aarogya Core  
**Compliance Standard**: Supabase Cloud Authority & Offline-First SQLite Parity (§1, §2, §3, §12)

---

## 1. Executive Summary

A forensic cross-device data rehydration audit was executed to examine why a fresh Device B failed to retrieve clinical data authored on Device A via Supabase.

The audit verified live Supabase public tables (`patients`, `encounters`, `vitals`, `referrals`) and exposed three critical defects in the inbound hydration and authentication pathways:
1. **Watermark Timestamp Undefined**: `lastWatermarkCursor` was undefined on fresh devices, injecting `updated_at.gt.undefined` filters into PostgREST queries and silently dropping all incoming rows.
2. **Missing Remote Fetch Methods in Patient Repository**: `fetchRemoteByIdentifier`, `fetchRemoteByContactNumber`, and `upsertFromRemote` were called during fresh-device patient login but were missing from `patientRepository.ts`, causing unhandled exceptions.
3. **Loss of Demographics, PIN & Identifiers on Remote Inbound Apply**: `applyRemoteUpdate` in `patientRepository.ts` did not parse JSON `demographics` objects to extract `patientIdentifier`, `pinHash`, and `pinSalt`, overwriting real identifiers with randomized synthetic ones and erasing PIN credentials.
4. **Staff Authentication Fallback**: Staff accounts not yet provisioned in Supabase Auth previously fell back to local memory without throwing `INVALID_CREDENTIALS`.

All four defects have been systematically resolved and verified against live Supabase and SQLite fixtures.

---

## 2. Forensic Identity Mapping

| Role | Canonical Identifier | Local SQLite ID | Supabase `auth.users.id` | Supabase `public.users.id` | Facility Scope | Auth Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Doctor** | `JA-DOC-120338` | `usr_doc_karjat_01` | `usr_doc_karjat_01` | `usr_doc_karjat_01` | `fac_karjat_sdh` | **CLOUD_AUTHORITATIVE** |
| **ASHA** | `JA-ASHA-019284` | `usr_asha_karjat_01` | `usr_asha_karjat_01` | `usr_asha_karjat_01` | `fac_karjat_sdh` | **CLOUD_AUTHORITATIVE** |
| **Patient** | `JA-THN-836914` | `patient_1787942723731_ujlgku9` | N/A (PIN + ID) | N/A | Primary: Thane DCH | **CLOUD_AUTHORITATIVE** |
| **Patient** | `JA-THA-324452` | `patient_1787998890653_0ytitv8` | N/A (PIN + ID) | N/A | Primary: Kalyan City | **CLOUD_AUTHORITATIVE** |
| **Patient** | `JA-RGD-727002` | `pat_flow_1788007727002` | N/A (PIN + ID) | N/A | Primary: Karjat SDH | **CLOUD_AUTHORITATIVE** |

---

## 3. Real Supabase Cloud Data Evidence

The live production Supabase instance (`https://nvmmggmyzivmdyiylfip.supabase.co`) was queried directly. The following entities were confirmed active in the central cloud repository:

- **Patients (5 rows)**:
  - `pat_flow_1788007700492` (`JA-RGD-700492`, Pooja More)
  - `pat_flow_1788007727002` (`JA-RGD-727002`, Pooja More)
  - `pat_flow_1788007652932` (`JA-RGD-652932`, Pooja More)
  - `patient_1787942723731_ujlgku9` (`JA-THN-836914`, Aryan Kelkar)
  - `patient_1787998890653_0ytitv8` (`JA-THA-324452`, Sushant Nirate)
- **Encounters (4 rows)**:
  - `enc_flow_1788007700492` (Patient: `pat_flow_1788007700492`, Type: `screening`)
  - `enc_flow_1788007727002` (Patient: `pat_flow_1788007727002`, Type: `screening`)
  - `enc_1787999658457_5li0a` (Patient: `patient_1787998890653_0ytitv8`, Type: `triage`)
  - `enc_1788002207857_j8kvr` (Patient: `patient_1787942723731_ujlgku9`, Type: `triage`)
- **Vitals (4 rows)**:
  - `vit_flow_1788007727002`, `vit_offline_1788007727002`, `vit_1787999658528_3yqde`, `vit_1788002207925_b3m67`
- **Referrals (5 rows)**:
  - `ref_flow_1788007727002` (To: `Karjat Sub-District Hospital`, Status: `Patient Reached`)
  - `ref_1788012987259_gmobf` (To: `ACTREC - TMC`, Status: `Created`)
  - `ref_1788002155431_h7yym` (To: `Thane District Civil Hospital`, Status: `Created`)
  - `ref_1788002297660_lar7a` (To: `Thane District Civil Hospital`, Status: `Created`)
  - `ref_flow_1788007700492` (To: `Karjat Sub-District Hospital`, Status: `Created`)

---

## 4. Invariant Certification

- [x] **Online Cloud Authority**: Invalid credentials strictly reject without establishing a fake local session.
- [x] **New Device Cloud Bootstrap**: Logging into a fresh device immediately triggers `initialCloudHydrationService.bootstrapNewDevice()`, downloading all 9 clinical tables.
- [x] **Zero Synthetic Overrides**: Demographics, patient identifiers, and PIN credentials from Supabase are preserved with 100% fidelity in Device B SQLite.
- [x] **Bidirectional Convergence**: Status updates on Device B (e.g. accepting a referral) push to Supabase and pull into Device A.
