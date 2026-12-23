// Parser for the Bluetooth Cycling Power Measurement characteristic (0x2A63).
// Layout: uint16 flags, sint16 instantaneous power (watts), then optional fields
// selected by the flags. All values are little-endian.
export function parsePowerMeasurement(view) {
  if (view.byteLength < 4) return null;
  return {
    flags: view.getUint16(0, true),
    watts: view.getInt16(2, true),
  };
}

export function toHex(view) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
}

// Mean of the samples received in the last `windowMs`, or null if there are none.
export function rollingAverage(samples, now, windowMs) {
  const recent = samples.filter((s) => now - s.t <= windowMs);
  if (recent.length === 0) return null;
  return Math.round(recent.reduce((sum, s) => sum + s.watts, 0) / recent.length);
}

// Cadence comes from one of two places, depending on the trainer.

// Crank revolution data in the Cycling Power Measurement: a running count of turns
// and the time of the latest one (in 1/1024 s). Returns null if the packet has none.
export function parseCrank(view) {
  if (view.byteLength < 4) return null;
  const flags = view.getUint16(0, true);
  if (!(flags & 0x20)) return null;
  const offset = 4 + (flags & 0x01 ? 1 : 0) + (flags & 0x04 ? 2 : 0) + (flags & 0x10 ? 6 : 0);
  if (view.byteLength < offset + 4) return null;
  return { revs: view.getUint16(offset, true), time: view.getUint16(offset + 2, true) };
}

// Turns a stream of crank readings into rpm. Both counters wrap at 65536.
export function createCrankMeter() {
  let previous = null;
  let turnedAt = 0;
  let rpm = null;
  return (reading, now) => {
    if (previous) {
      const revs = (reading.revs - previous.revs) & 0xffff;
      const ticks = (reading.time - previous.time) & 0xffff;
      if (revs && ticks) {
        rpm = Math.round((revs * 1024 * 60) / ticks);
        turnedAt = now;
      } else if (now - turnedAt > 2500 && rpm !== null) {
        rpm = 0; // no new turn for a while: the cranks have stopped
      }
    } else {
      turnedAt = now;
    }
    previous = reading;
    return rpm;
  };
}

// Instantaneous cadence in FTMS Indoor Bike Data (0x2AD2), or null if absent.
export function parseBikeCadence(view) {
  if (view.byteLength < 2) return null;
  const flags = view.getUint16(0, true);
  if (!(flags & 0x04)) return null;
  const offset = 2 + (flags & 0x01 ? 0 : 2) + (flags & 0x02 ? 2 : 0); // past the speed fields
  return view.byteLength >= offset + 2 ? Math.round(view.getUint16(offset, true) / 2) : null;
}
