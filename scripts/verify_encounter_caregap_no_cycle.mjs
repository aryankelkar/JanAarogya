import fs from 'fs';
import path from 'path';

function getImports(filePath) {
  const code = fs.readFileSync(filePath, 'utf-8');
  const importRegex = /import\s+(?:(?:(?:\*\s+as\s+\w+)|(?:\{[^}]*\})|(?:\w+))\s+from\s+)?['"]([^'"]+)['"]/g;
  const imports = [];
  let match;
  while ((match = importRegex.exec(code)) !== null) {
    const importPath = match[1];
    if (importPath.startsWith('.')) {
      const resolved = path.resolve(path.dirname(filePath), importPath);
      for (const ext of ['.ts', '.tsx', '/index.ts', '/index.tsx']) {
        if (fs.existsSync(resolved + ext)) {
          imports.push(resolved + ext);
          break;
        }
      }
    }
  }
  return imports;
}

const encPath = path.resolve('src/storage/repositories/encounterRepository.ts');
const cgPath = path.resolve('src/storage/repositories/careGapRepository.ts');

console.log('================================================================');
console.log('VERIFYING ENCOUNTER <-> CAREGAP REQUIRE CYCLE ELIMINATION');
console.log('================================================================\n');

console.log('EncounterRepository direct imports:');
const encImports = getImports(encPath);
encImports.forEach(i => console.log('  -> ' + path.relative('.', i)));

console.log('\nCareGapRepository direct imports:');
const cgImports = getImports(cgPath);
cgImports.forEach(i => console.log('  -> ' + path.relative('.', i)));

console.log('\nIs careGap in encImports?', encImports.includes(cgPath));
console.log('Is encounter in cgImports?', cgImports.includes(encPath));

// Check transitive paths from encPath to cgPath and vice versa
function findPath(start, target, visited = new Set()) {
  if (start === target) return [start];
  visited.add(start);
  const nexts = getImports(start);
  for (const next of nexts) {
    if (!visited.has(next)) {
      const p = findPath(next, target, new Set(visited));
      if (p) return [start, ...p];
    }
  }
  return null;
}

const encToCg = findPath(encPath, cgPath);
const cgToEnc = findPath(cgPath, encPath);
console.log('\nTransitive path from Encounter to CareGap:', encToCg ? encToCg.map(p => path.basename(p)).join(' -> ') : 'NONE (COMPLETELY DISCONNECTED)');
console.log('Transitive path from CareGap to Encounter:', cgToEnc ? cgToEnc.map(p => path.basename(p)).join(' -> ') : 'NONE (COMPLETELY DISCONNECTED)');

if (encImports.includes(cgPath) || cgImports.includes(encPath) || encToCg || cgToEnc) {
  console.error('\n✗ FAIL: Cycle or dependency still exists!');
  process.exit(1);
} else {
  console.log('\n✓ PASS: Require cycle completely removed! 0 circular paths.');
}
