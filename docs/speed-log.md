# Speed log

How fast the analysis runs on known computers, release by release: the check against a slowdown that only
the real AI model on a real graphics card shows. CI can't (it has neither); it checks how a photo's steps
fit together (`extension/test/app/analysisSpeed.test.ts`, simulated) and what they cost the processor
(`extension/test/cpu`, a step that gets 2.5 times heavier).

**Before a release** (`docs/extension-manual-checks.md`, step 8): run the analysis on your own library at
full speed for at least 10 minutes, then add a row for your computer with what the review tab shows in step 2
(photos/s over the last minute and the "Per photo (ms)" line) and the speed check from Copy diagnostics.
**More than 10% slower than the last row for the same computer: find out why before releasing** (the
per-photo line says which step grew).

## Computers

- **RTX (Windows)**: the developer's PC, NVIDIA RTX graphics. Library of about 17,200 photos.
- **RTX 2070 (Linux)**: a tester's PC: Fedora, KDE, Chrome 158 started with
  `--ozone-platform=x11 --use-angle=vulkan --enable-features=Vulkan,VulkanFromANGLE`, NVIDIA driver 620.73.
  Library of about 48,400 photos.

## Log

| Date | Version | Computer | Detail | Speed check | Photos/s | Per photo (ms) | Notes |
|---|---|---|---|---|---|---|---|
| 2026-10-14 | spike | RTX (Windows) | 140 | | ~5.7 | | Fingerprints only, in a tab (6.0 in the background page) |
| by 2026-10-29 | M3 | RTX (Windows) | 140 | | 5.2 | | Fingerprints only, background page, full speed |
| 2026-12-06 | 0.6.0 | RTX 2070 (Linux) | 140 | 3.6 | 2.0–2.2 | AI 417 · preview 85 · save 8 · other 8 | Faces after the fingerprint, on the page's thread (fixed in 0.6.4) |
