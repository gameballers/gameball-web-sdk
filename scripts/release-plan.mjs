// Decides where a tag goes: the npm dist-tag and the CDN live link.
import { appendFileSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

function parse(version) {
  const match = SEMVER.exec(version);
  if (!match) return null;
  return { numbers: match.slice(1, 4).map(Number), prerelease: match[4] !== undefined };
}

function compare(a, b) {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

export function planRelease({ tag, packageVersion, published }) {
  if (tag !== `v${packageVersion}`) {
    throw new Error(`Tag ${tag} does not match package.json version ${packageVersion}.`);
  }
  const current = parse(packageVersion);
  if (!current) throw new Error(`${packageVersion} is not a version like 1.2.0 or 1.2.0-beta.1.`);
  if (current.prerelease) return { version: packageVersion, npmTag: 'beta', liveLink: '' };

  const [major] = current.numbers;
  const stable = published
    .map(parse)
    .filter((v) => v && !v.prerelease)
    .map((v) => v.numbers);

  // Releasing an older version would move the live link and the npm tag backwards.
  const newer = stable.find((v) => v[0] === major && compare(v, current.numbers) > 0);
  if (newer) throw new Error(`${newer.join('.')} is already released, so ${packageVersion} is too old.`);

  const isOldMajor = stable.some((v) => v[0] > major);
  // npm rejects "v1" as a dist-tag because it reads as a version range.
  return { version: packageVersion, npmTag: isOldMajor ? `v${major}-latest` : 'latest', liveLink: `v${major}` };
}

async function publishedVersions(name) {
  const response = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}`);
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`npm answered ${response.status} for ${name}.`);
  return Object.keys((await response.json()).versions ?? {});
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const plan = planRelease({
      tag: process.argv[2] ?? '',
      packageVersion: pkg.version,
      published: await publishedVersions(pkg.name),
    });
    const lines = `version=${plan.version}\nnpm_tag=${plan.npmTag}\nlive_link=${plan.liveLink}\n`;
    process.stdout.write(lines);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines);
  } catch (error) {
    process.stderr.write(`FAIL ${error.message}\n`);
    process.exit(1);
  }
}
