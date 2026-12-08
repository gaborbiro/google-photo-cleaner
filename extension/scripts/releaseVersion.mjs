import { appendFileSync, readFileSync } from 'node:fs';

// A release carries the source manifest's version unchanged, so the version tested in a local build
// is the version released and submitted. (Until 2026-11-18 CI stamped 0.5.0 + its run number
// instead, which collided with the local numbers; releases up to v0.5.12 used that scheme.)
//
// Only three-part versions (0.6.15) are releases. A local rebuild raises a fourth part instead
// (0.6.14.1, 0.6.14.2, …, counting from the last release), so the store's versions go up one at a
// time while every local build still shows a new number. A four-part version on master releases
// nothing; Submit to Chrome Web Store sets the next three-part version (storeVersion) and releases it
// (AGENTS.md, docs/github-releases.md).

const part = '(0|[1-9]\\d*)';
const chromeVersion = new RegExp(`^${part}(\\.${part}){0,3}$`);
const releaseForm = new RegExp(`^${part}\\.${part}\\.${part}$`);

const parse = (version) => {
  if (typeof version !== 'string' || !chromeVersion.test(version)) return null;
  const parts = version.split('.').map(Number);
  return parts.some((part) => part > 65535) ? null : parts;
};
const parseRelease = (version) => (typeof version === 'string' && releaseForm.test(version) ? parse(version) : null);
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const highestRelease = (publishedTags) => publishedTags.map((tag) => /^v(.+)$/.exec(tag)?.[1]).map(parseRelease).filter(Boolean)
  .reduce((a, b) => (!a || compare(b, a) > 0 ? b : a), null);

/**
 * The version Submit to Chrome Web Store sends. A three-part version is a release already and is sent
 * as it is (to finish one whose release or submission failed, or a version set by hand, such as 1.0.0).
 * A local build version becomes the next patch or minor release after its first three parts and after
 * every published release: 0.6.14.23 → 0.6.15 or 0.7.0. The person submitting chooses which; the
 * workflow does the arithmetic.
 */
export function storeVersion(source, publishedTags, level) {
  if (!['patch', 'minor'].includes(level)) throw new Error('The release must be the next patch or minor version.');
  const parts = parse(source);
  if (!parts) throw new Error('Source manifest version must be a version Chrome accepts: up to four numbers from 0 to 65535.');
  if (parseRelease(source)) return source;
  const own = [parts[0], parts[1] ?? 0, parts[2] ?? 0];
  const highest = highestRelease(publishedTags);
  const [major, minor, patch] = highest && compare(highest, own) > 0 ? highest : own;
  const next = level === 'minor' ? [major, minor + 1, 0] : [major, minor, patch + 1];
  if (next.some((part) => part > 65535)) throw new Error(`The next ${level} version after ${major}.${minor}.${patch} is beyond Chrome's limits.`);
  return next.join('.');
}

/**
 * The version to release, or null with the reason when there is nothing new to release: the manifest
 * version must be a three-part release version higher than every published release, so a release is
 * never replaced and versions never go backwards (for example after a revert).
 */
export function releaseVersion(source, publishedTags) {
  if (!parse(source)) throw new Error('Source manifest version must be a version Chrome accepts: up to four numbers from 0 to 65535.');
  const parts = parseRelease(source);
  if (!parts) {
    return { version: null, reason: `The source manifest version ${source} is a local build version; no release. Submit to Chrome Web Store releases it as the next version, ${storeVersion(source, publishedTags, 'patch')} (or the next minor version).` };
  }
  const highest = highestRelease(publishedTags);
  if (highest && compare(parts, highest) <= 0) {
    return { version: null, reason: `The source manifest version ${source} is not higher than the last release v${highest.join('.')}; no release. Raise the version in extension/static-app/manifest.json to release.` };
  }
  return { version: source, reason: null };
}

export function prepareRelease(path, environment, publishedTags) {
  if (environment.GITHUB_REF !== 'refs/heads/master' || !['push', 'workflow_dispatch'].includes(environment.GITHUB_EVENT_NAME)) throw new Error('Releases may only be prepared for a push or manual run on master.');
  if (!/^[a-f0-9]{40}$/.test(environment.GITHUB_SHA ?? '')) throw new Error('A complete source commit is required.');
  const { version, reason } = releaseVersion(JSON.parse(readFileSync(path, 'utf8')).version, publishedTags);
  if (version && environment.GITHUB_OUTPUT) appendFileSync(environment.GITHUB_OUTPUT, `version=${version}\n`);
  return { version, reason };
}

if (import.meta.main) {
  const tags = readFileSync(process.argv[2], 'utf8').split(/\r?\n/).filter(Boolean);
  const { version, reason } = prepareRelease('static-app/manifest.json', process.env, tags);
  console.log(version ? `Release version: ${version}` : `::warning title=No release::${reason}`);
}
