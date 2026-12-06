#!/usr/bin/env node
// Checks the Hindi and Gujarati dictionaries against the text the app uses.
//
//   node scripts/check-i18n.mjs          report, exit 1 if anything is missing
//   node scripts/check-i18n.mjs --keys   print every key as JSON (for translators)
//
// Keys come from:
//   - t('…'), tParts('…') and tp(n, 'one', 'other') in js/
//   - maps marked "// i18n: English keys" (their quoted values)
//   - data-i18n text, data-i18n-attr and data-password-toggle attributes in the HTML
//   - built-in category names in supabase/seed.sql
// It also lists JS strings that look like interface text but aren't wrapped.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LANGS = ['hi', 'gu'];

function walk(dir, ext, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== 'i18n') walk(path, ext, out);
    } else if (path.endsWith(ext)) {
      out.push(path);
    }
  }
  return out;
}

const keys = new Map(); // key → { plural: bool, where: Set }
function add(key, where, plural = false) {
  const entry = keys.get(key) || { plural: false, where: new Set() };
  entry.plural ||= plural;
  entry.where.add(where);
  keys.set(key, entry);
}

// A JS string literal: '…' or "…" (no template literals as keys).
const STR = String.raw`'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"`;
const unescape = (s) => s.replace(/\\(['"\\])/g, '$1');
const value = (m, i) => unescape(m[i] ?? m[i + 1]);

const looseText = [];
const pluralOnes = new Set(); // English 'one' forms: not keys, but not loose text either

for (const file of walk(join(ROOT, 'js'), '.js')) {
  const where = relative(ROOT, file);
  const raw = readFileSync(file, 'utf8');
  // Comment lines are left out, so examples in comments aren't keys.
  const src = raw.split('\n').map((l) => (/^\s*\/\//.test(l) ? '' : l)).join('\n');

  for (const m of src.matchAll(new RegExp(String.raw`\b(?:t|tParts)\(\s*(?:${STR})`, 'g'))) add(value(m, 1), where);
  for (const m of src.matchAll(new RegExp(String.raw`\btp\(\s*[^,]+,\s*(?:${STR})\s*,\s*(?:${STR})`, 'g'))) {
    add(value(m, 3), where, true);
    pluralOnes.add(value(m, 1));
  }

  // Marked maps: every quoted value up to the end of the literal.
  for (const m of raw.matchAll(/\/\/ i18n: English keys[^\n]*\n([\s\S]*?)\n?(?:\};|\];)/g)) {
    for (const v of m[1].matchAll(new RegExp(String.raw`(?:label|name|:)\s*:?\s*(?:${STR})`, 'g'))) {
      const text = value(v, 1);
      if (!/^#|^[a-z_-]+$/.test(text)) add(text, where);
    }
  }

  // Strings that read like interface text but aren't inside t()/tp().
  // Opt out with "i18n-ignore" on the line, or "i18n-ignore-file" anywhere.
  if (!raw.includes('i18n-ignore-file')) {
    src.split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*|import )/.test(line) || /\bt\(|\btp\(|tParts\(|i18n-ignore/.test(line)) return;
      for (const m of line.matchAll(new RegExp(STR, 'g'))) {
        const text = value(m, 1);
        if (/^[A-Z][a-z]+(?:[ ,.’'][^]*)?[a-z.…!?]$/.test(text) && /\s/.test(text)) {
          looseText.push({ at: `${where}:${i + 1}`, text });
        }
      }
    });
  }
}

const decode = (s) => s
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');

for (const file of readdirSync(ROOT).filter((f) => f.endsWith('.html'))) {
  const src = readFileSync(join(ROOT, file), 'utf8');
  for (const m of src.matchAll(/<(\w+)\b([^>]*\sdata-i18n(?=[\s>])[^>]*)>([\s\S]*?)<\/\1>/g)) {
    add(decode(m[3].trim().replace(/\s+/g, ' ')), file);
  }
  // Labels for the show-password buttons (js/utils/password-toggle.js)
  for (const m of src.matchAll(/\sdata-password-toggle="([^"]+)"/g)) add(decode(m[1]), file);
  for (const m of src.matchAll(/<\w+\b([^>]*\sdata-i18n-attr="([^"]+)"[^>]*)>/g)) {
    for (const name of m[2].split(/\s+/)) {
      const attr = m[1].match(new RegExp(String.raw`\s${name}="([^"]*)"`));
      if (attr && attr[1]) add(decode(attr[1]), file);
    }
  }
}

const seed = readFileSync(join(ROOT, 'supabase', 'seed.sql'), 'utf8');
for (const m of seed.matchAll(/\(null,\s*'((?:[^']|'')+)',\s*'(expense|income)'/g)) add(m[1].replace(/''/g, "'"), 'seed.sql');

if (process.argv.includes('--keys')) {
  console.log(JSON.stringify([...keys.keys()].sort(), null, 2));
  process.exit(0);
}

// Placeholders like {name} must match between English and the translation.
const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

let problems = 0;
for (const lang of LANGS) {
  const dict = (await import(pathToFileURL(join(ROOT, 'js', 'i18n', `${lang}.js`)).href)).default;
  const missing = [];
  const wrong = [];
  for (const [key, info] of keys) {
    const entry = dict[key];
    if (entry === undefined || entry === '') { missing.push(key); continue; }
    const forms = typeof entry === 'string' ? [entry] : Object.values(entry);
    if (info.plural && typeof entry === 'object' && !entry.other) wrong.push(`${key}  (plural entry needs "other")`);
    for (const form of forms) {
      if (placeholders(form) !== placeholders(key)) wrong.push(`${key}  →  ${form}  (placeholders differ)`);
    }
  }
  const unused = Object.keys(dict).filter((key) => !keys.has(key));
  console.log(`${lang}: ${keys.size - missing.length}/${keys.size} translated`);
  for (const key of missing) console.log(`  missing: ${key}   [${[...keys.get(key).where].join(', ')}]`);
  for (const line of wrong) console.log(`  check:   ${line}`);
  for (const key of unused) console.log(`  unused:  ${key}`);
  problems += missing.length + wrong.length;
}

const notWrapped = looseText.filter(({ text }) => !keys.has(text) && !pluralOnes.has(text));
if (notWrapped.length) {
  console.log('\nJS strings that look like interface text but aren’t translated:');
  for (const { at, text } of notWrapped) console.log(`  ${at}  ${text}`);
}

process.exit(problems ? 1 : 0);
