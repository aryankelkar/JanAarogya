import fs from 'fs';

const content1 = fs.readFileSync('./src/core/maharashtraFacilityData.ts', 'utf8');
const content2 = fs.readFileSync('./src/core/additionalMaharashtraFacilities.ts', 'utf8');
const fullContent = content1 + content2;

const idMatches = [...fullContent.matchAll(/facilityId:\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
const distMatches = [...fullContent.matchAll(/district:\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
const typeMatches = [...fullContent.matchAll(/type:\s*['"]([^'"]+)['"]/g)].map(m => m[1]);

console.log('Total facilities:', idMatches.length);
const types = {};
typeMatches.forEach(t => types[t] = (types[t] || 0) + 1);
console.log('Types:', types);
const dists = {};
distMatches.forEach(d => dists[d] = (dists[d] || 0) + 1);
console.log('Districts count:', Object.keys(dists).length);
console.log('Districts breakdown:', dists);
