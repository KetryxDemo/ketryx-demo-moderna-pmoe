#!/usr/bin/env node
// Replaces ID placeholders such as {{FR-08}} or {{AN-2}} across the repo with
// real Ketryx item ids or Jira keys, once the items exist.
//
// Usage:
//   node scripts/fill-ids.mjs <map.json> [--dry-run] [--field jiraKey|id] [--check]
//
// The map file is JSON keyed by placeholder name. A value is either a string
// ("FR-08": "PMOE-12" or "KXITM...") or an object; for objects the first of
// --field (if given), "jiraKey", "key", "id" that is set is used. This means
// the seeding output (seed/ids.json: { "FR-08": { "id": "KXITM...", ... } })
// can be passed in directly.
//
// --dry-run  report what would change without writing.
// --check    write nothing; exit 1 if any placeholder is left in the repo.
//
// Skipped: .git, node_modules, coverage, test-results, package-lock.json,
// README.md (documents the placeholder convention) and this script.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['.git', 'node_modules', 'coverage', 'test-results']);
const SKIP_FILES = new Set(['package-lock.json', 'README.md', path.join('scripts', 'fill-ids.mjs')]);
const TEXT_EXT = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.md', '.json', '.yml', '.yaml', '.txt', '.feature']);
// {{KEY}} with no spaces, e.g. {{FR-08}}, {{AN-2}}, {{CR-1}}. GitHub Actions
// expressions (${{ vars.X }}) contain spaces and are never matched.
const PLACEHOLDER = /\{\{([A-Za-z][A-Za-z0-9_]*(?:-[A-Za-z0-9_]+)*)\}\}/g;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const dryRun = flag('--dry-run');
const checkOnly = flag('--check');
const field = option('--field');
const mapPath = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--field');

if (!mapPath && !checkOnly) {
  console.error('Usage: node scripts/fill-ids.mjs <map.json> [--dry-run] [--field jiraKey|id] [--check]');
  process.exit(2);
}

function loadMap(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const map = new Map();
  for (const [key, value] of Object.entries(raw)) {
    if (key.startsWith('_')) continue;
    let id = value;
    if (value && typeof value === 'object') {
      id = (field && value[field]) || value.jiraKey || value.key || value.id;
    }
    if (typeof id !== 'string' || !id.trim()) {
      console.warn(`skip ${key}: no usable id`);
      continue;
    }
    if (/\s/.test(id)) throw new Error(`Id for ${key} contains whitespace: "${id}"`);
    map.set(key, id.trim());
  }
  return map;
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    const rel = path.relative(ROOT, abs);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(abs, out);
    } else if (TEXT_EXT.has(path.extname(e.name)) && !SKIP_FILES.has(rel)) {
      out.push(abs);
    }
  }
  return out;
}

const map = mapPath ? loadMap(path.resolve(mapPath)) : new Map();
const replaced = new Map(); // key -> count
const unresolved = new Map(); // key -> [files]
let filesChanged = 0;

for (const file of walk(ROOT)) {
  const rel = path.relative(ROOT, file);
  const text = fs.readFileSync(file, 'utf8');
  let changed = false;
  const next = text.replace(PLACEHOLDER, (whole, key) => {
    if (!checkOnly && map.has(key)) {
      replaced.set(key, (replaced.get(key) || 0) + 1);
      changed = true;
      return map.get(key);
    }
    if (!unresolved.has(key)) unresolved.set(key, new Set());
    unresolved.get(key).add(rel);
    return whole;
  });
  if (changed) {
    filesChanged++;
    console.log(`${dryRun ? 'would update' : 'updated'} ${rel}`);
    if (!dryRun) fs.writeFileSync(file, next);
  }
}

if (!checkOnly) {
  console.log(`\n${dryRun ? 'Would replace' : 'Replaced'} ${[...replaced.values()].reduce((a, b) => a + b, 0)} placeholder(s) in ${filesChanged} file(s).`);
  for (const [k, n] of [...replaced].sort()) console.log(`  {{${k}}} -> ${map.get(k)}  (${n})`);
}
if (unresolved.size) {
  console.log(`\nPlaceholders with no id ${checkOnly ? 'in the repo' : 'in the map'}:`);
  for (const [k, files] of [...unresolved].sort()) console.log(`  {{${k}}}  ${[...files].join(', ')}`);
}
if (checkOnly) process.exit(unresolved.size ? 1 : 0);
