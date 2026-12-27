import { readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const file = new URL('../dist/gameball.min.js', import.meta.url);
const LIMIT = 26 * 1024;
statSync(file);
const gz = gzipSync(readFileSync(file), { level: 9 }).length;
const line = `dist/gameball.min.js: ${gz} bytes gzipped (limit ${LIMIT})`;
if (gz > LIMIT) {
  process.stderr.write(`FAIL ${line}\n`);
  process.exit(1);
}
process.stdout.write(`OK ${line}\n`);
