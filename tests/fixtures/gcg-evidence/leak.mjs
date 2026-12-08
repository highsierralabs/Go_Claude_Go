// Fixture for tests/gcg-evidence.test.mjs. Copied into a temp build as checks/leak.mjs.
// node checks/leak.mjs   a result check that writes the machine's absolute paths, host name
// and account name into its result file and its logs, read from the system at run time.
import { writeFileSync } from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';

const values = {
  root: process.cwd(),
  home: homedir(),
  host: hostname(),
  user: userInfo().username,
  result: process.env.GCG_RESULT,
};
const note = Object.entries(values)
  .map(([k, v]) => `${k}=${v}`)
  .join(' ');
console.log(note);
console.error(note);
writeFileSync(
  process.env.GCG_RESULT,
  JSON.stringify({
    schema: 'gcg-result/1',
    environment: values,
    cases: [{ id: 'leak', outcome: 'pass', attempts: [{ outcome: 'pass', note }] }],
  }),
);
