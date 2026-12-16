// Type-checks the TypeScript snippets of the READMEs against the built packages.
//
// Every ```ts and ```tsx block is written to a file and compiled with `tsc --noEmit`.
// The files are placed inside the package they document, so `@activelayer/next`, `react`,
// `zod` and the rest resolve the way they do in an app: through the package's `exports`
// to the built type declarations. Run `pnpm build` first.
//
// - A block that starts with a `// path/to/file.ts` comment is written at that path, so
//   blocks that import each other (`./actions`) are checked together.
// - A block that is a fragment, not a module, is left out by putting
//   `<!-- snippet-check: skip -->` on the line before it.
//
// Usage: node scripts/check-readme-snippets.mjs [--keep]

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The READMEs to check, and the package whose dependencies their snippets are compiled with. */
const TARGETS = [
  { readme: 'packages/next/README.md', host: 'packages/next' },
  { readme: 'README.md', host: 'packages/next' },
];

const OUT_DIR = '.readme-snippets';
const SKIP = /^<!--\s*snippet-check:\s*skip\b.*-->$/;
const PATH_COMMENT = /^\/\/\s+((?:[\w.[\]()@-]+\/)*[\w.[\]()@-]+\.tsx?)\s*$/;

const COMPILER_OPTIONS = {
  target: 'ES2022',
  module: 'ESNext',
  moduleResolution: 'Bundler',
  lib: ['ES2022', 'DOM', 'DOM.Iterable'],
  jsx: 'react-jsx',
  strict: true,
  skipLibCheck: true,
  noEmit: true,
  types: ['node'],
};

/** The ts and tsx blocks of a Markdown file: language, first line number of the code, code. */
export function extractSnippets(markdown) {
  const lines = markdown.split(/\r?\n/);
  const snippets = [];
  let open = null;

  lines.forEach((line, index) => {
    if (open === null) {
      const fence = /^```(\w+)?\s*$/.exec(line);
      if (fence) {
        open = {
          lang: fence[1] ?? '',
          line: index + 2, // 1-based line of the first line of code
          skip: SKIP.test(previousText(lines, index)),
          code: [],
        };
      }
    } else if (/^```\s*$/.test(line)) {
      if (open.lang === 'ts' || open.lang === 'tsx') {
        snippets.push({ ...open, code: open.code.join('\n') });
      }
      open = null;
    } else {
      open.code.push(line);
    }
  });

  return snippets;
}

/** The nearest non-empty line above `index`. */
function previousText(lines, index) {
  for (let i = index - 1; i >= 0; i--) {
    if (lines[i].trim() !== '') return lines[i].trim();
  }
  return '';
}

/**
 * Decides where each snippet is written. Snippets that name their file share a directory
 * tree; a second snippet with the same file name starts a new tree.
 */
export function planFiles(snippets) {
  const files = [];
  let tree = 1;
  let taken = new Set();

  for (const snippet of snippets) {
    if (snippet.skip) continue;
    const named = PATH_COMMENT.exec(snippet.code.split('\n', 1)[0]);
    let path;
    if (named) {
      if (taken.has(named[1])) {
        tree += 1;
        taken = new Set();
      }
      taken.add(named[1]);
      path = join(`app-${tree}`, named[1]);
    } else {
      path = `line-${snippet.line}.${snippet.lang}`;
    }
    // `export {}` makes every file a module, so top-level names do not collide.
    files.push({ path, line: snippet.line, content: `${snippet.code}\nexport {};\n` });
  }

  return files;
}

function main() {
  const keep = process.argv.includes('--keep');
  const tsc = join(
    dirname(createRequire(join(root, 'package.json')).resolve('typescript/package.json')),
    'bin',
    'tsc',
  );
  let failed = false;
  let checked = 0;
  let skipped = 0;

  for (const [index, target] of TARGETS.entries()) {
    const snippets = extractSnippets(readFileSync(join(root, target.readme), 'utf8'));
    const files = planFiles(snippets);
    skipped += snippets.length - files.length;
    if (files.length === 0) continue;

    const host = join(root, target.host);
    if (!existsSync(join(host, 'dist'))) {
      console.error(`${target.host}/dist is missing. Run "pnpm build" first.`);
      process.exit(1);
    }

    const dir = join(host, OUT_DIR, String(index));
    rmSync(dir, { recursive: true, force: true });
    for (const file of files) {
      mkdirSync(dirname(join(dir, file.path)), { recursive: true });
      writeFileSync(join(dir, file.path), file.content);
    }
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: COMPILER_OPTIONS, include: ['**/*'] }, null, 2),
    );

    const run = spawnSync(process.execPath, [tsc, '--project', dir, '--pretty', 'false'], {
      cwd: dir,
      encoding: 'utf8',
    });
    checked += files.length;

    if (run.status !== 0) {
      failed = true;
      console.error(`\n${target.readme}: the snippets do not type-check.\n`);
      console.error(mapToReadme(`${run.stdout}${run.stderr}`, files, target.readme).trimEnd());
    }
    if (!keep) rmSync(join(host, OUT_DIR), { recursive: true, force: true });
  }

  if (failed) {
    console.error('\nFix the snippet, or the package if the snippet is right.');
    process.exit(1);
  }
  console.log(
    `README snippets: ${checked} type-checked, ${skipped} skipped (marked as fragments).`,
  );
}

/** Rewrites `file(line,col)` in the compiler output to the line in the README. */
function mapToReadme(output, files, readme) {
  const byPath = new Map(files.map((file) => [file.path.split(sep).join('/'), file]));
  return output.replace(/^([^\s(]+)\((\d+),(\d+)\)/gm, (match, path, line, column) => {
    const file = byPath.get(path);
    return file ? `${readme}:${file.line + Number(line) - 1}:${column} (${path})` : match;
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
