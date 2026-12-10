// The two keys Google gives a photo, as types that can't be mixed up.
//
// At run time each is a plain string; the type only says which kind of key it is, so passing a media
// key where Google's trash wants a dedup key, or a dedup key to a protection check keyed by media key,
// fails the typecheck instead of quietly finding nothing.
//
// A key gets its type where it comes in from outside, once each:
// - from Google: the page script's parser (page/normalize.ts) checks the value, then
//   names it with one of the functions below;
// - from the page script's answers, IndexedDB and messages: the record and answer types say which
//   kind each field holds, so a value read through them already has its type;
// - from the shared Kotlin rules, which only take and give JSON text: their parsed answers are typed
//   at the edge (duplicates/rules.ts, scan/report.ts).
// Nowhere else should make one from a plain string; tests make theirs with mk() and dk() (test/app/fakes.ts).
// The developer page and its labelling tools keep photo keys as plain strings (dev/devKeys.ts).

declare const kind: unique symbol;
type Key<K extends string> = string & { readonly [kind]: K };

/** Google's key for one photo or video in the library (AF1Qip…). Protection, choices and the analysis are keyed by it. */
export type MediaKey = Key<'MediaKey'>;
/** Google's other key for the same photo: the one its trash and restore requests take, and album membership is read by. */
export type DedupKey = Key<'DedupKey'>;

/** [value] as a media key. Only where it was checked to be one (page/normalize.ts). */
export const mediaKeyOf = (value: string): MediaKey => value as MediaKey;
/** [value] as a dedup key. Only where it was checked to be one (page/normalize.ts). */
export const dedupKeyOf = (value: string): DedupKey => value as DedupKey;
