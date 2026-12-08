import { readFileSync, writeFileSync } from 'node:fs';
import { storeVersion } from './releaseVersion.mjs';

// Submit to Chrome Web Store's first step: sets the source manifest to the version it will release
// and send (storeVersion), changing only the version line. The workflow commits that to master, so
// master's manifest has the released number and local rebuilds go on from it (0.6.15.1, …).

export function setStoreVersion(path, publishedTags, level) {
  const text = readFileSync(path, 'utf8');
  const source = JSON.parse(text).version;
  const version = storeVersion(source, publishedTags, level);
  if (version === source) return { version, changed: false };
  const line = /("version"\s*:\s*")([^"]*)(")/g;
  if ((text.match(line) ?? []).length !== 1) throw new Error('The manifest must have exactly one "version" line.');
  writeFileSync(path, text.replace(line, `$1${version}$3`));
  return { version, changed: true };
}

if (import.meta.main) {
  const [tagsPath, level] = process.argv.slice(2);
  const tags = readFileSync(tagsPath, 'utf8').split(/\r?\n/).filter(Boolean);
  const { version } = setStoreVersion('static-app/manifest.json', tags, level);
  console.log(version);
}
