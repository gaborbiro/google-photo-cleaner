// What the developer clutter page works out to show, apart from its screens (tested in test/app/axesModel.test.ts).

import { removedPart, type AxisCategory, type AxisSettings } from '../search/clutterAxes';
import type { Scoring } from '../search/clutter';
import { faceVoteLine } from '../search/clutterFaces';
import { sharpnessPart } from '../search/clutterSharpness';

export const scoringName = (s: Scoring) => (s === 'raw' ? 'raw scores' : 'evened-out scores');

/**
 * One line of what [settings] for [scoring] are, for the finds' tabs and the review files; [sharpnessPart] names
 * [categories]. [withTrips]: says ", trips on" when trips are on (the page's line does; a lab request's doesn't).
 */
export function settingsSummary(scoring: Scoring, settings: AxisSettings, categories: readonly AxisCategory[], withTrips: boolean): string {
  return `${scoringName(scoring)}: subjects need a lead of ${settings.subject.margin}, settings ${settings.setting.margin}${settings.pooling > 0 ? `, pooling ${settings.pooling}` : ''}${withTrips && settings.trips.on ? ', trips on' : ''}${removedPart(settings.removed)}${settings.faces.weight > 0 ? `, face vote: ${faceVoteLine(settings.faces)}` : ''}${sharpnessPart(settings.sharpness, categories)}`;
}

/** [record] with [key] set to [value], or without it when undefined or 0. */
export function withWeightOrNone(record: Record<string, number>, key: string, value: number | undefined): Record<string, number> {
  const rest = Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
  return value === undefined || value === 0 ? rest : { ...rest, [key]: value };
}

/** [record] with [key]'s own minimum lead set to [value], or left out (its axis's) when undefined; 0 is kept. */
export function withLead(record: Record<string, number>, key: string, value: number | undefined): Record<string, number> {
  const rest = Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
  return value === undefined ? rest : { ...rest, [key]: value };
}
