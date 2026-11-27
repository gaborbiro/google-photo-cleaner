// Trips: keeper days, time zones, joining and travel days (search/trips.ts, docs/trip-detection.md).

import { describe, expect, it } from 'vitest';
import { AXIS_LIST } from '../../src/app/search/clutterAxes';
import {
  AT_HOME,
  AWAY_CATEGORIES,
  findTrips,
  locationCoverage,
  locationLines,
  STARTING_TRIP_SETTINGS,
  suggestsAway,
  suggestsTravel,
  TRAVEL_CATEGORIES,
  TRAVEL_DESCRIPTIONS,
  tripDayOf,
  tripsLine,
  type TripPhoto,
  type TripSettings,
} from '../../src/app/search/trips';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ON: TripSettings = { ...STARTING_TRIP_SETTINGS, on: true };
const BST = HOUR;

/**
 * Photos at noon where they were taken, [day] days after 1 January 2020, in the time zone [offset]. Built
 * from UTC on purpose: a photo's own time zone fixes its day, whatever the machine's is.
 */
let serial = 0;
function photos(day: number, total: number, o: { away?: number; offset?: number | null; travelling?: boolean; counted?: boolean } = {}): TripPhoto[] {
  const offset = o.offset === undefined ? 0 : o.offset;
  return Array.from({ length: total }, (_, i) => ({
    mediaKey: `p${serial++}`,
    takenAtMs: Date.UTC(2020, 0, 1, 12) + day * DAY - (offset ?? 0) + i * 60_000,
    takenOffsetMs: offset,
    counted: o.counted ?? true,
    away: i < (o.away ?? 0),
    travelling: o.travelling ?? false,
  }));
}

/** Ordinary days at home: [perDay] photos a day, none suggesting being away, except the days in [skip]. */
function homeDays(first: number, last: number, perDay = 4, skip: number[] = [], offset: (day: number) => number = () => 0): TripPhoto[] {
  const out: TripPhoto[] = [];
  for (let day = first; day <= last; day++) if (!skip.includes(day)) out.push(...photos(day, perDay, { offset: offset(day) }));
  return out;
}

const dayOf = (day: number) => tripDayOf({ takenAtMs: Date.UTC(2020, 0, 1, 12) + day * DAY, takenOffsetMs: 0 }, 4);
const tripRanges = (photosIn: TripPhoto[], settings = ON) => findTrips(photosIn, settings).trips.map((t) => [t.firstDay - dayOf(0), t.lastDay - dayOf(0)]);

describe('trips', () => {
  it('finds none while trips are off', () => {
    const library = [...homeDays(0, 100, 4, [50]), ...photos(50, 5, { away: 5 })];
    const trips = findTrips(library, STARTING_TRIP_SETTINGS);
    expect(trips.byPhoto.size).toBe(0);
    expect(trips.trips).toEqual([]);
    expect(tripsLine(trips, STARTING_TRIP_SETTINGS)).toBe('Trips are off');
  });

  it('a keeper day: enough photos that suggest being away, clearly more than usual; one sunset is not one', () => {
    const trip = photos(50, 6, { away: 3 });
    const sunset = photos(60, 4, { away: 1 });
    const trips = findTrips([...homeDays(0, 100, 4, [50, 60]), ...trip, ...sunset], ON);
    expect([...trips.byPhoto.keys()].sort()).toEqual(trip.map((p) => p.mediaKey).sort());
    expect(new Set(trips.byPhoto.values())).toEqual(new Set(['KEEPER_DAY']));
    expect(tripsLine(trips, ON)).toBe('1 trip over 1 day, 6 photos');
  });

  it("measures usual against the days around, so the years someone lived somewhere historic don't hide later trips", () => {
    // The first year every day is half churches and old streets; the second, ordinary.
    const library: TripPhoto[] = [];
    for (let day = 0; day < 730; day++) {
      if (day === 100 || day === 500) continue;
      library.push(...photos(day, 4, { away: day < 365 ? 2 : 0 }));
    }
    library.push(...photos(100, 4, { away: 3 }), ...photos(500, 4, { away: 3 }));
    expect(tripRanges(library)).toEqual([[500, 500]]);
  });

  it("uses the median day for usual, so a year with many trips doesn't raise the bar for its own trips", () => {
    // 20 trips of 3 days in a year: many photos away on 60 days, the other 300 ordinary.
    const tripDays = Array.from({ length: 20 }, (_, k) => [k * 18 + 2, k * 18 + 3, k * 18 + 4]).flat();
    const library = [...homeDays(0, 364, 4, tripDays), ...tripDays.flatMap((d) => photos(d, 10, { away: 8 }))];
    expect(tripRanges(library)).toHaveLength(20);
  });

  it('joins trip days with at most a day between, the day between included; not further apart', () => {
    const library = [
      ...homeDays(0, 120, 4, [50, 52, 60, 63, 70, 71, 72]),
      ...[50, 52, 60, 63, 70, 72].flatMap((d) => photos(d, 4, { away: 4 })),
    ];
    const trips = findTrips(library, ON);
    expect(tripRanges(library)).toEqual([[50, 52], [60, 60], [63, 63], [70, 72]]);
    expect(trips.days.get(dayOf(51))!.reason).toBe('BETWEEN');
    expect(trips.days.get(dayOf(71))).toMatchObject({ photos: 0, reason: 'BETWEEN' });
    expect(tripRanges(library, { ...ON, bridgeDays: 2 })).toEqual([[50, 52], [60, 63], [70, 72]]);
    expect(tripRanges(library, { ...ON, bridgeDays: 0 })).toEqual([[50, 50], [52, 52], [60, 60], [63, 63], [70, 70], [72, 72]]);
  });

  it('the day before or after a trip joins it with a photo of a journey or an airport', () => {
    const library = [
      ...homeDays(0, 120, 4, [79, 80, 81, 90]),
      ...photos(79, 3, {}), ...photos(79, 1, { travelling: true }),
      ...photos(80, 4, { away: 4 }),
      ...photos(81, 3, {}),
      ...photos(90, 4, { away: 4 }),
    ];
    const trips = findTrips(library, ON);
    expect(tripRanges(library)).toEqual([[79, 80], [90, 90]]);
    expect(trips.days.get(dayOf(79))!.reason).toBe('TRAVEL_DAY');
  });

  it('counts only photos that say something about the day, but keeps the trip for all its photos', () => {
    const screenshots = photos(50, 20, { counted: false, away: 20 });
    const trip = photos(60, 4, { away: 3 });
    const tripScreenshots = photos(60, 30, { counted: false });
    const trips = findTrips([...homeDays(0, 100, 4, [60]), ...screenshots, ...trip, ...tripScreenshots], ON);
    expect([...trips.byPhoto.keys()].sort()).toEqual([...trip, ...tripScreenshots].map((p) => p.mediaKey).sort());
    expect(trips.days.get(dayOf(60))).toMatchObject({ photos: 4, away: 3 });
  });

  it('refuses settings out of range', () => {
    expect(() => findTrips([], { ...ON, awayShare: 2 })).toThrow('Trip settings');
    expect(() => findTrips([], { ...ON, dayStartHour: 4.5 })).toThrow('Trip settings');
    expect(() => findTrips([], { ...ON, bridgeDays: -1 })).toThrow('Trip settings');
  });
});

describe('trips by time zone', () => {
  /** The UK: GMT in winter, BST (an hour ahead) from 29 March to 24 October 2020. */
  const uk = (day: number) => (day >= 88 && day < 298 ? BST : 0);

  it('days in a time zone rarely used around then are a trip, with nothing in them suggesting being away; summer time is not one', () => {
    const trip = [150, 151, 152].flatMap((d) => photos(d, 3, { offset: 2 * HOUR }));
    const library = [...homeDays(0, 364, 3, [150, 151, 152], uk), ...trip];
    const trips = findTrips(library, ON);
    expect(tripRanges(library)).toEqual([[150, 152]]);
    expect(new Set(trips.byPhoto.values())).toEqual(new Set(['TIME_ZONE']));
    expect(trips.days.get(dayOf(10))!.homeZone).toBe(true);
    expect(trips.days.get(dayOf(200))!.homeZone).toBe(true);
    expect(tripRanges(library, { ...ON, timeZones: false })).toEqual([]);
  });

  it("doesn't join two trips across a day back in the home time zone", () => {
    const away = [150, 151, 152, 154, 155, 156];
    const library = [...homeDays(0, 364, 3, away, uk), ...away.flatMap((d) => photos(d, 3, { offset: 2 * HOUR }))];
    expect(tripRanges(library)).toEqual([[150, 152], [154, 156]]);
  });

  it('a home that moved: the new time zone becomes home once it is most of the days around', () => {
    // Moved from the UK to New York (UTC−5) at day 400; a trip back to the UK at day 700.
    const ny = -5 * HOUR;
    const library = [...homeDays(0, 399, 3, [], uk), ...homeDays(400, 1000, 3, [700, 701], () => ny), ...[700, 701].flatMap((d) => photos(d, 3, { offset: 0 }))];
    expect(tripRanges(library)).toEqual([[700, 701]]);
  });

  it('puts a photo on the day where it was taken, a late night on its evening', () => {
    const at = (day: number, hour: number, offset: number | null) => ({
      takenAtMs: offset === null ? new Date(2020, 0, 1 + day, hour).getTime() : Date.UTC(2020, 0, 1 + day, hour) - offset,
      takenOffsetMs: offset,
    });
    for (const offset of [0, 2 * HOUR, -8 * HOUR, null]) {
      expect(tripDayOf(at(1, 1, offset), 4)).toBe(tripDayOf(at(0, 23, offset), 4));
      expect(tripDayOf(at(1, 5, offset), 4)).toBe(tripDayOf(at(0, 23, offset), 4) + 1);
      expect(tripDayOf(at(1, 1, offset), 0)).toBe(tripDayOf(at(0, 23, offset), 0) + 1);
    }
  });
});

describe('what suggests being away', () => {
  it('views, sights, museums, nature and adventures away from home; not gardens, gyms or people', () => {
    expect(suggestsAway('heritage', 'inside a cathedral or church')).toBe(true);
    expect(suggestsAway('nature', 'a beach')).toBe(true);
    expect(suggestsAway('nature', 'a garden')).toBe(false);
    expect(suggestsAway('adventures', 'a gym')).toBe(false);
    expect(suggestsAway('people', 'a selfie')).toBe(false);
    expect(suggestsTravel('journeys', 'a view from an airplane window')).toBe(true);
    expect(suggestsTravel('transport', 'an airport terminal')).toBe(true);
    expect(suggestsTravel('transport', 'a bus stop')).toBe(false);
  });

  it('names only keep categories and descriptions of the shipped list, so a rename there is noticed', () => {
    const byId = new Map(AXIS_LIST.categories.map((c) => [c.id, c]));
    for (const id of [...AWAY_CATEGORIES, ...TRAVEL_CATEGORIES]) expect(byId.get(id)?.verdict, id).toBe('keep');
    const awayDescriptions = AWAY_CATEGORIES.flatMap((id) => byId.get(id)!.descriptions);
    for (const d of AT_HOME) expect(awayDescriptions, d).toContain(d);
    const all = AXIS_LIST.categories.flatMap((c) => c.descriptions);
    for (const d of TRAVEL_DESCRIPTIONS) expect(all, d).toContain(d);
  });
});

describe('how many photos come with a location', () => {
  it('counts them, by year where they were taken, and those to scan again', () => {
    const at = (y: number, field: 'COORDINATES' | 'ELSEWHERE' | 'EMPTY' | null, offset: number | null = 0) => ({
      takenAtMs: offset === null ? new Date(y, 5, 1, 12).getTime() : Date.UTC(y, 5, 1, 12),
      takenOffsetMs: offset,
      locationField: field,
    });
    // New Year's Eve at 23:00 in Tokyo is already the new year there; by UTC it would still be the old one.
    const tokyoNewYear = { takenAtMs: Date.UTC(2019, 11, 31, 15, 30), takenOffsetMs: 9 * HOUR, locationField: 'COORDINATES' as const };
    const coverage = locationCoverage([at(2008, 'EMPTY'), at(2008, 'EMPTY', null), at(2019, 'COORDINATES'), at(2019, 'ELSEWHERE'), at(2019, null), tokyoNewYear]);
    expect(coverage).toEqual({
      photos: 6, coordinates: 2, elsewhere: 1, unknown: 1,
      years: [{ year: 2008, photos: 2, coordinates: 0 }, { year: 2019, photos: 3, coordinates: 1 }, { year: 2020, photos: 1, coordinates: 1 }],
    });
    expect(locationLines(coverage)).toEqual([
      'Locations: 2 of 6 photos (33.3%) come with one',
      '1 photo has numbers elsewhere in the location field, not where coordinates are read',
      '1 photo was scanned before locations were read: scan again to count them',
      'By year: 2008 0% of 2 · 2019 33.3% of 3 · 2020 100% of 1',
    ]);
    expect(locationLines(locationCoverage([]))).toEqual(['Locations: 0 of 0 photos (0%) come with one']);
  });
});