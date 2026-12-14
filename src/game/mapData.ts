import { buildMergedBuildings, loadBuildingEdits } from './customBuildings';
import { compileCustomRoadSegment, loadCustomRoads } from './customRoads';
import gisBuildingsData from './data/gisBuildings.json';
import gisRoadsData from './data/gisRoads.json';
import gisWaterData from './data/gisWater.json';
import { GEO, latLonToWorld } from './geoTacoma';
import { getWaterSurfaceHeight, STADIUM_BOWL_CENTER, TacomaTerrainModel } from './terrain';
import {
  Building,
  BuildingEditsState,
  BuildingStyle,
  CustomRoadDef,
  Landmark,
  MissionDef,
  ParkZone,
  ParkingLotDef,
  PickupItem,
  Point2D,
  RetainingWallDef,
  RoadSegment,
  StairwayDef,
  StreetProp,
  TreeProp,
  WaterBody,
} from './types';

export const WORLD_MIN_X = -15000;
export const WORLD_MAX_X = 4800;
export const WORLD_MIN_Z = -18000;
export const WORLD_MAX_Z = 18000;
export const METERS_PER_MILE = 1609.344;
export { STADIUM_BOWL_CENTER };

// Real GIS WGS84-projected Puget Sound, The Narrows, Commencement Bay, Puyallup River, & Kettle Lakes
export const WATER_BODIES: WaterBody[] = (
  gisWaterData as Array<{ id: string; name: string; isBay: boolean; poly: [number, number][] }>
).map((w) => ({
  id: w.id,
  name: w.name,
  isBay: w.isBay,
  polygon: w.poly.map(([x, z]) => ({ x, z })),
}));

export const PARK_ZONES: ParkZone[] = [
  {
    id: 'point_defiance',
    name: 'Point Defiance Park',
    surface: 'GRASS',
    polygon: [
      { x: -5020, z: -12750 },
      { x: -3750, z: -11900 },
      { x: -3550, z: -10250 },
      { x: -5750, z: -10100 },
      { x: -5820, z: -11600 },
    ],
  },
  {
    id: 'owen_beach',
    name: 'Owen Beach',
    surface: 'SAND',
    polygon: [
      { x: -4920, z: -12720 },
      { x: -4250, z: -12380 },
      { x: -4120, z: -12020 },
      { x: -4850, z: -12320 },
    ],
  },
  {
    id: 'titlow_beach',
    name: 'Titlow Park & Beach',
    surface: 'SAND',
    polygon: [
      { x: GEO.titlowBeach.x + 30, z: GEO.titlowBeach.z - 320 },
      { x: GEO.titlowBeach.x + 420, z: GEO.titlowBeach.z - 320 },
      { x: GEO.titlowBeach.x + 420, z: GEO.titlowBeach.z + 320 },
      { x: GEO.titlowBeach.x + 30, z: GEO.titlowBeach.z + 320 },
    ],
  },
  {
    id: 'chambers_bay',
    name: 'Chambers Bay & Meadow Park',
    surface: 'GRASS',
    polygon: [
      { x: GEO.chambersBay.x - 240, z: GEO.chambersBay.z - 750 },
      { x: GEO.chambersBay.x + 480, z: GEO.chambersBay.z - 750 },
      { x: GEO.chambersBay.x + 460, z: GEO.chambersBay.z + 650 },
      { x: GEO.chambersBay.x - 320, z: GEO.chambersBay.z + 650 },
    ],
  },
  {
    id: 'wright_park',
    name: 'Wright Park',
    surface: 'GRASS',
    polygon: [
      { x: GEO.wrightPark.x - 260, z: GEO.wrightPark.z - 220 },
      { x: GEO.wrightPark.x + 280, z: GEO.wrightPark.z - 220 },
      { x: GEO.wrightPark.x + 280, z: GEO.wrightPark.z + 240 },
      { x: GEO.wrightPark.x - 260, z: GEO.wrightPark.z + 240 },
    ],
  },
  {
    id: 'wapato_park',
    name: 'Wapato Park',
    surface: 'GRASS',
    polygon: [
      { x: GEO.wapatoLake.x - 380, z: GEO.wapatoLake.z - 520 },
      { x: GEO.wapatoLake.x + 380, z: GEO.wapatoLake.z - 520 },
      { x: GEO.wapatoLake.x + 380, z: GEO.wapatoLake.z + 520 },
      { x: GEO.wapatoLake.x - 380, z: GEO.wapatoLake.z + 520 },
    ],
  },
  {
    id: 'fort_steilacoom',
    name: 'Fort Steilacoom Park',
    surface: 'GRASS',
    polygon: [
      { x: -8600, z: 1700 },
      { x: -6700, z: 1700 },
      { x: -6700, z: 3200 },
      { x: -8600, z: 3200 },
    ],
  },
  {
    id: 'spanaway_park',
    name: 'Spanaway Lake Park',
    surface: 'GRASS',
    polygon: [
      { x: GEO.spanawayPark.x - 750, z: GEO.spanawayPark.z - 1200 },
      { x: GEO.spanawayPark.x + 560, z: GEO.spanawayPark.z - 1200 },
      { x: GEO.spanawayPark.x + 560, z: GEO.spanawayPark.z + 1250 },
      { x: GEO.spanawayPark.x - 750, z: GEO.spanawayPark.z + 1250 },
    ],
  },
  {
    id: 'browns_point_park',
    name: 'Browns Point Lighthouse Park',
    surface: 'GRASS',
    polygon: [
      { x: GEO.brownsPoint.x - 40, z: GEO.brownsPoint.z - 220 },
      { x: GEO.brownsPoint.x + 360, z: GEO.brownsPoint.z - 220 },
      { x: GEO.brownsPoint.x + 360, z: GEO.brownsPoint.z + 120 },
      { x: GEO.brownsPoint.x - 40, z: GEO.brownsPoint.z + 120 },
    ],
  },
];

export const PARKING_LOTS: ParkingLotDef[] = [
  { x: GEO.tacomaMall.x, z: GEO.tacomaMall.z, w: 340, d: 280 },
  { x: GEO.lakewoodTowne.x, z: GEO.lakewoodTowne.z, w: 310, d: 240 },
  { x: GEO.customs253.x, z: GEO.customs253.z, w: 160, d: 130 },
  { x: GEO.tacomaDome.x, z: GEO.tacomaDome.z + 120, w: 320, d: 220 },
  { x: GEO.pointRuston.x, z: GEO.pointRuston.z + 110, w: 220, d: 130 },
  { x: GEO.spanaway176thPacific.x - 240, z: GEO.spanaway176thPacific.z - 90, w: 210, d: 150 },
  { x: GEO.portTacomaTerminal.x, z: GEO.portTacomaTerminal.z + 200, w: 320, d: 220 },
  { x: GEO.stadiumHigh.x - 62, z: GEO.stadiumHigh.z, w: 68, d: 64 },
  { x: GEO.unionStation.x - 75, z: GEO.unionStation.z, w: 110, d: 72 },
  { x: GEO.pluCampus.x + 220, z: GEO.pluCampus.z + 160, w: 140, d: 110 },
];

// Shared landmark intersection anchors used by curated props, gas stations & signs
const P_PAC_11 = { x: 2080, z: -5948 };
const P_PAC_17_UNION = GEO.unionStation;
const P_PAC_112 = { x: 2231, z: GEO.midlandPortland112th.z };
const P_PAC_176 = GEO.spanaway176thPacific;

type PackedRoadEntry = [
  number,
  number,
  number,
  number,
  number,
  number,
  number[],
  [number, number, number]?
];

const typedRoadsBundle = gisRoadsData as {
  names: string[];
  districts: string[];
  roads: PackedRoadEntry[];
};

export const BASE_ROADS: RoadSegment[] = typedRoadsBundle.roads.map((entry, idx) => {
  const [nameIdx, distIdx, widthDeci, mc, flags, speedMph, flatCoords, cul] = entry;
  const points: Point2D[] = [];
  for (let i = 0; i < flatCoords.length; i += 2) {
    points.push({ x: flatCoords[i], z: flatCoords[i + 1] });
  }
  const isHighway = (flags & 1) !== 0;
  const isBridge = (flags & 2) !== 0;
  const hasSidewalk = (flags & 4) !== 0;
  const width = widthDeci / 10;
  return {
    id: `gis_${idx}`,
    name: typedRoadsBundle.names[nameIdx] ?? 'Local Access Rd',
    district: typedRoadsBundle.districts[distIdx] ?? 'Tacoma',
    points,
    width,
    lanes: isHighway ? 4 : width >= 12 ? 2 : 1,
    mapClass: mc,
    isHighway,
    isBridge,
    hasSidewalk,
    speedLimitMph: speedMph,
    culDeSac: cul ? { x: cul[0], z: cul[1], radius: cul[2] } : undefined,
  };
});

export const ROADS: RoadSegment[] = [
  ...BASE_ROADS,
  ...loadCustomRoads().map(compileCustomRoadSegment),
];

const ROAD_CELL = 160;
const ROAD_GRID = new Map<string, RoadSegment[]>();

function rebuildRoadGrid(): void {
  ROAD_GRID.clear();
  for (let rIdx = 0; rIdx < ROADS.length; rIdx++) {
    const r = ROADS[rIdx];
    const seenCells = new Set<string>();
    const pad = r.width * 0.75 + 8;

    for (let i = 0; i < r.points.length - 1; i++) {
      const a = r.points[i];
      const b = r.points[i + 1];
      const minCx = Math.floor((Math.min(a.x, b.x) - pad) / ROAD_CELL);
      const maxCx = Math.floor((Math.max(a.x, b.x) + pad) / ROAD_CELL);
      const minCz = Math.floor((Math.min(a.z, b.z) - pad) / ROAD_CELL);
      const maxCz = Math.floor((Math.max(a.z, b.z) + pad) / ROAD_CELL);
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cz = minCz; cz <= maxCz; cz++) {
          const key = `${cx},${cz}`;
          if (seenCells.has(key)) continue;
          seenCells.add(key);
          let list = ROAD_GRID.get(key);
          if (!list) {
            list = [];
            ROAD_GRID.set(key, list);
          }
          list.push(r);
        }
      }
    }

    if (r.culDeSac) {
      const c = r.culDeSac;
      const cPad = c.radius + 8;
      const minCx = Math.floor((c.x - cPad) / ROAD_CELL);
      const maxCx = Math.floor((c.x + cPad) / ROAD_CELL);
      const minCz = Math.floor((c.z - cPad) / ROAD_CELL);
      const maxCz = Math.floor((c.z + cPad) / ROAD_CELL);
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cz = minCz; cz <= maxCz; cz++) {
          const key = `${cx},${cz}`;
          if (seenCells.has(key)) continue;
          seenCells.add(key);
          let list = ROAD_GRID.get(key);
          if (!list) {
            list = [];
            ROAD_GRID.set(key, list);
          }
          list.push(r);
        }
      }
    }
  }
}

rebuildRoadGrid();

export function getNearbyRoads(x: number, z: number, range = 160): RoadSegment[] {
  const minCx = Math.floor((x - range) / ROAD_CELL);
  const maxCx = Math.floor((x + range) / ROAD_CELL);
  const minCz = Math.floor((z - range) / ROAD_CELL);
  const maxCz = Math.floor((z + range) / ROAD_CELL);
  const seen = new Set<RoadSegment>();
  const out: RoadSegment[] = [];
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = ROAD_GRID.get(`${cx},${cz}`);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        if (!seen.has(r)) {
          seen.add(r);
          out.push(r);
        }
      }
    }
  }
  return out;
}

export const terrainModel = new TacomaTerrainModel(ROADS, WATER_BODIES);
export { getWaterSurfaceHeight };

export function applyCustomRoads(customRoads: CustomRoadDef[]): RoadSegment[] {
  const compiled = customRoads.map(compileCustomRoadSegment);
  ROADS.length = 0;
  ROADS.push(...BASE_ROADS, ...compiled);
  rebuildRoadGrid();
  terrainModel.updateRoads(ROADS);
  return compiled;
}

export function getTerrainElevation(x: number, z: number): number {
  return terrainModel.getTerrainHeight(x, z);
}

export function getDrivableElevation(x: number, z: number, referenceY?: number): number {
  return terrainModel.getDrivableHeight(x, z, referenceY);
}

export const LANDMARKS: Landmark[] = [
  {
    id: 'spanaway_lake',
    name: 'Spanaway Lake & Mountain Hwy',
    town: 'Spanaway',
    description: 'Pine-lined glacial kettle lake and SR-7 / 176th corridor in south Pierce County.',
    x: GEO.spanaway176thPacific.x,
    z: GEO.spanaway176thPacific.z,
    radius: 260,
    kind: 'SPANAWAY_LAKE',
  },
  {
    id: 'plu_campus',
    name: 'Pacific Lutheran University',
    town: 'Parkland',
    description: 'Historic red-brick campus quad between Park Ave S, Garfield St S & Pacific Ave.',
    x: GEO.pluCampus.x + 180,
    z: GEO.pluCampus.z,
    radius: 250,
    kind: 'PLU_CAMPUS',
  },
  {
    id: 'jblm_gate',
    name: 'JBLM Freedom Gate & Tillicum',
    town: 'Lakewood / JBLM',
    description: 'I-5 Exit 120 corridor bordering American Lake & Joint Base Lewis-McChord.',
    x: GEO.jblmFreedomGate.x,
    z: GEO.jblmFreedomGate.z,
    radius: 260,
    kind: 'JBLM_GATE',
  },
  {
    id: 'lakewood_towne',
    name: 'Lakewood Towne Center',
    town: 'Lakewood',
    description: 'Commercial hub at Bridgeport Way SW & Gravelly Lake Dr SW.',
    x: GEO.lakewoodTowne.x,
    z: GEO.lakewoodTowne.z,
    radius: 260,
    kind: 'LAKEWOOD_TOWNE',
  },
  {
    id: 'gravelly_lake',
    name: 'Steilacoom & Gravelly Lakes',
    town: 'Lakewood / Steilacoom',
    description: 'Oak-lined glacial lakes connecting Lakewood toward historic Fort Steilacoom.',
    x: GEO.steilacoomTown.x,
    z: GEO.steilacoomTown.z,
    radius: 240,
    kind: 'GRAVELLY_LAKE',
  },
  {
    id: 'customs_253',
    name: '253 Customs & Armory',
    town: 'South Tacoma',
    description: 'South Tacoma Way repair, respray & ammo depot. Pull in to fix car & clear heat.',
    x: GEO.customs253.x,
    z: GEO.customs253.z,
    radius: 200,
    kind: 'CUSTOMS_253',
  },
  {
    id: 'tacoma_mall',
    name: 'Tacoma Mall',
    town: 'South Tacoma',
    description: 'Regional retail center & drift tarmac just west of I-5 & S 38th St.',
    x: GEO.tacomaMall.x,
    z: GEO.tacomaMall.z,
    radius: 280,
    kind: 'TACOMA_MALL',
  },
  {
    id: 'tacoma_dome',
    name: 'Tacoma Dome',
    town: 'Dome / Eastside',
    description: 'Iconic wooden geodesic arena beside I-5, Puyallup Ave & the Puyallup River valley.',
    x: GEO.tacomaDome.x,
    z: GEO.tacomaDome.z,
    radius: 300,
    kind: 'TACOMA_DOME',
  },
  {
    id: 'bridge_of_glass',
    name: 'Museum & Bridge of Glass',
    town: 'Downtown / Foss',
    description: 'Tilted steel cone & illuminated footbridge spanning I-705 above Thea Foss Waterway.',
    x: GEO.museumOfGlass.x,
    z: GEO.museumOfGlass.z,
    radius: 240,
    kind: 'BRIDGE_OF_GLASS',
  },
  {
    id: 'port_tacoma',
    name: 'Port of Tacoma Tideflats',
    town: 'East Tacoma Tideflats',
    description: 'Deep-water Sitcum & Blair container terminals across the E 11th St bridge.',
    x: GEO.portTacomaTerminal.x,
    z: GEO.portTacomaTerminal.z,
    radius: 260,
    kind: 'PORT_TACOMA',
  },
  {
    id: 'union_station',
    name: 'Downtown & Union Station',
    town: 'Downtown Tacoma',
    description: 'Copper-domed 1911 depot, Pacific Ave towers & UW Tacoma hillside campus.',
    x: GEO.unionStation.x,
    z: GEO.unionStation.z,
    radius: 250,
    kind: 'UNION_STATION',
  },
  {
    id: 'stadium_high',
    name: 'Stadium High & Stadium Bowl',
    town: 'Stadium District',
    description: '1891 French chateau castle perched on the steep bluff above Commencement Bay.',
    x: GEO.stadiumHigh.x,
    z: GEO.stadiumHigh.z,
    radius: 240,
    kind: 'STADIUM_HIGH',
  },
  {
    id: 'wright_park',
    name: 'Wright Park Conservatory',
    town: 'Hilltop / Stadium',
    description: '1908 Victorian glasshouse surrounded by towering Pacific firs at Division Ave.',
    x: GEO.wrightPark.x,
    z: GEO.wrightPark.z,
    radius: 230,
    kind: 'WRIGHT_PARK',
  },
  {
    id: 'sixth_ave',
    name: '6th Ave Strip & University Place',
    town: 'Central / West End',
    description: '6th Ave nightlife corridor connecting Sprague & Proctor toward UP & Titlow.',
    x: GEO.sixthAveStrip.x,
    z: GEO.pearlAnd6th.z,
    radius: 240,
    kind: 'SIXTH_AVE',
  },
  {
    id: 'proctor_district',
    name: 'Proctor District',
    town: 'North Tacoma',
    description: 'Historic North End hub at N 26th & Proctor St overlooking Old Town.',
    x: GEO.proctorDistrict.x,
    z: GEO.proctorDistrict.z,
    radius: 220,
    kind: 'PROCTOR_DISTRICT',
  },
  {
    id: 'narrows_bridge',
    name: 'Tacoma Narrows Bridge',
    town: 'West End / Narrows',
    description: 'Twin SR-16 suspension spans crossing the tidal Narrows Strait to Gig Harbor.',
    x: GEO.narrowsCenter.x,
    z: GEO.narrowsCenter.z,
    radius: 300,
    kind: 'NARROWS_BRIDGE',
  },
  {
    id: 'ruston_way',
    name: 'Ruston Way & Browns Point',
    town: 'Ruston',
    description: 'Coastal piers, Point Ruston waterfront & Commencement Bay views toward Browns Point.',
    x: GEO.pointRuston.x,
    z: GEO.pointRuston.z,
    radius: 260,
    kind: 'RUSTON_WAY',
  },
  {
    id: 'point_defiance',
    name: 'Point Defiance & Owen Beach',
    town: 'North End',
    description: 'Old-growth peninsula headland, Five Mile Drive & Vashon ferry terminal.',
    x: GEO.ptDefianceFerry.x,
    z: GEO.ptDefianceFerry.z,
    radius: 280,
    kind: 'POINT_DEFIANCE',
  },
];

export const MISSIONS: MissionDef[] = [
  {
    id: 'spanaway_dome_express',
    title: 'Spanaway-to-Dome Express',
    district: 'Spanaway',
    summary: 'Race north up Pacific Ave (SR-7) from Spanaway to deliver VIP passes to the Tacoma Dome.',
    type: 'TIME_TRIAL',
    startX: GEO.spanaway176thPacific.x,
    startZ: GEO.spanaway176thPacific.z,
    targetX: GEO.tacomaDome.x,
    targetZ: GEO.tacomaDome.z + 110,
    timeLimitSec: 185,
    rewardCash: 2500,
    spawnVehicle: 'TACOMA_MUSCLE',
  },
  {
    id: 'ruston_drift_run',
    title: 'Ruston Way Drift Session',
    district: 'Ruston Way',
    summary: 'Slide the sweeping waterfront curves from Old Town to Point Defiance and bank 2,500 drift points.',
    type: 'DRIFT_RUN',
    startX: GEO.oldTown.x,
    startZ: GEO.oldTown.z,
    targetX: GEO.ptDefianceFerry.x,
    targetZ: GEO.ptDefianceFerry.z,
    timeLimitSec: 120,
    rewardCash: 2800,
    targetDriftPoints: 2500,
    spawnVehicle: 'COUPE_90S',
  },
  {
    id: 'port_heist_getaway',
    title: 'Tideflats Heist Escape',
    district: 'Port of Tacoma',
    summary: 'Grab the manifest crate at the Port cranes, shake Tacoma PD onto I-5, and reach Lakewood.',
    type: 'GETAWAY',
    startX: GEO.portTacomaTerminal.x,
    startZ: GEO.portTacomaTerminal.z,
    targetX: GEO.lakewoodTowne.x,
    targetZ: GEO.lakewoodTowne.z,
    timeLimitSec: 210,
    rewardCash: 4500,
    wantedStars: 3,
    spawnVehicle: 'RUSTON_ROADSTER',
  },
  {
    id: 'narrows_bridge_sprint',
    title: 'Narrows-to-Point Sprint',
    district: 'West End / 6th Ave',
    summary: 'Hit every checkpoint from 6th Ave across the Tacoma Narrows Bridge and up Pearl St to Point Defiance.',
    type: 'CHECKPOINT_SPRINT',
    startX: GEO.proctorDistrict.x,
    startZ: GEO.pearlAnd6th.z,
    targetX: GEO.ptDefianceFerry.x,
    targetZ: GEO.ptDefianceFerry.z,
    checkpoints: [
      GEO.pearlAnd6th,
      GEO.narrowsCenter,
      { x: -5450, z: -6550 },
      { x: -3760, z: -10450 },
      GEO.ptDefianceFerry,
    ],
    timeLimitSec: 160,
    rewardCash: 3400,
    spawnVehicle: 'RUSTON_ROADSTER',
  },
  {
    id: 'lakewood_repo',
    title: 'Lakewood Repo Run',
    district: 'Lakewood',
    summary: 'Recover the impounded 4x4 at Lakewood Towne Center and haul it north to 253 Customs.',
    type: 'REPO_RUN',
    startX: GEO.lakewoodTowne.x,
    startZ: GEO.lakewoodTowne.z,
    targetX: GEO.customs253.x,
    targetZ: GEO.customs253.z,
    timeLimitSec: 130,
    rewardCash: 2100,
    wantedStars: 2,
    spawnVehicle: 'RAINIER_4X4',
  },
];

export function distToSegmentSq(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return (p.x - a.x) ** 2 + (p.z - a.z) ** 2;
  let t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const px = a.x + t * dx;
  const pz = a.z + t * dz;
  return (p.x - px) ** 2 + (p.z - pz) ** 2;
}

export function pointInPolygon(p: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;
    const intersect =
      zi > p.z !== zj > p.z &&
      p.x < ((xj - xi) * (p.z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

const WATER_BANDS = 64;
const WATER_ACCELERATED = WATER_BODIES.map((wb) => {
  const poly = wb.polygon;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const bands: Array<Array<{ xi: number; zi: number; xj: number; zj: number }>> = Array.from(
    { length: WATER_BANDS },
    () => []
  );
  const bandStep = Math.max(1, maxZ - minZ) / WATER_BANDS;
  if (poly.length > 25) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const pi = poly[i];
      const pj = poly[j];
      const b0 = Math.max(0, Math.min(WATER_BANDS - 1, Math.floor((Math.min(pi.z, pj.z) - minZ) / bandStep)));
      const b1 = Math.max(0, Math.min(WATER_BANDS - 1, Math.floor((Math.max(pi.z, pj.z) - minZ) / bandStep)));
      const edge = { xi: pi.x, zi: pi.z, xj: pj.x, zj: pj.z };
      for (let b = b0; b <= b1; b++) bands[b].push(edge);
    }
  }
  return { wb, minX, maxX, minZ, maxZ, bands, bandStep };
});

export function isPointInWater(x: number, z: number): boolean {
  const p = { x, z };
  for (let wi = 0; wi < WATER_ACCELERATED.length; wi++) {
    const wz = WATER_ACCELERATED[wi];
    if (x < wz.minX || x > wz.maxX || z < wz.minZ || z > wz.maxZ) continue;
    if (wz.wb.polygon.length > 25) {
      const b = Math.max(0, Math.min(WATER_BANDS - 1, Math.floor((z - wz.minZ) / wz.bandStep)));
      const edges = wz.bands[b];
      let inside = false;
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        if (
          e.zi > z !== e.zj > z &&
          x < ((e.xj - e.xi) * (z - e.zi)) / (e.zj - e.zi + 1e-9) + e.xi
        ) {
          inside = !inside;
        }
      }
      if (inside) return true;
    } else if (pointInPolygon(p, wz.wb.polygon)) {
      return true;
    }
  }
  return false;
}

export function getSurfaceAt(x: number, z: number): 'ASPHALT' | 'GRASS' | 'SAND' | 'WATER' {
  const p = { x, z };
  const nearby = getNearbyRoads(x, z, 35);
  for (let rIdx = 0; rIdx < nearby.length; rIdx++) {
    const r = nearby[rIdx];
    const halfW = r.width * 0.65;
    const halfWSq = halfW * halfW;
    for (let i = 0; i < r.points.length - 1; i++) {
      if (distToSegmentSq(p, r.points[i], r.points[i + 1]) <= halfWSq) {
        return r.isDirt ? 'GRASS' : 'ASPHALT';
      }
    }
    if (r.culDeSac) {
      const rPad = r.culDeSac.radius + 1.5;
      if ((x - r.culDeSac.x) ** 2 + (z - r.culDeSac.z) ** 2 <= rPad * rPad) {
        return r.isDirt ? 'GRASS' : 'ASPHALT';
      }
    }
  }
  for (const lot of PARKING_LOTS) {
    if (
      Math.abs(x - lot.x) < lot.w * 0.5 &&
      Math.abs(z - lot.z) < lot.d * 0.5
    ) {
      return 'ASPHALT';
    }
  }
  if (isPointInWater(x, z)) return 'WATER';
  for (const pk of PARK_ZONES) {
    if (pointInPolygon(p, pk.polygon)) return pk.surface;
  }
  return 'GRASS';
}

export function getLocationInfo(x: number, z: number): { district: string; street: string } {
  const p = { x, z };
  let bestRoad: RoadSegment | null = null;
  let bestDistSq = Infinity;
  let candidates = getNearbyRoads(x, z, 110);
  if (candidates.length === 0) {
    candidates = getNearbyRoads(x, z, 280);
  }
  for (let rIdx = 0; rIdx < candidates.length; rIdx++) {
    const r = candidates[rIdx];
    for (let i = 0; i < r.points.length - 1; i++) {
      const d = distToSegmentSq(p, r.points[i], r.points[i + 1]);
      if (d < bestDistSq) {
        bestDistSq = d;
        bestRoad = r;
      }
    }
    if (r.culDeSac) {
      const distCenter = Math.hypot(x - r.culDeSac.x, z - r.culDeSac.z);
      const edgeDist = Math.max(0, distCenter - r.culDeSac.radius);
      const dSq = edgeDist * edgeDist;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestRoad = r;
      }
    }
  }

  let district = 'Tacoma';
  if (x < -7400 && z < -2800) district = 'Gig Harbor / Narrows';
  else if (z > 8200) district = x < -2200 ? 'JBLM / Tillicum' : 'Spanaway';
  else if (z > 3200) {
    if (x < -7200) district = 'Steilacoom / American Lake';
    else if (x < -1200) district = 'Lakewood';
    else if (x < 3200) district = 'Parkland / PLU';
    else district = 'Midland';
  } else if (z > 1200 && x < -7200) district = 'Steilacoom';
  else if (z > -200 && x < -1400) district = x < -5500 ? 'University Place / Chambers Bay' : 'Lakewood / South Tacoma';
  else if (z > -3200) district = x > 2800 ? 'Eastside / East Tacoma' : 'South Tacoma';
  else if (z < -8400 && x > 1500) district = 'Browns Point / NE Tacoma';
  else if (x > 2850 && z < -4600 && z > -8900) district = 'Port of Tacoma';
  else if (x > 2500 && z < -3200 && z >= -5200) district = 'Tacoma Dome / Eastside';
  else if (x > 800 && z < -6850 && z > -8300) district = 'Stadium District';
  else if (x > 1600 && z < -3800 && z >= -6850) district = 'Downtown Tacoma';
  else if (x > 400 && x <= 1600 && z < -4200 && z >= -6850) district = 'Hilltop / Wright Park';
  else if (z < -9800 && x < -3100) district = 'Point Defiance';
  else if (z < -8100 && x >= -3500 && x <= 1500) district = 'Ruston Way / Old Town';
  else if (x < -5500 && z >= -5800 && z <= -200) district = 'University Place';
  else if (x < -700 && z < -6600) district = 'Proctor / North End';
  else if (x < -1200 && z < -3200) district = 'West End / 6th Ave';
  else district = 'Central Tacoma';

  const street =
    bestRoad && bestDistSq < (Math.max(12, bestRoad.width) * 4.5) ** 2
      ? bestRoad.name
      : bestRoad?.district || district;

  return { district, street };
}

export interface NeighborhoodBoundary {
  id: string;
  name: string;
  labelX: number;
  labelZ: number;
  polygon: Point2D[];
  color: string;
}

export const NEIGHBORHOOD_BOUNDARIES: NeighborhoodBoundary[] = [
  {
    id: 'nb_stadium',
    name: 'STADIUM DISTRICT',
    labelX: GEO.stadiumHigh.x - 140,
    labelZ: GEO.stadiumHigh.z + 220,
    color: '#fbbf24',
    polygon: [
      { x: 900, z: -6600 },
      { x: 2050, z: -6600 },
      { x: 1650, z: -7650 },
      { x: 900, z: -7800 },
    ],
  },
  {
    id: 'nb_north_slope',
    name: 'NORTH SLOPE',
    labelX: 600,
    labelZ: -7100,
    color: '#38bdf8',
    polygon: [
      { x: 100, z: -6400 },
      { x: 900, z: -6400 },
      { x: 900, z: -7900 },
      { x: 100, z: -7900 },
    ],
  },
  {
    id: 'nb_hilltop',
    name: 'HILLTOP & WRIGHT PARK',
    labelX: 1120,
    labelZ: -5600,
    color: '#34d399',
    polygon: [
      { x: 400, z: -4300 },
      { x: 1600, z: -4300 },
      { x: 1600, z: -6600 },
      { x: 400, z: -6400 },
    ],
  },
  {
    id: 'nb_downtown',
    name: 'DOWNTOWN TACOMA',
    labelX: GEO.unionStation.x,
    labelZ: GEO.unionStation.z - 250,
    color: '#f97316',
    polygon: [
      { x: 1600, z: -4100 },
      { x: 2680, z: -4100 },
      { x: 2680, z: -6600 },
      { x: 1600, z: -6600 },
    ],
  },
  {
    id: 'nb_old_town',
    name: 'OLD TOWN',
    labelX: GEO.oldTown.x - 120,
    labelZ: GEO.oldTown.z + 320,
    color: '#a78bfa',
    polygon: [
      { x: -900, z: -7800 },
      { x: 900, z: -7800 },
      { x: 0, z: -8540 },
      { x: -900, z: -9050 },
    ],
  },
  {
    id: 'nb_parkland_plu',
    name: 'PARKLAND & PLU',
    labelX: GEO.pluCampus.x + 150,
    labelZ: GEO.pluCampus.z - 280,
    color: '#f43f5e',
    polygon: [
      { x: 600, z: 3600 },
      { x: 2800, z: 3600 },
      { x: 2800, z: 7600 },
      { x: 600, z: 7600 },
    ],
  },
  {
    id: 'nb_spanaway',
    name: 'SPANAWAY',
    labelX: GEO.spanaway176thPacific.x,
    labelZ: GEO.spanaway176thPacific.z + 1100,
    color: '#2dd4bf',
    polygon: [
      { x: 400, z: 8600 },
      { x: 4650, z: 8600 },
      { x: 4650, z: 15800 },
      { x: 400, z: 15800 },
    ],
  },
  {
    id: 'nb_lakewood',
    name: 'LAKEWOOD',
    labelX: GEO.lakewoodTowne.x,
    labelZ: GEO.lakewoodTowne.z - 600,
    color: '#fb923c',
    polygon: [
      { x: -6800, z: 1600 },
      { x: -2100, z: 1600 },
      { x: -2100, z: 7400 },
      { x: -6800, z: 7400 },
    ],
  },
];

function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rectClearOfRoadsAndWater(x: number, z: number, w: number, d: number, margin = 10): boolean {
  const cx = x + w / 2;
  const cz = z + d / 2;
  const radius = Math.hypot(w / 2, d / 2) + margin;

  const testPts = [
    { x: cx, z: cz },
    { x: x - margin, z: z - margin },
    { x: x + w + margin, z: z - margin },
    { x: x - margin, z: z + d + margin },
    { x: x + w + margin, z: z + d + margin },
  ];

  for (const pt of testPts) {
    if (isPointInWater(pt.x, pt.z)) return false;
    for (const pk of PARK_ZONES) {
      if (pointInPolygon(pt, pk.polygon)) return false;
    }
  }

  for (const lot of PARKING_LOTS) {
    if (
      cx + radius > lot.x - lot.w * 0.45 &&
      cx - radius < lot.x + lot.w * 0.45 &&
      cz + radius > lot.z - lot.d * 0.45 &&
      cz - radius < lot.z + lot.d * 0.45
    ) {
      return false;
    }
  }

  const cPt = { x: cx, z: cz };
  const nearbyRoads = getNearbyRoads(cx, cz, radius + 35);
  for (let rIdx = 0; rIdx < nearbyRoads.length; rIdx++) {
    const r = nearbyRoads[rIdx];
    const minDist = r.width * 0.68 + radius;
    const minDistSq = minDist * minDist;
    for (let i = 0; i < r.points.length - 1; i++) {
      if (distToSegmentSq(cPt, r.points[i], r.points[i + 1]) < minDistSq) {
        return false;
      }
    }
  }

  if (Math.hypot(cx - STADIUM_BOWL_CENTER.x, cz - STADIUM_BOWL_CENTER.z) < 118 + radius) {
    return false;
  }

  return true;
}

export interface WorldArchitecture {
  baseBuildings: Building[];
  buildings: Building[];
  trees: TreeProp[];
  pickups: PickupItem[];
  streetProps: StreetProp[];
  retainingWalls: RetainingWallDef[];
  stairways: StairwayDef[];
  buildingGrid: Map<string, Building[]>;
  wallGrid: Map<string, RetainingWallDef[]>;
}

const GRID_CELL = 280;

export function rebuildBuildingGrid(
  buildings: Building[],
  targetGrid = new Map<string, Building[]>()
): Map<string, Building[]> {
  targetGrid.clear();
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const cx = b.x + b.w * 0.5;
    const cz = b.z + b.d * 0.5;
    let hw = b.w * 0.5;
    let hd = b.d * 0.5;
    if (b.angle) {
      const ca = Math.abs(Math.cos(b.angle));
      const sa = Math.abs(Math.sin(b.angle));
      const rhw = hw * ca + hd * sa;
      const rhd = hw * sa + hd * ca;
      hw = rhw;
      hd = rhd;
    }
    const minCx = Math.floor((cx - hw) / GRID_CELL);
    const maxCx = Math.floor((cx + hw) / GRID_CELL);
    const minCz = Math.floor((cz - hd) / GRID_CELL);
    const maxCz = Math.floor((cz + hd) / GRID_CELL);
    for (let cellX = minCx; cellX <= maxCx; cellX++) {
      for (let cellZ = minCz; cellZ <= maxCz; cellZ++) {
        const key = `${cellX},${cellZ}`;
        let list = targetGrid.get(key);
        if (!list) {
          list = [];
          targetGrid.set(key, list);
        }
        list.push(b);
      }
    }
  }
  return targetGrid;
}

export function applyBuildingEdits(
  arch: WorldArchitecture,
  edits: BuildingEditsState
): Building[] {
  const merged = buildMergedBuildings(arch.baseBuildings, edits, computeBuildingPad);
  arch.buildings.length = 0;
  arch.buildings.push(...merged);
  rebuildBuildingGrid(arch.buildings, arch.buildingGrid);
  return arch.buildings;
}

export function getNearbyBuildings(
  grid: Map<string, Building[]>,
  x: number,
  z: number,
  range = 120
): Building[] {
  const minCx = Math.floor((x - range) / GRID_CELL);
  const maxCx = Math.floor((x + range) / GRID_CELL);
  const minCz = Math.floor((z - range) / GRID_CELL);
  const maxCz = Math.floor((z + range) / GRID_CELL);
  const seen = new Set<Building>();
  const result: Building[] = [];
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = grid.get(`${cx},${cz}`);
      if (list) {
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (!seen.has(b)) {
            seen.add(b);
            result.push(b);
          }
        }
      }
    }
  }
  return result;
}

export function getNearbyRetainingWalls(
  grid: Map<string, RetainingWallDef[]>,
  x: number,
  z: number,
  range = 90
): RetainingWallDef[] {
  const minCx = Math.floor((x - range) / GRID_CELL);
  const maxCx = Math.floor((x + range) / GRID_CELL);
  const minCz = Math.floor((z - range) / GRID_CELL);
  const maxCz = Math.floor((z + range) / GRID_CELL);
  const seen = new Set<RetainingWallDef>();
  const result: RetainingWallDef[] = [];
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = grid.get(`${cx},${cz}`);
      if (list) {
        for (const rw of list) {
          if (!seen.has(rw)) {
            seen.add(rw);
            result.push(rw);
          }
        }
      }
    }
  }
  return result;
}

function computeBuildingPad(
  x: number,
  z: number,
  w: number,
  d: number,
  angle?: number
): { baseY: number; foundationDepth: number; slopeSpan: number } {
  const cx = x + w * 0.5;
  const cz = z + d * 0.5;
  const hMid = terrainModel.getTerrainHeight(cx, cz);

  if (w <= 20 && d <= 20) {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const cosA = angle ? Math.cos(angle) : 1;
    const sinA = angle ? Math.sin(angle) : 0;
    const dx = cosA * hw - sinA * hd;
    const dz = sinA * hw + cosA * hd;
    const hA = terrainModel.getTerrainHeight(cx + dx, cz + dz);
    const hB = terrainModel.getTerrainHeight(cx - dx, cz - dz);
    const minY = Math.min(hMid, hA, hB);
    const maxY = Math.max(hMid, hA, hB);
    const baseY = maxY - 0.12;
    const foundationDepth = Math.max(3.2, baseY - minY + 4.8);
    return { baseY, foundationDepth, slopeSpan: maxY - minY };
  }

  const hw = w * 0.5;
  const hd = d * 0.5;
  const cosA = angle ? Math.cos(angle) : 1;
  const sinA = angle ? Math.sin(angle) : 0;
  const h00 = terrainModel.getTerrainHeight(cx - cosA * hw + sinA * hd, cz - sinA * hw - cosA * hd);
  const h10 = terrainModel.getTerrainHeight(cx + cosA * hw + sinA * hd, cz + sinA * hw - cosA * hd);
  const h01 = terrainModel.getTerrainHeight(cx - cosA * hw - sinA * hd, cz - sinA * hw + cosA * hd);
  const h11 = terrainModel.getTerrainHeight(cx + cosA * hw - sinA * hd, cz + sinA * hw + cosA * hd);
  const minY = Math.min(h00, h10, h01, h11, hMid);
  const maxY = Math.max(h00, h10, h01, h11, hMid);
  const baseY = maxY - 0.15;
  const foundationDepth = Math.max(3.4, baseY - minY + 5.2);
  return { baseY, foundationDepth, slopeSpan: maxY - minY };
}

export function generateWorldArchitecture(): WorldArchitecture {
  const rand = mulberry32(25325399);
  const buildings: Building[] = [];
  const trees: TreeProp[] = [];
  const pickups: PickupItem[] = [];
  const streetProps: StreetProp[] = [];
  const retainingWalls: RetainingWallDef[] = [];
  const stairways: StairwayDef[] = [];

  const curatedGuards: Array<{ cx: number; cz: number; r: number }> = [];

  const pushCuratedBuilding = (
    b: Omit<Building, 'baseY' | 'foundationDepth'>,
    guardPad = 6
  ) => {
    const pad = computeBuildingPad(b.x, b.z, b.w, b.d, b.angle);
    buildings.push({ ...b, baseY: pad.baseY, foundationDepth: pad.foundationDepth });
    curatedGuards.push({
      cx: b.x + b.w * 0.5,
      cz: b.z + b.d * 0.5,
      r: Math.hypot(b.w * 0.5, b.d * 0.5) + guardPad,
    });
  };

  // 1. Curated Real Tacoma & Pierce County Landmark Structures (road-clear verified against GIS roads)
  pushCuratedBuilding({
    id: 'b_tacoma_dome',
    x: GEO.tacomaDome.x - 76,
    z: GEO.tacomaDome.z - 76,
    w: 152,
    d: 152,
    height: 48,
    roofColor: '#d9ccb4',
    wallColor: '#64748b',
    style: 'DOME',
    label: 'TACOMA DOME',
  }, 14);
  pushCuratedBuilding({
    id: 'b_tacoma_mall',
    x: GEO.tacomaMall.x - 110,
    z: GEO.tacomaMall.z - 60,
    w: 220,
    d: 120,
    height: 16,
    roofColor: '#475569',
    wallColor: '#64748b',
    style: 'COMMERCIAL',
    label: 'TACOMA MALL',
  }, 10);
  pushCuratedBuilding({
    id: 'b_union_station',
    x: GEO.unionStation.x - 34,
    z: GEO.unionStation.z - 22,
    w: 68,
    d: 44,
    height: 26,
    roofColor: '#2dd4bf',
    wallColor: '#9a3412',
    style: 'BRICK',
    label: 'UNION STATION',
  }, 8);
  pushCuratedBuilding({
    id: 'b_stadium_high',
    x: GEO.stadiumHigh.x - 44,
    z: GEO.stadiumHigh.z - 23,
    w: 88,
    d: 46,
    height: 28,
    roofColor: '#7f1d1d',
    wallColor: '#b45309',
    style: 'BRICK',
    label: 'STADIUM HIGH',
  }, 8);
  pushCuratedBuilding({
    id: 'b_glass_museum',
    x: GEO.museumOfGlass.x - 6,
    z: GEO.museumOfGlass.z - 18,
    w: 36,
    d: 36,
    height: 36,
    roofColor: '#38bdf8',
    wallColor: '#0284c7',
    style: 'MODERN_GLASS',
    label: 'MUSEUM OF GLASS',
  }, 8);
  pushCuratedBuilding({
    id: 'b_customs_253',
    x: GEO.customs253.x - 58,
    z: GEO.customs253.z - 55,
    w: 54,
    d: 34,
    height: 11,
    roofColor: '#f59e0b',
    wallColor: '#1e293b',
    style: 'WAREHOUSE',
    label: '253 CUSTOMS',
  }, 8);
  // PLU Campus Core Buildings
  pushCuratedBuilding({
    id: 'b_plu_harstad',
    x: GEO.pluCampus.x + 80,
    z: GEO.pluCampus.z - 160,
    w: 90,
    d: 44,
    height: 22,
    roofColor: '#7f1d1d',
    wallColor: '#991b1b',
    style: 'BRICK',
    label: 'PLU HARSTAD HALL',
  }, 6);
  pushCuratedBuilding({
    id: 'b_plu_auc',
    x: GEO.pluCampus.x + 215,
    z: GEO.pluCampus.z - 125,
    w: 66,
    d: 38,
    height: 16,
    roofColor: '#475569',
    wallColor: '#b45309',
    style: 'BRICK',
    label: 'PLU ANDERSON CENTER',
  }, 6);
  pushCuratedBuilding({
    id: 'b_plu_mortvedt',
    x: GEO.pluCampus.x + 90,
    z: GEO.pluCampus.z + 95,
    w: 76,
    d: 46,
    height: 15,
    roofColor: '#334155',
    wallColor: '#9a3412',
    style: 'BRICK',
    label: 'MORTVEDT LIBRARY',
  }, 6);
  pushCuratedBuilding({
    id: 'b_lakewood_towne',
    x: GEO.lakewoodTowne.x - 160,
    z: GEO.lakewoodTowne.z - 140,
    w: 150,
    d: 68,
    height: 14,
    roofColor: '#64748b',
    wallColor: '#475569',
    style: 'COMMERCIAL',
    label: 'LAKEWOOD TOWNE',
  }, 8);
  pushCuratedBuilding({
    id: 'b_point_ruston',
    x: GEO.pointRuston.x - 36,
    z: GEO.pointRuston.z + 6,
    w: 72,
    d: 34,
    height: 20,
    roofColor: '#334155',
    wallColor: '#78350f',
    style: 'APARTMENT',
    label: 'POINT RUSTON',
  }, 8);
  pushCuratedBuilding({
    id: 'b_steilacoom_town',
    x: GEO.steilacoomTown.x - 70,
    z: GEO.steilacoomTown.z - 46,
    w: 50,
    d: 30,
    height: 12,
    roofColor: '#7f1d1d',
    wallColor: '#cbd5e1',
    style: 'BRICK',
    label: 'STEILACOOM HALL',
  }, 6);
  pushCuratedBuilding({
    id: 'b_port_warehouse_1',
    x: GEO.portTacomaTerminal.x - 135,
    z: GEO.portTacomaTerminal.z + 30,
    w: 115,
    d: 50,
    height: 16,
    roofColor: '#334155',
    wallColor: '#1e293b',
    style: 'WAREHOUSE',
    label: 'PORT TERMINAL 7',
  }, 6);
  pushCuratedBuilding({
    id: 'b_port_warehouse_2',
    x: GEO.portTacomaTerminal.x + 25,
    z: GEO.portTacomaTerminal.z + 45,
    w: 105,
    d: 48,
    height: 15,
    roofColor: '#475569',
    wallColor: '#1e293b',
    style: 'WAREHOUSE',
  }, 6);

  // Curated Gas Stations at real Tacoma / Lakewood / Parkland / Spanaway corridors
  const gasStationCoords = [
    { x: P_PAC_11.x - 108, z: P_PAC_11.z + 45, label: 'PAC AVE GAS' },
    { x: GEO.sixthAveStrip.x, z: GEO.pearlAnd6th.z + 45, label: '6TH AVE 76' },
    { x: GEO.customs253.x + 75, z: GEO.customs253.z + 55, label: 'SO. TACOMA FUEL' },
    { x: GEO.lakewoodTowne.x + 85, z: GEO.lakewoodTowne.z + 45, label: 'LAKEWOOD GAS' },
    { x: P_PAC_112.x + 55, z: P_PAC_112.z + 45, label: 'PARKLAND FUEL' },
    { x: P_PAC_176.x + 55, z: P_PAC_176.z + 65, label: 'SPANAWAY 76' },
    { x: GEO.pearlAnd6th.x + 55, z: GEO.proctorDistrict.z + 45, label: 'PEARL ST FUEL' },
  ];
  for (const gs of gasStationCoords) {
    pushCuratedBuilding({
      id: `b_gas_${buildings.length}`,
      x: gs.x,
      z: gs.z,
      w: 24,
      d: 18,
      height: 6.5,
      roofColor: '#ef4444',
      wallColor: '#f8fafc',
      style: 'GAS_STATION',
      label: gs.label,
    }, 8);
  }

  // Keep player spawns, parked hero spots & Stadium Bowl clear of GIS infill buildings
  const spawnClearPoints: Array<{ cx: number; cz: number; r: number }> = [
    { cx: GEO.unionStation.x - 75, cz: GEO.unionStation.z, r: 22 },
    { cx: GEO.pointRuston.x, cz: GEO.pointRuston.z + 95, r: 22 },
    { cx: -4100, cz: -10600, r: 22 },
    { cx: GEO.stadiumHigh.x - 62, cz: GEO.stadiumHigh.z, r: 22 },
    { cx: GEO.universityPlace.x, cz: GEO.universityPlace.z, r: 22 },
    { cx: GEO.lakewoodTowne.x, cz: GEO.lakewoodTowne.z, r: 22 },
    { cx: GEO.pluCampus.x + 220, cz: GEO.pluCampus.z + 160, r: 22 },
    { cx: GEO.spanaway176thPacific.x - 210, cz: GEO.spanaway176thPacific.z - 80, r: 22 },
    { cx: GEO.portTacomaTerminal.x, cz: GEO.portTacomaTerminal.z + 200, r: 22 },
    { cx: STADIUM_BOWL_CENTER.x, cz: STADIUM_BOWL_CENTER.z, r: 120 },
  ];
  const allGuards = [...curatedGuards, ...spawnClearPoints];

  // 2. Real GIS Oriented Building Footprints across Tacoma, Ruston, UP, Fircrest, Lakewood, Parkland, Midland & Spanaway
  const bldBundle = gisBuildingsData as {
    styles: string[];
    colors: string[];
    stride: number;
    data: number[];
  };
  const bldStyles = bldBundle.styles as BuildingStyle[];
  const bldColors = bldBundle.colors;
  const bldData = bldBundle.data;
  const stride = bldBundle.stride || 8;
  const roofPalette = ['#334155', '#475569', '#57534e', '#3f3f46', '#6b2c20'];

  for (let i = 0, bIdx = 0; i < bldData.length; i += stride, bIdx++) {
    const cx = bldData[i];
    const cz = bldData[i + 1];
    const w = bldData[i + 2];
    const d = bldData[i + 3];
    const angle = bldData[i + 4] / 1000;
    const height = bldData[i + 5] / 10;
    const style = bldStyles[bldData[i + 6]] ?? 'HOUSE';
    const wallColor = bldColors[bldData[i + 7]] ?? '#cbd5e1';

    let overlapsHero = false;
    const rApprox = Math.hypot(w * 0.5, d * 0.5);
    for (let gi = 0; gi < allGuards.length; gi++) {
      const g = allGuards[gi];
      if (Math.hypot(cx - g.cx, cz - g.cz) < g.r + rApprox * 0.5) {
        overlapsHero = true;
        break;
      }
    }
    if (overlapsHero) continue;

    const x = cx - w * 0.5;
    const z = cz - d * 0.5;
    const pad = computeBuildingPad(x, z, w, d, angle);
    const roofColor =
      style === 'TOWER' || style === 'MODERN_GLASS'
        ? '#1e293b'
        : style === 'BRICK'
        ? '#7f1d1d'
        : style === 'HOUSE'
        ? roofPalette[bIdx % roofPalette.length]
        : '#475569';

    buildings.push({
      id: `gis_b_${bIdx}`,
      x,
      z,
      baseY: pad.baseY,
      foundationDepth: pad.foundationDepth,
      w,
      d,
      angle,
      height,
      roofColor,
      wallColor,
      style,
    });
  }

  // 3. Streetlights, Traffic Lights & Retaining Walls along major real GIS corridors
  const signalCells = new Set<string>();
  const SIGNAL_CELL = 55;
  let lightCount = 0;
  let wallCount = 0;

  for (let rIdx = 0; rIdx < BASE_ROADS.length; rIdx++) {
    const road = BASE_ROADS[rIdx];
    const mc = road.mapClass ?? 8;
    if (mc > 6) continue;

    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (segLen < 12) continue;
      const ang = Math.atan2(b.z - a.z, b.x - a.x);
      const nx = -Math.sin(ang);
      const nz = Math.cos(ang);

      if (mc <= 5 && lightCount < 3600) {
        const step = road.isHighway ? 190 : 145;
        for (let dist = 45; dist < segLen - 35; dist += step) {
          const t = dist / segLen;
          const px = a.x + (b.x - a.x) * t;
          const pz = a.z + (b.z - a.z) * t;
          const side = Math.floor(dist / step) % 2 === 0 ? 1 : -1;
          const off = road.width * 0.56 + 1.4;
          const sx = px + nx * side * off;
          const sz = pz + nz * side * off;
          streetProps.push({
            kind: 'STREETLIGHT',
            x: sx,
            y: terrainModel.getRoadDeckHeight(road, sx, sz, i, t),
            z: sz,
            angle: ang + (side > 0 ? Math.PI / 2 : -Math.PI / 2),
          });
          lightCount++;
          if (lightCount >= 3600) break;
        }
      }

      if (!road.isBridge && mc <= 5 && wallCount < 2200) {
        const wallStep = 48;
        for (let dist = 0; dist < segLen - wallStep * 0.5; dist += wallStep) {
          const t1 = dist / segLen;
          const t2 = Math.min(1, (dist + wallStep) / segLen);
          const x1 = a.x + (b.x - a.x) * t1;
          const z1 = a.z + (b.z - a.z) * t1;
          const x2 = a.x + (b.x - a.x) * t2;
          const z2 = a.z + (b.z - a.z) * t2;
          const mx = (x1 + x2) * 0.5;
          const mz = (z1 + z2) * 0.5;

          const roadY = terrainModel.getTerrainHeight(mx, mz);
          const offDist = road.width * 0.55 + 14;
          const hSideA = terrainModel.getTerrainHeight(mx + nx * offDist, mz + nz * offDist);
          const hSideB = terrainModel.getTerrainHeight(mx - nx * offDist, mz - nz * offDist);

          if (hSideA - roadY > 2.2) {
            const shoulder = road.width * 0.52 + 3.8;
            retainingWalls.push({
              x1: x1 + nx * shoulder,
              z1: z1 + nz * shoulder,
              y1: terrainModel.getTerrainHeight(x1, z1),
              x2: x2 + nx * shoulder,
              z2: z2 + nz * shoulder,
              y2: terrainModel.getTerrainHeight(x2, z2),
              height: Math.min(11, hSideA - roadY + 1.4),
            });
            wallCount++;
          }
          if (hSideB - roadY > 2.2) {
            const shoulder = -(road.width * 0.52 + 3.8);
            retainingWalls.push({
              x1: x1 + nx * shoulder,
              z1: z1 + nz * shoulder,
              y1: terrainModel.getTerrainHeight(x1, z1),
              x2: x2 + nx * shoulder,
              z2: z2 + nz * shoulder,
              y2: terrainModel.getTerrainHeight(x2, z2),
              height: Math.min(11, hSideB - roadY + 1.4),
            });
            wallCount++;
          }
          if (wallCount >= 2200) break;
        }
      }

      if (!road.isHighway && !road.isBridge && mc <= 4 && i > 0) {
        const tx = a.x + nx * (road.width * 0.58);
        const tz = a.z + nz * (road.width * 0.58);
        const sigKey = `${Math.round(tx / SIGNAL_CELL)},${Math.round(tz / SIGNAL_CELL)}`;
        if (!signalCells.has(sigKey)) {
          signalCells.add(sigKey);
          streetProps.push({
            kind: 'TRAFFIC_LIGHT',
            x: tx,
            y: terrainModel.getTerrainHeight(tx, tz),
            z: tz,
            angle: ang,
          });
        }
      }
    }
  }

  // Historic Tacoma Downtown, Stadium Bowl & Bluff Public Stairways
  const sx = GEO.stadiumHigh.x;
  const sz = GEO.stadiumHigh.z;
  const bx = STADIUM_BOWL_CENTER.x;
  const bz = STADIUM_BOWL_CENTER.z;
  const stairwayCoords: Array<{ x1: number; z1: number; x2: number; z2: number; width: number }> = [
    { x1: P_PAC_11.x - 140, z1: P_PAC_11.z - 60, x2: P_PAC_11.x - 280, z2: P_PAC_11.z - 60, width: 6 },
    { x1: P_PAC_17_UNION.x - 140, z1: P_PAC_17_UNION.z - 60, x2: P_PAC_17_UNION.x - 280, z2: P_PAC_17_UNION.z - 60, width: 5.5 },
    { x1: P_PAC_11.x + 210, z1: P_PAC_11.z + 40, x2: P_PAC_11.x + 30, z2: P_PAC_11.z + 40, width: 6 },
    { x1: sx + 38, z1: sz - 28, x2: bx - 30, z2: bz + 15, width: 8 },
    { x1: bx + 65, z1: bz - 55, x2: bx + 115, z2: bz - 165, width: 6.5 },
    { x1: GEO.oldTown.x - 60, z1: GEO.oldTown.z + 310, x2: GEO.oldTown.x - 60, z2: GEO.oldTown.z + 90, width: 5.5 },
  ];
  for (const sc of stairwayCoords) {
    const h1 = terrainModel.getTerrainHeight(sc.x1, sc.z1);
    const h2 = terrainModel.getTerrainHeight(sc.x2, sc.z2);
    const len = Math.hypot(sc.x2 - sc.x1, sc.z2 - sc.z1);
    const angle = Math.atan2(sc.z2 - sc.z1, sc.x2 - sc.x1);
    const baseY = Math.min(h1, h2);
    const topY = Math.max(h1, h2, baseY + 4.5);
    stairways.push({
      x: (sc.x1 + sc.x2) * 0.5,
      z: (sc.z1 + sc.z2) * 0.5,
      baseY,
      topY,
      length: Math.max(16, len),
      width: sc.width,
      angle: h2 >= h1 ? angle : angle + Math.PI,
      steps: 22,
    });
  }

  // Highway & Town Directional Signs
  const signs: Array<{ x: number; z: number; angle: number; label: string }> = [
    { x: P_PAC_11.x + 35, z: P_PAC_11.z + 25, angle: 0, label: 'PACIFIC AVE' },
    { x: GEO.sixthAveStrip.x, z: GEO.pearlAnd6th.z + 25, angle: 0, label: '6TH AVE' },
    { x: GEO.narrowsEastShore.x + 250, z: GEO.narrowsEastShore.z + 25, angle: 0, label: 'NARROWS BR' },
    { x: GEO.pointRuston.x + 40, z: GEO.pointRuston.z + 30, angle: 0.4, label: 'RUSTON WAY' },
    { x: GEO.tacomaDome.x - 110, z: GEO.tacomaDome.z + 25, angle: 0, label: 'TACOMA DOME' },
    { x: GEO.lakewoodTowne.x - 120, z: GEO.lakewoodTowne.z + 40, angle: 0, label: 'LAKEWOOD' },
    { x: GEO.spanaway176thPacific.x + 30, z: GEO.spanaway176thPacific.z - 55, angle: 0, label: 'SPANAWAY' },
    { x: GEO.pluCampus.x + 35, z: GEO.pluCampus.z - 40, angle: 0, label: 'PARKLAND / PLU' },
    { x: GEO.universityPlace.x + 30, z: GEO.universityPlace.z + 30, angle: 0, label: 'UNIV PLACE' },
    { x: GEO.steilacoomTown.x + 30, z: GEO.steilacoomTown.z + 25, angle: 0, label: 'STEILACOOM' },
    { x: GEO.eastsidePortland56th.x + 25, z: GEO.eastsidePortland56th.z - 25, angle: 0, label: 'EASTSIDE' },
    { x: GEO.midlandPortland112th.x + 25, z: GEO.midlandPortland112th.z - 25, angle: 0, label: 'MIDLAND' },
  ];
  for (const s of signs) {
    streetProps.push({
      kind: 'SIGN',
      y: terrainModel.getDrivableHeight(s.x, s.z),
      ...s,
    });
  }

  // Build spatial grid BEFORE tree placement so trees never spawn inside GIS buildings
  const baseBuildings = buildings;
  const mergedBuildings = buildMergedBuildings(
    baseBuildings,
    loadBuildingEdits(),
    computeBuildingPad
  );
  const buildingGrid = rebuildBuildingGrid(mergedBuildings);

  const isSpotBlockedForTree = (tx: number, tz: number): boolean => {
    if (isPointInWater(tx, tz)) return true;
    const nearRoads = getNearbyRoads(tx, tz, 22);
    for (let rIdx = 0; rIdx < nearRoads.length; rIdx++) {
      const r = nearRoads[rIdx];
      const minD = r.width * 0.7 + 7;
      const minDSq = minD * minD;
      for (let j = 0; j < r.points.length - 1; j++) {
        if (distToSegmentSq({ x: tx, z: tz }, r.points[j], r.points[j + 1]) < minDSq) {
          return true;
        }
      }
    }
    const nearBlds = getNearbyBuildings(buildingGrid, tx, tz, 24);
    for (let bi = 0; bi < nearBlds.length; bi++) {
      const b = nearBlds[bi];
      const cx = b.x + b.w * 0.5;
      const cz = b.z + b.d * 0.5;
      const rad = Math.max(b.w, b.d) * 0.55 + 4;
      if (Math.hypot(tx - cx, tz - cz) < rad) return true;
    }
    return false;
  };

  // 4. Evergreen Douglas Fir & Deciduous Trees across parks, neighborhoods & foothills
  for (let i = 0; i < 2400; i++) {
    const tx = -12500 + rand() * 17000;
    const tz = -13500 + rand() * 29500;
    const dBowl = Math.hypot(tx - STADIUM_BOWL_CENTER.x, tz - STADIUM_BOWL_CENTER.z);
    if (dBowl < 95) continue;
    const inPark = PARK_ZONES.some((pk) => pointInPolygon({ x: tx, z: tz }, pk.polygon));
    if (!inPark && rand() > 0.42) continue;
    if (isSpotBlockedForTree(tx, tz)) continue;

    trees.push({
      x: tx,
      y: terrainModel.getTerrainHeight(tx, tz),
      z: tz,
      radius: inPark ? 4.5 + rand() * 3.8 : 3.4 + rand() * 2.6,
      height: inPark ? 16 + rand() * 14 : 11 + rand() * 9,
      variant: rand() > 0.22 ? 'FIR' : 'DECIDUOUS',
    });
  }

  // Extra Point Defiance old-growth forest density
  for (let i = 0; i < 320; i++) {
    const tx = -5800 + rand() * 2200;
    const tz = -12750 + rand() * 2600;
    if (isSpotBlockedForTree(tx, tz)) continue;
    trees.push({
      x: tx,
      y: terrainModel.getTerrainHeight(tx, tz),
      z: tz,
      radius: 5 + rand() * 3.5,
      height: 18 + rand() * 14,
      variant: 'FIR',
    });
  }

  // 5. Weapon / Ammo / Health Pickups near landmarks & towns
  const pickupSpots: Array<{ x: number; z: number; kind: PickupItem['kind']; weaponId?: PickupItem['weaponId']; value: number }> = [
    { x: GEO.customs253.x + 25, z: GEO.customs253.z + 20, kind: 'AMMO', weaponId: 'RIFLE', value: 60 },
    { x: GEO.unionStation.x + 40, z: GEO.unionStation.z + 30, kind: 'AMMO', weaponId: 'PISTOL', value: 36 },
    { x: GEO.sixthAveStrip.x, z: GEO.pearlAnd6th.z + 25, kind: 'AMMO', weaponId: 'SMG', value: 60 },
    { x: GEO.portTacomaTerminal.x - 40, z: GEO.portTacomaTerminal.z + 80, kind: 'AMMO', weaponId: 'SHOTGUN', value: 24 },
    { x: GEO.lakewoodTowne.x + 30, z: GEO.lakewoodTowne.z + 30, kind: 'AMMO', weaponId: 'RIFLE', value: 60 },
    { x: GEO.spanaway176thPacific.x - 40, z: GEO.spanaway176thPacific.z - 35, kind: 'AMMO', weaponId: 'SHOTGUN', value: 24 },
    { x: GEO.pointRuston.x + 25, z: GEO.pointRuston.z + 35, kind: 'HEALTH', value: 50 },
    { x: GEO.tacomaDome.x - 60, z: GEO.tacomaDome.z + 80, kind: 'HEALTH', value: 50 },
    { x: GEO.stadiumHigh.x - 45, z: GEO.stadiumHigh.z + 25, kind: 'HEALTH', value: 50 },
    { x: GEO.jblmFreedomGate.x + 35, z: GEO.jblmFreedomGate.z - 25, kind: 'AMMO', weaponId: 'RIFLE', value: 60 },
  ];
  pickupSpots.forEach((p, idx) => {
    pickups.push({
      id: `pk_${idx}`,
      x: p.x,
      y: terrainModel.getDrivableHeight(p.x, p.z),
      z: p.z,
      kind: p.kind,
      value: p.value,
      weaponId: p.weaponId,
      bobPhase: idx * 0.9,
    });
  });

  const wallGrid = new Map<string, RetainingWallDef[]>();
  for (const rw of retainingWalls) {
    const minCx = Math.floor((Math.min(rw.x1, rw.x2) - 4) / GRID_CELL);
    const maxCx = Math.floor((Math.max(rw.x1, rw.x2) + 4) / GRID_CELL);
    const minCz = Math.floor((Math.min(rw.z1, rw.z2) - 4) / GRID_CELL);
    const maxCz = Math.floor((Math.max(rw.z1, rw.z2) + 4) / GRID_CELL);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = `${cx},${cz}`;
        let list = wallGrid.get(key);
        if (!list) {
          list = [];
          wallGrid.set(key, list);
        }
        list.push(rw);
      }
    }
  }

  return {
    baseBuildings,
    buildings: mergedBuildings,
    trees,
    pickups,
    streetProps,
    retainingWalls,
    stairways,
    buildingGrid,
    wallGrid,
  };
}
