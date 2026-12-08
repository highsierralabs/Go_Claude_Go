// Fixture for tests/gcg-evidence.test.mjs. Copied into a temp build as checks/flaky.mjs.
// node checks/flaky.mjs <counter-file>   fails the first time it runs, passes after that.
// The counter file lives outside every input set, so both runs see the same inputs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const file = process.argv[2];
const n = existsSync(file) ? Number(readFileSync(file, 'utf8')) : 0;
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, String(n + 1));
console.log(n === 0 ? 'first attempt: fail' : 'later attempt: pass');
process.exit(n === 0 ? 1 : 0);
