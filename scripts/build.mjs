// Keeps the page heads and the service worker in step with the code (v4.4).
// Run after adding, removing or moving a module or an import:
//
//   node scripts/build.mjs          write the changes
//   node scripts/build.mjs --check  only check (exit 1 when out of date)
//
// 1. Every page lists, in its <head>, every module it loads at start
//    (<link rel="modulepreload">). The browser then fetches them all at
//    once, instead of finding each import only after the file before it has
//    arrived: one wait instead of five or six.
// 2. sw.js gets the list of the app's own files, which it keeps on the
//    device so later visits barely touch the network.
//
// Nothing is bundled or minified: the files stay as they are, and the site
// still runs straight from the folder. Imports inside import() are loaded
// when needed and aren't preloaded (the Hindi and Gujarati text, for one).

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');
const TOKEN = '?v=__ASSET_VERSION__';
// The Supabase library: also preloaded, from the CDN (see js/supabaseClient.js).
const SUPABASE = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm';

const read = (path) => readFileSync(join(ROOT, path), 'utf8');

// Static imports of a module: import … from '…', import '…', export … from '…'.
function importsOf(file) {
  const source = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const found = new Set();
  const pattern = /(?:^|[;\s])(?:import|export)\s*(?:[^'"();]*?\s*from\s*)?['"]([^'"]+)['"]/g;
  for (const match of source.matchAll(pattern)) {
    const spec = match[1];
    if (spec.startsWith('http')) {
      found.add(spec);
      continue;
    }
    if (!spec.startsWith('.')) continue;
    const path = posix.normalize(posix.join(posix.dirname(file), spec.split('?')[0]));
    if (!existsSync(join(ROOT, path))) throw new Error(`${file}: imports ${spec}, which doesn't exist`);
    found.add(path);
  }
  return found;
}

// Every module a page needs at start, in the order they're first reached.
function moduleGraph(entries) {
  const seen = new Set();
  const order = [];
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    order.push(file);
    if (file.startsWith('http')) return;
    for (const dep of importsOf(file)) visit(dep);
  };
  entries.forEach(visit);
  return order;
}

const pages = readdirSync(ROOT).filter((name) => name.endsWith('.html')).sort();
let stale = [];

function replaceBlock(text, start, end, body, file) {
  const from = text.indexOf(start);
  const to = text.indexOf(end);
  if (from === -1 || to === -1 || to < from) throw new Error(`${file}: missing ${start} … ${end}`);
  return text.slice(0, from + start.length) + body + text.slice(to);
}

const allModules = new Set();
for (const page of pages) {
  const html = read(page);
  const entries = [...html.matchAll(/<script type="module" src="([^"?]+)\?v=__ASSET_VERSION__"><\/script>/g)].map((m) => m[1]);
  if (!entries.length) continue;
  const graph = moduleGraph(entries);
  graph.forEach((file) => allModules.add(file));
  // The entry scripts themselves are already in the head.
  const links = graph
    .filter((file) => !entries.includes(file))
    .map((file) => (file.startsWith('http')
      ? `  <link rel="modulepreload" href="${file}" crossorigin>`
      : `  <link rel="modulepreload" href="${file}${TOKEN}">`));
  const block = `\n${links.join('\n')}\n  `;
  const next = replaceBlock(html, '<!-- modulepreload:start -->', '<!-- modulepreload:end -->', block, page);
  if (next !== html) {
    stale.push(page);
    if (!CHECK) writeFileSync(join(ROOT, page), next);
  }
}

// Everything the app is made of, for the service worker.
function filesUnder(dir) {
  const out = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const path = posix.join(dir, name);
    if (statSync(join(ROOT, path)).isDirectory()) out.push(...filesUnder(path));
    else out.push(path);
  }
  return out;
}
const appFiles = [
  ...pages,
  ...filesUnder('css'),
  ...filesUnder('js'),
  ...filesUnder('assets'),
  'manifest.webmanifest',
].filter((path) => !/\.(md|map)$/.test(path)).sort();

const sw = read('sw.js');
const list = `\nconst APP_FILES = [\n${appFiles.map((path) => `  '${path}',`).join('\n')}\n];\nconst CDN_FILES = ['${SUPABASE}'];\n`;
const nextSw = replaceBlock(sw, '// files:start', '// files:end', list, 'sw.js');
if (nextSw !== sw) {
  stale.push('sw.js');
  if (!CHECK) writeFileSync(join(ROOT, 'sw.js'), nextSw);
}

// The pinned Supabase version must be the one the app imports.
if (!read('js/supabaseClient.js').includes(SUPABASE)) {
  console.error(`js/supabaseClient.js doesn't import ${SUPABASE}`);
  process.exit(1);
}

if (CHECK && stale.length) {
  console.error(`Out of date: ${stale.join(', ')}. Run: node scripts/build.mjs`);
  process.exit(1);
}
console.log(CHECK
  ? `Up to date: ${pages.length} pages, ${allModules.size} modules, ${appFiles.length} app files.`
  : `Wrote ${stale.length ? stale.join(', ') : 'nothing (up to date)'}.`);
