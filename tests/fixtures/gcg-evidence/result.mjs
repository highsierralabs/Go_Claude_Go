// Fixture for tests/gcg-evidence.test.mjs. Copied into a temp build as checks/result.mjs.
// node checks/result.mjs <spec.json>
// The spec is { "write": <object, string or null>, "exit": <code>, "stdout": <line> }.
// An object is written to GCG_RESULT as JSON, a string as it is, null or absent not at all.
// Exits 3 when GCG_RESULT is not an absolute path to a file named result.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute } from 'node:path';

const spec = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const target = process.env.GCG_RESULT;
if (!target || !isAbsolute(target) || basename(target) !== 'result.json') {
  console.error(`GCG_RESULT is not an absolute path to result.json: ${target}`);
  process.exit(3);
}
if (spec.stdout) console.log(spec.stdout);
if (typeof spec.write === 'string') writeFileSync(target, spec.write);
else if (spec.write) writeFileSync(target, JSON.stringify(spec.write, null, 2));
process.exit(spec.exit ?? 0);
