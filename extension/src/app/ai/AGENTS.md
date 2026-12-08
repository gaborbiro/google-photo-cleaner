# The analysis: notes for coding agents

The root `AGENTS.md` applies here too. This adds the rules for the per-photo analysis.

**Speed.** The analysis does every photo of a library, often tens of thousands: 100 ms more per photo
is more than an hour more for 48,000 photos. (Face search, added after the fingerprint on the background
page's one thread, made it a third slower on a fast graphics card, and the one "AI" time hid it.)
- Before adding work to each photo (the analysis loop in `ai/analysis.ts`), measure what it costs per
  photo, on one processor core as the extension runs it (`npm run bench:faces` shows how, for the face
  model), and say it in the commit message.
- Nothing heavy runs one after the other on the background page's thread: the graphics card waits
  meanwhile. Work for the processor goes to a worker (like `ai/faceWorker.ts`) and runs beside the
  fingerprint; `extension/test/app/analysis.test.ts` checks the two run side by side.
- Every step of a photo's work is timed on its own and shows in the review tab's "Per photo (ms)" and in
  Copy diagnostics (`ai/speed.ts`, `shared/runStats.ts`): a new step adds its own entry.
- Three checks, all needed: `extension/test/app/analysisSpeed.test.ts` runs the analysis in simulated time
  with each step's real cost (a photo must take as long as its slowest step, not their sum: a new step gets
  its cost there); `extension/test/cpu` measures what the processor-side steps really cost (`npm run
  test:cpu`, in `npm run full`); `docs/speed-log.md` holds each release's real speed per computer, the only
  check of the real AI model, which only a person with a graphics card can run.
