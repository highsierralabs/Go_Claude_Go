// Fixture for tests/gcg-evidence.test.mjs. Copied into a temp build as checks/sleep.mjs.
// node checks/sleep.mjs <ms> [pid-file]   writes its pid (atomically), sleeps, exits 0.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const ms = Number(process.argv[2] ?? 1000);
const pidFile = process.argv[3];
if (pidFile) {
  mkdirSync(dirname(pidFile), { recursive: true });
  writeFileSync(`${pidFile}.tmp`, String(process.pid));
  renameSync(`${pidFile}.tmp`, pidFile);
}
console.log(`sleeping ${ms} ms`);
setTimeout(() => process.exit(0), ms);
