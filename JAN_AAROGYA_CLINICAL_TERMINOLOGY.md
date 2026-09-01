# Jan-Aarogya: Controlled Clinical Terminology Specification

## Overview
To prevent divergent translations of life-critical medical concepts, Jan-Aarogya enforces a controlled terminology dictionary. The dictionary supports **Role-Sensitive Phrasing**, allowing patients to receive clear, reassuring language while clinicians retain standard medical English paired with regional translations.

---

## Controlled Clinical Dictionary

| Concept Key | Canonical Value | English (Canonical) | Hindi (Patient / Citizen) | Hindi (Doctor / Clinician) | Marathi (Patient / Citizen) | Marathi (Doctor / Clinician) |
|---|---|---|---|---|---|---|
| `ROLE_PATIENT` | `patient` | Patient | मरीज (नागरिक) | Patient (मरीज) | रुग्ण (नागरिक) | Patient (रुग्ण) |
| `ROLE_ASHA` | `asha` | ASHA Worker | आशा कार्यकर्ता | ASHA Worker (आशा कार्यकर्ता) | आशा सेविका | ASHA Worker (आशा सेविका) |
| `ROLE_DOCTOR` | `doctor` | Doctor / Medical Officer | डॉक्टर | Medical Officer / Doctor | डॉक्टर / वैद्यकीय अधिकारी | Medical Officer / Doctor |
| `ROLE_ADMIN` | `admin` | Administrator | स्वास्थ्य प्रशासक | System Administrator | आरोग्य प्रशासक | System Administrator |
| `URGENCY_EMERGENCY` | `emergency` | Emergency | आपातकालीन (तुरंत उपचार) | Emergency (आपातकालीन) | तातडीची मदत (Emergency) | Emergency (अतितातडी) |
| `URGENCY_URGENT` | `urgent` | Urgent | जरूरी (शीघ्र उपचार) | Urgent (जरूरी) | तातडीचे (Urgent) | Urgent (तातडीचे) |
| `URGENCY_ROUTINE` | `routine` | Routine | सामान्य | Routine (सामान्य) | नियमित / सामान्य | Routine (नियमित) |
| `REFERRAL_STATE_CREATED` | `Created` | Created / New | रेफरल दर्ज हुआ | Created (नवीन रेफरल) | रेफरल नोंदवले गेले | Created (नवीन रेफरल) |
| `REFERRAL_STATE_ROUTED` | `Routed` | Routed to Facility | अस्पताल भेजा गया | Routed (अस्पताल निर्देशित) | रुग्णालयात निर्देशित | Routed (रुग्णालयात निर्देशित) |
| `REFERRAL_STATE_ACCEPTED` | `Accepted` | Accepted by Hospital | अस्पताल द्वारा स्वीकृत | Accepted (स्वीकृत) | रुग्णालयाने स्वीकारले | Accepted (स्वीकृत) |
| `REFERRAL_STATE_PATIENT_REACHED` | `Patient Reached` | Patient Arrived (Intake Confirmed) | मरीज अस्पताल पहुँचा | Patient Reached / Intake Confirmed | रुग्ण रुग्णालयात पोहोचला (दाखल) | Patient Reached / Intake Confirmed |
| `REFERRAL_STATE_IN_CONSULTATION` | `In Consultation` | In Consultation | डॉक्टर जांच चालू है | In Consultation (परामर्श चालू) | डॉक्टरांचा सल्ला / तपासणी चालू | In Consultation (तपासणी चालू) |
| `REFERRAL_STATE_CONSULTED` | `Consulted` | Consultation Completed | डॉक्टर जांच पूर्ण | Consultation Completed (जांच पूर्ण) | वैद्यकीय सल्ला पूर्ण | Consultation Completed (सल्ला पूर्ण) |
| `REFERRAL_STATE_TREATMENT` | `Treatment` | Treatment in Progress | उपचार चल रहा है | Treatment Administered / In Progress | उपचार चालू आहेत | Treatment Administered / In Progress |
| `REFERRAL_STATE_FOLLOWUP` | `Follow-up` | Follow-up Scheduled | फॉलो-अप जांच निर्धारित | Follow-up Scheduled (फॉलो-अप) | पुढील तपासणी (Follow-up) नियोजित | Follow-up Scheduled (फॉलो-अप) |
| `REFERRAL_STATE_COMPLETED` | `Completed` | Care Completed | उपचार व देखभाल पूर्ण | Completed / Discharge (उपचार पूर्ण) | आरोग्य सेवा पूर्ण | Completed / Care Concluded |
| `CLINICAL_PRESCRIPTION` | `prescription` | Prescription (Rx) | डॉक्टर का पर्चा / दवाइयाँ (Rx) | Digital Prescription (Rx) | डॉक्टरांचे प्रिस्क्रिप्शन / औषधोपचार (Rx) | Digital Prescription (Rx) |
| `CLINICAL_DIAGNOSTIC` | `diagnostic` | Diagnostic Orders | खून व लैब जांच (Lab Tests) | Diagnostic Investigation Orders | प्रयोगशाळा व रक्त तपासणी (Lab Tests) | Diagnostic Investigation Orders |
| `SYNC_ALL_SYNCED` | `all_synced` | All data synchronized | सभी जानकारी सुरक्षित रूप से सिंक है | Cloud sync complete | सर्व माहिती सुरक्षितपणे सिंक झाली आहे | Cloud sync complete |

---

## Technical Invariance Guarantees
1. **Medical Abbreviations Preserved**: Standard units such as `Rx`, `mmHg`, `SpO2`, `bpm`, `°F`, and `mg/dL` are intentionally retained in all languages.
2. **Deterministic Lookups**: Calls to `getClinicalTerm(key, lang, role)` guarantee $O(1)$ constant-time lookup from static bundles.
