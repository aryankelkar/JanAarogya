import fs from 'fs';
import readline from 'readline';

async function getOrphanDetails() {
  const fileStream = fs.createReadStream('src/core/maharashtraFacilityData.ts');
  const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

  let inCaps = false;
  let currentObj = '';
  let lineNum = 0;
  const orphans = [];

  for await (const line of rl) {
    lineNum++;
    if (line.includes('export const MAHARASHTRA_FACILITY_CAPABILITIES_DATA')) {
      inCaps = true;
      continue;
    }
    if (line.includes('export const MAHARASHTRA_FACILITY_CAPACITY_BASELINE_DATA')) {
      inCaps = false;
      break;
    }

    if (inCaps) {
      if (line.trim().startsWith('{')) {
        currentObj = line + '\n';
      } else if (currentObj) {
        currentObj += line + '\n';
        if (line.trim().startsWith('}') || line.trim().startsWith('},')) {
          if (currentObj.includes('fac_rgd_gmc_alibag')) {
            orphans.push({ lineNum, obj: currentObj });
          }
          currentObj = '';
        }
      }
    }
  }

  console.log(`Found ${orphans.length} orphan records:`);
  orphans.forEach((o, i) => {
    console.log(`\n--- Orphan #${i + 1} (Line ${o.lineNum}) ---`);
    console.log(o.obj);
  });
}

getOrphanDetails();
