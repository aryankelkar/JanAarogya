/**
 * Controlled Clinical Terminology Dictionary for Jan-Aarogya.
 * Enforces unified, canonical translations across Patient, ASHA, Doctor, and Admin interfaces.
 * Provides role-sensitive terms (e.g. simple Hindi/Marathi for patients vs. precise clinical terms for doctors).
 */

import { ClinicalTermDefinition, SupportedLanguage } from './types';
import { UserRole } from '../types/domain';

export const CONTROLLED_CLINICAL_TERMS: Record<string, ClinicalTermDefinition> = {
  // Roles
  ROLE_PATIENT: {
    canonical: 'patient',
    en: 'Patient',
    hi_patient: 'मरीज (नागरिक)',
    hi_doctor: 'Patient (मरीज)',
    mr_patient: 'रुग्ण (नागरिक)',
    mr_doctor: 'Patient (रुग्ण)',
    category: 'role',
  },
  ROLE_ASHA: {
    canonical: 'asha',
    en: 'ASHA Worker',
    hi_patient: 'आशा कार्यकर्ता',
    hi_doctor: 'ASHA Worker (आशा कार्यकर्ता)',
    mr_patient: 'आशा सेविका',
    mr_doctor: 'ASHA Worker (आशा सेविका)',
    category: 'role',
  },
  ROLE_DOCTOR: {
    canonical: 'doctor',
    en: 'Doctor / Medical Officer',
    hi_patient: 'डॉक्टर',
    hi_doctor: 'Medical Officer / Doctor',
    mr_patient: 'डॉक्टर / वैद्यकीय अधिकारी',
    mr_doctor: 'Medical Officer / Doctor',
    category: 'role',
  },
  ROLE_ADMIN: {
    canonical: 'admin',
    en: 'Health Administrator',
    hi_patient: 'स्वास्थ्य प्रशासक',
    hi_doctor: 'System Administrator',
    mr_patient: 'आरोग्य प्रशासक',
    mr_doctor: 'System Administrator',
    category: 'role',
  },
  ROLE_CHEMIST: {
    canonical: 'chemist',
    en: 'Pharmacist / Chemist',
    hi_patient: 'दवा वितरक (फार्मासिस्ट)',
    hi_doctor: 'Pharmacist / Chemist',
    mr_patient: 'औषध निर्माता (फार्मासिस्ट)',
    mr_doctor: 'Pharmacist / Chemist',
    category: 'role',
  },

  // Urgency
  URGENCY_EMERGENCY: {
    canonical: 'emergency',
    en: 'Emergency',
    hi_patient: 'आपातकालीन (तुरंत उपचार)',
    hi_doctor: 'Emergency (आपातकालीन)',
    mr_patient: 'तातडीची मदत (Emergency)',
    mr_doctor: 'Emergency (अतितातडी)',
    category: 'urgency',
  },
  URGENCY_URGENT: {
    canonical: 'urgent',
    en: 'Urgent',
    hi_patient: 'जरूरी (शीघ्र उपचार)',
    hi_doctor: 'Urgent (जरूरी)',
    mr_patient: 'तातडीचे (Urgent)',
    mr_doctor: 'Urgent (तातडीचे)',
    category: 'urgency',
  },
  URGENCY_ROUTINE: {
    canonical: 'routine',
    en: 'Routine',
    hi_patient: 'सामान्य',
    hi_doctor: 'Routine (सामान्य)',
    mr_patient: 'नियमित / सामान्य',
    mr_doctor: 'Routine (नियमित)',
    category: 'urgency',
  },

  // Referral Canonical States
  REFERRAL_STATE_CREATED: {
    canonical: 'Created',
    en: 'Created / New',
    hi_patient: 'रेफरल दर्ज हुआ',
    hi_doctor: 'Created (नवीन रेफरल)',
    mr_patient: 'रेफरल नोंदवले गेले',
    mr_doctor: 'Created (नवीन रेफरल)',
    category: 'referral_state',
  },
  REFERRAL_STATE_ROUTED: {
    canonical: 'Routed',
    en: 'Routed to Facility',
    hi_patient: 'अस्पताल भेजा गया',
    hi_doctor: 'Routed (अस्पताल निर्देशित)',
    mr_patient: 'रुग्णालयात निर्देशित',
    mr_doctor: 'Routed (रुग्णालयात निर्देशित)',
    category: 'referral_state',
  },
  REFERRAL_STATE_ACCEPTED: {
    canonical: 'Accepted',
    en: 'Accepted by Hospital',
    hi_patient: 'अस्पताल द्वारा स्वीकृत',
    hi_doctor: 'Accepted (स्वीकृत)',
    mr_patient: 'रुग्णालयाने स्वीकारले',
    mr_doctor: 'Accepted (स्वीकृत)',
    category: 'referral_state',
  },
  REFERRAL_STATE_PATIENT_REACHED: {
    canonical: 'Patient Reached',
    en: 'Patient Arrived (Intake Confirmed)',
    hi_patient: 'मरीज अस्पताल पहुँचा',
    hi_doctor: 'Patient Reached / Intake Confirmed',
    mr_patient: 'रुग्ण रुग्णालयात पोहोचला (दाखल)',
    mr_doctor: 'Patient Reached / Intake Confirmed',
    category: 'referral_state',
  },
  REFERRAL_STATE_IN_CONSULTATION: {
    canonical: 'In Consultation',
    en: 'In Consultation',
    hi_patient: 'डॉक्टर जांच चालू है',
    hi_doctor: 'In Consultation (परामर्श चालू)',
    mr_patient: 'डॉक्टरांचा सल्ला / तपासणी चालू',
    mr_doctor: 'In Consultation (तपासणी चालू)',
    category: 'referral_state',
  },
  REFERRAL_STATE_CONSULTED: {
    canonical: 'Consulted',
    en: 'Consultation Completed',
    hi_patient: 'डॉक्टर जांच पूर्ण',
    hi_doctor: 'Consultation Completed (जांच पूर्ण)',
    mr_patient: 'वैद्यकीय सल्ला पूर्ण',
    mr_doctor: 'Consultation Completed (सल्ला पूर्ण)',
    category: 'referral_state',
  },
  REFERRAL_STATE_TREATMENT: {
    canonical: 'Treatment',
    en: 'Treatment in Progress',
    hi_patient: 'उपचार चल रहा है',
    hi_doctor: 'Treatment Administered / In Progress',
    mr_patient: 'उपचार चालू आहेत',
    mr_doctor: 'Treatment Administered / In Progress',
    category: 'referral_state',
  },
  REFERRAL_STATE_FOLLOWUP: {
    canonical: 'Follow-up',
    en: 'Follow-up Scheduled',
    hi_patient: 'फॉलो-अप जांच निर्धारित',
    hi_doctor: 'Follow-up Scheduled (फॉलो-अप)',
    mr_patient: 'पुढील तपासणी (Follow-up) नियोजित',
    mr_doctor: 'Follow-up Scheduled (फॉलो-अप)',
    category: 'referral_state',
  },
  REFERRAL_STATE_COMPLETED: {
    canonical: 'Completed',
    en: 'Care Completed',
    hi_patient: 'उपचार व देखभाल पूर्ण',
    hi_doctor: 'Completed / Discharge (उपचार पूर्ण)',
    mr_patient: 'आरोग्य सेवा पूर्ण',
    mr_doctor: 'Completed / Care Concluded',
    category: 'referral_state',
  },

  // Clinical Primitives
  CLINICAL_VITALS: {
    canonical: 'vitals',
    en: 'Vitals & Measurements',
    hi_patient: 'शारीरिक जांच (बीपी, नब्ज, शुगर)',
    hi_doctor: 'Clinical Vitals (रक्तदाब, SpO2, Temp)',
    mr_patient: 'शारीरिक तपासणी (बीपी, नाडी, ऑक्सिजन)',
    mr_doctor: 'Clinical Vitals (रक्तदाब, SpO2, Temp)',
    category: 'clinical_record',
  },
  CLINICAL_PRESCRIPTION: {
    canonical: 'prescription',
    en: 'Prescription (Rx)',
    hi_patient: 'डॉक्टर का पर्चा / दवाइयाँ (Rx)',
    hi_doctor: 'Digital Prescription (Rx)',
    mr_patient: 'डॉक्टरांचे प्रिस्क्रिप्शन / औषधोपचार (Rx)',
    mr_doctor: 'Digital Prescription (Rx)',
    category: 'clinical_record',
  },
  CLINICAL_DIAGNOSTIC: {
    canonical: 'diagnostic',
    en: 'Diagnostic Orders & Lab Tests',
    hi_patient: 'खून व लैब जांच (Lab Tests)',
    hi_doctor: 'Diagnostic Investigation Orders',
    mr_patient: 'प्रयोगशाळा व रक्त तपासणी (Lab Tests)',
    mr_doctor: 'Diagnostic Investigation Orders',
    category: 'clinical_record',
  },
  CLINICAL_CARE_GAP: {
    canonical: 'care_gap',
    en: 'Care Gap / Overdue Action',
    hi_patient: 'छूटी हुई स्वास्थ्य जांच',
    hi_doctor: 'Clinical Care Gap / Protocol Variance',
    mr_patient: 'प्रलंबित आरोग्य तपासणी (Care Gap)',
    mr_doctor: 'Clinical Care Gap / Protocol Variance',
    category: 'clinical_record',
  },
  CLINICAL_NEXT_STEP: {
    canonical: 'next_step',
    en: 'Next Action for Patient',
    hi_patient: 'आपके लिए अगला जरूरी कदम',
    hi_doctor: 'Clinical Next Action / Care Obligation',
    mr_patient: 'तुमची पुढची आवश्यक पायरी',
    mr_doctor: 'Clinical Next Action / Care Obligation',
    category: 'clinical_record',
  },

  // Sync Terminology
  SYNC_ALL_SYNCED: {
    canonical: 'all_synced',
    en: 'All data synchronized',
    hi_patient: 'सभी जानकारी सुरक्षित रूप से सिंक है',
    hi_doctor: 'Cloud sync complete (All changes committed)',
    mr_patient: 'सर्व माहिती सुरक्षितपणे सिंक झाली आहे',
    mr_doctor: 'Cloud sync complete (All changes committed)',
    category: 'sync_state',
  },
  SYNC_WAITING: {
    canonical: 'waiting_to_sync',
    en: 'Changes waiting to sync',
    hi_patient: 'जानकारी सिंक होने की प्रतीक्षा में है',
    hi_doctor: 'Outbound queue pending cloud sync',
    mr_patient: 'माहिती सिंक होण्याची प्रतीक्षा आहे',
    mr_doctor: 'Outbound queue pending cloud sync',
    category: 'sync_state',
  },
  SYNC_OFFLINE_MODE: {
    canonical: 'offline_mode',
    en: 'Working Offline (Local Storage Active)',
    hi_patient: 'ऑफलाइन मोड (जानकारी फोन में सुरक्षित है)',
    hi_doctor: 'Offline Mode (Local SQLite WAL Active)',
    mr_patient: 'ऑफलाइन मोड (माहिती फोनमध्ये सुरक्षित आहे)',
    mr_doctor: 'Offline Mode (Local SQLite WAL Active)',
    category: 'sync_state',
  },

  // Pharmacy Dispensing Terms
  DISPENSING_PENDING: {
    canonical: 'PENDING',
    en: 'Pending Dispensation',
    hi_patient: 'दवा वितरण बाकी है',
    hi_doctor: 'Pending Dispensation',
    mr_patient: 'औषध मिळणे बाकी आहे',
    mr_doctor: 'Pending Dispensation',
    category: 'dispensing',
  },
  DISPENSING_PARTIALLY_DISPENSED: {
    canonical: 'PARTIALLY_DISPENSED',
    en: 'Partially Dispensed',
    hi_patient: 'कुछ दवाएं दी गईं',
    hi_doctor: 'Partially Dispensed',
    mr_patient: 'काही औषधे दिली गेली',
    mr_doctor: 'Partially Dispensed',
    category: 'dispensing',
  },
  DISPENSING_COMPLETED: {
    canonical: 'DISPENSED',
    en: 'Fully Dispensed',
    hi_patient: 'दवा प्राप्त हो गई',
    hi_doctor: 'Dispensed / Fulfilled',
    mr_patient: 'औषधे प्राप्त झाली',
    mr_doctor: 'Dispensed / Fulfilled',
    category: 'dispensing',
  },
  DISPENSING_UNAVAILABLE: {
    canonical: 'UNAVAILABLE',
    en: 'Medicine Out of Stock',
    hi_patient: 'अस्पताल में दवा उपलब्ध नहीं',
    hi_doctor: 'Out of Stock (Facility Unavailable)',
    mr_patient: 'रुग्णालयात औषध उपलब्ध नाही',
    mr_doctor: 'Out of Stock (Facility Unavailable)',
    category: 'dispensing',
  },
  STOCK_AVAILABLE: {
    canonical: 'AVAILABLE',
    en: 'In Stock',
    hi_patient: 'उपलब्ध',
    hi_doctor: 'In Stock (Optimal)',
    mr_patient: 'उपलब्ध',
    mr_doctor: 'In Stock (Optimal)',
    category: 'stock',
  },
  STOCK_LOW: {
    canonical: 'LOW_STOCK',
    en: 'Low Stock Alert',
    hi_patient: 'कम स्टॉक',
    hi_doctor: 'Low Stock Threshold Reached',
    mr_patient: 'कमी साठा सूचना',
    mr_doctor: 'Low Stock Threshold Reached',
    category: 'stock',
  },
  STOCK_OUT_OF_STOCK: {
    canonical: 'OUT_OF_STOCK',
    en: 'Out of Stock',
    hi_patient: 'स्टॉक समाप्त',
    hi_doctor: 'Out of Stock',
    mr_patient: 'साठा संपला',
    mr_doctor: 'Out of Stock',
    category: 'stock',
  },
};

/**
 * Helper to resolve controlled clinical terminology based on language and role.
 */
export function getClinicalTerm(
  termKey: string,
  language: SupportedLanguage = 'en',
  role: UserRole = 'patient'
): string {
  const term = CONTROLLED_CLINICAL_TERMS[termKey];
  if (!term) return termKey;

  if (language === 'en') {
    return term.en;
  }

  if (language === 'hi') {
    return role === 'doctor' || role === 'admin' ? term.hi_doctor : term.hi_patient;
  }

  if (language === 'mr') {
    return role === 'doctor' || role === 'admin' ? term.mr_doctor : term.mr_patient;
  }

  return term.en;
}
