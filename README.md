# Velodrome

A static web app that reads a Wahoo KICKR over Web Bluetooth. No server, no build step.

Stage 1: connect and show live power.

## Test on the phone

1. Open the GitHub Pages URL in Chrome on Android.
2. Turn Bluetooth on. Allow Chrome the "Nearby devices" permission (older Android: Location).
3. Close the Wahoo app and anything else that may be holding the trainer.
4. Wake the KICKR (turn the pedals), tap **Connect trainer**, pick it from the list.

## Tests

    node --test test/power.test.mjs
    node test/browser.test.cjs

## Planned

250 m velodrome simulation, 4 km pursuit, lap splits, ghost of the best ride (stored in the browser) and export.
