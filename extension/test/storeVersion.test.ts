import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { releaseVersion, storeVersion } from '../scripts/releaseVersion.mjs';
import { setStoreVersion } from '../scripts/storeVersion.mjs';

let dir: string;
afterEach(() => { if (dir) rmSync(dir, { recursive: true }); dir = ''; });

it('releases a local build version as the next patch or minor version after its first three parts', () => {
  expect(storeVersion('0.6.14.23', ['v0.6.14', 'v0.6.4'], 'patch')).toBe('0.6.15');
  expect(storeVersion('0.6.14.23', ['v0.6.14'], 'minor')).toBe('0.7.0');
  expect(storeVersion('0.6.14.1', [], 'patch')).toBe('0.6.15');
  // Numeric, not text, ordering.
  expect(storeVersion('0.9.9.2', ['v0.9.10', 'v0.10.0'], 'patch')).toBe('0.10.1');
});

it('never releases a version that is not above every published release', () => {
  // A local version behind the last release (an old branch) still releases above it.
  expect(storeVersion('0.6.14.23', ['v0.6.15', 'v0.6.14'], 'patch')).toBe('0.6.16');
  expect(storeVersion('0.6.14.23', ['v0.6.15'], 'minor')).toBe('0.7.0');
  expect(storeVersion('0.6.14.23', ['v0.7.0'], 'minor')).toBe('0.8.0');
  // Store tags, four-part tags and odd names are not releases.
  expect(storeVersion('0.6.14.23', ['store-v0.9.0', 'v0.8.0.1', 'nightly'], 'patch')).toBe('0.6.15');
});

it('sends a three-part version as it is: a release to finish, or one set by hand', () => {
  expect(storeVersion('0.6.15', ['v0.6.14'], 'patch')).toBe('0.6.15');
  expect(storeVersion('0.6.15', ['v0.6.15'], 'minor')).toBe('0.6.15');
  expect(storeVersion('1.0.0', ['v0.6.15'], 'patch')).toBe('1.0.0');
});

it('names the same next version in the No release warning as Submit would release', () => {
  expect(releaseVersion('0.6.14.23', ['v0.6.15']).reason).toContain('0.6.16');
});

it('refuses versions Chrome would not accept, an unknown kind of release, and going past Chrome limits', () => {
  for (const version of ['0.6.14.1.2', '0.06.1', 'anything', '', undefined]) expect(() => storeVersion(version as string, [], 'patch')).toThrow();
  expect(() => storeVersion('0.6.14.1', [], 'major' as 'patch')).toThrow('patch or minor');
  expect(() => storeVersion('0.6.65535.1', [], 'patch')).toThrow("Chrome's limits");
});

it('changes only the version line of the manifest, and nothing when the version is a release already', () => {
  dir = mkdtempSync(join(tmpdir(), 'photo-cleaner-store-'));
  const manifest = join(dir, 'manifest.json');
  const original = '{\r\n  "manifest_version": 3,\r\n  "version": "0.6.14.23",\r\n  "key": "abc"\r\n}\r\n';
  writeFileSync(manifest, original);
  expect(setStoreVersion(manifest, ['v0.6.14'], 'patch')).toEqual({ version: '0.6.15', changed: true });
  expect(readFileSync(manifest, 'utf8')).toBe(original.replace('0.6.14.23', '0.6.15'));
  expect(setStoreVersion(manifest, ['v0.6.14'], 'minor')).toEqual({ version: '0.6.15', changed: false });
  expect(readFileSync(manifest, 'utf8')).toBe(original.replace('0.6.14.23', '0.6.15'));
});
