// Checks that Changesets keeps the four public packages on one version.
//
// The release workflow publishes a single version for all of them and refuses
// to run when their versions differ. So a changeset that names only one
// package must still advance all four. This runs `changeset version` on a
// copy of the workspace manifests, once per case, and compares the result.
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const changesetBin = join(root, 'node_modules', '@changesets', 'cli', 'bin.js');
const PACKAGES = ['signals', 'core', 'next', 'express'];

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const versions = (dir) =>
  Object.fromEntries(
    PACKAGES.map((name) => [name, read(join(dir, 'packages', name, 'package.json')).version]),
  );

function bump(version, kind) {
  const [major, minor, patch] = version.split('.').map(Number);
  if (kind === 'major') return `${major + 1}.0.0`;
  if (kind === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

/** A copy of everything `changeset version` reads: the manifests and the config. */
function copyWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), 'activelayer-lockstep-'));
  for (const file of ['package.json', 'pnpm-workspace.yaml']) {
    cpSync(join(root, file), join(dir, file));
  }
  mkdirSync(join(dir, '.changeset'));
  cpSync(join(root, '.changeset', 'config.json'), join(dir, '.changeset', 'config.json'));
  for (const group of ['packages', 'examples']) {
    for (const name of readdirSync(join(root, group))) {
      mkdirSync(join(dir, group, name), { recursive: true });
      cpSync(join(root, group, name, 'package.json'), join(dir, group, name, 'package.json'));
    }
  }
  return dir;
}

const current = versions(root);
const start = current[PACKAGES[0]];
const failures = [];

if (new Set(Object.values(current)).size !== 1) {
  failures.push(`the packages are not on one version to begin with: ${JSON.stringify(current)}`);
}

const cases = [
  ...PACKAGES.map((name) => ({ changes: { [name]: 'patch' } })),
  { changes: { next: 'minor' } },
  { changes: { core: 'patch', express: 'minor' } },
];

for (const { changes } of cases) {
  const label = Object.entries(changes)
    .map(([name, kind]) => `${kind} for @activelayer/${name}`)
    .join(' and ');
  const highest = ['major', 'minor', 'patch'].find((kind) => Object.values(changes).includes(kind));
  const expected = bump(start, highest);

  const dir = copyWorkspace();
  try {
    const header = Object.entries(changes)
      .map(([name, kind]) => `'@activelayer/${name}': ${kind}`)
      .join('\n');
    writeFileSync(join(dir, '.changeset', 'lockstep-test.md'), `---\n${header}\n---\n\nTest.\n`);
    execFileSync(process.execPath, [changesetBin, 'version'], { cwd: dir, stdio: 'pipe' });

    const after = versions(dir);
    const ok = PACKAGES.every((name) => after[name] === expected);
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${JSON.stringify(after)}`);
    if (!ok) {
      failures.push(`a changeset with ${label} should put all four packages on ${expected}`);
    }

    // The packages depend on each other by workspace range, which must survive.
    const next = read(join(dir, 'packages', 'next', 'package.json'));
    if (next.dependencies['@activelayer/core'] !== 'workspace:^') {
      failures.push(`${label}: the workspace range of @activelayer/core was rewritten`);
    }
  } catch (error) {
    failures.push(
      `${label}: changeset version failed: ${error.stderr?.toString() || error.message}`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (failures.length > 0) {
  console.error('\nThe four packages do not move together:');
  for (const failure of failures) console.error(`- ${failure}`);
  console.error('\nCheck the "fixed" group in .changeset/config.json.');
  process.exit(1);
}
console.log(`\nAll four packages move together (${cases.length} cases, from ${start}).`);
