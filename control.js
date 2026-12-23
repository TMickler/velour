// Resistance control through the Fitness Machine Control Point (FTMS, 0x2AD9).
// Callers say what they want; this sends it, and sends it again after a reconnect.

const CONTROL_POINT = 0x2ad9;
const REPLY_TIMEOUT_MS = 3000;
const RETRY_MS = 2000;

const REQUEST_CONTROL = 0x00;
const SET_TARGET_POWER = 0x05;
const SET_SIMULATION = 0x11;
const REPLY = 0x80;
const SUCCESS = 0x01;
const NOT_PERMITTED = 0x05;

// Fixed target in watts ("ERG mode").
export function powerCommand(watts) {
  const view = new DataView(new ArrayBuffer(3));
  view.setUint8(0, SET_TARGET_POWER);
  view.setInt16(1, Math.round(watts), true);
  return new Uint8Array(view.buffer);
}

// Track riding: no wind, Crr 0.0022, wind coefficient 0.14 kg/m, plus a gentle climb. The climb is there
// because a true flat spins the trainer's wheel so fast that the gears run out, and changing the wind
// coefficient made no difference anyone could feel on a KICKR. Race speed comes from watts alone, so this
// changes the feel and not the result.
// On a wheel, `draft` (the share of air drag still felt) takes some of the climb away.
export const FEELS = { light: 1, normal: 2, heavy: 3, heavier: 4 }; // % grade
const DRAFT_GRADE = 2; // % grade taken off if all the air drag were gone

export function trackCommand(draft = 1, grade = FEELS.normal) {
  const view = new DataView(new ArrayBuffer(7));
  const percent = Math.round((grade - DRAFT_GRADE * (1 - draft)) * 20) / 20; // steps of 0.05%
  view.setUint8(0, SET_SIMULATION);
  view.setInt16(1, 0, true); // wind, 0.001 m/s
  view.setInt16(3, Math.round(percent * 100), true); // grade, 0.01 %
  view.setUint8(5, 22); // Crr, 0.0001
  view.setUint8(6, 14); // wind coefficient, 0.01 kg/m
  return new Uint8Array(view.buffer);
}

let point = null;
let desired = null; // the latest command asked for
let sent = null; // the latest command the trainer accepted
let owned = false; // whether the trainer has granted us control
let busy = false;
let reply = null; // { opcode, resolve }
let status = 'off'; // 'off' | 'ready' | 'error'
let report = () => {};

function setStatus(next, detail) {
  status = next;
  window.dispatchEvent(new CustomEvent('control-state', { detail: next }));
  if (detail) report(detail);
}

function onReply(event) {
  const view = event.target.value;
  if (view.byteLength < 3 || view.getUint8(0) !== REPLY) return;
  if (reply && view.getUint8(1) === reply.opcode) reply.resolve(view.getUint8(2));
}

async function send(bytes) {
  let timer;
  const answered = new Promise((resolve, reject) => {
    reply = { opcode: bytes[0], resolve };
    timer = setTimeout(() => reject(new Error('the trainer did not answer')), REPLY_TIMEOUT_MS);
  });
  answered.catch(() => {}); // handled below; this covers a write that fails first
  try {
    await point.writeValueWithResponse(bytes);
    return await answered;
  } finally {
    clearTimeout(timer);
    reply = null;
  }
}

async function pump() {
  if (busy || !point || !desired || desired === sent) return;
  busy = true;
  const target = point;
  const command = desired;
  try {
    if (!owned) {
      const result = await send(Uint8Array.of(REQUEST_CONTROL));
      if (result !== SUCCESS) throw new Error(`control refused (code ${result})`);
      owned = true;
    }
    const result = await send(command);
    if (result === NOT_PERMITTED) owned = false;
    if (result !== SUCCESS) throw new Error(`command refused (code ${result})`);
    if (point === target) {
      sent = command;
      if (status !== 'ready') setStatus('ready');
    }
  } catch (err) {
    if (point === target) {
      setStatus('error', `Resistance control: ${err.message}`);
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  } finally {
    busy = false;
    pump();
  }
}

function want(command) {
  const same = (other) => other && other.join() === command.join();
  if (same(desired)) return;
  desired = command;
  pump();
}

export const setPower = (watts) => want(powerCommand(watts));

let feel = FEELS.normal;
export function setFeel(name) {
  feel = FEELS[name] ?? FEELS.normal;
}
export const setTrack = (draft = 1) => want(trackCommand(draft, feel));

export async function attach(service, log) {
  report = log;
  const next = await service.getCharacteristic(CONTROL_POINT);
  next.addEventListener('characteristicvaluechanged', onReply);
  await next.startNotifications();
  point = next;
  owned = false;
  sent = null;
  setStatus('ready');
  pump();
}

export function detach() {
  point?.removeEventListener('characteristicvaluechanged', onReply);
  point = null;
  owned = false;
  sent = null;
  setStatus('off');
}

// Before a deliberate disconnect: leave the trainer on the flat, waiting at most a second.
export async function release() {
  if (!point || !desired) return;
  setTrack();
  const until = Date.now() + 1000;
  while (point && sent !== desired && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  desired = null;
}
