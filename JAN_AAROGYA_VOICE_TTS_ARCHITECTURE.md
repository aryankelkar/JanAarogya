# Jan-Aarogya: Centralized Voice & TTS Architecture

## 1. Architectural Overview
Jan-Aarogya integrates on-device Text-to-Speech (TTS) audio narration to support low-literacy rural patients, elderly citizens, and field ASHA workers.

```mermaid
graph TD
    A[UI Component / Screen] -->|tap AudioGuidanceButton| B[voiceService.speak]
    B --> C[Derive Active Language from languageService]
    C -->|en -> en-IN| D[Expo Speech / Web SpeechSynthesis]
    C -->|hi -> hi-IN| D
    C -->|mr -> mr-IN| D
    B --> E[prepareClinicalSpeechText Phonetic Filter]
    E --> F[Expand BP / Units & Strip UUIDs]
    F --> D
    D --> G[Acoustic Playback]
```

---

## 2. Core Service Capabilities (`src/services/voiceService.ts`)

1. **Locale-Aware Audio Dispatch**:
   - English $\rightarrow$ `en-IN`
   - Hindi $\rightarrow$ `hi-IN`
   - Marathi $\rightarrow$ `mr-IN`
2. **Overlap Prevention**:
   - Inbound `speak()` requests automatically cancel any in-flight utterance.
3. **Availability & Graceful Degradation**:
   - `checkVoiceAvailability()` checks installed device speech packs. If a regional voice is unavailable, the application gracefully alerts the user without halting clinical workflows.
4. **Clinical Acoustic Phonetics**:
   - Raw measurements (`BP: 120/80 mmHg`) are acoustically expanded into natural spoken sentences.
   - Long hexadecimal UUIDs and database tokens are stripped from speech.
5. **Speech Control**:
   - Immediate cancellation via `stop()`, state polling via `isSpeaking()`, and user toggle via `setVoiceEnabled()`.
