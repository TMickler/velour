// Track markings, in metres up from the inner edge of the track, following UCI practice.
export const TRACK_WIDTH = 7;
export const BAND_WIDTH = 0.7; // the light blue "cote d'azur" below the inner edge
export const LINES = [
  { name: 'measurement', at: 0.2, colour: '#111111' },
  { name: 'sprinters', at: 0.85, colour: '#d6201f' },
  { name: 'stayers', at: 2.45, colour: '#1551b5' }, // the greater of 2.45 m and a third of the width
];
export const PURSUIT_AT_M = [0, 125]; // red, middle of each straight, half the track wide
export const FINISH_AT_M = 16; // black on white, towards the end of the home straight
export const TWO_HUNDRED_AT_M = FINISH_AT_M + 50; // white, 200 m before the finish
export const COLOURS = { timber: '#d8b47c', plank: '#cfa86f', band: '#58b4e5', white: '#f4f4f0', red: '#d6201f', black: '#111111' };
