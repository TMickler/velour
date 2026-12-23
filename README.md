# Velour

A static web app that reads a Wahoo KICKR over Web Bluetooth. No server, no build step.

Races from 500 m to 10 km on a simulated 250 m velodrome, with lap splits and a ghost of your best ride or a computer rider to race.
Interval workouts set the trainer's resistance through FTMS. A ramp test estimates your FTP
(75% of the best minute), and the computer rider's power is set as a share of it.

## Also

Rider's-eye or overhead track view, spoken splits and cues (switch in **Settings**), history charts
under **Rides**, and a home-screen shortcut: in Chrome, menu → **Add to Home screen**. It opens in a Chrome tab on purpose
(`"display": "browser"`), because the installed app hung on its splash screen when reopened on an Android tablet.

## Cardio

Connect a Bluetooth heart-rate strap (or a watch that broadcasts heart rate) on the **Cardio** screen,
pick a zone and a time, and the timer counts the minutes you spend in that zone.

## Backup

Everything is saved in the browser as you go. **Settings → Back up everything** downloads it as one
file; **Restore everything** puts it back, on this device or another.

## Ride

1. Open https://tmickler.github.io/velour/ in Bluefy (iPhone) or Chrome (Android). Safari has no Web Bluetooth.
2. Set your weight under **Settings**.
3. Turn the pedals, tap **Connect trainer**, choose a distance, then **Start**.

Keep the app on screen while riding. Your best and last rides are stored in the browser only,
so export a backup now and then.

## Model

Speed comes from power, total weight, drag area (CdA), rolling resistance on timber and air
density of 1.2 kg/m³. Banking and wheel inertia are ignored. During a race the trainer is set to a
gentle climb (**Trainer feel**, 1 to 4%) so its wheel turns slower and there are gears to spare; this
does not change race speed; during intervals it holds each target, and releases it when you pause or stop.

## Tests

    node --test test/*.test.mjs
    node test/browser.test.cjs
    node test/ride.test.cjs
    node test/layout.test.cjs
    node test/workout.test.cjs
    node test/features.test.cjs
    node test/cardio.test.cjs
    node test/backup.test.cjs
    node test/plan.test.cjs
    node test/update.test.cjs
    node test/worker.test.cjs
