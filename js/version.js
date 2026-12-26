// Which Rupee Radar this is. The Profile page and the sign-in page show
// just APP_VERSION ("Version 4.0"), which goes up with each release
// (docs/ROADMAP.md lists them). BUILD is the commit: the deploy workflow
// writes its short hash over the placeholder. It isn't shown; the Profile
// page keeps it in data-build, for support.

export const APP_VERSION = '4.1';
export const BUILD = '__ASSET_VERSION__';
export const IS_DEPLOYED = !BUILD.startsWith('__');
export const REPO_URL = 'https://github.com/anshpatel4204/rupee-radar';
