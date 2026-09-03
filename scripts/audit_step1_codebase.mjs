import fs from 'fs';
import path from 'path';

console.log('============================================================');
console.log('STEP 1 — CODEBASE FORENSIC AUDIT');
console.log('============================================================\n');

// 1. clinicalDocumentRepository schema
const docRepo = fs.readFileSync('src/storage/repositories/clinicalDocumentRepository.ts', 'utf8');
const rowMatch = docRepo.match(/interface ClinicalDocumentRow[\s\S]*?\}/);
console.log('1. clinicalDocumentRepository row definition:');
if (rowMatch) console.log(rowMatch[0]);

// 2. syncEngine remote columns for clinical_documents
const sync = fs.readFileSync('src/features/sync/syncEngine.ts', 'utf8');
const docMatch = sync.match(/clinical_documents:\s*\[[\s\S]*?\]/);
console.log('\n2. syncEngine remote columns:');
if (docMatch) console.log(docMatch[0]);

// 3. Search for storage bucket usages
console.log('\n3. Storage bucket and path conventions:');
function searchDirectory(dir, term) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== '.git') {
        searchDirectory(full, term);
      }
    } else if (full.endsWith('.ts') || full.endsWith('.tsx') || full.endsWith('.sql')) {
      const text = fs.readFileSync(full, 'utf8');
      if (text.includes(term)) {
        console.log(`- Found "${term}" in ${full}`);
        const lines = text.split('\n');
        lines.forEach((l, idx) => {
          if (l.includes(term)) console.log(`    L${idx + 1}: ${l.trim().substring(0, 120)}`);
        });
      }
    }
  }
}

searchDirectory('src', 'clinical-documents');
searchDirectory('src', 'clinical_documents');

console.log('\n4. public.users vs profiles references:');
searchDirectory('src', 'public.users');
searchDirectory('src/storage/repositories', 'profiles');
searchDirectory('src/storage/repositories', 'users');
