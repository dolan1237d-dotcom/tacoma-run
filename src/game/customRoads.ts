import { CustomRoadDef, CustomRoadPreset, Point2D, RoadSegment } from './types';

export const CUSTOM_ROADS_STORAGE_KEY = 'tacoma_run_253_custom_roads_v1';

export interface RoadPresetSpec {
  id: CustomRoadPreset;
  label: string;
  shortDesc: string;
  width: number;
  hasSidewalk: boolean;
  isDirt: boolean;
  speedLimitMph: number;
  curveSmoothness: number;
  culDeSacRadius?: number;
}

export const CUSTOM_ROAD_PRESETS: RoadPresetSpec[] = [
  {
    id: 'RESIDENTIAL',
    label: 'Residential St',
    shortDesc: '2-lane neighborhood street with sidewalks',
    width: 11,
    hasSidewalk: true,
    isDirt: false,
    speedLimitMph: 25,
    curveSmoothness: 0.45,
  },
  {
    id: 'SIDE_ROAD',
    label: 'Side Road',
    shortDesc: 'Narrow connector / alley without curbs',
    width: 8,
    hasSidewalk: false,
    isDirt: false,
    speedLimitMph: 20,
    curveSmoothness: 0.35,
  },
  {
    id: 'CUL_DE_SAC',
    label: 'Cul-de-sac',
    shortDesc: 'Residential court ending in a paved turnaround',
    width: 10.5,
    hasSidewalk: true,
    isDirt: false,
    speedLimitMph: 20,
    curveSmoothness: 0.5,
    culDeSacRadius: 16,
  },
  {
    id: 'AVENUE',
    label: 'Avenue',
    shortDesc: 'Wide collector street with sidewalks',
    width: 16,
    hasSidewalk: true,
    isDirt: false,
    speedLimitMph: 35,
    curveSmoothness: 0.5,
  },
  {
    id: 'DIRT',
    label: 'Dirt Trail',
    shortDesc: 'Unpaved backroad or park trail',
    width: 7.5,
    hasSidewalk: false,
    isDirt: true,
    speedLimitMph: 25,
    curveSmoothness: 0.65,
  },
];

export function getPresetSpec(preset: CustomRoadPreset): RoadPresetSpec {
  return CUSTOM_ROAD_PRESETS.find((p) => p.id === preset) ?? CUSTOM_ROAD_PRESETS[0];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isValidPoint(p: unknown): p is Point2D {
  if (!p || typeof p !== 'object') return false;
  const obj = p as Record<string, unknown>;
  return (
    typeof obj.x === 'number' &&
    Number.isFinite(obj.x) &&
    typeof obj.z === 'number' &&
    Number.isFinite(obj.z)
  );
}

export function loadCustomRoads(): CustomRoadDef[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CUSTOM_ROADS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: CustomRoadDef[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      if (typeof r.id !== 'string' || !Array.isArray(r.controlPoints)) continue;
      const pts = r.controlPoints.filter(isValidPoint).map((p) => ({
        x: clamp(p.x, -14900, 4700),
        z: clamp(p.z, -17900, 17900),
      }));
      if (pts.length < 2) continue;
      const preset: CustomRoadPreset =
        r.preset === 'SIDE_ROAD' ||
        r.preset === 'CUL_DE_SAC' ||
        r.preset === 'AVENUE' ||
        r.preset === 'DIRT'
          ? r.preset
          : 'RESIDENTIAL';
      const spec = getPresetSpec(preset);
      valid.push({
        id: r.id,
        name:
          typeof r.name === 'string' && r.name.trim().length > 0
            ? r.name.trim().slice(0, 48)
            : 'Custom St',
        preset,
        controlPoints: pts,
        width:
          typeof r.width === 'number' && Number.isFinite(r.width)
            ? clamp(r.width, 5.5, 26)
            : spec.width,
        curveSmoothness:
          typeof r.curveSmoothness === 'number' && Number.isFinite(r.curveSmoothness)
            ? clamp(r.curveSmoothness, 0, 1)
            : spec.curveSmoothness,
        culDeSacRadius:
          preset === 'CUL_DE_SAC'
            ? typeof r.culDeSacRadius === 'number' && Number.isFinite(r.culDeSacRadius)
              ? clamp(r.culDeSacRadius, 10, 28)
              : spec.culDeSacRadius ?? 16
            : undefined,
        hasSidewalk:
          typeof r.hasSidewalk === 'boolean' ? r.hasSidewalk : spec.hasSidewalk,
        isDirt: typeof r.isDirt === 'boolean' ? r.isDirt : spec.isDirt,
        speedLimitMph:
          typeof r.speedLimitMph === 'number' && Number.isFinite(r.speedLimitMph)
            ? clamp(r.speedLimitMph, 15, 60)
            : spec.speedLimitMph,
        createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
      });
    }
    return valid;
  } catch {
    return [];
  }
}

export function saveCustomRoads(roads: CustomRoadDef[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CUSTOM_ROADS_STORAGE_KEY, JSON.stringify(roads));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Evaluates a smooth Catmull-Rom spline through control points blended by smoothness (0..1).
 * When smoothness === 0 or < 3 points, preserves exact straight segments.
 */
export function evaluateSmoothRoadPoints(
  controlPoints: Point2D[],
  smoothness: number
): Point2D[] {
  if (controlPoints.length < 2) return controlPoints.map((p) => ({ ...p }));
  const s = clamp(smoothness, 0, 1);
  if (s <= 0.02 || controlPoints.length === 2) {
    return controlPoints.map((p) => ({ ...p }));
  }

  const out: Point2D[] = [];
  const n = controlPoints.length;

  for (let i = 0; i < n - 1; i++) {
    const p0 = controlPoints[Math.max(0, i - 1)];
    const p1 = controlPoints[i];
    const p2 = controlPoints[i + 1];
    const p3 = controlPoints[Math.min(n - 1, i + 2)];

    const segLen = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    if (segLen < 0.25) {
      if (out.length === 0) out.push({ x: p1.x, z: p1.z });
      continue;
    }

    const steps = Math.max(4, Math.min(18, Math.ceil(segLen / 28)));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const t2 = t * t;
      const t3 = t2 * t;

      // Standard Catmull-Rom basis
      const crX =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const crZ =
        0.5 *
        (2 * p1.z +
          (-p0.z + p2.z) * t +
          (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
          (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3);

      const linX = p1.x + (p2.x - p1.x) * t;
      const linZ = p1.z + (p2.z - p1.z) * t;

      out.push({
        x: linX + (crX - linX) * s,
        z: linZ + (crZ - linZ) * s,
      });
    }
  }

  const last = controlPoints[n - 1];
  out.push({ x: last.x, z: last.z });
  return out;
}

export function compileCustomRoadSegment(def: CustomRoadDef): RoadSegment {
  const points = evaluateSmoothRoadPoints(def.controlPoints, def.curveSmoothness);
  const last = points[points.length - 1] ?? def.controlPoints[def.controlPoints.length - 1];
  const lanes = def.width >= 15 ? 4 : def.width >= 9.5 ? 2 : 1;

  return {
    id: `custom_${def.id}`,
    customRoadId: def.id,
    isCustom: true,
    name: def.name || 'Custom St',
    district: 'Custom Road',
    points,
    width: def.width,
    lanes,
    isDirt: def.isDirt,
    hasSidewalk: def.hasSidewalk && !def.isDirt,
    speedLimitMph: def.speedLimitMph,
    culDeSac:
      def.preset === 'CUL_DE_SAC' && last
        ? {
            x: last.x,
            z: last.z,
            radius: def.culDeSacRadius ?? 16,
          }
        : undefined,
  };
}

export interface RoadSnapResult {
  x: number;
  z: number;
  roadName: string;
  kind: 'ENDPOINT' | 'SEGMENT';
}

/**
 * Finds the nearest snap target on any existing road (built-in or custom).
 * Prioritizes exact road vertices/intersections slightly over mid-segment snaps so
 * four-way and T-intersections lock tightly.
 */
export function snapPointToRoadNetwork(
  wx: number,
  wz: number,
  roads: RoadSegment[],
  snapRadiusMeters: number,
  excludeCustomRoadId?: string
): RoadSnapResult | null {
  let bestEndpoint: RoadSnapResult | null = null;
  let bestEndpointDist = snapRadiusMeters;
  let bestSeg: RoadSnapResult | null = null;
  let bestSegDist = snapRadiusMeters;
  const pad = snapRadiusMeters + 16;

  for (let rIdx = 0; rIdx < roads.length; rIdx++) {
    const r = roads[rIdx];
    if (excludeCustomRoadId && r.customRoadId === excludeCustomRoadId) continue;
    const pts = r.points;
    if (pts.length < 2) continue;

    // Fast coarse reject for long polylines
    let minX = pts[0].x;
    let maxX = minX;
    let minZ = pts[0].z;
    let maxZ = minZ;
    for (let i = 1; i < pts.length; i++) {
      const px = pts[i].x;
      const pz = pts[i].z;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
    }
    if (wx < minX - pad || wx > maxX + pad || wz < minZ - pad || wz > maxZ + pad) {
      continue;
    }

    // 1. Check vertices / endpoints
    for (const pt of pts) {
      const d = Math.hypot(wx - pt.x, wz - pt.z);
      if (d < bestEndpointDist) {
        bestEndpointDist = d;
        bestEndpoint = {
          x: pt.x,
          z: pt.z,
          roadName: r.name,
          kind: 'ENDPOINT',
        };
      }
    }

    // 2. Check closest point on each segment
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-4) continue;
      const t = clamp(((wx - a.x) * dx + (wz - a.z) * dz) / lenSq, 0, 1);
      const cx = a.x + t * dx;
      const cz = a.z + t * dz;
      const d = Math.hypot(wx - cx, wz - cz);
      if (d < bestSegDist) {
        bestSegDist = d;
        bestSeg = {
          x: cx,
          z: cz,
          roadName: r.name,
          kind: 'SEGMENT',
        };
      }
    }
  }

  if (bestEndpoint && bestEndpointDist <= bestSegDist * 1.15) {
    return bestEndpoint;
  }
  return bestSeg;
}

export function distToPolyline(wx: number, wz: number, pts: Point2D[]): number {
  let bestSq = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-5) {
      bestSq = Math.min(bestSq, (wx - a.x) ** 2 + (wz - a.z) ** 2);
      continue;
    }
    const t = clamp(((wx - a.x) * dx + (wz - a.z) * dz) / lenSq, 0, 1);
    const cx = a.x + t * dx;
    const cz = a.z + t * dz;
    bestSq = Math.min(bestSq, (wx - cx) ** 2 + (wz - cz) ** 2);
  }
  return Math.sqrt(bestSq);
}

export function closestControlSegmentForInsert(
  wx: number,
  wz: number,
  controlPoints: Point2D[]
): { insertIdx: number; x: number; z: number; dist: number } | null {
  if (controlPoints.length < 2) return null;
  let bestDist = Infinity;
  let bestIdx = 1;
  let bestX = wx;
  let bestZ = wz;

  for (let i = 0; i < controlPoints.length - 1; i++) {
    const a = controlPoints[i];
    const b = controlPoints[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-5) continue;
    const t = clamp(((wx - a.x) * dx + (wz - a.z) * dz) / lenSq, 0, 1);
    const cx = a.x + t * dx;
    const cz = a.z + t * dz;
    const d = Math.hypot(wx - cx, wz - cz);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i + 1;
      bestX = cx;
      bestZ = cz;
    }
  }

  return { insertIdx: bestIdx, x: bestX, z: bestZ, dist: bestDist };
}
