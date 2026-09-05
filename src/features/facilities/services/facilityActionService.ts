/**
 * Role-Aware Facility Action & Navigation Adapter.
 *
 * Implements strict role-driven action dispatching:
 *   - PATIENT: VIEW_FACILITY, CALL, DIRECTIONS (Never invokes CreateReferral)
 *   - ASHA: VIEW_FACILITY, CALL, DIRECTIONS, ROUTE_REFERRAL (routes to CreateReferralDetail)
 *   - DOCTOR: VIEW_FACILITY, CALL, DIRECTIONS, ROUTE_REFERRAL (routes to Doctor referral workspace)
 *   - CHEMIST: VIEW_FACILITY, CALL, DIRECTIONS (No referral creation actions)
 *
 * Eliminates "NAVIGATE CreateReferral was not handled by any navigator" crashes completely.
 * Aligned with Architectural Refinements #7, #8, #9, #10.
 */

import { Linking, Alert } from 'react-native';
import { Facility, FacilityMatchCandidate, Patient, UserRole, FacilityActionType } from '../../../types/domain';
import { logger } from '../../../core/logger';

export interface RouteFacilityActionParams {
  role?: UserRole;
  action: FacilityActionType;
  navigation: any;
  facility: Facility;
  candidate?: FacilityMatchCandidate | null;
  patient?: Patient | null;
  careNeedId?: string;
  onSelectFacility?: (facilityId: string, facilityName: string, careNeedId?: string) => void;
}

export const CAPABILITY_DISPLAY_NAMES: Record<string, string> = {
  GENERAL_MEDICINE: 'General Medicine',
  GENERAL_WARD_BED: 'General Ward Bed',
  GENERAL_BED: 'General Ward Bed',
  OXYGEN_BED: 'Oxygen Supported Bed',
  ICU_BED: 'Intensive Care Unit (ICU)',
  MATERNITY_BED: 'Maternity Ward Bed',
  PEDIATRIC_BED: 'Pediatric Care Bed',
  LABORATORY: 'Clinical Laboratory',
  XRAY: 'Digital X-Ray',
  ULTRASOUND: 'Ultrasound Sonography',
  ECG: '12-Lead ECG',
  OXYGEN: 'Medical Oxygen Supply',
  AMBULANCE: 'Ambulance Service',
  VENTILATOR: 'Invasive Ventilator',
  DIALYSIS: 'Hemodialysis Unit',
  BLOOD_BANK: 'Blood Storage / Bank',
  EMERGENCY: '24/7 Emergency Care',
  MATERNITY: 'Maternity & Delivery',
  OUTPATIENT: 'Outpatient Care (OPD)',
  SURGERY: 'General Surgery',
  PEDIATRICS: 'Pediatric Care',
  GYNECOLOGY: 'Gynecology',
  OBSTETRICS_GYNECOLOGY: 'Obstetrics & Gynecology',
  ORTHOPEDICS: 'Orthopedic Care',
  POINT_OF_CARE: 'Point of Care Testing',
  GENERAL_INPATIENT: 'Inpatient Ward',
  MEDICINE: 'General Medicine',
};

export function formatCapabilityName(code?: string): string {
  if (!code) return '';
  const upper = code.toUpperCase().trim();
  return CAPABILITY_DISPLAY_NAMES[upper] || code.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export const facilityActionService = {
  /**
   * Determine available actions strictly based on current user role and facility state.
   */
  getAvailableActions(
    role: UserRole = 'patient',
    isRecommended: boolean = false
  ): FacilityActionType[] {
    const commonActions: FacilityActionType[] = ['VIEW_FACILITY', 'CALL', 'DIRECTIONS'];

    if (role === 'patient' || role === 'chemist') {
      return commonActions;
    }

    if ((role === 'asha' || role === 'doctor') && isRecommended) {
      return [...commonActions, 'ROUTE_REFERRAL'];
    }

    return commonActions;
  },

  /**
   * Safe telephone call action using verified facility contact line only.
   */
  async handleCallFacility(facility: Facility): Promise<void> {
    const phoneToCall = facility.phone?.trim();
    if (!phoneToCall) {
      Alert.alert('Contact Unavailable', 'This facility has not registered a verified public contact number.');
      return;
    }

    const cleanNumber = phoneToCall.replace(/[^0-9+]/g, '');
    const url = `tel:${cleanNumber}`;
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
      } else {
        Alert.alert('Phone Call', `Contact number: ${phoneToCall}`);
      }
    } catch {
      Alert.alert('Phone Call', `Contact number: ${phoneToCall}`);
    }
  },

  /**
   * Authoritative builder for exact Google Maps directions URL.
   * Priority:
   *   1. Verified coordinates destination: https://www.google.com/maps/dir/?api=1&destination=LAT,LONG
   *   2. Optional verified Google Place ID appended if available
   *   3. Fallback to verified official facility address query
   *   4. Never uses user's origin as destination.
   */
  buildFacilityDirectionsUrl(facility: Facility): { url: string | null; error?: string; isCoordinateDestination: boolean } {
    if (!facility || !facility.id) {
      return { url: null, error: 'Invalid facility record', isCoordinateDestination: false };
    }

    const { latitude, longitude, googlePlaceId, address, name, district } = facility;

    const hasValidCoords =
      typeof latitude === 'number' &&
      typeof longitude === 'number' &&
      !isNaN(latitude) &&
      !isNaN(longitude) &&
      !(latitude === 0 && longitude === 0) &&
      !(latitude < 15.5 || latitude > 22.5 || longitude < 72.0 || longitude > 81.0);

    if (hasValidCoords) {
      let url = `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=driving`;
      if (googlePlaceId && typeof googlePlaceId === 'string' && googlePlaceId.trim().length > 0) {
        url += `&destination_place_id=${encodeURIComponent(googlePlaceId.trim())}`;
      }
      return { url, error: undefined, isCoordinateDestination: true };
    }

    // Fallback: Official address destination query
    const fallbackAddress = address || (name && district ? `${name}, ${district}, Maharashtra` : null);
    if (fallbackAddress) {
      const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(fallbackAddress)}&travelmode=driving`;
      return { url, error: undefined, isCoordinateDestination: false };
    }

    return { url: null, error: 'Neither precise coordinates nor verified address are available for this facility.', isCoordinateDestination: false };
  },

  /**
   * Canonical directions navigation action: openFacilityDirections(facility) (§19, §20).
   * Opens verified coordinates or address destination in Google Maps with graceful offline fallback.
   */
  async openFacilityDirections(facility: Facility): Promise<void> {
    const { url, error } = facilityActionService.buildFacilityDirectionsUrl(facility);

    if (!url || error) {
      Alert.alert(
        'Directions Unavailable',
        'Precise map location is unavailable. You can use the facility address below:\n\n' +
          (facility.address || `${facility.taluka ? `${facility.taluka}, ` : ''}${facility.district}`)
      );
      return;
    }

    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
      } else {
        await Linking.openURL(url);
      }
    } catch {
      Alert.alert(
        'Maps Unavailable',
        'Maps could not be opened. You can use the facility address below:\n\n' +
          (facility.address || `${facility.taluka ? `${facility.taluka}, ` : ''}${facility.district}`)
      );
    }
  },

  /**
   * Backward-compatible alias for openFacilityDirections.
   */
  async handleOpenDirections(facility: Facility): Promise<void> {
    return facilityActionService.openFacilityDirections(facility);
  },

  /**
   * Route facility action through role-aware navigation adapters.
   * Guarantees that unhandled routes are never invoked.
   */
  dispatchAction(params: RouteFacilityActionParams): void {
    const {
      role = 'patient',
      action,
      navigation,
      facility,
      patient,
      careNeedId,
      onSelectFacility,
    } = params;

    logger.info('FacilityActionService', 'Dispatching facility action', { role, action, facilityId: facility.id });

    switch (action) {
      case 'CALL':
        facilityActionService.handleCallFacility(facility);
        return;

      case 'DIRECTIONS':
        facilityActionService.handleOpenDirections(facility);
        return;

      case 'VIEW_FACILITY':
        // Handled via modal or detail screen in the active stack
        return;

      case 'ROUTE_REFERRAL':
        // If an explicit selection callback was provided (e.g., from CreateReferralScreen "Check Beds"), trigger it and return
        if (onSelectFacility) {
          onSelectFacility(facility.id, facility.name, careNeedId);
          if (navigation.canGoBack()) navigation.goBack();
          return;
        }

        // Role-Aware Routing
        if (role === 'asha') {
          // In AshaNavigator, target screen is CreateReferralDetail with typed parameters
          try {
            navigation.navigate('CreateReferralDetail', {
              patient: patient || { id: 'pat_browse', demographics: { firstName: 'Patient', lastName: '', district: facility.district } },
              initialFacilityId: facility.id,
              initialFacilityName: facility.name,
              careNeedId: careNeedId,
            });
          } catch (navErr) {
            logger.error('FacilityActionService', 'Failed to navigate to CreateReferralDetail', { error: String(navErr) });
            Alert.alert('Referral Routing', `Selected destination: ${facility.name}. Return to patient care worklist to finalize.`);
          }
          return;
        }

        if (role === 'doctor') {
          // In DoctorNavigator, target screen is consultation workspace or referral routing
          try {
            navigation.navigate('ReferralDetail', {
              initialFacilityId: facility.id,
              initialFacilityName: facility.name,
            });
          } catch {
            if (navigation.canGoBack()) navigation.goBack();
          }
          return;
        }

        // For Patient or Chemist: Referral creation is strictly prohibited
        Alert.alert(
          'Information',
          'Referrals are routed by healthcare providers (ASHAs or Medical Officers). Please consult your primary health center or local ASHA.'
        );
        return;

      default:
        logger.warn('FacilityActionService', 'Unhandled facility action', { action });
    }
  },
};
