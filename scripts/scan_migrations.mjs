import fs from 'fs';

const content = fs.readFileSync('src/storage/migrations.ts', 'utf-8');
const versionMatches = [...content.matchAll(/version:\s*(\d+),[\s\S]*?description:\s*['"]([^'"]+)['"],[\s\S]*?up:\s*async\s*\(([^)]*)\)\s*=>\s*\{([\s\S]*?)\n\s*\},/g)];

console.log(`Total migrations found: ${versionMatches.length}`);
versionMatches.forEach(m => {
  const v = m[1];
  const desc = m[2];
  const body = m[4].trim();
  const hasRepoOrSeed = body.includes('Repository') || body.includes('seed') || body.includes('import') || body.includes('fetch');
  console.log(`v${v}: ${desc.substring(0, 60)} | External calls: ${hasRepoOrSeed}`);
  if (hasRepoOrSeed) {
    console.log(`   --> ${body.replace(/\n\s*/g, ' ')}`);
  }
});
