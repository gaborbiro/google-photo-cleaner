// Trips: which days of the library were spent away, so that clutter suggestions can keep photos that look
// like nothing on their own (a café table abroad, a shop's interior on a city break). See
// docs/trip-detection.md.
//
// Worked out each time from what is stored already, and never stored itself: each photo's date, its time
// zone, and what the AI makes of it. Never a place: Photo Cleaner doesn't read locations.
//
// A day is a trip day when
// - it is a keeper day: enough of its photos suggest being away (a view, a landmark, a museum, a beach…), and
//   clearly more of them than on the user's usual day around then; or
// - its photos were taken in a time zone the user is rarely in around then.
// Trip days at most [TripSettings.bridgeDays] apart are one trip, with the days between them; the day
// before or after a trip joins it when it has a photo of a journey or an airport.
//
// "Usual" is measured over the days around each day, not the whole library: how many photos people take,
// and of what, changes over the years (a 2008 camera isn't a 2024 phone; travelling more, or less, at some
// times of life). It is the median of the days' shares, so the trips themselves don't raise it.

import { count, n } from '../shared/format';
import type { LocationField } from '../scan/model';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export interface TripSettings {
  /** Whether trips count at all. */
  on: boolean;
  /** The hour a day starts at, so a late night belongs to its evening (0 to 12). */
  dayStartHour: number;
  /** Keeper day: the photos that suggest being away it needs at least. */
  awayPhotos: number;
  /** Keeper day: the share of its photos that must suggest being away, at least (0 to 1). */
  awayShare: number;
  /** Keeper day: …and at least this many times the user's usual share (the median day's) around then. */
  usualFactor: number;
  /** How many days either side "usual" (and "home", for time zones) is measured over. */
  usualWindowDays: number;
  /** How many days without trip signs between two trip days still make them one trip. */
  bridgeDays: number;
  /** Whether a day taken in another time zone than home's is a trip day. */
  timeZones: boolean;
  /** Time zones: the share of the days around it a time zone needs to count as home (0 to 1). */
  homeZoneShare: number;
}

/** What the page starts with (2026-11-26, before any measuring). Off until its cost is known. */
export const STARTING_TRIP_SETTINGS: TripSettings = {
  on: false,
  dayStartHour: 4,
  awayPhotos: 3,
  awayShare: 0.2,
  usualFactor: 2,
  usualWindowDays: 182,
  bridgeDays: 1,
  timeZones: true,
  homeZoneShare: 0.25,
};

/** What is wrong with [s], said for the settings panel; null when nothing is. */
export function tripSettingsProblem(s: TripSettings): string | null {
  const whole = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
  const within = (v: number, min: number, max: number) => Number.isFinite(v) && v >= min && v <= max;
  if (!whole(s.dayStartHour, 0, 12)) return 'The day starts at a whole hour from 0 to 12.';
  if (!whole(s.awayPhotos, 1, 1000)) return 'A keeper day needs at least 1 photo that suggests being away.';
  if (!within(s.awayShare, 0, 1)) return 'The share of photos that suggest being away is from 0 to 1.';
  if (!within(s.usualFactor, 0, 100)) return 'Times the usual share is from 0 to 100.';
  if (!whole(s.usualWindowDays, 7, 3650)) return '“Usual” is measured over 7 to 3,650 days either side.';
  if (!whole(s.bridgeDays, 0, 30)) return 'Trip days 0 to 30 days apart can be joined.';
  if (!within(s.homeZoneShare, 0.01, 1)) return 'A home time zone needs a share from 0.01 to 1 of the days.';
  return null;
}

/**
 * Keep categories (by id, in the clutter list: search/clutterAxes.ts) whose photos suggest being away, but
 * not their descriptions in [AT_HOME]. People, children, pets, celebrations and hobbies don't: they happen
 * at home as much, and a birthday at home doesn't make that day's photo of a charger worth keeping.
 */
export const AWAY_CATEGORIES: readonly string[] = ['views', 'landmarks', 'journeys', 'travel', 'heritage', 'nature', 'adventures'];

/** Descriptions of [AWAY_CATEGORIES] seen as often near home: they don't suggest being away. */
export const AT_HOME: readonly string[] = [
  'a rainbow or dramatic clouds',
  'a garden', 'a park with trees', 'deep snow in winter',
  'a gym', 'a swimming pool', 'a playground', 'a sports game', 'a concert', 'a party', 'a theatre stage', 'a nightclub dance floor', 'a protest or march with placards',
];

/** What makes the day before or after a trip part of it: a journey (by its category id), or one of these descriptions. */
export const TRAVEL_CATEGORIES: readonly string[] = ['journeys'];
export const TRAVEL_DESCRIPTIONS: readonly string[] = ['an airport terminal', 'inside an airplane cabin'];

/** Whether a photo heard as the keep category [categoryId], scoring as [description], suggests being away. */
export function suggestsAway(categoryId: string, description: string): boolean {
  return AWAY_CATEGORIES.includes(categoryId) && !AT_HOME.includes(description);
}

/** Whether a photo whose best category is [categoryId], scoring as [description], suggests a travel day. */
export function suggestsTravel(categoryId: string, description: string): boolean {
  return TRAVEL_CATEGORIES.includes(categoryId) || TRAVEL_DESCRIPTIONS.includes(description);
}

/** One photo, as trips read it. */
export interface TripPhoto {
  mediaKey: string;
  takenAtMs: number;
  /** Its time zone, as an offset from UTC; null when unknown (the day is then the browser's). */
  takenOffsetMs: number | null;
  /** Whether it counts in its day: not a screenshot or a meme, whose dates say nothing about where one was. */
  counted: boolean;
  /** Whether it suggests being away ([suggestsAway]). */
  away: boolean;
  /** Whether it suggests a travel day ([suggestsTravel]). */
  travelling: boolean;
}

/** Why a day is part of a trip. */
export type TripReason = 'KEEPER_DAY' | 'TIME_ZONE' | 'BETWEEN' | 'TRAVEL_DAY';

export const TRIP_REASON_TEXT: Record<TripReason, string> = {
  KEEPER_DAY: 'a keeper day',
  TIME_ZONE: 'another time zone',
  BETWEEN: 'between trip days',
  TRAVEL_DAY: 'a travel day',
};

/** A day of the library, as trips measured it. [day]: days since 1 January 1970, by the calendar where the photos were taken. */
export interface TripDay {
  day: number;
  /** Photos counted ([TripPhoto.counted]). */
  photos: number;
  /** Of them, those that suggest being away. */
  away: number;
  /** The usual share of photos that suggest being away, around then: the median day's. */
  usualShare: number;
  /** The time zone most of its photos were taken in; null when none is known. */
  offsetMs: number | null;
  /** Whether that time zone is home around then; null when unknown. */
  homeZone: boolean | null;
  /** Why it is part of a trip; null when it isn't. */
  reason: TripReason | null;
}

export interface Trip {
  firstDay: number;
  lastDay: number;
  /** All its photos, counted or not. */
  photos: number;
}

export interface Trips {
  /** The photos on trips, and why their day is part of one. Empty when trips are off. */
  byPhoto: Map<string, TripReason>;
  trips: Trip[];
  /** Every day with photos, and the days that joined a trip without any. */
  days: Map<number, TripDay>;
}

/** The day [photo] was taken on, by the calendar where it was taken (the browser's when its time zone is unknown). */
export function tripDayOf(photo: Pick<TripPhoto, 'takenAtMs' | 'takenOffsetMs'>, dayStartHour: number): number {
  const shifted = photo.takenAtMs - dayStartHour * HOUR_MS;
  if (photo.takenOffsetMs !== null) return Math.floor((shifted + photo.takenOffsetMs) / DAY_MS);
  const local = new Date(shifted);
  return Math.round(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()) / DAY_MS);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** The value that comes most often in [counts]; on a tie, the smallest (so the answer never depends on order). */
function mostCommon(counts: Map<number, number>): number | null {
  let best: number | null = null;
  for (const [value, count] of counts) {
    const bestCount = best === null ? -1 : counts.get(best)!;
    if (count > bestCount || (count === bestCount && value < best!)) best = value;
  }
  return best;
}

/** The trips in [photos], with [settings]. With trips off, none. */
export function findTrips(photos: readonly TripPhoto[], settings: TripSettings): Trips {
  const problem = tripSettingsProblem(settings);
  if (problem !== null) throw new Error(`Trip settings: ${problem}`);
  if (!settings.on) return { byPhoto: new Map(), trips: [], days: new Map() };

  // Each day: its photos, those that suggest being away or travelling, and its time zones.
  interface Tally { photos: number; away: number; travelling: boolean; offsets: Map<number, number>; all: string[] }
  const tallies = new Map<number, Tally>();
  for (const photo of photos) {
    const day = tripDayOf(photo, settings.dayStartHour);
    let t = tallies.get(day);
    if (!t) tallies.set(day, (t = { photos: 0, away: 0, travelling: false, offsets: new Map(), all: [] }));
    t.all.push(photo.mediaKey);
    if (photo.travelling) t.travelling = true;
    if (!photo.counted) continue;
    t.photos++;
    if (photo.away) t.away++;
    if (photo.takenOffsetMs !== null) t.offsets.set(photo.takenOffsetMs, (t.offsets.get(photo.takenOffsetMs) ?? 0) + 1);
  }
  const counted = [...tallies.entries()].filter(([, t]) => t.photos > 0).sort(([a], [b]) => a - b);
  const zoneOf = new Map(counted.map(([day, t]) => [day, mostCommon(t.offsets)]));

  // The days within the window around each day, by two pointers over the days in order.
  const days = new Map<number, TripDay>();
  let from = 0;
  let to = 0;
  for (const [day, t] of counted) {
    while (counted[from]![0] < day - settings.usualWindowDays) from++;
    while (to < counted.length && counted[to]![0] <= day + settings.usualWindowDays) to++;
    const around = counted.slice(from, to);
    const usualShare = median(around.map(([, a]) => a.away / a.photos));
    const offsetMs = zoneOf.get(day)!;
    let homeZone: boolean | null = null;
    if (offsetMs !== null) {
      const zones = around.map(([d]) => zoneOf.get(d)!).filter((z): z is number => z !== null);
      homeZone = zones.filter((z) => z === offsetMs).length >= settings.homeZoneShare * zones.length;
    }
    const share = t.away / t.photos;
    const keeperDay = t.away >= settings.awayPhotos && share >= Math.max(settings.awayShare, settings.usualFactor * usualShare);
    const otherZone = settings.timeZones && homeZone === false;
    days.set(day, { day, photos: t.photos, away: t.away, usualShare, offsetMs, homeZone, reason: otherZone ? 'TIME_ZONE' : keeperDay ? 'KEEPER_DAY' : null });
  }

  // Trip days close together are one trip, with the days between them; but not across a day known to be
  // spent in the home time zone, next to a day away by its time zone (back home between two trips).
  const tripDays = [...days.values()].filter((d) => d.reason !== null).map((d) => d.day);
  const atHome = (day: number) => settings.timeZones && days.get(day)?.homeZone === true;
  for (let i = 1; i < tripDays.length; i++) {
    const [before, after] = [tripDays[i - 1]!, tripDays[i]!];
    if (after - before - 1 > settings.bridgeDays || after - before === 1) continue;
    const byZone = days.get(before)!.reason === 'TIME_ZONE' || days.get(after)!.reason === 'TIME_ZONE';
    const between = Array.from({ length: after - before - 1 }, (_, k) => before + 1 + k);
    if (byZone && between.some(atHome)) continue;
    for (const day of between) {
      const known = days.get(day);
      if (known) known.reason = 'BETWEEN';
      else days.set(day, { day, photos: 0, away: 0, usualShare: 0, offsetMs: null, homeZone: null, reason: 'BETWEEN' });
    }
  }

  // Runs of trip days, each with the day before and after when it has a photo of a journey or an airport.
  const runs: [number, number][] = [];
  for (const day of [...days.values()].filter((d) => d.reason !== null).map((d) => d.day).sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && day === last[1] + 1) last[1] = day;
    else runs.push([day, day]);
  }
  const travelDay = (day: number) => {
    const t = tallies.get(day);
    if (!t?.travelling || days.get(day)?.reason) return false;
    const known = days.get(day);
    if (known) known.reason = 'TRAVEL_DAY';
    else days.set(day, { day, photos: 0, away: 0, usualShare: 0, offsetMs: null, homeZone: null, reason: 'TRAVEL_DAY' });
    return true;
  };
  for (const run of runs) {
    if (travelDay(run[0] - 1)) run[0]--;
    if (travelDay(run[1] + 1)) run[1]++;
  }
  // Two trips can meet through their travel days.
  const trips: Trip[] = [];
  for (const [first, last] of runs.sort(([a], [b]) => a - b)) {
    const previous = trips.at(-1);
    if (previous && first <= previous.lastDay + 1) previous.lastDay = Math.max(previous.lastDay, last);
    else trips.push({ firstDay: first, lastDay: last, photos: 0 });
  }

  const byPhoto = new Map<string, TripReason>();
  for (const trip of trips) {
    for (let day = trip.firstDay; day <= trip.lastDay; day++) {
      const keys = tallies.get(day)?.all ?? [];
      trip.photos += keys.length;
      const reason = days.get(day)!.reason!;
      for (const key of keys) byPhoto.set(key, reason);
    }
  }
  return { byPhoto, trips, days };
}

/** "4 trips over 23 days, 512 photos" (trips on), or "Trips are off". */
export function tripsLine(trips: Trips, settings: TripSettings): string {
  if (!settings.on) return 'Trips are off';
  const days = trips.trips.reduce((sum, t) => sum + t.lastDay - t.firstDay + 1, 0);
  const photos = trips.trips.reduce((sum, t) => sum + t.photos, 0);
  return `${count(trips.trips.length, 'trip', 'trips')} over ${count(days, 'day', 'days')}, ${count(photos, 'photo', 'photos')}`;
}

/** How many photos come with a location ([LocationField]): the check before trips might use where photos were taken. */
export interface LocationCoverage {
  photos: number;
  coordinates: number;
  /** Numbers elsewhere in the location field, not where coordinates are read. */
  elsewhere: number;
  /** Scanned before locations were read. */
  unknown: number;
  /** Each year with photos, oldest first, by the calendar where they were taken. */
  years: { year: number; photos: number; coordinates: number }[];
}

export function locationCoverage(photos: Iterable<{ takenAtMs: number; takenOffsetMs: number | null; locationField: LocationField | null }>): LocationCoverage {
  const c: LocationCoverage = { photos: 0, coordinates: 0, elsewhere: 0, unknown: 0, years: [] };
  const years = new Map<number, { year: number; photos: number; coordinates: number }>();
  for (const photo of photos) {
    c.photos++;
    if (photo.locationField === 'COORDINATES') c.coordinates++;
    else if (photo.locationField === 'ELSEWHERE') c.elsewhere++;
    else if (photo.locationField === null) c.unknown++;
    const year = new Date(tripDayOf(photo, 0) * DAY_MS).getUTCFullYear();
    let y = years.get(year);
    if (!y) years.set(year, (y = { year, photos: 0, coordinates: 0 }));
    y.photos++;
    if (photo.locationField === 'COORDINATES') y.coordinates++;
  }
  c.years = [...years.values()].sort((a, b) => a.year - b.year);
  return c;
}

const percent = (part: number, whole: number) => `${whole === 0 ? 0 : Math.round((part / whole) * 1000) / 10}%`;

/**
 * What [locationCoverage] found, in lines: "Locations: 1,234 of 5,678 photos (21.7%) come with one",
 * numbers elsewhere in the field, photos to scan again, and "By year: 2008 0% of 512 · …".
 */
export function locationLines(c: LocationCoverage): string[] {
  const lines = [`Locations: ${n(c.coordinates)} of ${count(c.photos, 'photo', 'photos')} (${percent(c.coordinates, c.photos)}) come with one`];
  if (c.elsewhere > 0) lines.push(`${count(c.elsewhere, 'photo has', 'photos have')} numbers elsewhere in the location field, not where coordinates are read`);
  if (c.unknown > 0) lines.push(`${count(c.unknown, 'photo was', 'photos were')} scanned before locations were read: scan again to count them`);
  if (c.years.length > 0) lines.push(`By year: ${c.years.map((y) => `${y.year} ${percent(y.coordinates, y.photos)} of ${n(y.photos)}`).join(' · ')}`);
  return lines;
}