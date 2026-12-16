// Which Rupee Radar this is, shown at the end of the Profile page.
// APP_VERSION goes up with each release (docs/ROADMAP.md lists them).
// BUILD is the commit: the deploy workflow writes its short hash over the
// placeholder, so a copy run from your own computer shows "local copy".

export const APP_VERSION = '3.1';
export const BUILD = '__ASSET_VERSION__';
export const IS_DEPLOYED = !BUILD.startsWith('__');
export const REPO_URL = 'https://github.com/anshpatel4204/rupee-radar';
