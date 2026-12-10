import { describe, expect, it } from 'vitest';
import { scoringName, settingsSummary, withLead, withWeightOrNone } from '../../src/app/dev/axesModel';
import { AXIS_LIST, PLAIN_AXIS_SETTINGS, STARTING_AXIS_TUNING, type AxisSettings } from '../../src/app/search/clutterAxes';
import { FACE_VOTE_OFF, faceVoteLine } from '../../src/app/search/clutterFaces';
import { sharpnessPart } from '../../src/app/search/clutterSharpness';

const plain = PLAIN_AXIS_SETTINGS.raw;
const withTripsOn = (s: AxisSettings): AxisSettings => ({ ...s, trips: { ...s.trips, on: true } });

describe('scoringName', () => {
  it('names each scoring', () => {
    expect(scoringName('raw')).toBe('raw scores');
    expect(scoringName('evened')).toBe('evened-out scores');
  });
});

describe('settingsSummary', () => {
  it('says the leads alone when nothing else is on', () => {
    expect(settingsSummary('raw', plain, AXIS_LIST.categories, true)).toBe('raw scores: subjects need a lead of 0.02, settings 0.02');
    expect(settingsSummary('evened', PLAIN_AXIS_SETTINGS.evened, AXIS_LIST.categories, true)).toBe('evened-out scores: subjects need a lead of 0.3, settings 0.3');
  });

  it('says pooling when it is on', () => {
    expect(settingsSummary('raw', { ...plain, pooling: 3 }, AXIS_LIST.categories, true)).toBe('raw scores: subjects need a lead of 0.02, settings 0.02, pooling 3');
  });

  it('says trips are on only where asked: the page says so, a lab request does not', () => {
    const on = withTripsOn(plain);
    expect(settingsSummary('raw', on, AXIS_LIST.categories, true)).toBe('raw scores: subjects need a lead of 0.02, settings 0.02, trips on');
    expect(settingsSummary('raw', on, AXIS_LIST.categories, false)).toBe('raw scores: subjects need a lead of 0.02, settings 0.02');
    expect(settingsSummary('raw', { ...plain, trips: { ...plain.trips, on: false } }, AXIS_LIST.categories, true)).not.toContain('trips on');
  });

  it('says the face vote when it counts', () => {
    const faces = { ...FACE_VOTE_OFF, weight: 0.5 };
    expect(settingsSummary('raw', { ...plain, faces }, AXIS_LIST.categories, true)).toBe(`raw scores: subjects need a lead of 0.02, settings 0.02, face vote: ${faceVoteLine(faces)}`);
  });

  it('ends with the shipped settings\' sharpness check, naming the categories given', () => {
    const shipped = STARTING_AXIS_TUNING.settings.raw;
    const line = settingsSummary('raw', shipped, AXIS_LIST.categories, true);
    expect(line.startsWith('raw scores: subjects need a lead of ')).toBe(true);
    expect(line).toContain(', sharpness: ');
    expect(line.endsWith(sharpnessPart(shipped.sharpness, AXIS_LIST.categories))).toBe(true);
  });
});

describe('withWeightOrNone', () => {
  it('sets a weight, replacing the one there', () => {
    expect(withWeightOrNone({ a: 1, b: 2 }, 'b', 5)).toEqual({ a: 1, b: 5 });
    expect(withWeightOrNone({ a: 1 }, 'b', -0.5)).toEqual({ a: 1, b: -0.5 });
  });

  it('leaves the weight out when it is cleared or 0', () => {
    expect(withWeightOrNone({ a: 1, b: 2 }, 'b', undefined)).toEqual({ a: 1 });
    expect(withWeightOrNone({ a: 1, b: 2 }, 'b', 0)).toEqual({ a: 1 });
  });

  it('changes a copy, not the record given', () => {
    const record = { a: 1 };
    withWeightOrNone(record, 'a', 3);
    expect(record).toEqual({ a: 1 });
  });
});

describe('withLead', () => {
  it('sets a minimum lead, 0 included', () => {
    expect(withLead({ a: 0.1 }, 'b', 0.2)).toEqual({ a: 0.1, b: 0.2 });
    expect(withLead({ a: 0.1 }, 'a', 0)).toEqual({ a: 0 });
  });

  it('leaves the lead out when cleared, so its axis\'s counts', () => {
    expect(withLead({ a: 0.1, b: 0.2 }, 'a', undefined)).toEqual({ b: 0.2 });
  });
});
