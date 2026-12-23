// Builds the hosted script for one environment: `npm run build:env -- alpha` → dist/alpha/gameball.min.js,
// talking to alpha's API and loading alpha's widget. Environments are listed in environments.json.
// Production is `npm run build` (dist/gameball.min.js).
import { spawnSync } from 'node:child_process';

const env = process.argv[2];
if (!env) {
  process.stderr.write('Usage: npm run build:env -- <environment>\n');
  process.exit(1);
}
const result = spawnSync('npx', ['tsup'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, GB_ENV: env },
});
process.exit(result.status ?? 1);
