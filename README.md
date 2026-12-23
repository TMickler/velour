# Velour

A static web app that reads a Wahoo KICKR over Web Bluetooth. No server, no build step.

A 2 km race on a simulated 250 m velodrome, with lap splits and a ghost of your best ride or a computer rider to race.

## Ride

1. Open https://tmickler.github.io/velour/ in Bluefy (iPhone) or Chrome (Android). Safari has no Web Bluetooth.
2. Set your weight under **Settings**.
3. Turn the pedals, tap **Connect trainer**, then **Start 2 km**.

Keep the app on screen while riding. Your best and last rides are stored in the browser only,
so export a backup now and then.

## Model

Speed comes from power, total weight, drag area (CdA), rolling resistance on timber and air
density of 1.2 kg/m³. Banking and wheel inertia are ignored. The app does not control the
trainer's resistance.

## Tests

    node --test test/*.test.mjs
    node test/browser.test.cjs
    node test/ride.test.cjs
    node test/layout.test.cjs
