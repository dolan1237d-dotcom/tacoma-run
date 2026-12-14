import { Point2D } from './types';

/**
 * Unified WGS84 -> Tacoma Run 253 World Tangent-Plane Projection.
 *
 * Anchor: (0, 0) = 47.2000° N, -122.4650° W (central Tacoma / S 56th–South Tacoma corridor).
 * Scale: 1 world unit = 1 real meter (+X = East, -Z = North).
 * Covers Gig Harbor / Steilacoom -> East Tacoma / Eastside / Midland and
 * Point Defiance / Browns Point -> Spanaway within [-15000, 4800] x [-18000, 18000]
 * at true real-world bearings and distances.
 */
export const TACOMA_ORIGIN_LAT = 47.2000;
export const TACOMA_ORIGIN_LON = -122.4650;
export const METERS_PER_DEG_LAT = 111176.0;
export const METERS_PER_DEG_LON = 75628.0; // 111320 * cos(47.20 deg)

export function latLonToWorld(lat: number, lon: number): Point2D {
  return {
    x: Math.round((lon - TACOMA_ORIGIN_LON) * METERS_PER_DEG_LON),
    z: Math.round(-(lat - TACOMA_ORIGIN_LAT) * METERS_PER_DEG_LAT),
  };
}

export function worldToLatLon(x: number, z: number): { lat: number; lon: number } {
  return {
    lat: TACOMA_ORIGIN_LAT - z / METERS_PER_DEG_LAT,
    lon: TACOMA_ORIGIN_LON + x / METERS_PER_DEG_LON,
  };
}

/**
 * Canonical WGS84-projected coordinates for Tacoma & South Sound landmarks,
 * town centers, bridges, waterways, and key intersections.
 * Terrain, roads, 3D hero models, spawns, AI, and maps all read from here.
 */
export const GEO = {
  // North End / Waterfront / Commencement Bay
  pointDefianceTip: latLonToWorld(47.3155, -122.5320),
  owenBeach: latLonToWorld(47.3125, -122.5260),
  ptDefianceFerry: latLonToWorld(47.3055, -122.5162),
  pointDefiancePark: latLonToWorld(47.3055, -122.5220),
  pointRuston: latLonToWorld(47.2982, -122.5032),
  rustonWayCenter: latLonToWorld(47.2855, -122.4820),
  proctorDistrict: latLonToWorld(47.2713, -122.4884),
  oldTown: latLonToWorld(47.27578, -122.4654),
  brownsPoint: latLonToWorld(47.3039, -122.4375),
  dashPoint: latLonToWorld(47.3185, -122.4190),

  // Stadium / Hilltop / Downtown / Port Tideflats / Dome
  stadiumHigh: latLonToWorld(47.26618, -122.44818),
  stadiumBowl: {
    ...latLonToWorld(47.26685, -122.44705),
    angle: -0.68,
  },
  wrightPark: latLonToWorld(47.26028, -122.44826),
  hilltopSprague6th: latLonToWorld(47.2572, -122.4504),
  sixthAveStrip: latLonToWorld(47.2555, -122.4785),
  unionStation: latLonToWorld(47.2463, -122.43612),
  museumOfGlass: latLonToWorld(47.24581, -122.43411),
  bridgeOfGlass: latLonToWorld(47.24581, -122.43455),
  theaFossMid: latLonToWorld(47.2495, -122.4328),
  tacomaDome: latLonToWorld(47.23655, -122.42691),
  puyallupPortland: latLonToWorld(47.2435, -122.4170),
  portTacomaTerminal: latLonToWorld(47.2621, -122.4060),
  port11thBlair: latLonToWorld(47.2668, -122.4095),

  // West End / Narrows / University Place / Steilacoom
  narrowsEastShore: latLonToWorld(47.26405, -122.54495),
  narrowsCenter: latLonToWorld(47.26982, -122.55215),
  narrowsWestShore: latLonToWorld(47.27565, -122.55935),
  gigHarborApproach: latLonToWorld(47.2835, -122.5795),
  titlowBeach: latLonToWorld(47.2462, -122.5540),
  pearlAnd6th: latLonToWorld(47.2553, -122.5330),
  universityPlace: latLonToWorld(47.2360, -122.5540),
  chambersBay: latLonToWorld(47.2020, -122.5713),
  steilacoomFerry: latLonToWorld(47.1725, -122.6031),
  steilacoomTown: latLonToWorld(47.1705, -122.5933),

  // Central / South Tacoma / Eastside
  nalleyValley: latLonToWorld(47.2345, -122.4630),
  tacomaMall: latLonToWorld(47.21613, -122.46886),
  customs253: latLonToWorld(47.2105, -122.4820),
  s38thPacific: latLonToWorld(47.2238, -122.4355),
  s56thPacific: latLonToWorld(47.2062, -122.4355),
  s72ndPacific: latLonToWorld(47.1912, -122.4355),
  wapatoLake: latLonToWorld(47.1928, -122.4571),
  eastsidePortland56th: latLonToWorld(47.2062, -122.4178),

  // Lakewood / JBLM / Parkland / Midland / Spanaway
  lakewoodTowne: latLonToWorld(47.1630, -122.5160),
  steilacoomBridgeport: latLonToWorld(47.1822, -122.5134),
  lakeSteilacoom: latLonToWorld(47.1720, -122.5350),
  gravellyLake: latLonToWorld(47.1520, -122.5230),
  americanLake: latLonToWorld(47.1300, -122.5670),
  tillicumI5: latLonToWorld(47.1234, -122.5571),
  jblmFreedomGate: latLonToWorld(47.1180, -122.5540),
  sr512Pacific: latLonToWorld(47.1685, -122.4355),
  midlandPortland112th: latLonToWorld(47.1593, -122.4178),
  pluCampus: latLonToWorld(47.1449, -122.4428),
  parklandGarfieldPacific: latLonToWorld(47.1449, -122.4355),
  spanawayLake: latLonToWorld(47.1101, -122.4481),
  spanawayPark: latLonToWorld(47.1080, -122.4420),
  spanaway176thPacific: latLonToWorld(47.1040, -122.4346),
  spanawayLoopMilitary: latLonToWorld(47.1004, -122.4285),
  spanawaySouth208th: latLonToWorld(47.0673, -122.4074),

  // Distant Mount Rainier SE skyline backdrop
  mountRainierBackdrop: { x: 14500, z: 12800 },
} as const;
