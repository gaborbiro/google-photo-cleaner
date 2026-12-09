// The sharpness check (2026-12-08, on the developer page; lab ql01, docs/clutter-lab.md): the scan's sharpness of each
// photo (the variance of the Laplacian on its 512 px preview, ai/quality.ts) checks the AI model on the forms it is set
// for, Accidental shots. Of 2,464 photos labelled keep, nine in ten are sharper than 440 and none is at 10 or less; the
// AI alone offered sharp photos of walls, floors and things to fix as accidental shots, and missed black and smeared
// frames by a hair. So, after matching ([matchAxes]): a form photo sharper than [SharpnessCheck.sharpAbove] no longer
// counts, and one at [SharpnessCheck.blurBelow] or less counts whenever its form leads its tag at all. Darkness is left
// out: below brightness 30 there were twice as many keepers (night photos) as accidental shots.

import type { AxisCategory, AxisMatch, AxisSettings } from './clutterAxes';
import type { Quality } from '../ai/quality';

/** The sharpness check's settings, part of each scoring's settings ([AxisSettings.sharpness]). */
export interface SharpnessCheck {
  /** The forms (ids) it checks; none: off. */
  forms: string[];
  /** Sharper than this, a checked form doesn't count: a sharp photo wasn't a failed shot. */
  sharpAbove: number;
  /** This sharp or less, a checked form counts when it leads its tag at all, whatever its minimum lead. */
  blurBelow: number;
}

/** Off, with what it starts at when turned on (lab ql01, 2026-12-04). */
export const SHARPNESS_CHECK_OFF: SharpnessCheck = { forms: [], sharpAbove: 300, blurBelow: 10 };

/** What the check reads of a photo: the quality the scan measured, beside its fingerprint. */
export interface Measured {
  quality?: Quality;
}

/** Why [check] can't be used, or null. */
export function sharpnessCheckProblem(check: unknown): string | null {
  const c = check as Partial<SharpnessCheck> | null;
  if (typeof c !== 'object' || c === null || Array.isArray(c)) return 'the sharpness check must be { forms, sharpAbove, blurBelow }';
  if (!Array.isArray(c.forms) || !c.forms.every((id) => typeof id === 'string' && id !== '')) return 'the forms the sharpness check is for must be a list of ids';
  const level = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
  if (!level(c.sharpAbove)) return 'the sharpness above which a form doesn’t count must be 0 or more';
  if (!level(c.blurBelow)) return 'the sharpness at or below which a form counts on any lead must be 0 or more';
  if ((c.blurBelow as number) >= (c.sharpAbove as number)) return 'the sharpness for any lead must be below the one above which a form doesn’t count';
  return null;
}

/** "Accidental shots: not sharper than 300, on any lead at 10 or less", or "off". */
export function sharpnessCheckLine(check: SharpnessCheck, labelOf: (id: string) => string): string {
  if (check.forms.length === 0) return 'off';
  return `${check.forms.map(labelOf).join(', ')}: not sharper than ${check.sharpAbove}, on any lead at ${check.blurBelow} or less`;
}

/** ", sharpness: Accidental shots: …" for a line of settings, the forms named as in [categories]; nothing when off. */
export function sharpnessPart(check: SharpnessCheck, categories: readonly AxisCategory[]): string {
  if (check.forms.length === 0) return '';
  const labelOf = (id: string) => {
    const category = categories.find((c) => c.id === id);
    if (!category) throw new Error(`The sharpness check names “${id}”, which isn't in the list`);
    return category.label;
  };
  return `, sharpness: ${sharpnessCheckLine(check, labelOf)}`;
}

/**
 * [matches] with the sharpness check of [settings] applied to their tags: a checked form that is a photo's best in its
 * tag no longer counts when the photo ([photos], by key) is sharper than [SharpnessCheck.sharpAbove], and counts when it
 * is at [SharpnessCheck.blurBelow] or less and the form leads at all (and scores at least the form's minimum). Off, the
 * matches as they are. With it on, every photo must have its quality.
 */
export function withSharpness(matches: readonly AxisMatch[], categories: readonly AxisCategory[], settings: AxisSettings, photos: ReadonlyMap<string, Measured>): AxisMatch[] {
  const check = settings.sharpness;
  if (check.forms.length === 0) return [...matches];
  return matches.map((m) => {
    let changed = false;
    const tags = m.tags.map((t) => {
      const form = categories[t.best];
      if (!form) throw new Error(`No form ${t.best} for a matched photo`);
      if (!check.forms.includes(form.id)) return t;
      const quality = photos.get(m.mediaKey)?.quality;
      if (quality === undefined) throw new Error('The sharpness check needs the quality the scan measured of every photo');
      const counts = quality.sharpness > check.sharpAbove ? false : quality.sharpness <= check.blurBelow && t.lead > 0 && t.score >= settings.form.minScore ? true : t.counts;
      if (counts === t.counts) return t;
      changed = true;
      return { ...t, counts };
    });
    return changed ? { ...m, tags } : m;
  });
}
