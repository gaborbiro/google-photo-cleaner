export type ReleaseDecision = { version: string; reason: null } | { version: null; reason: string };
export function releaseVersion(source: string, publishedTags: string[]): ReleaseDecision;
export function storeVersion(source: string, publishedTags: string[], level: 'patch' | 'minor'): string;
export function prepareRelease(path: string, environment: Record<string, string | undefined>, publishedTags: string[]): ReleaseDecision;
