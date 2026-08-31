# Maharashtra Healthcare Facility Network: Data Coverage & Gaps Registry

This document records the exact geographic and institutional coverage achieved in the initial master reference network, documents the current coverage gaps, and provides the step-by-step ingestion protocol for future official expansion.

---

## 1. Current State of Coverage

The current master dataset incorporates **100% representation across all 36 Maharashtra Districts** across all 6 Administrative Divisions:

* **Tertiary Care & Medical Colleges**: All major Government Medical Colleges & Hospitals (GMCH / DMER institutions) are verified and seeded with sanctioned bed capacities and emergency units.
* **Secondary Care & District Hospitals**: District Civil Hospitals, General Hospitals, and Sub-District Hospitals (SDH 50/100 bed) are cataloged across all districts.
* **Specialized Regional Centers**: Regional Mental Hospitals (Thane, Pune, Nagpur, Chhatrapati Sambhajinagar), Super Specialty Hospitals (Nagpur, Amravati), and Women Hospitals (Cama & Albless) are verified.
* **Aided & Municipal Institutions**: MGIMS Sevagram, KEM Hospital (BMC), and GMC Miraj are modeled with respective ownership tags (`government_aided`, `local_body`).

---

## 2. Documented Data Gaps & Pending Tiers

| Healthcare Tier / Network | Current Ingestion Status | Total Estimated in State | Data Availability Gap | Planned Resolution / Strategy |
| :--- | :--- | :--- | :--- | :--- |
| **Primary Health Centres (PHC)** | Representative Sample Seeded (Karjat, Khandas, Kashele, etc.) | ~1,850 PHCs statewide | Complete block-by-block GIS coordinates and staffing directories are held at Zilla Parishad levels. | Batch import via NHM Maharashtra District Master CSV once authorized. |
| **Sub-Centres & HWCs** | Representative Sample Seeded | ~10,500 Sub-Centres / HWCs | Village-level micro-catchment boundary mappings are currently maintained on physical registers. | Dynamic local registration by ASHAs and ANMs during field onboarding. |
| **Private Empanelled Hospitals (MJPJAY / PMJAY)** | 0 Private records (Zero fake data policy) | ~1,200 Empanelled Private Hospitals | State Health Assurance Society (SHAS) empanelment changes on rolling contractual cycles. | Automated sync with State Health Assurance Society (MJPJAY API). |
| **AYUSH Dispensaries & Hospitals** | Sample Regional Hospitals | ~800 AYUSH facilities | Directorate of AYUSH Maharashtra data directory requires schema normalization. | Normalized import pipeline configured; ready for AYUSH CSV ingestion. |
| **Live Telemetry (Bed & Medicine Feeds)** | Intentionally decoupled (Displays truthful "Not currently available") | Statewide Real-time Telemetry | No unified statewide public WebSocket/REST API for live ward-level bed status exists. | Integration with district hospital HMIS / e-Sushrut APIs as each facility deploys digital ward management. |

---

## 3. Protocol for Future Facility Ingestion

To import new facility batches without compromising data integrity:

1. **Format Input**: Prepare a standard CSV or JSON adhering to `RawFacilityImportRecord` (`src/core/facilityImportPipeline.ts`).
2. **Execute Validation Pipeline**:
   ```bash
   node scripts/ingest_facilities.mjs --input=path/to/batch.csv --source="NHM Maharashtra 2026 Directory"
   ```
3. **Pipeline Invariants Enforced**:
   - Rejects unconfigured districts outside Maharashtra.
   - Quarantines duplicate fingerprints `(normalized_name, district, taluka, type)`.
   - Flags facility code collisions (`MH-...`).
   - Automatically derives 4-tier referral hierarchy level.
   - Stamps immutable provenance metadata (`sourceName`, `importedAt`, `verifiedAt`).
4. **Deploy Seed to SQLite**:
   - `facilityRepository.seedDefaultFacilities()` will automatically upsert verified records into local SQLite storage during application migration.
