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
