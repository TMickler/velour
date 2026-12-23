// Race sounds, all made in the browser: crowd, wind, start beeps, the last-lap bell and a cheer.
const KEY = 'velour.sound';

let on = true;
try {
  on = globalThis.localStorage?.getItem(KEY) !== 'off';
} catch {
  // storage blocked: sound on by default
}

let audio = null;
let nodes = null; // { crowd, wind, windTone, master }

// How loud the crowd is, 0 to 1: louder when the race is close and as the finish nears.
// `closeM`: metres to the rider that matters (your rival, or the leader or whoever is next).
export function crowdLevel({ closeM, lapsToGo, toGo }) {
  let level = 0.18;
  if (Number.isFinite(closeM)) level += 0.35 * Math.exp(-Math.abs(closeM) / 12);
  if (lapsToGo <= 1) level += 0.2;
  if (toGo < 200) level += 0.25;
  return Math.min(1, level);
}

export const soundOn = () => on;

export function setSound(value) {
  on = value;
  try {
    localStorage.setItem(KEY, value ? 'on' : 'off');
  } catch {
    // not remembered
  }
  if (!value) stop(0.1);
}

function noise(seconds) {
  const buffer = audio.createBuffer(1, audio.sampleRate * seconds, audio.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < data.length; i += 1) {
    last = 0.97 * last + 0.03 * (Math.random() * 2 - 1); // soften the hiss towards a rumble
    data[i] = last * 6;
  }
  return buffer;
}

function loop(buffer, filter, frequency, q) {
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const shape = audio.createBiquadFilter();
  shape.type = filter;
  shape.frequency.value = frequency;
  shape.Q.value = q;
  const volume = audio.createGain();
  volume.gain.value = 0;
  source.connect(shape).connect(volume).connect(nodes.master);
  source.start();
  return { volume, shape };
}

// Call from a tap (the Start button), which is when browsers let a page make sound.
export function start() {
  if (!on) return;
  try {
    audio ??= new AudioContext();
    audio.resume();
  } catch {
    audio = null;
    return;
  }
  if (!nodes) {
    nodes = { master: audio.createGain() };
    nodes.master.connect(audio.destination);
    const buffer = noise(3);
    nodes.crowd = loop(buffer, 'bandpass', 800, 0.5);
    nodes.murmur = loop(buffer, 'bandpass', 350, 0.8);
    // A slow swell and fade, so the crowd breathes rather than hisses.
    const swell = audio.createOscillator();
    const depth = audio.createGain();
    swell.frequency.value = 0.23;
    depth.gain.value = 0.05;
    swell.connect(depth).connect(nodes.murmur.volume.gain);
    swell.start();
    nodes.wind = loop(buffer, 'lowpass', 300, 0.7);
  }
  nodes.master.gain.cancelScheduledValues(audio.currentTime);
  nodes.master.gain.setTargetAtTime(0.9, audio.currentTime, 0.3);
}

// Speed in m/s; level from crowdLevel.
export function update({ speed, level }) {
  if (!on || !nodes) return;
  const now = audio.currentTime;
  nodes.crowd.volume.gain.setTargetAtTime(level * 0.16, now, 0.8);
  nodes.murmur.volume.gain.setTargetAtTime(0.06 + level * 0.12, now, 0.8);
  nodes.wind.volume.gain.setTargetAtTime(Math.min(0.3, (speed / 16) ** 2 * 0.22), now, 0.3);
  nodes.wind.shape.frequency.setTargetAtTime(150 + speed * 35, now, 0.3);
}

function tone(frequency, at, length, volume, type = 'sine') {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.value = frequency;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.005);
  gain.gain.setTargetAtTime(0, at + length * 0.6, length * 0.25);
  osc.connect(gain).connect(nodes.master);
  osc.start(at);
  osc.stop(at + length * 2);
}

// The start clock: short beeps for the last seconds, a long one on the go.
export function beep(long = false) {
  if (!on || !nodes) return;
  tone(long ? 1500 : 1000, audio.currentTime, long ? 0.7 : 0.15, 0.25, 'triangle');
}

// The bell rung for the last lap: a handful of quick strikes, each a cluster of bright partials.
export function bell() {
  if (!on || !nodes) return;
  for (let strike = 0; strike < 7; strike += 1) {
    const at = audio.currentTime + strike * 0.21;
    for (const [ratio, volume] of [[1, 0.16], [2.76, 0.07], [5.4, 0.04], [8.9, 0.02]]) {
      tone(1180 * ratio, at, 0.9, volume);
    }
  }
}

// The crowd lifts as you cross the line, then settles.
export function cheer() {
  if (!on || !nodes) return;
  const now = audio.currentTime;
  for (const [node, peak] of [[nodes.crowd, 0.3], [nodes.murmur, 0.28]]) {
    node.volume.gain.cancelScheduledValues(now);
    node.volume.gain.setTargetAtTime(peak, now, 0.15);
    node.volume.gain.setTargetAtTime(0.05, now + 2.5, 1.5);
  }
  nodes.wind.volume.gain.setTargetAtTime(0, now, 1);
}

// Closing the app: give the sound device back.
globalThis.addEventListener?.('pagehide', (event) => {
  if (event.persisted || !audio) return;
  audio.close().catch(() => {});
  audio = null;
  nodes = null;
});

export function stop(fade = 1.5) {
  if (!nodes) return;
  nodes.master.gain.cancelScheduledValues(audio.currentTime);
  nodes.master.gain.setTargetAtTime(0, audio.currentTime, fade / 3);
}
