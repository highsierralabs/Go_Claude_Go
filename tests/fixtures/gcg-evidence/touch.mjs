// Fixture for tests/gcg-evidence.test.mjs. Copied into a temp build as checks/touch.mjs.
// node checks/touch.mjs <file> <text>   appends the text to the file while the check runs, exits 0.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

mkdirSync(dirname(process.argv[2]), { recursive: true });
appendFileSync(process.argv[2], process.argv[3] ?? 'changed during the run\n');
console.log('edited an input');
