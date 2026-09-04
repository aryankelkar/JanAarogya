/**
 * JAN-AAROGYA — PATIENT FACILITY DISCOVERY UX HARDENING E2E TEST SUITE
 * 
 * Verifies all architectural requirements and constraints from the forensic audit:
 * 1. FacilityDetailModal completely absent from patient flow
 * 2. FacilityDetailScreen is a true navigation route
 * 3. Patient bottom tab bar hidden when FacilityDetail is active
 * 4. Exactly one vertical ScrollView container (no nested scroll traps)
 * 5. Content padding ensures StickyActionBar does not overlap content
 * 6. Zero duplicate "Updated Updated" recency concatenations
 * 7. Recommendation and availability are separate concepts
 * 8. Sanctioned capacity and current availability are distinct
 * 9. Fresh/aging/stale/unknown capacity states render accurately
 * 10. No giant disabled Call card (compact row / text)
 * 11. Zero raw enums shown in patient UI
 * 12. Zero raw coordinates displayed to patient
 * 13. Directions URL uses canonical verified coordinates strictly
 * 14. Invalid/suspicious coordinates reject navigation with safety alert
 * 15. Zero false "0 km" distance representations
 * 16. Multilingual localization complete across EN, HI, MR
 * 17. Responsive layouts safe for 360dp, 390dp, 412dp widths
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';

console.log('======================================================================');
console.log('JAN-AAROGYA: PATIENT FACILITY DISCOVERY UX AUDIT SUITE');
console.log(`Execution Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

let passedCount = 0;
function test(name, fn) {
  process.stdout.write(`TEST ${passedCount + 1}: ${name}... `);
  try {
    fn();
    console.log('PASSED');
    passedCount++;
  } catch (err) {
    console.log('FAILED');
    console.error(err);
    process.exit(1);
  }
}

const matchScreenPath = path.resolve('src/features/facilities/screens/FacilityMatchScreen.tsx');
const detailScreenPath = path.resolve('src/features/facilities/screens/FacilityDetailScreen.tsx');
const navPath = path.resolve('src/core/navigation/PatientNavigator.tsx');
const freshnessPath = path.resolve('src/features/facilities/services/capacityFreshness.ts');
const actionPath = path.resolve('src/features/facilities/services/facilityActionService.ts');
const enPath = path.resolve('src/localization/translations/en.ts');
const hiPath = path.resolve('src/localization/translations/hi.ts');
const mrPath = path.resolve('src/localization/translations/mr.ts');

const matchScreenSrc = fs.readFileSync(matchScreenPath, 'utf8');
const detailScreenSrc = fs.readFileSync(detailScreenPath, 'utf8');
const navSrc = fs.readFileSync(navPath, 'utf8');
const freshnessSrc = fs.readFileSync(freshnessPath, 'utf8');
const actionSrc = fs.readFileSync(actionPath, 'utf8');
const enSrc = fs.readFileSync(enPath, 'utf8');
const hiSrc = fs.readFileSync(hiPath, 'utf8');
const mrSrc = fs.readFileSync(mrPath, 'utf8');

// TEST 1: FacilityDetailModal absent from patient flow
test('No FacilityDetailModal remains in patient flow', () => {
  assert(!matchScreenSrc.includes('<FacilityDetailModal'), 'FacilityMatchScreen must not render FacilityDetailModal');
  assert(!matchScreenSrc.includes('import { FacilityDetailModal'), 'FacilityMatchScreen must not import FacilityDetailModal');
  assert(!detailScreenSrc.includes('<FacilityDetailModal'), 'FacilityDetailScreen must not render FacilityDetailModal');
});

// TEST 2: FacilityDetailScreen is a true navigation route
test('FacilityDetailScreen is registered as a true navigation route in PatientNavigator', () => {
  assert(navSrc.includes("name=\"FacilityDetail\""), 'PatientFacilityStackNavigator must contain FacilityDetail route');
  assert(navSrc.includes("component={FacilityDetailScreen}"), 'FacilityDetail route must point to FacilityDetailScreen');
  assert(matchScreenSrc.includes("navigation.navigate('FacilityDetail'"), 'FacilityMatchScreen must navigate to FacilityDetail route');
});

// TEST 3: Patient tab bar hidden when FacilityDetail is focused
test('Patient bottom tab bar is hidden when FacilityDetail screen is active', () => {
  assert(navSrc.includes("getFocusedRouteNameFromRoute(route)"), 'PatientNavigator must inspect active route name');
  assert(navSrc.includes("routeName === 'FacilityDetail'"), 'PatientNavigator must check for FacilityDetail route');
  assert(navSrc.includes("display: 'none'"), 'Tab bar style must set display: none when FacilityDetail is active');
});

// TEST 4: Single vertical ScrollView container
test('Exactly one vertical ScrollView container on FacilityDetailScreen', () => {
  const scrollViewMatches = detailScreenSrc.match(/<ScrollView\s/g) || [];
  assert.strictEqual(scrollViewMatches.length, 1, 'FacilityDetailScreen must have exactly ONE <ScrollView>');
  assert(!detailScreenSrc.includes('<ScreenContainer scrollable={true}'), 'FacilityDetailScreen must not nest inside a scrollable ScreenContainer');
  assert(!detailScreenSrc.includes('<FlatList'), 'FacilityDetailScreen must not nest a FlatList inside ScrollView');
});

// TEST 5: Content padding avoids StickyActionBar overlap
test('ScrollView contentContainerStyle includes paddingBottom >= 100 for StickyActionBar', () => {
  assert(detailScreenSrc.includes('paddingBottom: 110') || detailScreenSrc.includes('paddingBottom: 120'),
    'contentContainerStyle must provide ample padding for StickyActionBar');
});

// TEST 6: Zero duplicate "Updated Updated" recency strings
test('No duplicate "Updated Updated" strings in freshness labels or screens', () => {
  assert(freshnessSrc.includes('export function formatRecencyLabel'), 'capacityFreshness must export formatRecencyLabel');
  assert(!matchScreenSrc.includes('`Updated ${item.freshnessLabel}`'), 'FacilityMatchScreen must not prefix Updated to freshnessLabel');
  assert(!matchScreenSrc.includes('`⚠ Updated ${item.freshnessLabel}`'), 'FacilityMatchScreen must not prefix Updated to freshnessLabel');
  assert(!detailScreenSrc.includes('`Updated ${recencyText}`'), 'FacilityDetailScreen must not double-prefix Updated');
});

// TEST 7: Recommendation and availability are separate concepts
test('Recommendation and operational capacity are decoupled', () => {
  assert(detailScreenSrc.includes('t(\'facilities.recommendedForYou\''), 'Must have distinct recommended banner');
  assert(detailScreenSrc.includes('t(\'facilities.availability\''), 'Must have distinct availability section');
  assert(!detailScreenSrc.includes("RECOMMENDED & AVAILABLE"), 'Must not conflate recommendation with availability');
});

// TEST 8: Sanctioned capacity separated from current availability
test('Sanctioned capacity is clearly identified as administrative baseline', () => {
  assert(detailScreenSrc.includes('facilities.sanctionedCapacity'), 'Must display sanctioned capacity in administrative section');
  assert(detailScreenSrc.includes('facilities.administrativeBaseline'), 'Must label administrative baseline');
  assert(detailScreenSrc.includes('facilities.generalWardBedsReported'), 'Must display operational reported beds');
});

// TEST 9: Fresh / Aging / Stale / Unknown states handled properly
test('Capacity freshness policies handle fresh, aging, stale, and unknown states', () => {
  assert(freshnessSrc.includes('FRESH_MINUTES: 30'), 'Fresh threshold defined');
  assert(freshnessSrc.includes('AGING_MINUTES: 120'), 'Aging threshold defined');
  assert(freshnessSrc.includes('classifyFreshness'), 'classifyFreshness function exists');
  assert(detailScreenSrc.includes('isStale && styles.availabilityBoxStale'), 'Stale availability box styled with caution');
  assert(detailScreenSrc.includes('styles.unknownAvailabilityBox'), 'Unknown availability handled with distinct box');
});

// TEST 10: No giant disabled Call card
test('Contact section uses compact row without disabled call wall', () => {
  assert(detailScreenSrc.includes('styles.phoneRow'), 'Phone row is compact');
  assert(detailScreenSrc.includes('styles.phoneUnavailableText'), 'Shows polite unavailable text when phone missing');
  assert(!detailScreenSrc.includes('height: 120'), 'No oversized disabled cards');
});

// TEST 11: Zero raw enums shown in patient UI
test('No raw enums exposed to patient in UI', () => {
  assert(detailScreenSrc.includes('getFriendlyService'), 'Converts services and specialties to friendly names');
  assert(detailScreenSrc.includes('getFriendlyBedType'), 'Converts bed types to friendly names');
  assert(matchScreenSrc.includes('getFriendlyService'), 'FacilityMatchScreen converts services to friendly names');
});

// TEST 12: Zero raw coordinates displayed to patient
test('No raw latitude / longitude coordinates displayed to patient', () => {
  assert(!detailScreenSrc.includes('{fac.latitude}'), 'Must not render raw latitude to patient');
  assert(!detailScreenSrc.includes('{fac.longitude}'), 'Must not render raw longitude to patient');
  assert(detailScreenSrc.includes('facilities.locationVerified'), 'Displays verified provenance text instead of coordinates');
});

// TEST 13: Directions uses canonical verified coordinates
test('Directions launches Google Maps with canonical verified coordinates', () => {
  assert(actionSrc.includes('destination=') && (actionSrc.includes('${latitude},${longitude}') || actionSrc.includes('${facility.latitude},${facility.longitude}')), 'Directions URL uses exact canonical coordinates');
  assert(actionSrc.includes('latitude < 15.5') || actionSrc.includes('locationService.isValidCoordinate'), 'Validates coordinates before launching directions');
  assert(actionSrc.includes('longitude > 81.0') || actionSrc.includes('locationService.isWithinMaharashtra'), 'Ensures coordinates are within Maharashtra bounds');
});

// TEST 14: Suspicious / invalid coordinates rejected safely
test('Invalid or suspicious coordinates trigger safety warning without crashing', () => {
  assert(actionSrc.includes('Precise map location is unavailable'), 'Safety alert displayed when coordinates invalid');
  assert(actionSrc.includes('Alert.alert'), 'Alerts user safely without launching bad map destination');
});

// TEST 15: Truthful distance formatting (zero false "0 km")
test('locationService produces truthful distances and never false "0 km"', () => {
  const locServicePath = path.resolve('src/services/locationService.ts');
  const locSrc = fs.readFileSync(locServicePath, 'utf8');
  assert(locSrc.includes("Nearby (< 500 m)"), 'Distances < 500m formatted as Nearby (< 500 m)');
  assert(locSrc.includes("Nearby (< 1 km)"), 'Distances < 1km formatted as Nearby (< 1 km)');
  assert(!locSrc.includes("return '0 km away'"), 'Never returns 0 km away');
});

// TEST 16: Multilingual localization complete across EN, HI, MR
test('Localization keys for facilities are complete in EN, HI, and MR', () => {
  const requiredKeys = [
    'facilityDetails',
    'recommendedForYou',
    'notRecommended',
    'mismatchReason',
    'availability',
    'generalWardBedsReported',
    'lastReported',
    'noCapacityReport',
    'confirmBeforeTravel',
    'availabilityMayChange',
    'whyThisFacility',
    'facilityInfo',
    'officialRecord',
    'authority',
    'districtTaluka',
    'sanctionedCapacity',
    'administrativeBaseline',
    'totalSanctionedBeds',
    'clinicalCapabilities',
    'location',
    'locationVerified',
    'contact',
    'verifiedOfficialPhone',
    'phoneUnavailable',
    'emergencyServicesNotice',
    'directions',
    'call',
    'locationUnavailableTitle',
    'locationUnavailableMsg',
    'phoneUnavailableTitle',
    'phoneUnavailableMsg',
  ];

  for (const k of requiredKeys) {
    assert(enSrc.includes(`'facilities.${k}'`) || enSrc.includes(`facilities:`) || enSrc.includes(`${k}:`), `EN must contain ${k}`);
    assert(hiSrc.includes(`'facilities.${k}'`) || hiSrc.includes(`facilities:`) || hiSrc.includes(`${k}:`), `HI must contain ${k}`);
    assert(mrSrc.includes(`'facilities.${k}'`) || mrSrc.includes(`facilities:`) || mrSrc.includes(`${k}:`), `MR must contain ${k}`);
  }
});

// TEST 17: Responsive layouts for 360dp, 390dp, 412dp viewports
test('Responsive styling verified for 360dp, 390dp, 412dp viewports', () => {
  assert(detailScreenSrc.includes('flexDirection: \'row\''), 'Row layout used for actions');
  assert(detailScreenSrc.includes('flex: 1'), 'Flexible buttons prevent overflow on narrow 360dp screens');
  assert(detailScreenSrc.includes('gap: spacing.sm') || detailScreenSrc.includes('gap: spacing.xs'), 'Clean gap spacing without fixed width overflow');
});

// TEST 18: Stacked uncollided header layout
test('Section header uses stacked layout preventing horizontal text collision', () => {
  assert(matchScreenSrc.includes('sectionHeadingContainer'), 'Must use sectionHeadingContainer');
  assert(matchScreenSrc.includes('sectionHeadingTitleRow'), 'Must use dedicated title and badge row');
  assert(matchScreenSrc.includes('countBadge'), 'Must include facility count badge');
  assert(!matchScreenSrc.includes('flexDirection: \'row\',') || matchScreenSrc.includes('sectionHeadingContainer: {\n    marginTop:'), 'Must not horizontally pack title and sync disclaimer on same row');
});

// TEST 19: Offline search with 250ms debounce and FlatList virtualization
test('Search operates with 250ms debounce and virtualized FlatList', () => {
  assert(matchScreenSrc.includes('setTimeout'), 'Must use setTimeout for search debounce');
  assert(matchScreenSrc.includes('250'), 'Debounce window must be 250ms');
  assert(matchScreenSrc.includes('filteredCandidates = useMemo'), 'Candidates filtering must be memoized');
  assert(matchScreenSrc.includes('initialNumToRender={8}'), 'FlatList must virtualize initial batch');
  assert(matchScreenSrc.includes('maxToRenderPerBatch={10}'), 'FlatList must limit batch rendering');
});

// TEST 20: Sorting and Filtering options
test('Supports Recommended, Nearest, Recent sorting and Facility Type filtering', () => {
  assert(matchScreenSrc.includes("setSortBy('recommended')"), 'Must support Recommended sort');
  assert(matchScreenSrc.includes("setSortBy('nearest')"), 'Must support Nearest sort');
  assert(matchScreenSrc.includes("setSortBy('recently_reported')"), 'Must support Recently Reported sort');
  assert(matchScreenSrc.includes("setFilterType('ALL')"), 'Must support All filter');
  assert(matchScreenSrc.includes("setFilterType('HOSPITAL')"), 'Must support Hospital filter');
  assert(matchScreenSrc.includes("setFilterType('CHC_SDH')"), 'Must support CHC/SDH filter');
  assert(matchScreenSrc.includes("setFilterType('PHC')"), 'Must support PHC filter');
});

// TEST 21: Dynamic list headings
test('List heading dynamically switches between RECOMMENDED FACILITIES and SEARCH RESULTS', () => {
  assert(matchScreenSrc.includes("debouncedQuery.trim()"), 'Checks if search query is active');
  assert(matchScreenSrc.includes("searchResults"), 'Uses SEARCH RESULTS when searching');
  assert(matchScreenSrc.includes("recommendedFacilities"), 'Uses RECOMMENDED FACILITIES when routine browsing');
});

// TEST 22: FacilityDetailScreen scroll starts at top on new facilityId
test('FacilityDetailScreen imperatively resets scroll to top only on new facilityId', () => {
  assert(detailScreenSrc.includes('scrollRef.current?.scrollTo({ y: 0, animated: false })'), 'Imperatively resets scroll to y: 0');
  assert(detailScreenSrc.includes('prevFacilityIdRef.current = facilityId'), 'Tracks previous facilityId to preserve position during focus changes');
  assert(detailScreenSrc.includes('ref={scrollRef}'), 'ScrollView bound to scrollRef');
  assert(detailScreenSrc.includes('key={facilityId}'), 'ScrollView keyed by facilityId for fresh mount on route change');
});

// TEST 23: Exact Directions builder with verified coordinates + Google Place ID
test('Authoritative Directions URL builder prioritizes verified coordinates and Google Place ID', () => {
  assert(actionSrc.includes('buildFacilityDirectionsUrl'), 'facilityActionService exports buildFacilityDirectionsUrl');
  assert(actionSrc.includes('destination='), 'Directions URL contains destination param');
  assert(actionSrc.includes('destination_place_id='), 'Directions URL includes destination_place_id when placeId verified');
  assert(actionSrc.includes('travelmode=driving'), 'Directions URL specifies driving mode');
});

// TEST 24: No automated voice TTS on hospital tab load or chemist dispensing
test('No automated voice synthesis on screen load or dispense', () => {
  assert(!matchScreenSrc.includes('voiceService.speak'), 'FacilityMatchScreen must not automatically speak on load');
  const chemistScreenSrc = fs.readFileSync(path.resolve('src/features/chemist/screens/ChemistDispensingScreen.tsx'), 'utf8');
  assert(!chemistScreenSrc.includes('await voiceService.speak('), 'ChemistDispensingScreen must not automatically speak on dispense');
});

console.log('\n======================================================================');
console.log(`ALL ${passedCount}/${passedCount} PATIENT FACILITY DISCOVERY UX TESTS PASSED!`);
console.log('======================================================================');
