# JAN-AAROGYA: KNOWN SYSTEM LIMITATIONS & NON-BLOCKING GAPS

This document truthfully details the current limitations of the Jan-Aarogya platform to prevent false assumptions during demonstrations and field deployments.

---

## 1. External Infrastructure Dependencies
- **ABDM / ABHA Integration:** The application validates 14-digit ABHA ID formats and generates mock QR codes. It does **not** possess live production integration with the National Health Authority (NHA) gateway due to requirement of official government sandbox credentials.
- **FHIR R4 Server:** The codebase includes FHIR JSON serializers for Patient, Condition, Observation, and MedicationRequest. It does **not** push bundles to an external HAPI FHIR server.

## 2. Capacity & Hospital Occupancy
- **Reported Capacity vs. Guarantee:** Bed availability is strictly **reported operational data** provided by healthcare staff. It does **not** constitute an automatic bed reservation or guaranteed hospital admission.
- **Freshness Decay:** Reported bed capacity decays over time (Fresh < 30m, Aging 30-120m, Stale > 120m). Rural Indian hospitals do not have automated IoT bed sensors; availability must be confirmed before travel.
- **No Ambulance Dispatch:** The platform identifies ambulance capability at secondary/tertiary facilities; it does **not** provide live CAD (Computer Aided Dispatch) or telemetry tracking of emergency vehicles.

## 3. Physical Hardware Realities
- **Android Text-To-Speech (TTS):** While `voiceService.ts` implements Marathi and Hindi speech synthesizers, speech quality depends on the presence of the Google Speech Recognition & Synthesis engine on the host Android device. On uncertified low-cost ROMs lacking regional voice data, audio falls back or remains silent without crashing.
- **Document Camera Capture:** Camera resolution on devices with < 2GB RAM must be kept under 1280x720 to prevent `OutOfMemoryError` during base64 encoding.

## 4. Conflict Resolution Model
- **Last-Write-Wins (LWW) with Version Checking:** In the event of two health workers editing the same patient demographics or facility capacity concurrently offline, the device synchronizing second with a higher version increments the record. Field-level merging is not implemented for free-text notes.

## 5. Background Execution on Low-End Android
- **OEM Battery Optimizations:** Heavy OEM skins (e.g. Xiaomi MIUI, Oppo ColorOS) terminate long-running background tasks. Jan-Aarogya prioritizes foreground sync upon app resume over unreliable background services.
