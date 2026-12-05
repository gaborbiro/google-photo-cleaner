# Clutter: observations to follow up

Things noticed while reviewing the clutter suggestions on the developer page (`dev-clutter.html`), to look into in
the next round of experiments, once the current review and its relabelling are done. Nothing here is decided or
built yet. Newest last.

Tags (the Screenshots tag, the Quality tag) were called checks until 2026-12-03; the notes before then say check.

## 2026-11-30

1. **Screenshots that are memories.** A keeper doesn't stop a check (`tagOutcome` in `search/clutterAxes.ts`): a
   video call with family, or a screenshot of a photo a friend sent, is offered by Screenshots even when People
   clearly wins the subject. The switch that let keepers stop checks was removed the same day because it emptied
   Screenshots (nearly every screenshot has a "person holding a phone" vote near the top). To do:
   - Count photos labelled keep that only the Screenshots check offers, and look at them.
   - If real memories are among them, try a narrower stop: a clear face found by the face model keeps a
     screenshot (a call or a shared photo of a person has one; a coupon app, a map or a boarding pass doesn't).
     Measure what it saves against how much Screenshots shrinks, as with the face vote.

2. **Which category a screenshot is labelled with.** A screenshot's subject is often abstract and hard to name
   (an app mock-up for coupons, offered by Things at home to show because its text says "charger"). Proposed
   labelling rule: when a check offers a photo, the check is its category; a subject category only when no check
   applies. Costs nothing in safety (the category says which part should have caught the photo, not whether it
   is clutter), but says less about how subject categories behave on screenshots. Not yet in
   `clutter-rules.md`; if agreed, also put the offering check first in the full-screen view's category list.

3. **Words in a picture match subjects.** The same mock-up matched "a charger, cable or battery pack around the
   home" from the words "This charges everything": the AI model reads text in an image as if it were the thing.
   Harmless while a check offers the photo anyway; worth watching in subject categories.

4. **A photo offered by both a check and a subject category.** Where does the app's Search show it: under the
   check, the subject, or both? The check is the reason most people would recognise. Not checked yet.

5. **No category for medical places**: a doctor's or dentist's surgery, a hospital ward or bed, inside an
   ambulance. A photo from a hospital bed (the room seen past one's own legs) was offered by Things at home to show
   ("furniture in a room"), with Flat viewings and moving close behind. Health and body exists, but as a subject
   (a plaster, a cast), not a place. These can be memories (a birth, an illness, a recovery) or passing (a
   waiting room), so probably neutral rather than clutter or keep; but a neutral setting wouldn't stop a clutter
   subject, so it may need to be a subject ("a hospital room") that competes with "furniture in a room", or
   something on the keep side. Decide with the photos in front of us. Meanwhile such photos are labelled with
   their answer and Other (kind missing).
   Done the same day on the page: a neutral subject, Medical care (a hospital bed, a dentist's chair, a patient's
   view from a hospital bed, medical equipment beside a bed, a hospital gown or wristband), and descriptions added
   to the neutral setting Hospitals and clinics. To check: how many photos Medical care takes, and which offers it
   removes; "medical equipment beside a bed" already scores on an office desk with a monitor arm.

6. **First experiment: pool each verdict on its own.** Today the winner's pool is measured against one pool of
   every other verdict together (`matchAxes` in `search/clutterAxes.ts`: `against` pools all of `others`), so a
   keep vote and two neutral votes add up against clutter. That was never decided: before pooling, the rival was
   the best single description of another verdict, and when pooling came, "the others" became one pool. The
   page's own explanation ("the lead is measured between those pools") and the user's intent both say: pool
   clutter, keep and neutral apart, and the winner counts when its pool leads **the strongest other pool** by the
   minimum lead. The question is whether one side is confident enough, not whether all the others together are
   too weak. Expected: more clutter counts (an office desk with a whiteboard, kept out by a stray Medical care
   vote, counts again); a new neutral category can only take a photo by being the strongest reading itself, so
   adding one disturbs less. Keepers close behind are a separate rule, untouched. Measure precision and recall
   on random labels and the edges before and after; it changes the scoring itself, so do it first.
   Measured on 2026-12-02 (lab pa01, the switch "Each other verdict apart", nothing applied): clutter 2,974 → 3,025;
   45 photos move, 20 of them into My stuff. All labels: right 2,304 → 2,315, missed 480 → 466, keepers offered
   50 → 52, Either offered 135 → 145. Random labels: unchanged (209 of 302 found, none wrong). The edges fail as
   before (Products 2, Flat viewings 3). A small gain, mostly My stuff; less than expected.
   You went through its changes on the Settings card the same day: pretty much all good moves. Shipped on
   (`STARTING_AXIS_SETTINGS.raw.poolApart`), version 0.5.331.

7. **Work and study mixes cluttery and treasured places.** It is one neutral setting ("an office with desks"
   and the like), but the rules now split workplaces with no one as the subject: an office, a desk, a meeting
   room, a building site are clutter; a classroom, a lecture hall, a workshop, a garage are unsure, as some keep
   them with pride or as a memory. A neutral setting can't make the first kind clutter, so those photos are
   offered only when a clutter subject happens to win (an office desk with a whiteboard behind went to
   Whiteboards and slides, then dropped out over a stray Medical care vote), and labelled clutter with Other. The
   conundrum: making offices a clutter setting risks the classroom and the workshop; leaving them neutral leaves
   office clutter to chance. To try: split Work and study into a clutter setting (offices, meeting rooms,
   building sites) and a neutral one (classrooms, lecture halls, workshops and garages); look at what each takes,
   and at photos of people in those places, which must stay kept.

8. **Screenshots in Products.** Products had many screenshots, some of shops' apps (Amazon): a product, but
   first of all a screenshot, so labelled with Screenshots (as in 2). Those offered by Products only, and not by
   the check, are worth a look: why Screenshots missed them.

9. **Wine in Products.** Many photos of wine bottles, labelled Unsure (a drink, by the rules: some keep the wine
   they loved). Products takes them as goods; look at which descriptions do it and whether a bottle at a table
   can be told from a shelf in a shop.

10. **My stuff (was Stuff to show at home) takes rooms and shop furniture.** Many labelled Unsure. "Furniture in a
    room" takes holiday rentals' listing photos (labelled Clutter · Other) and IKEA's showrooms, which look like
    someone's home (really Products). Not the end of the world if those two aren't told apart: both are clutter.
    The Unsure ones: go through them with the user before changing the category.

11. **Abolish Flat viewings and moving?** Too many of its finds are the wrong clutter, and it can't be told from
    "furniture in a room" (My stuff). The user labelled every photo in it; holiday rentals are Clutter · Other.
    To try: take the category out, and see where its clutter goes (My stuff, or nowhere) and what it costs in
    recall. The rulebook's "Flat viewings and moving" line would stay as a kind of clutter, without a category.
    Measured on 2026-12-03 against all labels (yours and the agent's), nothing applied:
    - fv7, the category taken out: clutter found 2,815 → 2,717 of 3,248 (−98), keepers offered 23 → 21; random
      labels 209 → 201 of 302 found, none wrong. Its failing edge goes; Products' (2 of 21) stays.
    - fv8, its five descriptions moved into My stuff: clutter found 2,818 → 2,797 of 3,334 (−21), keepers offered
      24 → 23; random 209 → 207 of 302, none wrong. My stuff 845 → 1,047 photos and its edge passes; only Products'
      edge fails. Nearly free: the failing edge and one keeper go for 2 random clutter photos.
    - fv8 applied on the page on 2026-12-03 (lab fv9), and shipped (0.5.332). Labels moved to My stuff
      (lab mv-viewings): 138 of yours, 35 of the agent's.
    - (fv1–fv3, fv5, fv6 were answered by an old dev page left open since about 2026-11-29: void.)

12. **No category for codes and passwords.** A key safe, a PIN or door code written down, a password on paper, a
    wifi password on a card: not memories, but important while still in use, so not clutter for most people. Today
    the wifi password is a description in Signs and timetables (clutter). To try: a neutral subject, Codes and
    passwords, with those four descriptions (the wifi line moved out of Signs), measured before applying as Medical
    care was; and a rulebook line: "codes, PINs and passwords: unsure, they may still be in use". Until then, label
    such photos Unsure.
    Measured on 2026-12-03 against all labels, nothing applied:
    - cp1, a neutral subject Codes and passwords ("a key safe on a wall", "a PIN or door code written down", "a
      password written on paper", and Signs' "a wifi password on a sign or card" moved into it): clutter
      2,976 → 2,883. Keepers offered 46 → 36, Either offered 138 → 110; clutter found 2,781 → 2,742 of 3,335;
      random 206 → 202 of 302, none wrong. Signs halves (83 → 39). Every edge passes.
    - cp2, the same plus "a wifi network name and password on a router": no different.
    Most of what it saves are wifi passwords labelled Keep, which this note says to label Either.
    - What Signs loses (cp1's leave sheet, and cp3, cp1 again with label sheets): the 24 drawn of the 44 are all
      wifi passwords, router cards and door codes, nothing else. Of the labelled clutter it now misses, the ones that
      went to Codes and passwords are wifi signs labelled Signs (3), key safes and door codes labelled Parking (4),
      Notes (2), Parcels (1) or My stuff (1), and passwords on paper labelled Documents (2); the sheets show at most 24
      a kind, so there may be more. All are what this note calls Either: the labels disagree with themselves (the same
      wifi cards labelled Keep and Clutter), not with the change.
    Dropped (the user, 2026-12-03): not applied; the wifi line stays in Signs.

13. **Screenshots and Screen photos (lab rv04, 2026-12-01, all your labels).** The user labelled every photo in
    both. The mix-up is one-sided:
    - Of 142 photos labelled Screen photos, Screen photos offers 84, other categories alone 39, nothing 19. The
      Screenshots check offers 73 of them: the AI often takes a photo of a monitor or TV for a screenshot.
    - Of 330 labelled Screenshots, the check offers 275, others alone 34, nothing 21. Screen photos offers only 13.
    - Screen photos is the weak one: 9 keepers offered, its edge fails (6 keepers in 22), and its "another kind"
      is mostly My stuff (47). The Screenshots check offers 1 keeper in all.
    - Both are clutter, so the overlap costs nothing. Screen photos is a subject so that keepers stop it (a screen
      at a concert or a match); the check isn't stopped by keepers. To try: Screen photos' descriptions in the
      Screenshots check and the subject removed, measured for concert and match screens, and for the face vote
      stopping the check (observation 1). Turning Screenshots into a setting was tried on 2026-11-20 and made a
      friend holding a phone at a bar clutter.

14. **Faces don't replace People descriptions.** The face detector misses faces now and then; a description such
    as "a portrait of a person" winning is as good a sign of a person as a face found. People descriptions that
    were taken out because the face vote seemed to cover them should come back. To check: which People
    descriptions the page's list has removed since the face vote came (2026-11-30) compared with the shipped list,
    and the labelled keepers with a person that the face vote missed.
    Checked on 2026-12-02: nothing to bring back. Since the face vote came (e14d99c), People lost one description,
    "an audience at a talk or show", and that for backs of heads (your call, 2026-11-29), not for faces. Its other
    24 are all there, and no other keeper lost any. The face vote only adds a vote, so a face it misses leaves People
    where it was before faces came. Making People need a face was tried and dropped (lab fg, sp, tz). The shipped
    settings had the face vote off and the page had it on; since 2026-12-05 it ships on (lab ship01).

15. **Keepers stopping Screenshots, and Screen photos in the check (lab ss1–ss3, 2026-12-01).** Measured against
    all labels (yours and the agent's, 3,329 clutter), nothing applied:
    - ss1, every keeper but People plus a face stops the check: 1 keeper fewer offered, 182 clutter lost; the
      check's own finds 275 → 129. As on 2026-11-30, stopping the check guts it. Not worth it.
    - ss2, Screen photos' three descriptions in the Screenshots check, the subject removed: keepers offered 56 → 50,
      clutter found 2,899 → 2,848 (random: 165 → 164 of 227, precision 100% both). The check offers 2 keepers more
      (concert or match screens?), Screen photos' failing edge is gone, and the check's edge passes (0 of 22).
    - ss3, both: the worst of the two.
    - Applied on the page on 2026-12-02 (lab ss2-apply): keepers offered 56 → 50, clutter found 2,897 → 2,847 of 3,246;
      the edge now fails only for Products (2 of 20) and Flat viewings (3 of 20).
    - The same day you took "a photo of a computer screen" and "a photo of a TV screen" back out of the check (a camera
      photo of a screen is labelled by what it shows), and they are out of the shipped list too. The smartwatch's stays.

## 2026-12-02

16. **Nature and Views, scenery and landmarks overlap.** A waterfall in a forest, labelled Keep · Nature, is kept by
    Views ("a view from a high viewpoint", 0.66), and "a landscape" in Views is much the same as "mountains" or
    "countryside and farmland" in Nature. Both keep, and Nature is a setting while Views is a subject, so they don't
    compete: the photo is kept either way, and the label only earns a grey (wrong category) stamp, never a red one.
    Costs nothing in safety; it blurs which category should have kept a photo. To look at, only if it matters: how
    many keepers labelled Nature Views keeps, and whether "a landscape" belongs in Nature. Until then, label by the
    rulebook's "the one most plainly true" (a waterfall: Nature; a view over a city: Views).

17. **Screenshots and Memes and forwarded images overlap.** A forwarded image is often a screenshot, and a meme
    often is one too. Both are clutter, so the overlap costs nothing in safety; it blurs which kind a photo is
    labelled with (a grey stamp at most). To look at: how many photos labelled Memes the Screenshots check also
    offers, and the other way round; label by the rule (a screenshot that's clutter is Clutter · Screenshots,
    whatever it shows), so a screenshot of a meme is Screenshots.

## 2026-12-03

18. **Products' failing edge (lab pr01–pr03).** Products needed a lead of only 0.005, the smallest of any category
    (most need 0.01), on top of its +0.02 weight. At its edge: a person in a fur mask at a market stall (lead 0.0056)
    and one more keeper. Against all labels, nothing applied:
    - pr02, a lead of 0.007: Products 836 → 830, its keepers offered 9 → 8; the edge still fails.
    - pr03, a lead of 0.01: Products 836 → 815, its keepers offered 9 → 7, clutter found 2,797 → 2,781 of 3,335;
      random 207 → 206 of 302, none wrong. Every edge passes.
    - Applied on the page on 2026-12-03 (lab pr04): clutter 2,997 → 2,976; every edge passes. Shipped (0.5.332).
    Also seen in the labels sheet: many wifi passwords labelled Keep, offered by Signs and others; see 12.

## 2026-12-04

19. **Keepers close behind: switched off (the user, on the page).** With it on, a keep category close behind the
    top of either side keeps the photo. On its own side that adds almost nothing (clutter that isn't clearly ahead
    of the keepers doesn't count anyway); what it really adds is a veto across sides: clear clutter on one side is
    cancelled by a keeper near the top of the other. Off, only a keep category at the top keeps. The user's review:
    - Random photos: keepers offered unchanged, clutter found up. All labels: keepers offered 48 → 52, clutter
      found up by about 25.
    - Most joins are right. Many photos leave keep categories that should never have had them (Holidays and
      hotels, Adventures and events, Museums and historic places, Occasions) for the right clutter: Memes, Products
      (+40, all products), Documents and forms (+16, almost all right), Notes, Menus, Signs, Things to fix, Food to
      buy or use up.
    - My stuff +48, more than half right (IKEA furniture that was Museums; rubbish thrown out on a road). Wrong:
      four photos on an old warship (a kitchen among them), two real museum photos, some hostel rooms.
    - Smaller: a government website screenshot into Cards and IDs; screenshots into Receipts and invoices (many),
      Documents, Whiteboards and slides, Products (two) and Food to buy (one), on top of the Screenshots tag; a watch
      on a wrist into Products (better: Outfits and looks); an Instagram grid of food into Menus.
    - To look at: My stuff on old ships, museums and hostels; screenshots taken by Receipts and invoices.
    - My stuff (lab ms01, ms03, measured with the switch already off on the page): it offers 24 photos labelled
      keep, the most of any category; most come from "furniture in a room" (rooms in hostels, holiday flats, people
      at home, hobbies on a table). Without that description (ms03, nothing applied): My stuff 1,193 → 1,003, its
      keepers offered 24 → 14, but clutter found 2,683 → 2,571 of 3,129 labelled (random: 213 → 204 of 301, its two
      wrong ones gone). What it loses is mostly real clutter (furniture, IKEA showrooms, flats viewed), so taking it
      out costs too much; better to hold back the places it shouldn't take.
    - Lab ms04 (nothing applied): keep terms for those places, in settings: Holidays and hotels "a hostel common
      room", "a shared kitchen in a hostel"; Museums and historic places "the inside of an old warship", "a ship's
      galley in a museum", "a period room in a historic house". My stuff 1,193 → 1,175 (Museums +47 kept, Holidays
      +22); labelled: its keepers offered 24 → 22, clutter found 2,683 → 2,675; random unchanged (213 of 301, 2
      wrong). The 19 that leave My stuff are mostly the targets (the warship's galley and bunks, rooms of a
      historic house, hostel kitchens, a bunk room), with a few ordinary flats. The user's review of the 19: right
      to keep 12 (the warship ×5 by the two ship terms, three historic house rooms, a hostel, a hotel, a cafe, a
      friend at IKEA); wrong 6, all clutter: two flat viewings and an Airbnb by "a period room in a historic house",
      two Airbnbs by "a hostel common room", the user's own kitchen by "a shared kitchen in a hostel"; Either 1, a
      friend's flat (by the hostel kitchen term). The ship terms are clean; the other three need narrowing.
    - Lab ms05 (nothing applied): the two ship terms, with Museums' "a grand historic room with antique furniture
      and chandeliers" and Holidays' "a hostel dormitory with bunk beds" (no hostel kitchen or common room). My
      stuff 1,193 → 1,179: the 14 that leave all look like the targets (three historic house rooms, the warship ×6,
      hostel dormitories ×4, a vaulted hotel kitchen). Labelled: keepers offered unchanged (24), clutter found
      2,683 → 2,678 (4 of the 14 are labelled clutter, perhaps hostel rooms); random unchanged. One photo joins
      Meters through the exception Meters in Museums (a warship's gauge).
    - Applied on the page on 2026-12-04 (lab ms06), the same numbers as ms05. The 4 labelled clutter among them
      are for the user to relabel (Results, Wrong verdict filter, on the Holidays and Museums cards).
    - Reading the joins: "Holidays and hotels → Documents and forms" looks like a sideways move between categories,
      but it's green to red: a photo that was kept, now offered, and mostly rightly so (a screenshot was never
      Holidays).

20. **My stuff split into objects and rooms (lab rm01, measured only).** My stuff (1,179) is too big to
    review. Its six room descriptions ("furniture in a room", the flat-viewing ones, the wardrobe, moving
    boxes) went to a new clutter subject, Rooms and moving, with My stuff's weight (0.018) and the default
    minimum lead. Nothing offered changes (the same verdict either way); only the cards do.
    - My stuff 678, Rooms and moving 501.
    - Labelled keepers offered: My stuff's 22 become 7 in My stuff and 15 in Rooms. Precision on the
      labels: My stuff about 99% (582 of 589), Rooms about 97% (440 of 455). Random: both wrong ones are in
      Rooms (29 right, 2 wrong); My stuff 39, none wrong.
    - Rooms' edge fails (2 wrong of 17 labelled); My stuff's edge has too few labels to tell (5).
    - Rooms' riskiest are desk setups with monitors (×4), offices and coworking spaces (×3), bathrooms and
      bedrooms of flats, a rug shop, a street with rough sleepers' things, a cafe table.
    - The labels mostly say My stuff for these photos (319 of Rooms' labelled clutter): right verdict, other
      category. One old Flat viewings label has the id `rooms`.
    - Applied on the page on 2026-12-04 (lab rm02), the same numbers. The user is relabelling My stuff's room
      photos to Rooms and moving.
    - After the user's relabelling (lab rm03; stairwells, balconies, terraces, communal areas and views out of a
      window labelled Rooms and moving): Rooms 255 right, 176 another clutter kind, 21 keepers offered (about 95%);
      My stuff 413, 148, 13 (about 98%). All labels: keepers offered 39 → 49 (the relabelling made some keepers),
      found 2,647 of 3,088. Random unchanged (2 wrong, both Rooms). Rooms' edge still fails (3 wrong of 17).
    - The overlap (rooms full of my stuff): a clutter label of the other category counts as offered rightly
      ("another kind"), never wrong; clutter with no category counts as right in any category.
    - The views out of a window the user labelled Rooms were all flats viewed to buy, not scenery.
    - A stricter minimum lead for Rooms alone (labs rm04–rm06, measured only; 0.02 now):

      | Lead | Rooms | Keepers offered (all) | Found (all) | Random found / wrong | Rooms' edge |
      |---|---|---|---|---|---|
      | 0.02 | 501 | 49 | 2,647 | 212 / 2 | fails, 3 of 17 |
      | 0.03 | 406 | 40 | 2,587 | 208 / 0 | fails, 3 of 22 |
      | 0.04 | 281 | 32 | 2,482 | 200 / 0 | passes, 0 of 22 |
      | 0.05 | 187 | 29 | 2,395 | 195 / 0 | passes, 0 of 23 |

      At 0.04 the 220 that leave are mostly furnished rooms (flats, IKEA showrooms, a desk); the riskiest left are
      plain bedrooms, empty rooms and a hallway of flats.
    - Applied 0.04 for Rooms (rm07, on the page): Rooms 281 photos, its edge passes (0 of 22). Of the other edges,
      Car parks still fails; Products and My stuff have too few labels there to judge. Over all labels 30 keepers offered, 2,387 of 3,003 clutter found.
