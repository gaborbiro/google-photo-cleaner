# Can Photo Cleaner tell trip photos apart?

Findings of an investigation (2026-11-26). No new requests were sent to Google.

**Built since (2026-11-26), on the developer page only:**
- The scan reads each photo's time zone. It goes into `takenOffsetMs` in `page/normalize.ts`, then
  `scan/model.ts`, then Search's photos.
- `search/trips.ts` works out the trips, as described in "How a trip is worked out" below.
- `search/clutterTrips.ts` applies them in clutter matching. The library is matched as usual and the trips are
  found from those matches. Then, on a trip photo, each clutter category with a trip rule loses its say: either
  "kept on a trip", or it needs a larger lead than usual. Trips never make a photo clutter.
- The developer page's Settings card has a Trips section: on/off, every number, and each clutter category's
  rule. Save shows what a change does, and the precision and recall at the top of Results give the cost.

**Checking locations (2026-11-27).** Trial runs showed that keeper days count a day out in one's own city
(a Saturday at a Lisbon viewpoint, a London day with a few views) as a trip. A photo's location would tell
these apart, so the user agreed to first check whether Google sends locations with the library listing. The
scan now reads only *whether* each row's location field (`129168200`) holds coordinates: COORDINATES (a number
at `[1][0]`, where GPTK reads them), ELSEWHERE (numbers only in another part of the field), or EMPTY. This is
`locationField` in `page/normalize.ts` and `scan/model.ts`. No value is kept, logged or passed on. After a
rescan, the developer page's Trips section shows how many photos have one, year by year
(`locationCoverage` in `search/trips.ts`). Nothing uses it yet. If the listing carries locations for enough
photos, the plan is for the scan to keep, per photo, only "taken far from your usual place" (coordinates in
memory only), and for trips to use that first.

**Known gaps:**
- A photo held back by a trip shows among its category's "just missed", as if it were too close.
- A single photo's score breakdown, and the buffs in a tab of finds, don't take trips into account.
- Nothing in the product (Search's sweep) uses trips yet.

**The question.** The clutter rules say: from a trip, or with your people in it, keep, unless the photo was
taken for a practical reason. The AI sees only the pixels, so a café table abroad or a shop shelf in Paris looks
like the same thing at home. Could the extension know a photo was taken on a trip and keep it?

**The short answer.** Yes, roughly, without reading anyone's location. The library listing the scan already
reads carries each photo's **time zone**. Together with the dates and AI scores already stored, that is enough
to mark *days away* and *keeper days*. Coordinates are probably in the same listing, but reading them isn't
worth the privacy cost. Before building anything, measure with the labels already on the developer page
whether a trip context would fix enough wrong offers (see "Recommendation").

## 1. Does Google's page data carry a photo's location?

**Probably yes, per photo, in the library listing the scan already reads. The repository can't confirm it,
because every recorded row has the location empty.**

- The scan lists the library with `lcxiM` (`normalizeTimelinePage` in `extension/src/page/normalize.ts`). Each
  row ends with a details object of numbered fields. The vendored GPTK parser
  (`extension/vendor/gptk/src/api/parser.ts`, `libraryItemParse`) reads location from field `129168200`:
  coordinates at `[1][0]` and a place name at `[1][4][0][1][0][0]`. That code runs for every library row,
  favourites (`EzkLib`) included.
- `normalize.ts` ignores the field: `LibraryItemDto` has no location, and nothing in the extension reads
  `geoLocation`.
- The test fixtures are shaped like a real capture from October 2026 (`extension/test/fixtures.ts`), and they do
  contain the field, but only empty: `'129168200': [[]]` on archive rows and `[[], [null, null, null, false]]` on
  an old video (`extension/test/normalize.test.ts`). So the field is there on each row. That its second part holds
  coordinates when a photo has a location is GPTK's reading, and GPTK's location filters depend on it. It hasn't
  been seen in this project. The capture itself isn't in the repository.
- Unknown: whether the listing includes locations Google *estimated* (from landmarks or location history), or
  only the ones the camera wrote. Also unknown: what share of a real library has one. Many photos have none:
  scans, screenshots, photos sent through chat apps, cameras with location turned off.
- The photo's own detail request (`fDcn4b`, GPTK's `itemInfoExtParse`) has location too, with a map preview.
  It is one request per photo. Photo Cleaner doesn't use it, and it shouldn't: 100,000 extra requests to
  Google for one fact.

**Time zone: yes, per photo, in the same rows.** Field `[4]` of each library row is the time zone offset at
which the photo was taken, in milliseconds (GPTK's `timezoneOffset`; the fixtures carry `3_600_000`, one hour,
in the real layout). `normalize.ts` doesn't read it yet. It is a number, and much coarser than a place: it says
"an hour ahead of home", not where.

Confirming the location field would take one look at one real page with `skeleton()`
(`extension/src/page/skeleton.ts`), which shows a structure without its values. That is a manual check in
Chrome on the user's own library, and only needed if the coordinate route is ever chosen.

## 2. Inferring trips from what is already stored

The scan stores each photo's taken time (`InventoryItem.takenAtMs`, `scan/model.ts`), and Search's library has
each photo's AI fingerprint. The clutter matching on the tuning branch (`search/clutterAxes.ts`,
`claude/clutter-tuning-e522b89`) picks each photo's best subject and best setting. Several of those are keep
categories about being away: Views and scenery, Landmarks, sights and art, and Travel (subject); and among
settings, Travel, Museums and historic places, Nature, and Adventures and events.

**What a "keeper day" is.** Group photos by local day. A keeper day is a day with clearly more photos than
the user usually takes, and with a large share of them heard on those keep categories. One whole day out
should count, not one sunset photo. A trip is a run of such days, allowing a quiet day between them. The café
table is then protected by its neighbours, not by its own pixels, so this isn't circular. The AI never has to
recognise the café table as a trip photo. It only has to recognise the views and churches taken that same day.

**What the time zone adds.** Take the user's home offset to be the most common offset in each month of the year,
so summer time is handled. A run of days whose photos carry a different offset is time away. It needs no AI at
all. It catches the dull trips (a business trip, a city break with grey weather) that keeper days miss. It
misses trips within the home time zone: Paris to Rome, or most trips inside one country. Keeper days cover
those when the trip had sights.

**How it goes wrong, and what that costs.** A trip context can only keep more photos, never offer more. Safety
is never at stake: nothing becomes trashable that isn't already, and the shared rules still decide
eligibility. The two errors cost different things:

- A day wrongly taken for a trip keeps that day's real clutter (a parking ticket on a day out), so recall falls.
  The paper exceptions below limit that.
- A trip that isn't detected is today's behaviour: precision as it is now.

Weak points: a big party at home is a keeper day, which is the right call anyway (the rules keep "trips out"
and celebrations). People who photograph every day evenly show no spikes, so use their own baseline. Photos
with a wrong date (scans, photos sent through chat apps) land on the wrong day. Those are rarely trip photos.

## 3. Privacy

AGENTS.md: only numbers about photos are stored, never images, and nothing identifying is logged. (The scan
already stores more than numbers: album titles and preview addresses, for protection and previews.)

| What would be stored | What it reveals | Verdict |
|---|---|---|
| Coordinates or place names | Where the user lives and goes | **Never.** Ruled out. |
| A coarse place per photo (a grid square, or a hashed one) | The same, a little blurred. A hash of a few thousand squares is easily reversed | Counts as coordinates. Ruled out. |
| A home location, to measure "away" against | Where the user lives | Ruled out, so any coordinate route has to work without one |
| The time zone offset per photo | Roughly which part of the world, at hour precision. Mostly the home zone | A number about a photo, like the date. Acceptable. Never logged, like dates |
| A trip id or "away" flag per photo | That these days were spent away, not where | Acceptable, but there is no need to store it: it can be worked out again from dates and offsets whenever the list is built |
| Keeper days | Nothing new: worked out from dates and AI scores already stored | Nothing to store |

So the time zone is the only new value stored, and trips stay a calculation, not a record. Copy diagnostics
and the problem log must never include offsets or trip days per photo. A count ("12 trips found") is fine.

A coordinate route that respects the rules is possible but awkward. The page script could reduce coordinates
before they leave the page, for example to a band of distance from the previous photo, so the extension never
sees a place. But telling a trip from home needs a home, and storing one is ruled out. This route also means a
new reading step on an unconfirmed field, with the PROTOCOL rules applying to it, and a sentence about location
in the privacy policy (`site/privacy.html`). It isn't worth it for what it adds over the time zone.

## 4. How it would plug into clutter matching

`axisOutcome` (`search/clutterAxes.ts`) decides a photo from its best subject and best setting: first an
exception for the exact pair, then keep if a keep category is heard on either side, then clutter. The rule
book's "keep, unless taken for a practical reason" already exists there in another form. The exceptions list
makes paper and readings clutter even in keep settings (`documents`, `cards`, `receipts`, `readings`, `codes`,
`notes`, `tickets`, `whiteboards` in Travel, Museums, Nature, Celebrations, Adventures).

So a trip is a **keep context next to the setting**. On a trip day the photo is kept unless its subject is one
of the categories that are clutter everywhere, which reuses the same exceptions. In code, `axisOutcome` takes
one more input (the photo's day is a trip day), with its reason ("On a trip keeps"). The developer page shows it
next to subject and setting, so labels can measure it.

**A conflict with the rule book to settle first.** `docs/clutter-rules.md` (in the main checkout) also says
*goods in a shop: clutter (Products), even on a trip*, and *a trip photo that looks like nothing (a mall kiosk)
is unsure*. Under those rules the tea box in a Paris shop is clutter, so a trip context that keeps it would be
offering *less* than the rules ask. Decide which categories a trip overrules: Products and Signs, or only the
neutral-looking misfits (Things to buy, sell or show, Accidental shots, Flat viewings). That decision belongs to
whoever owns the rule book, not to the code.

**Already protected without any of this:** every photo in an album (`ProtectionReason.IN_ALBUM` in the shared
rules). Users who make an album per trip are covered today.

**Rough size of the work**

| Step | Work |
|---|---|
| Measure first: keeper days from stored dates and scores, checked against the labels on `dev-clutter.html` | ½–1 day |
| Keeper days in clutter matching (TypeScript in `search/`, like the rest of clutter; tests in `clutterAxes.test.ts`; the developer page and `screens.test.tsx`) | 1–2 days |
| Time zone: read field `[4]` in `normalize.ts` (a reading step with `within`, missing reads as unknown), carry it through `LibraryItemDto` and `InventoryItem`, fixtures and tests | about 1 day. Records gain a field, not a store, so no new database version. Older records read as unknown until the next scan |
| Days away from the offsets, joined with keeper days | ½–1 day |
| Coordinates (not recommended) | several days, plus a live check of the field, a privacy policy change and a design for "home" that stores none |

## How a trip is worked out (`search/trips.ts`)

1. **Each photo's day** is the calendar day where it was taken. That uses its time zone, or the browser's when
   unknown. The day starts at 4 am, so a late night belongs to its evening.
2. **Only photos that say something about the day count** (`TripPhoto.counted`, set by the caller).
   Screenshots and memes are left out, and later photos the user doesn't own too, once Search's photos carry
   ownership: their dates say nothing about where the user was. Those photos still get their day's trip.
3. **A photo suggests being away** when a keep category is heard for it in Views and scenery, Landmarks,
   Journeys, Holidays and hotels, Museums and historic places, Nature, or Adventures and events. Descriptions
   that happen as often near home (`AT_HOME`: a garden, a park, a gym, a concert…) don't count.
4. **A keeper day** has at least 3 such photos. They must be at least 20% of its photos, and at least twice
   the usual share.
5. **"Usual" is measured over the year around each day (±182 days), not the whole library.** Habits change
   over the decades: a 2008 camera isn't a 2024 phone, and some times of life are spent travelling or
   living somewhere old. It is the *median* day's share, so a year full of trips doesn't raise the bar for
   its own trips.
6. **Another time zone:** a day whose photos were mostly taken in a time zone used on under 25% of the days
   around it is a trip day, whatever its photos show. Summer time is home, because both offsets are common.
   After a move abroad, the new zone becomes home once it fills the window.
7. **Joining:** trip days with at most one day between them are one trip, the day between included. The
   exception is a day spent in the home time zone between two trips found by time zone.
8. **Travel days:** the day before or after a trip joins it when it has a photo of a journey, an airport
   terminal or an aeroplane cabin.

Every number above is a setting (`TripSettings`), and so is on/off. It starts off.

## Recommendation

**Build trip context from keeper days first, then add the time zone; don't read locations.**

1. Keeper days need nothing new: no change to what Google is asked or what is stored, and no privacy question.
   They can be measured this week against the existing labels. Count the wrong offers they fix (photos
   labelled keep that land on keeper days) and the right offers they lose (clutter labelled on those days). If
   they fix little, stop there: the photos that need a trip are rarer than they seemed while labelling.
2. If many of the remaining wrong offers are abroad on dull days, add the time zone. It's one number per photo,
   already in every library row the scan reads, and it catches exactly the trips the AI can't see.
3. Coordinates would also catch trips inside one time zone. They would cost an unconfirmed reading step, a new
   kind of personal data in the extension, and a "home" that may not be stored. That isn't worth it while the
   two steps above are untried.

Settle the rule-book conflict (goods and signs on a trip) before step 1's numbers are read. Otherwise the
measurement scores a trip context against labels that say the opposite.
