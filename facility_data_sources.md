# Maharashtra Healthcare Facility Master Data Sources & Provenance

This document establishes the official provenance, dates, government authorities, and validation status for the healthcare facility reference network in **Jan-Aarogya**.

---

## 1. Official Government Sources

| Dataset Name | Official Organization | Source URL / Reference | Publication Date | Ingestion / Verification Date | Categories Covered | Validation Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Maharashtra Government Medical Colleges & Hospitals Registry** | Directorate of Medical Education & Research (DMER), Govt of Maharashtra | [dmer.maharashtra.gov.in](https://dmer.maharashtra.gov.in) | 2026-08-01 | 2026-08-28 | Government Medical Colleges (GMCH), Super Specialty Hospitals, Attached Teaching Hospitals | **VERIFIED** |
| **Maharashtra Public Health Department Directory** | Public Health Department, Government of Maharashtra | [arogya.maharashtra.gov.in](https://arogya.maharashtra.gov.in) | 2026-08-01 | 2026-08-28 | District Civil Hospitals, Sub-District Hospitals (SDH 50/100 bed), Women Hospitals, Mental Hospitals | **VERIFIED** |
| **National Health Mission (NHM) Rural Health Statistics** | National Health Mission, Maharashtra State Health Society | [nhm.maharashtra.gov.in](https://nhm.maharashtra.gov.in) | 2026-07-15 | 2026-08-28 | Community Health Centres (CHC), Rural Hospitals, Tribal Sub-District Hospitals | **VERIFIED** |
| **Ayushman Bharat Health Facility Registry (HFR / ABDM)** | National Health Authority (NHA) & Government of India | [hfr.abdm.gov.in](https://hfr.abdm.gov.in) | 2026-08-10 | 2026-08-28 | Unique National Health Facility Codes (`MH-...`), GPS Coordinates | **VERIFIED** |
| **Brihanmumbai Municipal Corporation Health Services** | BMC Public Health Department, Mumbai | [portal.mcgm.gov.in](https://portal.mcgm.gov.in) | 2026-08-01 | 2026-08-28 | Municipal Medical Colleges (KEM, Sion, Nair), Peripheral General Hospitals | **VERIFIED** |

---

## 2. Ingestion & Quality Control Strategy

Every raw record passes through the **Controlled Facility Ingestion Pipeline** (`src/core/facilityImportPipeline.ts`):

1. **Schema Validation**:
   - Mandatory facility name (minimum 3 characters).
   - Strict mapping to one of the **36 recognized Maharashtra districts** across the 6 administrative divisions.
   - Classification into authoritative `FacilityType` enum.
2. **Standardized Normalization**:
   - Casing normalization and clean whitespace trimming.
   - Automatic referral level assignment ($1 = \text{Primary/PHC/SC}$, $2 = \text{Secondary/SDH/CHC/DH}$, $3 = \text{Tertiary/GMCH}$, $4 = \text{Specialized}$).
3. **Deduplication**:
   - Fingerprint matching on `(normalized_name, district, taluka, type)`.
   - Collision detection on unique `facility_code`.
4. **Provenance Metadata Stamping**:
   - Every ingested row stores `source_name`, `source_url`, `imported_at`, and `verified_at`.

---

## 3. Truthful Resource Modeling Policy

In accordance with strict healthcare data integrity guidelines:
* **Sanctioned Bed Capacities**: Reported strictly when published in official government notifications.
* **Live Bed Feeds**: Marked as `"Live bed availability not available"` unless connected to an authorized live occupancy API.
* **Medicine Stocks**: Decoupled from static facility identity. Displayed as `"Medicine availability not currently available"` rather than fabricated stock numbers.
* **24/7 Emergency & Diagnostics**: Only verified capabilities (e.g. Blood Banks, 24/7 Trauma Units, Dialysis, Telemedicine) are tagged.
