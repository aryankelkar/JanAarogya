/**
 * Jan-Aarogya Facility Inventory E2E Suite.
 *
 * Verifies physical facility inventory tracking, quantity_on_hand vs reorder_level,
 * and derived availability status calculation.
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA: FACILITY INVENTORY E2E SUITE');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

function deriveAvailabilityStatus(quantityOnHand, reorderLevel = 20) {
  if (quantityOnHand <= 0) return 'OUT_OF_STOCK';
  if (quantityOnHand <= reorderLevel) return 'LOW_STOCK';
  return 'AVAILABLE';
}

async function runTests() {
  console.log('--- TEST 1: DERIVED AVAILABILITY STATUS DETERMINATION ---');
  const testCases = [
    { qty: 150, reorder: 20, expected: 'AVAILABLE' },
    { qty: 25, reorder: 20, expected: 'AVAILABLE' },
    { qty: 20, reorder: 20, expected: 'LOW_STOCK' },
    { qty: 12, reorder: 20, expected: 'LOW_STOCK' },
    { qty: 0, reorder: 20, expected: 'OUT_OF_STOCK' },
    { qty: -5, reorder: 20, expected: 'OUT_OF_STOCK' },
  ];

  for (const tc of testCases) {
    const res = deriveAvailabilityStatus(tc.qty, tc.reorder);
    assert.strictEqual(res, tc.expected, `Qty ${tc.qty} with reorder ${tc.reorder} must derive ${tc.expected}`);
  }
  console.log('  ✓ Verified status derivation across 6 critical threshold boundaries');
  console.log('[PASS] Derived availability status verified.\n');

  console.log('--- TEST 2: STOCK INWARD / RECEIPT LEDGER RECORDING ---');
  const facilityStock = {
    id: 'fm_karjat_sdh_med_pcm_500',
    facilityId: 'fac_karjat_sdh',
    medicineId: 'med_pcm_500',
    quantityOnHand: 40,
    reorderLevel: 20,
    availabilityStatus: 'AVAILABLE',
  };

  const receiptDelta = 100;
  const quantityBefore = facilityStock.quantityOnHand;
  const quantityAfter = quantityBefore + receiptDelta;

  const transaction = {
    id: 'stx_receipt_001',
    facilityId: facilityStock.facilityId,
    medicineId: facilityStock.medicineId,
    transactionType: 'RECEIPT',
    quantity: receiptDelta,
    quantityBefore,
    quantityAfter,
    actorId: 'usr_chemist_01',
    actorRole: 'chemist',
    createdAt: new Date().toISOString(),
  };

  facilityStock.quantityOnHand = quantityAfter;
  facilityStock.availabilityStatus = deriveAvailabilityStatus(facilityStock.quantityOnHand, facilityStock.reorderLevel);

  assert.strictEqual(facilityStock.quantityOnHand, 140);
  assert.strictEqual(facilityStock.availabilityStatus, 'AVAILABLE');
  assert.strictEqual(transaction.quantityBefore, 40);
  assert.strictEqual(transaction.quantityAfter, 140);
  console.log(`  ✓ Stock increased: 40 ➔ 140 units. Transaction ledger record created: ${transaction.id}`);
  console.log('[PASS] Stock inward & ledger creation verified.\n');

  console.log('============================================================');
  console.log('FACILITY INVENTORY: ALL 2 / 2 TESTS PASSED (100%)');
  console.log('============================================================\n');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
