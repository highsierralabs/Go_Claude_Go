// Fixture for tests/gcg-evidence.test.mjs. Copied into a temp build as checks/exit.mjs.
// node checks/exit.mjs <code> [line]   prints the line (or a default) and exits with the code.
const code = Number(process.argv[2] ?? 0);
console.log(process.argv[3] ?? (code === 0 ? 'all checks passed' : `exiting with ${code}`));
process.exit(code);
