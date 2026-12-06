// Languages: English, Hindi and Gujarati.
//
// The English text is the key. t('Add transaction') gives the text in the
// current language, falling back to English when a translation is missing.
// Placeholders in braces are filled from vars: t('Hi {name}', { name }).
// Dictionaries live in js/i18n/<lang>.js and only the one in use is loaded.
//
// Static text in the HTML is marked instead of wrapped:
//   <h2 data-i18n>Your details</h2>               translates the text
//   <input data-i18n-attr="placeholder" …>        translates those attributes
// scripts/check-i18n.mjs checks every key has a Hindi and Gujarati entry.

import { getPrefs, onPrefsChange } from './prefs.js?v=__ASSET_VERSION__';

export const LANGUAGES = [
  { code: 'en', name: 'English', htmlLang: 'en-IN' },
  { code: 'hi', name: 'हिन्दी', htmlLang: 'hi' },
  { code: 'gu', name: 'ગુજરાતી', htmlLang: 'gu' },
];

const loaders = {
  hi: () => import('./i18n/hi.js?v=__ASSET_VERSION__'),
  gu: () => import('./i18n/gu.js?v=__ASSET_VERSION__'),
};

let language = 'en';
let dict = {};
let plurals = new Intl.PluralRules('en');
let collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
const listeners = new Set();

export function currentLanguage() {
  return language;
}

function fill(text, vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name) => (vars[name] === undefined ? match : String(vars[name])));
}

// t('Saved') / t('Deleted {name}', { name })
export function t(key, vars) {
  const entry = dict[key];
  const text = typeof entry === 'string' ? entry : entry && typeof entry === 'object' ? entry.other : key;
  return fill(text ?? key, vars);
}

// Plurals. The English "other" form is the key; a translation may be one
// string or { one, other }.
//   tp(n, '{count} transaction', '{count} transactions')
export function tp(count, one, other, vars = {}) {
  const all = { count, ...vars }; // pass { count: formatCount(n) } for 1,234
  const entry = dict[other];
  if (language === 'en' || entry === undefined) {
    return fill(count === 1 ? one : other, all);
  }
  if (typeof entry === 'string') return fill(entry, all);
  const form = plurals.select(count);
  return fill(entry[form] ?? entry.other, all);
}

// For text with an element inside, e.g. an email in bold:
//   el.replaceChildren(...tParts('Sent to {email}.', { email: strongNode }))
export function tParts(key, nodes, vars) {
  const text = t(key, vars);
  const parts = [];
  let last = 0;
  for (const match of text.matchAll(/\{(\w+)\}/g)) {
    parts.push(text.slice(last, match.index), nodes[match[1]] ?? match[0]);
    last = match.index + match[0].length;
  }
  parts.push(text.slice(last));
  return parts.filter((part) => part !== '');
}

// Built-in categories are stored in English and shown in the current
// language. Categories people make themselves keep the name they gave.
export function categoryName(category) {
  if (!category) return '';
  return category.user_id ? category.name : t(category.name);
}

// Sorting names the way the language expects.
export function compareText(a, b) {
  return collator.compare(a, b);
}

// fn(language) runs after a new language has loaded and the page's marked
// text has been translated, so the page can redraw what its scripts wrote.
export function onLanguageChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---------------------------------------------------------------------------
// Static text in the HTML
// ---------------------------------------------------------------------------

// The English originals, so switching back (or again) works.
const originalText = new WeakMap();
const originalAttrs = new WeakMap();

export function translatePage(root = document) {
  for (const node of root.querySelectorAll('[data-i18n]')) {
    if (!originalText.has(node)) originalText.set(node, node.textContent.trim().replace(/\s+/g, ' '));
    node.textContent = t(originalText.get(node));
  }
  for (const node of root.querySelectorAll('[data-i18n-attr]')) {
    let originals = originalAttrs.get(node);
    if (!originals) {
      originals = {};
      for (const name of node.dataset.i18nAttr.split(/\s+/).filter(Boolean)) {
        const value = node.getAttribute(name);
        if (value) originals[name] = value;
      }
      originalAttrs.set(node, originals);
    }
    for (const [name, value] of Object.entries(originals)) node.setAttribute(name, t(value));
  }
}

// ---------------------------------------------------------------------------
// Loading a language
// ---------------------------------------------------------------------------

async function load(code) {
  let next = {};
  let ready = code;
  if (loaders[code]) {
    try {
      next = (await loaders[code]()).default;
    } catch (error) {
      console.error(error);
      ready = 'en'; // the page still works in English
    }
  } else {
    ready = 'en';
  }
  const info = LANGUAGES.find((l) => l.code === ready);
  language = ready;
  dict = next;
  plurals = new Intl.PluralRules(info.htmlLang);
  collator = new Intl.Collator(info.htmlLang, { sensitivity: 'base', numeric: true });
  document.documentElement.lang = info.htmlLang;
  translatePage();
  // theme-init.js hides the page while a saved language loads, so English
  // never flashes first.
  document.documentElement.removeAttribute('data-lang-loading');
}

// Language changes load one after another, so the last one wins.
let switching = Promise.resolve();

async function switchTo(code) {
  await load(code);
  for (const fn of listeners) {
    try {
      fn(language);
    } catch (error) {
      console.error(error);
    }
  }
}

onPrefsChange((prefs, changed) => {
  if (!changed.includes('language')) return;
  switching = switching.then(() => switchTo(prefs.language));
});

// Every page waits for this before its own script runs (top-level await).
await load(getPrefs().language);
