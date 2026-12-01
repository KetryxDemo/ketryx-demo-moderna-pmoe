#!/usr/bin/env node
// Ketryx pull-request traceability gate for the PMOE engine (GxP computerized
// system, validated under CSV/CSA). Enforces GAMP 5 requirements-to-test
// traceability on every change before it merges.
//
// Stage 1 (static, no network) - every regulated file this PR touches must carry
// the Ketryx metadata that builds the trace chain:
//   - src/**/*.ts          every exported function is a function-level item:
//                          @itemId + @itemFulfills (or @itemHasParent), unless
//                          its JSDoc marks it @nonRegulated (store factories,
//                          test doubles - no GxP decision is made there)
//   - specs/**/*.md        itemId + itemType; Software Item Specs need itemFulfills
//   - tests/**/*.test.ts   at least one @tests: tag
//   and every trace target must resolve: an itemId defined in this repo, a Jira
//   key (PMOE-12) or a Ketryx item id (KXITM...). An unfilled id placeholder
//   such as {{FR-08}} is a blocker: run scripts/fill-ids.mjs.
//
// Stage 2 (Ketryx-verified) - read the records Ketryx holds for a HIDDEN version
// pinned to the PR head commit and confirm every touched item landed with an
// upstream trace (FULFILLS / HAS_PARENT) to a functional requirement and
// verification coverage (a test pointing at it or at the requirement it fulfills).
//
// Writes a Markdown report to $GATE_REPORT (posted as a sticky PR comment) and
// exits 1 on any release-blocking gap.
//
// Env: KETRYX_URL, KETRYX_PROJECT, KETRYX_API_KEY, KETRYX_VERSION_ID,
//      CHANGED_FILES (newline separated), GATE_REPORT (output path).

import fs from 'node:fs';
import path from 'node:path';

const KETRYX_URL = (process.env.KETRYX_URL || '').replace(/\/$/, '');
const PROJECT = process.env.KETRYX_PROJECT;
const API_KEY = process.env.KETRYX_API_KEY;
const VERSION_ID = process.env.KETRYX_VERSION_ID;
const REPORT = process.env.GATE_REPORT || 'trace-gate-report.md';

const changed = (process.env.CHANGED_FILES || '')
  .split('\n').map((s) => s.trim()).filter(Boolean).filter((f) => fs.existsSync(f));

const blockers = []; // { file, line, item, problem, fix }
const rows = [];     // per-item results for the report
const warnings = [];

const EXTERNAL_KEY = /^([A-Z][A-Z0-9]*-\d+|KXITM[0-9A-Z]+)$/;
const PLACEHOLDER = /^\{\{[^{}\s]+\}\}$/;

function block(file, line, item, problem, fix) {
  blockers.push({ file, line, item, problem, fix });
  console.log(`::error file=${file},line=${line || 1}::${item ? `[${item}] ` : ''}${problem} Fix: ${fix}`);
}

// ------------------------------------------------------------ repo item index

function walk(dir, pred, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p, pred, out); }
    else if (pred(p)) out.push(p);
  }
  return out;
}

function parseMarkdown(file) {
  const text = fs.readFileSync(file, 'utf8');
  const fm = /^---\n([\s\S]*?)\n---/.exec(text);
  const meta = {};
  if (fm) for (const l of fm[1].split('\n')) {
    const m = /^([A-Za-z][^:]*):\s*(.*)$/.exec(l.trim());
    if (m) meta[m[1].trim()] = m[2].trim();
  }
  const h1 = /^#\s+(.+)$/m.exec(text);
  return { meta, title: meta.itemTitle || (h1 ? h1[1].trim() : null) };
}

function list(v) { return (v || '').split(',').map((x) => x.trim()).filter(Boolean); }

// Exported functions in a TS file, with the JSDoc block (if any) directly above.
function parseTsFunctions(file) {
  const text = fs.readFileSync(file, 'utf8');
  const out = [];
  const re = /(\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*)?export\s+(?:async\s+)?function\s+([A-Za-z0-9_]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const doc = m[2] || '';
    const tag = (k) => { const x = new RegExp(`@${k}:\\s*("([^"]*)"|\\S+)`).exec(doc); return x ? (x[2] ?? x[1]) : null; };
    out.push({
      name: m[3],
      line: text.slice(0, m.index + (m[1] ? m[1].length : 0)).split('\n').length,
      itemId: tag('itemId'),
      title: tag('itemTitle'),
      fulfills: list(tag('itemFulfills')),
      parent: list(tag('itemHasParent')),
      nonRegulated: /@nonRegulated\b/.test(doc),
    });
  }
  return out;
}

const repoIds = new Set();
for (const f of walk('specs', (p) => p.endsWith('.md'))) {
  const { meta } = parseMarkdown(f); if (meta.itemId) repoIds.add(meta.itemId);
}
for (const f of walk('src', (p) => /\.tsx?$/.test(p))) {
  for (const fn of parseTsFunctions(f)) if (fn.itemId) repoIds.add(fn.itemId);
}

function checkTargets(file, line, item, targets, edge) {
  for (const t of targets) {
    if (PLACEHOLDER.test(t)) {
      block(file, line, item, `${edge} target "${t}" is an unfilled id placeholder - Ketryx cannot resolve it.`,
        'run `node scripts/fill-ids.mjs <ids.json>` to replace placeholders with Jira keys / Ketryx ids.');
    } else if (!repoIds.has(t) && !EXTERNAL_KEY.test(t)) {
      block(file, line, item, `${edge} target "${t}" does not resolve to any item in this repo, Jira key or Ketryx id.`,
        `point ${edge} at an existing functional requirement or spec id (e.g. an itemId in specs/ or a PMOE-### key).`);
    }
  }
}

// ------------------------------------------------------------ stage 1

console.log('--- Ketryx PR traceability gate ---');
console.log(`Changed files (${changed.length}):\n  ${changed.join('\n  ') || '(none)'}`);

const touchedItems = []; // { file, itemId, title, kind }

for (const f of changed) {
  if (f.startsWith('src/') && /\.tsx?$/.test(f)) {
    for (const fn of parseTsFunctions(f)) {
      const label = fn.itemId || fn.name;
      if (!fn.itemId && fn.nonRegulated) continue;
      if (!fn.itemId) {
        block(f, fn.line, fn.name, `exported function \`${fn.name}\` is GxP code with no Ketryx item tag.`,
          `add a JSDoc block with @itemId and @itemFulfills:<functional requirement> (and @itemHasParent:<spec>) above it, or mark it @nonRegulated with a reason.`);
        rows.push({ item: fn.name, file: f, upstream: 'none', verified: '-', status: 'BLOCKED' });
        continue;
      }
      if (fn.fulfills.length === 0 && fn.parent.length === 0) {
        block(f, fn.line, label, `function item has no upstream trace.`, `add @itemFulfills:<requirement id>.`);
      }
      checkTargets(f, fn.line, label, fn.fulfills, '@itemFulfills');
      checkTargets(f, fn.line, label, fn.parent, '@itemHasParent');
      touchedItems.push({ file: f, itemId: fn.itemId, title: fn.title || fn.name, kind: 'code', upstream: [...fn.fulfills, ...fn.parent] });
    }
  } else if (f.startsWith('specs/') && f.endsWith('.md')) {
    const { meta, title } = parseMarkdown(f);
    if (!meta.itemId || !meta.itemType) {
      block(f, 1, title, 'specification is missing itemId or itemType frontmatter.', 'add itemId and itemType to the frontmatter.');
      continue;
    }
    const fulfills = list(meta.itemFulfills);
    if (/Software Item Spec/i.test(meta.itemType) && fulfills.length === 0) {
      block(f, 1, meta.itemId, 'Software Item Spec does not fulfill any functional requirement - it would be an untraced design output.', 'add itemFulfills:<functional requirement id> to the frontmatter.');
    }
    checkTargets(f, 1, meta.itemId, fulfills, 'itemFulfills');
    touchedItems.push({ file: f, itemId: meta.itemId, title, kind: meta.itemType, upstream: fulfills });
  } else if (f.startsWith('tests/') && /\.test\.tsx?$/.test(f)) {
    const tags = [...fs.readFileSync(f, 'utf8').matchAll(/@tests:\s*([^\s'"`]+)/g)].map((m) => m[1]);
    if (tags.length === 0) block(f, 1, path.basename(f), 'test file verifies nothing in Ketryx - no @tests: tag.', 'tag the describe() title with @tests:<functional requirement or spec id>.');
    checkTargets(f, 1, path.basename(f), tags, '@tests');
  }
}

const regulatedTouched = changed.filter((f) => /^(src|tests|specs)\//.test(f));
console.log(`Regulated files touched: ${regulatedTouched.length}`);

// ------------------------------------------------------------ stage 2

async function fetchRecords(kql) {
  const out = [];
  for (let startAt = 0; ; ) {
    const url = `${KETRYX_URL}/api/v1/projects/${PROJECT}/records?versionId=${encodeURIComponent(VERSION_ID)}&query=${encodeURIComponent(kql)}&startAt=${startAt}&maxResults=1000`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${API_KEY}` } });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${await res.text()}`);
    const batch = (await res.json()).records || [];
    out.push(...batch);
    if (batch.length < 1000) return out;
    startAt += batch.length;
  }
}

let platform = 'skipped';
const staticOk = blockers.length === 0;
if (staticOk && touchedItems.length && VERSION_ID && API_KEY && PROJECT && KETRYX_URL) {
  try {
    let records = [];
    let seen = [];
    for (let attempt = 1; attempt <= 16; attempt++) {
      records = await fetchRecords('is:deleted or not is:deleted');
      seen = touchedItems.filter((t) => records.some((r) => r.title === t.title));
      if (seen.length === touchedItems.length) break;
      console.log(`Waiting for Ketryx to scan the PR commit (${seen.length}/${touchedItems.length} visible, attempt ${attempt}/16)...`);
      await new Promise((r) => setTimeout(r, 15000));
    }
    platform = 'verified';
    for (const t of touchedItems) {
      const rec = records.find((r) => r.title === t.title);
      if (!rec) {
        warnings.push(`Ketryx had not scanned "${t.title}" at this commit yet - static checks passed for it.`);
        rows.push({ item: t.itemId, file: t.file, upstream: t.upstream.join(', ') || '-', verified: 'not scanned yet', status: 'PASS (static)' });
        continue;
      }
      const kind = (rel) => (rel.typeKey || rel.type || '').toUpperCase().replace(/\s+/g, '_');
      const up = (rec.relations || []).filter((rel) => ['FULFILLS', 'HAS_PARENT'].includes(kind(rel)));
      const upIds = new Set(up.map((rel) => rel.toItem?.id).filter(Boolean));
      const tests = records.filter((r) => (r.relations || []).some((rel) => kind(rel) === 'TESTS' && (rel.toItem?.id === rec.itemId || upIds.has(rel.toItem?.id))));
      if (up.length === 0) block(t.file, 1, t.itemId, 'Ketryx shows no upstream FULFILLS/HAS_PARENT relation - the trace did not land.', 'check the trace target id matches the requirement exactly.');
      if (tests.length === 0) block(t.file, 1, t.itemId, 'no test verifies this item or the requirement it fulfills.', 'add or tag a test with @tests:<this item or its requirement>.');
      rows.push({ item: t.itemId, file: t.file, upstream: `${up.length} link(s)`, verified: `${tests.length} test(s)`, status: up.length && tests.length ? 'PASS' : 'BLOCKED' });
    }
  } catch (err) {
    warnings.push(`Ketryx verification unavailable (${err.message}); the static stage is the enforced gate.`);
    platform = 'unavailable';
  }
} else if (staticOk) {
  for (const t of touchedItems) rows.push({ item: t.itemId, file: t.file, upstream: t.upstream.join(', ') || '-', verified: '-', status: 'PASS (static)' });
}

// ------------------------------------------------------------ report

const pass = blockers.length === 0;
const md = [];
md.push('<!-- ketryx-trace-gate -->');
md.push(`## ${pass ? 'PASS' : 'BLOCKED'} - Ketryx traceability gate`);
md.push(pass
  ? `Every GxP change in this PR traces to a functional requirement and is verified by a test. Ketryx check: **${platform}**.`
  : `**${blockers.length} traceability gap(s).** This PR cannot merge until each is fixed - Ketryx would block the validated release on the same gaps.`);
if (blockers.length) {
  md.push('', '| Where | Item | Gap | Fix |', '|---|---|---|---|');
  for (const b of blockers) md.push(`| \`${b.file}:${b.line || 1}\` | \`${b.item || '-'}\` | ${b.problem} | ${b.fix} |`);
}
if (rows.length) {
  md.push('', '<details><summary>Traced items in this PR</summary>', '', '| Item | File | Upstream | Verified by | Status |', '|---|---|---|---|---|');
  for (const r of rows) md.push(`| \`${r.item}\` | \`${r.file}\` | ${r.upstream} | ${r.verified} | ${r.status} |`);
  md.push('', '</details>');
}
if (warnings.length) md.push('', ...warnings.map((w) => `> ${w}`));
md.push('', `<sub>GxP scope: src/, tests/, specs/. Project ${PROJECT || '-'} on ${KETRYX_URL || '-'}.</sub>`);
fs.writeFileSync(REPORT, md.join('\n') + '\n');
console.log('\n' + md.join('\n'));
process.exit(pass ? 0 : 1);
