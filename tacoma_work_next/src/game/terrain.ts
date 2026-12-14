import { GEO } from './geoTacoma';
import { Point2D, RoadSegment, WaterBody } from './types';

// World bounds mirrored from mapData to prevent circular runtime dependencies
const T_MIN_X = -15000;
const T_MAX_X = 4800;
const T_MIN_Z = -18000;
const T_MAX_Z = 18000;

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function gaussian2D(
  x: number,
  z: number,
  cx: number,
  cz: number,
  rx: number,
  rz: number
): number {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  return Math.exp(-(dx * dx + dz * dz));
}

function distSqPointToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { distSq: number; t: number; cx: number; cz: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    return {
      distSq: (px - ax) * (px - ax) + (pz - az) * (pz - az),
      t: 0,
      cx: ax,
      cz: az,
    };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return {
    distSq: (px - cx) * (px - cx) + (pz - cz) * (pz - cz),
    t,
    cx,
    cz,
  };
}

/**
 * Water surface elevation (meters above Puget Sound mean sea level).
 * Puget Sound, Narrows, & Tideflat waterways = 0.0m; inland kettle lakes sit in outwash basins.
 */
export function getWaterSurfaceHeight(waterId: string): number {
  if (waterId === 'commencement_bay' || waterId === 'narrows_strait') return 0.0;
  if (waterId === 'puyallup_river') return 0.3;
  if (waterId === 'spanaway_lake') return 48.0;
  if (waterId === 'wapato_lake') return 58.0;
  if (
    waterId === 'lake_steilacoom' ||
    waterId === 'gravelly_lake' ||
    waterId === 'american_lake'
  ) {
    return 44.0;
  }
  return 0.0;
}

/**
 * Smooth Commencement Bay shoreline Z coordinate matching WATER_BODIES['commencement_bay'].
 * Runs true NW -> SE from Point Defiance -> Point Ruston -> Old Town -> Stadium Bluff -> Thea Foss -> Tideflats.
 */
export function getCommencementShoreZ(x: number): number {
  const anchors: Array<[number, number]> = [
    [-5100, -12860], // Point Defiance tip
    [-4610, -12510], // Owen Beach
    [-3710, -11840], // Pt Defiance Ferry
    [-2840, -10950], // Point Ruston
    [-1900, -10120], // Ruston Way West
    [-1290, -9510],  // Les Davis / Chinese Park
    [0, -8540],      // Old Town Dock
    [1410, -7700],   // Stadium Bluff Shoreline
    [2230, -6780],   // Schuster / Foss Mouth
    [2900, -7580],   // Puyallup River Mouth
    [4600, -8200],   // Port Blair / Sitcum Headland
    [6200, -7800],   // East Tideflats shore margin
  ];

  if (x <= anchors[0][0]) return anchors[0][1];
  for (let i = 0; i < anchors.length - 1; i++) {
    const [x0, z0] = anchors[i];
    const [x1, z1] = anchors[i + 1];
    if (x <= x1) {
      const u = (x - x0) / (x1 - x0);
      const s = u * 0.55 + u * u * (3 - 2 * u) * 0.45;
      return z0 + (z1 - z0) * s;
    }
  }
  return anchors[anchors.length - 1][1];
}

// Western Narrows East Shore X coordinate as a function of Z (North -> South)
export function getNarrowsEastShoreX(z: number): number {
  const anchors: Array<[number, number]> = [
    [-12850, -5070], // Point Defiance tip
    [-10560, -5900], // Pt Defiance West Cliff
    [-9010, -5980],  // Salmon Beach
    [-7620, -6130],  // Narrows Bridge East Shore
    [-5140, -6730],  // Titlow Beach
    [-2670, -7710],  // University Place Sunset Beach
    [890, -8400],    // Chambers Bay
    [3060, -10440],  // Steilacoom Shoreline
    [6670, -12490],  // Solo Point / Nisqually Reach
    [12000, -13800], // South Reach
  ];
  if (z <= anchors[0][0]) return anchors[0][1];
  for (let i = 0; i < anchors.length - 1; i++) {
    const [z0, x0] = anchors[i];
    const [z1, x1] = anchors[i + 1];
    if (z <= z1) {
      const u = (z - z0) / (z1 - z0);
      const s = u * 0.55 + u * u * (3 - 2 * u) * 0.45;
      return x0 + (x1 - x0) * s;
    }
  }
  return anchors[anchors.length - 1][1];
}

// Stadium Bowl hillside amphitheater location (WGS84-projected, NE of Stadium High overlooking bay)
export const STADIUM_BOWL_CENTER = {
  x: GEO.stadiumBowl.x,
  z: GEO.stadiumBowl.z,
  angle: GEO.stadiumBowl.angle,
};

/**
 * Geologically faithful Tacoma & Pierce County elevation profile (meters above Puget Sound):
 * - Sea-level Commencement Bay, Narrows Strait & Tideflat waterways
 * - Flat alluvial Puyallup River floodplain (Fife/Port/Dome basin) flanked by steep glacial valley walls
 * - Stepped Vashon glacial till bluffs & drumlin ridges (Downtown -> Hilltop, Stadium, North End, Eastside, UP)
 * - Nalley Valley glacial meltwater trough (I-5 / SR-16)
 * - Flat gravel Steilacoom/Lakewood/Parkland/Spanaway outwash prairies dotted with kettle lake basins
 */
export function getRawTacomaElevation(x: number, z: number): number {
  // Base Puget Lowland glacial drift plateau (~68m average elevation)
  let h = 68.0;

  // 1. Downtown Tacoma Terraced Climb (Thea Foss -> Pacific Ave -> Broadway -> Tacoma Ave -> Hilltop)
  const downtownZoneMask =
    smoothstep(-350, 750, x) *
    (1 - smoothstep(2450, 3250, x)) *
    smoothstep(-8000, -6800, z) *
    (1 - smoothstep(-3600, -2100, z));
  if (downtownZoneMask > 0.001) {
    // East->West climb: Thea Foss (5m) -> Pacific Ave (23m) -> Broadway (39m) -> Tacoma Ave (57m) -> Hilltop (84m)
    const eastSlope = smoothstep(2550, 500, x);
    const terraceRipple = Math.sin(eastSlope * Math.PI * 5.0) * 0.024;
    const slopedRatio = Math.max(0, Math.min(1.02, eastSlope + terraceRipple));
    // Authentic N-S Downtown crown near S 9th/11th (z ~ -5400) dipping toward Foss/S 25th (-3900)
    const northSouthGrade =
      Math.exp(-Math.pow((z + 5450) / 1150, 2)) * 5.0 -
      smoothstep(-4400, -3000, z) * 5.5;
    const downtownProfile = 5.0 + slopedRatio * 79.0 + northSouthGrade;
    h = h * (1 - downtownZoneMask) + downtownProfile * downtownZoneMask;
  }

  // 2. Hilltop & St. Joseph Glacial Crown (~86m ridge along MLK/Sprague)
  h += 17.0 * gaussian2D(x, z, 1100, -5600, 950, 1450);

  // 3. Puyallup River Alluvial Floodplain & Tacoma Dome Basin (flat 3m..9m valley floor)
  // River corridor runs from Commencement Bay (2900,-7580) SE through Dome/Portland (3920,-5600) -> East Tacoma (4800,-4900)
  const valleyDist = distSqPointToSegment(x, z, 2850, -7600, 5600, -4500);
  const valleyMask = 1 - smoothstep(950, 2750, Math.sqrt(valleyDist.distSq));
  if (valleyMask > 0.001) {
    const upstreamSlope = smoothstep(2850, 5600, x) * 5.0;
    const valleyFloor = 3.5 + upstreamSlope;
    h = h * (1 - valleyMask * 0.9) + valleyFloor * (valleyMask * 0.9);
  }
  const domeLow = gaussian2D(x, z, GEO.tacomaDome.x, GEO.tacomaDome.z, 1100, 980);
  h = h * (1 - domeLow * 0.78) + 9.5 * (domeLow * 0.78);

  // 4. Port of Tacoma Tideflats (sea-level industrial delta north of Puyallup Ave / I-5)
  const tideflatsMask =
    smoothstep(2350, 3250, x) *
    (1 - smoothstep(4600, 5400, x)) *
    smoothstep(-8800, -7600, z) *
    (1 - smoothstep(-5200, -4000, z));
  if (tideflatsMask > 0.001) {
    h = h * (1 - tideflatsMask) + 2.8 * tideflatsMask;
  }

  // 5. Eastside / Portland Ave / Midland Glacial Bluff (~82m ridge overlooking Puyallup Valley)
  h += 18.0 * gaussian2D(x, z, 3900, -1400, 1900, 2900);

  // 6. Nalley Valley Glacial Meltwater Channel (I-5 / SR-16 valley around (-150, -3840))
  const nalleyCut = gaussian2D(x, z, GEO.nalleyValley.x, GEO.nalleyValley.z, 1450, 980);
  h -= nalleyCut * 26.0;

  // 7. South Tacoma & Tacoma Mall Glacial Terrace (~74m)
  h += 8.5 * gaussian2D(x, z, -550, -1400, 1800, 1500);

  // 8. West End / Pearl St / University Place Bluffs (~86-94m wave-cut moraine highlands)
  h += 21.0 * gaussian2D(x, z, -4400, -6100, 1800, 2600);
  h += 16.0 * gaussian2D(x, z, -6100, -3400, 1550, 2100);

  // 9. Proctor & North Tacoma Plateau (~74-80m)
  h += 9.5 * gaussian2D(x, z, -1800, -8200, 2100, 1500);

  // 10. Stadium District Natural Terrace Spur (seats Stadium High cleanly at ~58m above bay & Bowl)
  const stadiumSpur = gaussian2D(x, z, GEO.stadiumHigh.x - 45, GEO.stadiumHigh.z + 10, 460, 420);
  h = h * (1 - stadiumSpur * 0.58) + 58.2 * (stadiumSpur * 0.58);

  // 11. Point Defiance High Forested Headland (~88m)
  h += 23.0 * gaussian2D(x, z, -4550, -11050, 1150, 1150);

  // 12. Northeast Tacoma / Browns Point / Dash Point Glacial Bluff Peninsula (rises up to ~104m!)
  const neTacomaRidge = gaussian2D(x, z, 3400, -11200, 1900, 1700);
  h += neTacomaRidge * 34.0;
  // Browns Point & Marine View Dr NE bluff drop toward Commencement Bay & Dash Point shoreline
  const nePeninsulaMask = smoothstep(1400, 2600, x) * (1 - smoothstep(-9400, -8300, z));
  if (nePeninsulaMask > 0.001) {
    const bpShoreZ = -11750 + smoothstep(1850, 4700, x) * 2400;
    // South-facing shoreline facing Port/Bay along Marine View Dr (-9150..-11650)
    const distNorthOfWater = bpShoreZ - z;
    if (z > bpShoreZ - 650 && z < -8400) {
      // Narrow flat waterfront bench along Marine View Dr NE then steep cliff north up to NE Tacoma ridge
      const bluffUp = smoothstep(75, 480, Math.abs(z - bpShoreZ));
      const coastalElevation = z > -9600 && x > 3800 ? 4.2 : 5.0;
      const cliffed = coastalElevation + (h - coastalElevation) * bluffUp;
      h = h * (1 - nePeninsulaMask) + cliffed * nePeninsulaMask;
    } else if (distNorthOfWater > 0) {
      h += 10.0 * nePeninsulaMask;
    }
  }

  // 13. Commencement Bay South/West Coastal Bluff Ramp (Schuster Pkwy / Ruston Way -> Bluffs)
  const shoreZ = getCommencementShoreZ(x);
  if (x < 3300 && z >= shoreZ - 260 && z < shoreZ + 850) {
    const inlandDist = z - shoreZ;
    // Keep ~80m coastal shelf at 4.6m for Ruston Way / Schuster Pkwy, then climb steeply up the bluff
    const bluffRise = smoothstep(72, 460, inlandDist);
    const shoreHeight = 4.6;
    h = shoreHeight + (h - shoreHeight) * bluffRise;
  }

  // Thea Foss Waterway channel cut (x ~ 2200..2800, z ~ -6800..-4300)
  const fossWater =
    smoothstep(2050, 2320, x) *
    (1 - smoothstep(2680, 2980, x)) *
    smoothstep(-7000, -6400, z) *
    (1 - smoothstep(-4700, -4000, z));
  if (fossWater > 0.001) {
    h = h * (1 - fossWater) + 3.2 * fossWater;
  }

  // 14. Stadium Bowl Hillside Amphitheater Cut!
  const bdx = x - STADIUM_BOWL_CENTER.x;
  const bdz = z - STADIUM_BOWL_CENTER.z;
  if (Math.abs(bdx) < 220 && Math.abs(bdz) < 220) {
    const cosA = Math.cos(STADIUM_BOWL_CENTER.angle);
    const sinA = Math.sin(STADIUM_BOWL_CENTER.angle);
    const lx = bdx * cosA + bdz * sinA;
    const lz = -bdx * sinA + bdz * cosA;
    const rField = Math.hypot(lx / 72, lz / 46);
    const bowlBlend = 1 - smoothstep(0.65, 1.48, rField);
    if (bowlBlend > 0.001) {
      const fieldElevation = 37.5;
      const bayDrop = smoothstep(42, 115, lx);
      const targetBowlH =
        fieldElevation * (1 - bayDrop) + Math.min(h, fieldElevation) * bayDrop;
      h = h * (1 - bowlBlend) + targetBowlH * bowlBlend;
    }
  }

  // 15. Western Narrows Strait Bluff & Kitsap / Gig Harbor Headland!
  const narrowsEastX = getNarrowsEastShoreX(z);
  const narrowsWestX = narrowsEastX - 1420; // ~1.4 km tidal channel width
  if (x < narrowsEastX + 650 && x > narrowsWestX - 750) {
    if (x > narrowsEastX - 350) {
      // East shore Tacoma/UP/Steilacoom wave-cut bluff
      const inlandEast = x - narrowsEastX;
      const bluff = smoothstep(45, 520, inlandEast);
      const edge = inlandEast < 0 ? -1.5 : 3.2;
      h = edge + (h - edge) * bluff;
    } else if (x < narrowsWestX + 250) {
      // West shore Gig Harbor / Fox Island headland rise
      const inlandWest = narrowsWestX - x;
      const westBluff = smoothstep(35, 560, inlandWest);
      const gigHarborH = 66.0 + gaussian2D(x, z, -9600, -7600, 1800, 2400) * 14.0;
      const edge = inlandWest < 0 ? -1.5 : 3.5;
      h = edge + (gigHarborH - edge) * westBluff;
    } else {
      h = -2.0;
    }
  } else if (x <= narrowsWestX - 750) {
    // Solid Gig Harbor / Kitsap peninsula inland
    h = 68.0 + gaussian2D(x, z, -10500, -7500, 2600, 3200) * 18.0;
  }

  // Titlow Beach, Chambers Bay, Steilacoom Wharf, & Owen Beach lowland pockets
  const titlowLow = gaussian2D(x, z, GEO.titlowBeach.x, GEO.titlowBeach.z, 360, 440);
  h = h * (1 - titlowLow * 0.9) + 2.8 * (titlowLow * 0.9);

  const chambersLow = gaussian2D(x, z, GEO.chambersBay.x - 280, GEO.chambersBay.z + 200, 520, 650);
  h = h * (1 - chambersLow * 0.78) + 12.0 * (chambersLow * 0.78);

  const steilacoomWharf = gaussian2D(x, z, GEO.steilacoomFerry.x + 80, GEO.steilacoomFerry.z, 340, 420);
  h = h * (1 - steilacoomWharf * 0.88) + 3.4 * (steilacoomWharf * 0.88);

  const owenLow = gaussian2D(x, z, GEO.ptDefianceFerry.x - 350, GEO.ptDefianceFerry.z - 380, 680, 420);
  h = h * (1 - owenLow * 0.92) + 2.9 * (owenLow * 0.92);

  // 16. Lakewood / Steilacoom Glacial Outwash Prairie & Kettle Lakes
  const lakewoodMask =
    smoothstep(-1600, -3400, x) * (1 - smoothstep(11500, 14000, z)) * smoothstep(1400, 3400, z);
  if (lakewoodMask > 0.001) {
    const prairieH =
      58.0 + Math.sin(x * 0.0006) * 3.0 + Math.cos(z * 0.0006) * 3.0;
    h = h * (1 - lakewoodMask * 0.84) + prairieH * (lakewoodMask * 0.84);
  }
  const steilacoomBasin = gaussian2D(x, z, GEO.lakeSteilacoom.x, GEO.lakeSteilacoom.z, 920, 860);
  const gravellyBasin = gaussian2D(x, z, GEO.gravellyLake.x, GEO.gravellyLake.z, 760, 820);
  const americanBasin = gaussian2D(x, z, GEO.americanLake.x, GEO.americanLake.z, 1380, 1340);
  const lakewoodBasin = Math.min(1, steilacoomBasin + gravellyBasin + americanBasin);
  if (lakewoodBasin > 0.001) {
    h = h * (1 - lakewoodBasin) + 42.2 * lakewoodBasin;
  }

  // 17. Wapato Lake Kettle Basin (water = 58m)
  const wapatoBasin = gaussian2D(x, z, GEO.wapatoLake.x, GEO.wapatoLake.z, 460, 560);
  h = h * (1 - wapatoBasin * 0.85) + 56.4 * (wapatoBasin * 0.85);

  // 18. Parkland -> Spanaway Prairie & Spanaway Hills + Spanaway Lake Basin (water = 48m)
  const spanawayMask = smoothstep(3200, 6200, z) * smoothstep(-2500, 500, x);
  if (spanawayMask > 0.001) {
    const spanawayH =
      64.0 +
      smoothstep(5500, 15500, z) * 14.0 +
      smoothstep(2600, 5600, x) * 16.0;
    h = h * (1 - spanawayMask * 0.8) + spanawayH * (spanawayMask * 0.8);
  }
  const spanawayBasin = gaussian2D(x, z, GEO.spanawayLake.x, GEO.spanawayLake.z, 960, 1350);
  if (spanawayBasin > 0.001) {
    h = h * (1 - spanawayBasin) + 46.2 * spanawayBasin;
  }

  // 19. Gentle natural glacial micro-undulation on open terrain
  const naturalRoll =
    Math.sin(x * 0.0015 + z * 0.001) * 1.05 +
    Math.cos(x * 0.0032 - z * 0.0024) * 0.55;
  const coastBlend = smoothstep(5.5, 18.0, h);
  h += naturalRoll * coastBlend;

  return Math.max(-2.0, h);
}

interface IndexedRoadSeg {
  road: RoadSegment;
  segIdx: number;
  roadId: string;
  isBridge: boolean;
  isHighway: boolean;
  halfW: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  u0: number;
  u1: number;
}

interface BridgeMeta {
  cumDists: number[];
  totalLen: number;
  startH: number;
  endH: number;
  peakBump: number;
  minDeckH: number;
  hasWaterCrossing: boolean;
}

interface WaterEdge {
  xi: number;
  zi: number;
  xj: number;
  zj: number;
}

interface AcceleratedWaterZone {
  id: string;
  wl: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  bands: WaterEdge[][];
  bandStep: number;
  poly: Point2D[];
}

const CELL_SIZE = 160;
const WATER_BAND_COUNT = 64;

/**
 * Spatial Terrain Sampler that blends surface roads smoothly into Tacoma's hills
 * while keeping elevated bridges (Narrows Bridge, I-705, E 11th St, SR-509, River crossings & overpasses)
 * seamlessly connected at every abutment ramp.
 */
export class TacomaTerrainModel {
  private segGrid = new Map<string, IndexedRoadSeg[]>();
  private bridgeGrid = new Map<string, IndexedRoadSeg[]>();
  private culDeSacGrid = new Map<string, Array<{ x: number; z: number; radius: number }>>();
  private bridgeMetaMap = new Map<string, BridgeMeta>();
  private waterBodies: WaterBody[];
  private waterZones: AcceleratedWaterZone[] = [];

  constructor(roads: RoadSegment[], waterBodies: WaterBody[]) {
    this.waterBodies = waterBodies;
    this.waterZones = waterBodies.map((wb) => this.buildWaterZone(wb));
    this.updateRoads(roads);
  }

  private buildWaterZone(wb: WaterBody): AcceleratedWaterZone {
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
    const bands: WaterEdge[][] = Array.from({ length: WATER_BAND_COUNT }, () => []);
    const spanZ = Math.max(1, maxZ - minZ);
    const bandStep = spanZ / WATER_BAND_COUNT;

    if (poly.length > 25) {
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const pi = poly[i];
        const pj = poly[j];
        const eMinZ = Math.min(pi.z, pj.z);
        const eMaxZ = Math.max(pi.z, pj.z);
        const b0 = Math.max(0, Math.min(WATER_BAND_COUNT - 1, Math.floor((eMinZ - minZ) / bandStep)));
        const b1 = Math.max(0, Math.min(WATER_BAND_COUNT - 1, Math.floor((eMaxZ - minZ) / bandStep)));
        const edge: WaterEdge = { xi: pi.x, zi: pi.z, xj: pj.x, zj: pj.z };
        for (let b = b0; b <= b1; b++) {
          bands[b].push(edge);
        }
      }
    }

    return {
      id: wb.id,
      wl: getWaterSurfaceHeight(wb.id),
      minX,
      maxX,
      minZ,
      maxZ,
      bands,
      bandStep,
      poly,
    };
  }

  private sampleWaterAt(x: number, z: number): AcceleratedWaterZone | null {
    for (let wi = 0; wi < this.waterZones.length; wi++) {
      const wz = this.waterZones[wi];
      if (x < wz.minX || x > wz.maxX || z < wz.minZ || z > wz.maxZ) continue;
      if (wz.poly.length > 25) {
        const b = Math.max(0, Math.min(WATER_BAND_COUNT - 1, Math.floor((z - wz.minZ) / wz.bandStep)));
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
        if (inside) return wz;
      } else if (this.samplePointInPoly(x, z, wz.poly)) {
        return wz;
      }
    }
    return null;
  }

  public updateRoads(roads: RoadSegment[]): void {
    this.segGrid.clear();
    this.bridgeGrid.clear();
    this.culDeSacGrid.clear();
    this.bridgeMetaMap.clear();

    for (let rIdx = 0; rIdx < roads.length; rIdx++) {
      const road = roads[rIdx];
      if (road.points.length < 2) continue;
      const halfW = road.width * 0.52;
      const margin = halfW + 46;

      if (road.culDeSac) {
        const c = road.culDeSac;
        const cMargin = c.radius + 28;
        const minCx = Math.floor((c.x - cMargin) / CELL_SIZE);
        const maxCx = Math.floor((c.x + cMargin) / CELL_SIZE);
        const minCz = Math.floor((c.z - cMargin) / CELL_SIZE);
        const maxCz = Math.floor((c.z + cMargin) / CELL_SIZE);
        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cz = minCz; cz <= maxCz; cz++) {
            const key = `${cx},${cz}`;
            let list = this.culDeSacGrid.get(key);
            if (!list) {
              list = [];
              this.culDeSacGrid.set(key, list);
            }
            list.push(c);
          }
        }
      }

      // Precompute cumulative distance & bridge profile metadata
      const cumDists: number[] = [0];
      let totalLen = 0;
      for (let i = 0; i < road.points.length - 1; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        totalLen += Math.hypot(b.x - a.x, b.z - a.z);
        cumDists.push(totalLen);
      }
      totalLen = Math.max(1, totalLen);

      if (road.isBridge) {
        const p0 = road.points[0];
        const pN = road.points[road.points.length - 1];
        const w0 = this.sampleWaterAt(p0.x, p0.z);
        const wN = this.sampleWaterAt(pN.x, pN.z);
        let startH = Math.max(getRawTacomaElevation(p0.x, p0.z), w0 ? w0.wl + 3.0 : -10);
        let endH = Math.max(getRawTacomaElevation(pN.x, pN.z), wN ? wN.wl + 3.0 : -10);
        const midX = (p0.x + pN.x) * 0.5;
        const isNarrows = road.name.startsWith('SR 16') && Boolean(road.isHighway) && midX < -5800;

        let minDeckH = -10;
        let hasWaterCrossing = Boolean(w0 || wN);
        let peakBump = isNarrows ? 8.5 : 5.8;

        if (isNarrows) {
          startH = Math.max(startH, 58.0);
          endH = Math.max(endH, 58.0);
          minDeckH = 65.5;
        } else {
          for (let i = 0; i < road.points.length - 1; i++) {
            const a = road.points[i];
            const b = road.points[i + 1];
            const mx = (a.x + b.x) * 0.5;
            const mz = (a.z + b.z) * 0.5;
            const wm = this.sampleWaterAt(mx, mz);
            if (wm) {
              hasWaterCrossing = true;
              if (wm.id === 'commencement_bay') {
                if (mx > 1800 && mz > -7900 && mz < -3600) {
                  // Downtown I-705 / SR-509 / E 11th St Port & Foss viaducts
                  minDeckH = Math.max(minDeckH, 16.5);
                } else {
                  minDeckH = Math.max(minDeckH, wm.wl + 7.5);
                }
              } else if (wm.id === 'puyallup_river') {
                minDeckH = Math.max(minDeckH, 11.2);
              } else {
                minDeckH = Math.max(minDeckH, wm.wl + 4.8);
              }
            }
          }
          if (road.name.startsWith('Interstate 705') || road.name.startsWith('SR 509')) {
            minDeckH = Math.max(minDeckH, 15.5);
            peakBump = 6.5;
          }
        }

        this.bridgeMetaMap.set(road.id, {
          cumDists,
          totalLen,
          startH,
          endH,
          peakBump,
          minDeckH,
          hasWaterCrossing,
        });
      }

      for (let i = 0; i < road.points.length - 1; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];

        const seg: IndexedRoadSeg = {
          road,
          segIdx: i,
          roadId: road.id,
          isBridge: Boolean(road.isBridge),
          isHighway: Boolean(road.isHighway),
          halfW,
          ax: a.x,
          az: a.z,
          bx: b.x,
          bz: b.z,
          minX: Math.min(a.x, b.x) - margin,
          maxX: Math.max(a.x, b.x) + margin,
          minZ: Math.min(a.z, b.z) - margin,
          maxZ: Math.max(a.z, b.z) + margin,
          u0: cumDists[i] / totalLen,
          u1: cumDists[i + 1] / totalLen,
        };

        const minCx = Math.floor(seg.minX / CELL_SIZE);
        const maxCx = Math.floor(seg.maxX / CELL_SIZE);
        const minCz = Math.floor(seg.minZ / CELL_SIZE);
        const maxCz = Math.floor(seg.maxZ / CELL_SIZE);
        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cz = minCz; cz <= maxCz; cz++) {
            const key = `${cx},${cz}`;
            if (seg.isBridge) {
              let bList = this.bridgeGrid.get(key);
              if (!bList) {
                bList = [];
                this.bridgeGrid.set(key, bList);
              }
              bList.push(seg);
            }
            let list = this.segGrid.get(key);
            if (!list) {
              list = [];
              this.segGrid.set(key, list);
            }
            list.push(seg);
          }
        }
      }
    }
  }

  private samplePointInPoly(x: number, z: number, poly: Point2D[]): boolean {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x;
      const zi = poly[i].z;
      const xj = poly[j].x;
      const zj = poly[j].z;
      const intersect =
        zi > z !== zj > z &&
        x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  /**
   * Returns true terrain height (conformed smoothly along surface roads so roads lie flush on embankments
   * with zero floating gaps, while terrain beneath elevated bridges drops naturally to valleys/water).
   */
  public getTerrainHeight(x: number, z: number): number {
    let base = getRawTacomaElevation(x, z);

    // Depress seabed beneath bay, river, & inland lake polygons so water planes sit cleanly on top
    const waterHit = this.sampleWaterAt(x, z);
    if (waterHit) {
      return Math.min(base, waterHit.wl - 1.8);
    }

    // Protect Stadium Bowl carved amphitheater floor from exterior road-cut grading bleed
    const bowlDist = Math.hypot(x - STADIUM_BOWL_CENTER.x, z - STADIUM_BOWL_CENTER.z);
    if (bowlDist < 84) {
      return base;
    }

    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    const nearby = this.segGrid.get(`${cx},${cz}`);
    const nearbyCulDeSacs = this.culDeSacGrid.get(`${cx},${cz}`);
    if ((!nearby || nearby.length === 0) && (!nearbyCulDeSacs || nearbyCulDeSacs.length === 0)) {
      return base;
    }

    let bestBlend = 0;
    let roadLevelSum = 0;
    let weightSum = 0;

    if (nearby) {
      for (let i = 0; i < nearby.length; i++) {
        const seg = nearby[i];
        if (x < seg.minX || x > seg.maxX || z < seg.minZ || z > seg.maxZ) continue;
        const info = distSqPointToSegment(x, z, seg.ax, seg.az, seg.bx, seg.bz);

        // Bridges span above valleys/waterways except where their approach ramps touch ground
        let rampFactor = 1.0;
        if (seg.isBridge) {
          const u = seg.u0 + (seg.u1 - seg.u0) * info.t;
          if (u > 0.14 && u < 0.86) continue;
          rampFactor = u <= 0.14 ? 1 - smoothstep(0.02, 0.14, u) : smoothstep(0.86, 0.98, u);
          if (rampFactor <= 0.01) continue;
        }

        const flatR = seg.halfW + 3.8;
        const slopeOutR = seg.halfW + (seg.isHighway ? 36 : 26);
        if (info.distSq > slopeOutR * slopeOutR) continue;

        const dist = Math.sqrt(info.distSq);
        const blend = (1 - smoothstep(flatR, slopeOutR, dist)) * rampFactor;
        const centerH = this.getRoadDeckHeight(seg.road, info.cx, info.cz, seg.segIdx, info.t);

        if (blend > 0.001) {
          bestBlend = Math.max(bestBlend, blend);
          const w = blend * blend;
          roadLevelSum += centerH * w;
          weightSum += w;
        }
      }
    }

    if (nearbyCulDeSacs) {
      for (let i = 0; i < nearbyCulDeSacs.length; i++) {
        const c = nearbyCulDeSacs[i];
        const dist = Math.hypot(x - c.x, z - c.z);
        const flatR = c.radius + 3.2;
        const slopeOutR = c.radius + 22;
        if (dist > slopeOutR) continue;
        const blend = 1 - smoothstep(flatR, slopeOutR, dist);
        if (blend > 0.001) {
          const centerH = getRawTacomaElevation(c.x, c.z);
          bestBlend = Math.max(bestBlend, blend);
          const w = blend * blend;
          roadLevelSum += centerH * w;
          weightSum += w;
        }
      }
    }

    if (weightSum > 0.0001) {
      const roadTarget = roadLevelSum / weightSum;
      base = base * (1 - bestBlend) + roadTarget * bestBlend;
    }

    return base;
  }

  /**
   * Returns true if (x, z) lies directly on an elevated bridge deck.
   */
  public isBridgeDeckAt(x: number, z: number): boolean {
    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    const nearbyBridges = this.bridgeGrid.get(`${cx},${cz}`);
    if (nearbyBridges) {
      for (let i = 0; i < nearbyBridges.length; i++) {
        const seg = nearbyBridges[i];
        if (x < seg.minX || x > seg.maxX || z < seg.minZ || z > seg.maxZ) continue;
        const info = distSqPointToSegment(x, z, seg.ax, seg.az, seg.bx, seg.bz);
        const deckR = seg.halfW + 2.4;
        if (info.distSq <= deckR * deckR) {
          const deckH = this.getRoadDeckHeight(seg.road, info.cx, info.cz, seg.segIdx, info.t);
          const terrainH = this.getTerrainHeight(x, z);
          if (deckH > terrainH + 1.5) return true;
        }
      }
    }
    return false;
  }

  /**
   * Returns local terrain gradient steepness in degrees at (x, z).
   */
  public getGroundSlopeDeg(x: number, z: number): number {
    const eps = 2.0;
    const hx1 = this.getDrivableHeight(x + eps, z);
    const hx0 = this.getDrivableHeight(x - eps, z);
    const hz1 = this.getDrivableHeight(x, z + eps);
    const hz0 = this.getDrivableHeight(x, z - eps);
    const dx = (hx1 - hx0) / (eps * 2);
    const dz = (hz1 - hz0) / (eps * 2);
    return (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI;
  }

  /**
   * Returns the drivable surface elevation at (x, z), accounting for elevated bridge decks
   * as well as terrain & surface roads. When referenceY is passed, overhead overpass decks
   * far above referenceY are ignored so cars/players can drive underneath bridges.
   */
  public getDrivableHeight(x: number, z: number, referenceY?: number): number {
    const terrainH = this.getTerrainHeight(x, z);
    let bestH = terrainH;

    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    const nearbyBridges = this.bridgeGrid.get(`${cx},${cz}`);
    if (nearbyBridges) {
      for (let i = 0; i < nearbyBridges.length; i++) {
        const seg = nearbyBridges[i];
        if (x < seg.minX || x > seg.maxX || z < seg.minZ || z > seg.maxZ) continue;
        const info = distSqPointToSegment(x, z, seg.ax, seg.az, seg.bx, seg.bz);
        const deckR = seg.halfW + 2.4;
        if (info.distSq <= deckR * deckR) {
          const deckH = this.getRoadDeckHeight(seg.road, info.cx, info.cz, seg.segIdx, info.t);
          if (
            referenceY !== undefined &&
            deckH > referenceY + 3.2 &&
            terrainH <= referenceY + 2.6
          ) {
            continue;
          }
          if (deckH > bestH) bestH = deckH;
        }
      }
    }

    return bestH;
  }

  /**
   * Samples exact smooth continuous deck height along any road or bridge polyline segment.
   */
  public getRoadDeckHeight(
    road: RoadSegment,
    x: number,
    z: number,
    segIdx: number,
    t: number
  ): number {
    const rawH = getRawTacomaElevation(x, z);

    if (!road.isBridge) {
      // Preserve Pacific Ave S crossing above SR-512 in Parkland
      if (
        road.name.startsWith('Pacific Ave') &&
        Math.abs(z - GEO.sr512Pacific.z) < 380 &&
        Math.abs(x - GEO.sr512Pacific.x) < 300
      ) {
        const overpassBlend = 1 - smoothstep(0, 380, Math.abs(z - GEO.sr512Pacific.z));
        return rawH + 7.2 * overpassBlend;
      }
      return rawH;
    }

    const meta = this.bridgeMetaMap.get(road.id);
    if (!meta) return rawH;

    const d0 = meta.cumDists[segIdx] ?? 0;
    const d1 = meta.cumDists[segIdx + 1] ?? d0;
    const u = Math.max(0, Math.min(1, (d0 + (d1 - d0) * t) / meta.totalLen));
    const arch = Math.sin(Math.PI * u);
    const baseLine = meta.startH + (meta.endH - meta.startH) * u;
    let deckH = baseLine + arch * meta.peakBump;

    if (meta.minDeckH > baseLine) {
      const rampEnvelope = smoothstep(0, 0.28, Math.min(u, 1 - u));
      const minTarget = baseLine + (meta.minDeckH - baseLine) * rampEnvelope;
      if (minTarget > deckH) deckH = minTarget;
    }

    // Ensure bridge deck rises cleanly above underlying valley/roadways in mid-span
    const groundClear = rawH + arch * 3.8;
    if (groundClear > deckH) deckH = groundClear;
    return deckH;
  }

  /**
   * Computes smoothed longitudinal & lateral slopes for vehicle/camera/building alignment.
   */
  public getSurfaceSlope(
    x: number,
    z: number,
    angle: number,
    length: number,
    width: number,
    referenceY?: number
  ): {
    y: number;
    pitch: number;
    roll: number;
    sinPitch: number;
    sinRoll: number;
  } {
    const fx = Math.cos(angle);
    const fz = Math.sin(angle);
    const rx = -fz;
    const rz = fx;
    const halfL = Math.max(1.2, length * 0.42);
    const halfW = Math.max(0.8, width * 0.42);

    const hCenter = this.getDrivableHeight(x, z, referenceY);
    const ref = referenceY ?? hCenter;
    const hFront = this.getDrivableHeight(x + fx * halfL, z + fz * halfL, ref);
    const hRear = this.getDrivableHeight(x - fx * halfL, z - fz * halfL, ref);
    const hRight = this.getDrivableHeight(x + rx * halfW, z + rz * halfW, ref);
    const hLeft = this.getDrivableHeight(x - rx * halfW, z - rz * halfW, ref);

    const slopeLong = (hFront - hRear) / (halfL * 2);
    const slopeLat = (hRight - hLeft) / (halfW * 2);

    const pitch = Math.atan(slopeLong);
    const roll = Math.atan(slopeLat);
    return {
      y: hCenter,
      pitch,
      roll,
      sinPitch: Math.sin(pitch),
      sinRoll: Math.sin(roll),
    };
  }

  /**
   * Generates warped coordinate axes that pack higher mesh density across Tacoma's steep coastal bluffs,
   * Stadium Bowl, Downtown hills, Ruston shoreline, Narrows bluffs, and Puyallup River valley.
   */
  public buildAdaptiveTerrainGrid(
    segX: number,
    segZ: number,
    minX = T_MIN_X - 1500,
    maxX = T_MAX_X + 1200,
    minZ = T_MIN_Z - 2000,
    maxZ = T_MAX_Z + 2000
  ): { xs: Float32Array; zs: Float32Array; heights: Float32Array } {
    const xs = new Float32Array(segX + 1);
    const zs = new Float32Array(segZ + 1);

    const buildAxis = (
      segs: number,
      minVal: number,
      maxVal: number,
      foci: Array<{ center: number; width: number; boost: number }>
    ): Float32Array => {
      const steps = 2400;
      const cdf = new Float64Array(steps + 1);
      for (let i = 1; i <= steps; i++) {
        const u = (i - 0.5) / steps;
        const pos = minVal + u * (maxVal - minVal);
        let weight = 1.0;
        for (const f of foci) {
          weight += Math.exp(-Math.pow((pos - f.center) / f.width, 2)) * f.boost;
        }
        cdf[i] = cdf[i - 1] + weight;
      }
      const total = cdf[steps];
      const out = new Float32Array(segs + 1);
      for (let s = 0; s <= segs; s++) {
        const target = (s / segs) * total;
        let lo = 0;
        let hi = steps;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (cdf[mid] < target) lo = mid + 1;
          else hi = mid;
        }
        const i0 = Math.max(0, lo - 1);
        const frac =
          cdf[lo] > cdf[i0] ? (target - cdf[i0]) / (cdf[lo] - cdf[i0]) : 0;
        const u = (i0 + frac) / steps;
        out[s] = minVal + u * (maxVal - minVal);
      }
      out[0] = minVal;
      out[segs] = maxVal;
      return out;
    };

    const xAxis = buildAxis(segX, minX, maxX, [
      { center: GEO.stadiumHigh.x, width: 1600, boost: 4.5 }, // Stadium / Downtown / Foss / Eastside
      { center: -2200, width: 3000, boost: 1.8 },            // Proctor / Old Town / Ruston
      { center: -6400, width: 1900, boost: 1.7 },            // Narrows / UP / Point Defiance
    ]);
    const zAxis = buildAxis(segZ, minZ, maxZ, [
      { center: GEO.stadiumBowl.z, width: 2200, boost: 4.6 }, // Stadium / Schuster / Old Town Bluffs
      { center: -5400, width: 2800, boost: 2.3 },             // Downtown / Hilltop / Dome / Narrows
      { center: 3500, width: 5800, boost: 1.1 },              // Lakewood / Parkland / Midland / Spanaway
    ]);
    xs.set(xAxis);
    zs.set(zAxis);

    const heights = new Float32Array((segX + 1) * (segZ + 1));
    let idx = 0;
    for (let iz = 0; iz <= segZ; iz++) {
      const z = zs[iz];
      for (let ix = 0; ix <= segX; ix++) {
        const x = xs[ix];
        heights[idx++] = this.getTerrainHeight(x, z);
      }
    }
    return { xs, zs, heights };
  }
}
