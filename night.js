// What the shaders share about the light: day, or a night race under floodlights. Needs `uniform float uNight`.
export const LIGHTS = `
// By day the sun and the sky; at night the floodlights, and what little the sky and the neon give back.
#define SUNLIGHT mix(vec3(1.0, 0.93, 0.80) * 1.55, vec3(0.98, 0.95, 1.02) * 1.02, uNight)
#define SKYLIGHT mix(vec3(0.60, 0.61, 0.64) * 0.92, vec3(0.17, 0.13, 0.30), uNight)
#define HAZE mix(vec3(0.60, 0.72, 0.86), vec3(0.075, 0.030, 0.110), uNight)
#define DUSK_LOW vec3(0.20, 0.045, 0.17)
#define DUSK_HIGH vec3(0.012, 0.014, 0.050)
const vec3 PINK = vec3(1.0, 0.035, 0.42), CYAN = vec3(0.02, 0.62, 1.0);
`;
