// What ships for the Categories tab: the developer page's list (search/clutterAxes.ts' AXIS_LIST), the settings it
// is matched with, and its descriptions' fingerprints (static-app/category-fingerprints.json, exported by the
// developer page: categories/fingerprints.ts). Tests give a small list of their own.

import { AXIS_LIST, STARTING_AXIS_SETTINGS, type AxisList, type AxisSettings } from '../search/clutterAxes';
import { FINGERPRINTS_FILE, readFingerprints } from './fingerprints';

export interface ShippedList {
  list: AxisList;
  settings: AxisSettings;
  /** The descriptions' fingerprints that ship, by description; those missing are described by the text model. */
  fingerprints(): Promise<Map<string, Float32Array>>;
}

/**
 * The file always ships (static-app/category-fingerprints.json): Chrome fails a fetch of a file the extension lacks
 * outright, with no status to tell it apart from any other failure. Until the developer page exports them, the file
 * has none, and every description is described by the text model instead.
 */
async function shippedFingerprints(): Promise<Map<string, Float32Array>> {
  const response = await fetch(chrome.runtime.getURL(FINGERPRINTS_FILE));
  if (!response.ok) throw new Error(`The shipped category fingerprints could not be read (${response.status})`);
  return readFingerprints(await response.json());
}

export const SHIPPED: ShippedList = { list: AXIS_LIST, settings: STARTING_AXIS_SETTINGS.raw, fingerprints: shippedFingerprints };
