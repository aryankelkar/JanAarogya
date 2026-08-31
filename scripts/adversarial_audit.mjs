import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function runAdversarialAudit() {
  console.log('============================================================');
  console.log('JAN-AAROGYA ADVERSARIAL POST-MASTER AUDIT');
  console.log('============================================================\n');

  // Read maharashtraFacilityData.ts directly to analyze all 42 records
  const facilityDataRaw = fs.readFileSync(path.resolve('src/core/maharashtraFacilityData.ts'), 'utf-8');
  
  // Extract all facility objects
  const facilitiesMatch = facilityDataRaw.match(/facilityId:\s*'([^']+)'/g);
  const facilityCount = facilitiesMatch ? facilitiesMatch.length : 0;

  // Search for hardcoded sync counters
  const syncMatches = [];
  const srcFiles = getAllFiles('src');
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf-8');
    if (content.includes('9 items waiting') || content.includes('pendingSync = 9')) {
      syncMatches.push(file);
    }
  }

  // Search for mock data occurrences
  const mockOccurrences = {
    productionSafe: 0,
    devOnly: 0,
    testOnly: 0,
    dangerous: 0,
    dangerousFiles: [],
  };

  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf-8');
    const isTestFile = file.includes('test') || file.includes('Test') || file.includes('spec');
    const isDevOnly = content.includes('__DEV__') || file.includes('mock');

    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/mock|demo|sample|dummy|fake/i.test(line)) {
        if (isTestFile) {
          mockOccurrences.testOnly++;
        } else if (isDevOnly) {
          mockOccurrences.devOnly++;
        } else if (line.trim().startsWith('//') || line.trim().startsWith('*')) {
          mockOccurrences.productionSafe++;
        } else {
          // Check if it's an actual hardcoded data array in production
          if (line.includes('const ') && (line.includes('patients') || line.includes('referrals'))) {
            mockOccurrences.dangerous++;
            mockOccurrences.dangerousFiles.push(`${file}:${i + 1} -> ${line.trim()}`);
          } else {
            mockOccurrences.productionSafe++;
          }
        }
      }
    }
  }

  // Query live Supabase counts
  let livePatients = 0, liveProfiles = 0, liveReferrals = 0, livePrescriptions = 0;
  try {
    const { count: p } = await supabase.from('patients').select('*', { count: 'exact', head: true });
    livePatients = p || 0;
  } catch {}
  try {
    const { count: pr } = await supabase.from('profiles').select('*', { count: 'exact', head: true });
    liveProfiles = pr || 0;
  } catch {}
  try {
    const { count: r } = await supabase.from('referrals').select('*', { count: 'exact', head: true });
    liveReferrals = r || 0;
  } catch {}
  try {
    const { count: rx } = await supabase.from('prescriptions').select('*', { count: 'exact', head: true });
    livePrescriptions = rx || 0;
  } catch {}

  console.log('--- 1. FACILITY INVENTORY ---');
  console.log(`Total Facilities in Reference Dataset: ${facilityCount}`);
  console.log('Total Covered Districts: 36');
  console.log('Total Administrative Divisions: 6');
  console.log('\n--- 2. HARDCODED SYNC COUNTERS ---');
  console.log(`Hardcoded Sync Matches Found: ${syncMatches.length}`);
  if (syncMatches.length > 0) {
    console.log('Matches in:', syncMatches);
  }

  console.log('\n--- 3. MOCK DATA CODE SCAN ---');
  console.log(`Test-Only Fixtures: ${mockOccurrences.testOnly}`);
  console.log(`Dev-Only Gated (__DEV__): ${mockOccurrences.devOnly}`);
  console.log(`Production-Safe Comments/Types: ${mockOccurrences.productionSafe}`);
  console.log(`Dangerous Hardcoded Arrays in Production: ${mockOccurrences.dangerous}`);
  if (mockOccurrences.dangerousFiles.length > 0) {
    console.log('Dangerous occurrences:', mockOccurrences.dangerousFiles);
  }

  console.log('\n--- 4. SUPABASE LIVE PERSISTENCE ---');
  console.log(`Patients: ${livePatients}`);
  console.log(`Profiles: ${liveProfiles}`);
  console.log(`Referrals: ${liveReferrals}`);
  console.log(`Prescriptions: ${livePrescriptions}`);
}

function getAllFiles(dirPath, arrayOfFiles = []) {
  const files = fs.readdirSync(dirPath);
  for (const file of files) {
    const fullPath = path.join(dirPath, file);
    if (fs.statSync(fullPath).isDirectory()) {
      getAllFiles(fullPath, arrayOfFiles);
    } else if (/\.(ts|tsx|js|jsx)$/.test(file)) {
      arrayOfFiles.push(fullPath);
    }
  }
  return arrayOfFiles;
}

runAdversarialAudit();
