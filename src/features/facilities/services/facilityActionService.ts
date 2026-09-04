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
   * Enforces verified coordinates and optional verified Google Place ID.
   * Rejects invalid/out-of-bounds coordinates with safe failure.
   */
  buildFacilityDirectionsUrl(facility: Facility): { url: string | null; error?: string } {
    if (!facility || !facility.id) {
      return { url: null, error: 'Invalid facility record' };
    }

    const { latitude, longitude, googlePlaceId } = facility;

    if (
      typeof latitude !== 'number' ||
      typeof longitude !== 'number' ||
      isNaN(latitude) ||
      isNaN(longitude) ||
      (latitude === 0 && longitude === 0) ||
      latitude < 15.5 ||
      latitude > 22.2 ||
      longitude < 72.5 ||
      longitude > 81.0
    ) {
      return { url: null, error: 'Precise map location is unavailable.' };
    }

    const encodedDest = encodeURIComponent(`${latitude},${longitude}`);
    let url = `https://www.google.com/maps/dir/?api=1&destination=${encodedDest}&travelmode=driving`;

    if (googlePlaceId && typeof googlePlaceId === 'string' && googlePlaceId.trim().length > 0) {
      url += `&destination_place_id=${encodeURIComponent(googlePlaceId.trim())}`;
    }

    return { url, error: undefined };
  },

  /**
   * Safe directions action using verified coordinates only.
   */
  async handleOpenDirections(facility: Facility): Promise<void> {
    const { url, error } = facilityActionService.buildFacilityDirectionsUrl(facility);

    if (!url || error) {
      Alert.alert(
        'Directions Unavailable',
        'Precise map location is unavailable for this facility.\n\nAddress: ' +
          (facility.address || `${facility.taluka || ''}, ${facility.district}`)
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
      Alert.alert('Maps Unavailable', `Facility address: ${facility.address || facility.district}`);
    }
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
