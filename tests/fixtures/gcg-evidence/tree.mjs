// Fixture for tests/gcg-evidence.test.mjs. Copied into a temp build as checks/tree.mjs.
// node checks/tree.mjs check <prefix>
// The check starts a child, which starts a sleeper. Each writes its own pid to
// <prefix>-<role>.pid as soon as it starts. The check and the child wait forever; the
// sleeper exits after 15 s, so a tree the runner fails to end still goes away by itself.
// The grandchildren do not inherit the check's standard streams.
import { spawn } from 'node:child_process';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const [role, prefix] = [process.argv[2], process.argv[3]];

const pidFile = `${prefix}-${role}.pid`;
mkdirSync(dirname(pidFile), { recursive: true });
writeFileSync(`${pidFile}.tmp`, String(process.pid));
renameSync(`${pidFile}.tmp`, pidFile);

if (role === 'check') {
  spawn(process.execPath, [self, 'child', prefix], { stdio: 'ignore' });
  console.log('check started a child');
  setInterval(() => {}, 1000);
} else if (role === 'child') {
  spawn(process.execPath, [self, 'sleeper', prefix], { stdio: 'ignore' });
  setInterval(() => {}, 1000);
} else {
  setTimeout(() => process.exit(0), 15000);
}
