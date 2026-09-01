/**
 * Presentation Layer Error Mapper for Jan-Aarogya.
 * Transforms raw SQLite, Supabase, network, and foreign key errors into safe,
 * user-friendly localized messages without leaking technical identifiers or stack traces.
 */

import { PresentationErrorCategory, SupportedLanguage } from './types';
import { logger } from '../core/logger';

export interface LocalizedUserError {
  title: string;
  message: string;
  category: PresentationErrorCategory;
}

const ERROR_DICTIONARY: Record<
  PresentationErrorCategory,
  Record<SupportedLanguage, { title: string; message: string }>
> = {
  AUTH_INVALID_CREDENTIALS: {
    en: {
      title: 'Authentication Failed',
      message: 'The Patient ID, staff credentials, or PIN entered is incorrect. Please verify and try again.',
    },
    hi: {
      title: 'लॉगिन असफल',
      message: 'दर्ज किया गया मरीज पहचान पत्र (Patient ID) या पिन सही नहीं है। कृपया जाँच कर पुनः प्रयास करें।',
    },
    mr: {
      title: 'लॉगिन अयशस्वी',
      message: 'दाखल केलेला रुग्ण ओळख क्रमांक (Patient ID) किंवा पिन चुकीचा आहे. कृपया तपासून पुन्हा प्रयत्न करा.',
    },
  },
  AUTH_NETWORK_ERROR: {
    en: {
      title: 'Connection Issue',
      message: 'Unable to reach the health server. Please check your internet connection and try again.',
    },
    hi: {
      title: 'नेटवर्क संपर्क त्रुटि',
      message: 'स्वास्थ्य सर्वर से संपर्क नहीं हो सका। कृपया इंटरनेट कनेक्शन जांचें और पुनः प्रयास करें।',
    },
    mr: {
      title: 'इंटरनेट संपर्क त्रुटी',
      message: 'आरोग्य सर्व्हरशी संपर्क होऊ शकला नाही. कृपया इंटरनेट कनेक्शन तपासा आणि पुन्हा प्रयत्न करा.',
    },
  },
  AUTH_ACCOUNT_SUSPENDED: {
    en: {
      title: 'Account Inactive',
      message: 'This account has been deactivated or suspended. Please contact your health administrator.',
    },
    hi: {
      title: 'खाता निष्क्रिय',
      message: 'यह खाता निलंबित या निष्क्रिय कर दिया गया है। कृपया अपने स्वास्थ्य प्रशासक से संपर्क करें।',
    },
    mr: {
      title: 'खाते निष्क्रिय',
      message: 'हे खाते निलंबित किंवा निष्क्रिय केले आहे. कृपया आपल्या आरोग्य प्रशासकाशी संपर्क साधा.',
    },
  },
  AUTH_PATIENT_NOT_FOUND: {
    en: {
      title: 'Patient Not Found',
      message: 'No registered record matches the provided Patient ID or mobile number. Contact your village ASHA worker for enrollment.',
    },
    hi: {
      title: 'मरीज रिकॉर्ड नहीं मिला',
      message: 'इस पहचान पत्र या मोबाइल नंबर से कोई मरीज पंजीकृत नहीं है। नामांकन के लिए अपनी आशा कार्यकर्ता से संपर्क करें।',
    },
    mr: {
      title: 'रुग्ण नोंद सापडली नाही',
      message: 'या ओळख क्रमांकावर कोणताही रुग्ण नोंदणीकृत नाही. नवीन नोंदणीसाठी आपल्या गावच्या आशा सेविकेशी संपर्क साधा.',
    },
  },
  AUTH_INVALID_PIN: {
    en: {
      title: 'Incorrect Security PIN',
      message: 'The 6-digit security PIN is incorrect. For privacy protection, PIN resets are performed in person by your ASHA worker.',
    },
    hi: {
      title: 'गलत सुरक्षा पिन',
      message: 'दर्ज किया गया 6-अंकों का सुरक्षा पिन गलत है। सुरक्षा कारणों से पिन रीसेट आपकी आशा कार्यकर्ता द्वारा किया जाता है।',
    },
    mr: {
      title: 'चुकीचा सुरक्षा पिन',
      message: 'दाखल केलेला 6-अंकी सुरक्षा पिन चुकीचा आहे. सुरक्षेसाठी पिन रीसेट आपल्या आशा सेविकेमार्फत केले जाते.',
    },
  },
  SYNC_OFFLINE: {
    en: {
      title: 'Working Offline',
      message: 'All clinical entries are securely saved locally on this device and will automatically sync when online.',
    },
    hi: {
      title: 'ऑफलाइन मोड',
      message: 'सभी स्वास्थ्य रिकॉर्ड इस फोन में सुरक्षित रूप से दर्ज हो गए हैं और इंटरनेट आने पर स्वतः सिंक हो जाएंगे।',
    },
    mr: {
      title: 'ऑफलाइन कार्य चालू',
      message: 'सर्व आरोग्य नोंदी या फोनमध्ये सुरक्षितपणे जतन झाल्या असून इंटरनेट सुरू होताच आपोआप सिंक होतील.',
    },
  },
  SYNC_TIMEOUT: {
    en: {
      title: 'Sync Delay',
      message: 'Synchronization is taking longer than usual due to slow network. Local records remain secure.',
    },
    hi: {
      title: 'सिंक में देरी',
      message: 'धीमे नेटवर्क के कारण सिंक में समय लग रहा है। फोन में दर्ज सभी रिकॉर्ड सुरक्षित हैं।',
    },
    mr: {
      title: 'सिंक विलंब',
      message: 'कमकुवत इंटरनेटमुळे सिंक होण्यास वेळ लागत आहे. फोनमधील सर्व नोंदी सुरक्षित आहेत.',
    },
  },
  SYNC_CONFLICT_RESOLVED: {
    en: {
      title: 'Records Updated',
      message: 'Latest updates from the hospital and field have been synchronized seamlessly.',
    },
    hi: {
      title: 'रिकॉर्ड अद्यतनित',
      message: 'अस्पताल और क्षेत्र से प्राप्त नवीनतम जानकारी सफलतापूर्वक अपडेट हो गई है।',
    },
    mr: {
      title: 'नोंदी अद्ययावत झाल्या',
      message: 'रुग्णालय आणि कार्यक्षेत्रातील अद्ययावत माहिती यशस्वीरित्या सिंक झाली आहे.',
    },
  },
  SYNC_SERVER_ERROR: {
    en: {
      title: 'Sync Notice',
      message: 'Server synchronization is paused temporarily. Your local records are safe and will sync automatically.',
    },
    hi: {
      title: 'सिंक सूचना',
      message: 'सर्वर सिंक अस्थायी रूप से रुका है। आपकी स्थानीय जानकारी सुरक्षित है और अपने आप सिंक होगी।',
    },
    mr: {
      title: 'सिंक सूचना',
      message: 'सर्व्हर सिंक तात्पुरते थांबले आहे. आपली स्थानिक माहिती सुरक्षित असून आपोआप सिंक होईल.',
    },
  },
  DB_FOREIGN_KEY_PROTECTED: {
    en: {
      title: 'Record Dependency Resolved',
      message: 'Parent clinical records were resolved to protect data continuity and prevent orphaned files.',
    },
    hi: {
      title: 'रिकॉर्ड सुरक्षितता',
      message: 'मरीज का मुख्य रिकॉर्ड सुरक्षित रूप से संरक्षित किया गया है।',
    },
    mr: {
      title: 'माहिती सुरक्षितता',
      message: 'रुग्णाची मूळ नोंद सुरक्षित ठेवली गेली आहे.',
    },
  },
  DB_VALIDATION_ERROR: {
    en: {
      title: 'Missing Required Information',
      message: 'Please complete all required fields before saving.',
    },
    hi: {
      title: 'अपूर्ण जानकारी',
      message: 'कृपया आगे बढ़ने से पहले सभी आवश्यक जानकारी भरें।',
    },
    mr: {
      title: 'अपूर्ण माहिती',
      message: 'कृपया पुढे जाण्यापूर्वी सर्व आवश्यक रकाने भरा.',
    },
  },
  NETWORK_UNAVAILABLE: {
    en: {
      title: 'No Internet Connection',
      message: 'You are currently offline. Local operations remain fully functional.',
    },
    hi: {
      title: 'इंटरनेट उपलब्ध नहीं है',
      message: 'आप इस समय ऑफलाइन हैं। सभी स्थानीय कार्य सामान्य रूप से जारी हैं।',
    },
    mr: {
      title: 'इंटरनेट उपलब्ध नाही',
      message: 'आपण सध्या ऑफलाइन आहात. सर्व स्थानिक कामकाज सुरळीत चालू राहील.',
    },
  },
  GENERIC_ERROR: {
    en: {
      title: 'Notice',
      message: 'An unexpected issue occurred. Your data is protected locally. Please try again.',
    },
    hi: {
      title: 'सूचना',
      message: 'एक अप्रत्याशित समस्या आई है। आपकी जानकारी सुरक्षित है। कृपया पुनः प्रयास करें।',
    },
    mr: {
      title: 'सूचना',
      message: 'काहीतरी अनपेक्षित घडले. आपली माहिती सुरक्षित आहे. कृपया पुन्हा प्रयत्न करा.',
    },
  },
};

/**
 * Classify a raw technical or system error into a presentation error category.
 */
export function classifyError(error: any): PresentationErrorCategory {
  const errStr = String(error?.message || error || '').toLowerCase();

  if (errStr.includes('invalid credentials') || errStr.includes('invalid login credentials')) {
    return 'AUTH_INVALID_CREDENTIALS';
  }
  if (errStr.includes('pin') || errStr.includes('invalid pin') || errStr.includes('pin mismatch')) {
    return 'AUTH_INVALID_PIN';
  }
  if (errStr.includes('patient not found') || errStr.includes('record not found')) {
    return 'AUTH_PATIENT_NOT_FOUND';
  }
  if (errStr.includes('suspended') || errStr.includes('deactivated')) {
    return 'AUTH_ACCOUNT_SUSPENDED';
  }
  if (errStr.includes('foreign key') || errStr.includes('constraint failed')) {
    return 'DB_FOREIGN_KEY_PROTECTED';
  }
  if (errStr.includes('network') || errStr.includes('fetch') || errStr.includes('econnrefused')) {
    return 'NETWORK_UNAVAILABLE';
  }
  if (errStr.includes('timeout')) {
    return 'SYNC_TIMEOUT';
  }
  if (errStr.includes('validation') || errStr.includes('required')) {
    return 'DB_VALIDATION_ERROR';
  }

  return 'GENERIC_ERROR';
}

/**
 * Map any error to a localized, safe user presentation model.
 */
export function mapToPresentationError(
  rawError: any,
  language: SupportedLanguage = 'en'
): LocalizedUserError {
  // Always log raw error for developer observability
  logger.warn('PresentationErrorMapper', 'Mapping internal error for user display', {
    rawError: String(rawError?.message || rawError),
    stack: rawError?.stack,
  });

  const category = classifyError(rawError);
  const localized = ERROR_DICTIONARY[category]?.[language] || ERROR_DICTIONARY.GENERIC_ERROR[language];

  return {
    title: localized.title,
    message: localized.message,
    category,
  };
}
