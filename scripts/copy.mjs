// Copy one file to one or more destinations: node copy.mjs <source> <target>...
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const [source, ...targets] = process.argv.slice(2);
for (const target of targets) {
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
}
