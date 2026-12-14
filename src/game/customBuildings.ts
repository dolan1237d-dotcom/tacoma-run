import {
  Building,
  BuildingEditOverride,
  BuildingEditsState,
  BuildingStyle,
  CustomBuildingDef,
} from './types';

export const BUILDING_EDITS_STORAGE_KEY = 'tacoma_run_253_custom_buildings_v1';

export const PROTECTED_HERO_BUILDING_IDS = new Set([
  'b_tacoma_dome',
  'b_glass_museum',
  'b_union_station',
  'b_stadium_high',
]);

export interface BuildingPresetSpec {
  id: string;
  label: string;
  style: BuildingStyle;
  w: number;
  d: number;
  height: number;
  wallColor: string;
  roofColor: string;
}

export const BUILDING_PRESETS: BuildingPresetSpec[] = [
  {
    id: 'HOUSE',
    label: 'House',
    style: 'HOUSE',
    w: 16,
    d: 14,
    height: 7.5,
    wallColor: '#e2d6c1',
    roofColor: '#9a3412',
  },
  {
    id: 'COMMERCIAL',
    label: 'Shop / Store',
    style: 'COMMERCIAL',
    w: 24,
    d: 18,
    height: 10.5,
    wallColor: '#cbd5e1',
    roofColor: '#475569',
  },
  {
    id: 'APARTMENT',
    label: 'Apartment',
    style: 'APARTMENT',
    w: 34,
    d: 22,
    height: 19,
    wallColor: '#94a3b8',
    roofColor: '#334155',
  },
  {
    id: 'BRICK',
    label: 'Brick Block',
    style: 'BRICK',
    w: 28,
    d: 20,
    height: 21,
    wallColor: '#b45309',
    roofColor: '#7f1d1d',
  },
  {
    id: 'MODERN_GLASS',
    label: 'Glass Office',
    style: 'MODERN_GLASS',
    w: 36,
    d: 30,
    height: 38,
    wallColor: '#38bdf8',
    roofColor: '#0284c7',
  },
  {
    id: 'TOWER',
    label: 'Skyscraper',
    style: 'TOWER',
    w: 42,
    d: 38,
    height: 68,
    wallColor: '#64748b',
    roofColor: '#1e293b',
  },
  {
    id: 'WAREHOUSE',
    label: 'Warehouse',
    style: 'WAREHOUSE',
    w: 56,
    d: 32,
    height: 13,
    wallColor: '#475569',
    roofColor: '#334155',
  },
  {
    id: 'GAS_STATION',
    label: 'Gas Station',
    style: 'GAS_STATION',
    w: 24,
    d: 18,
    height: 6.5,
    wallColor: '#f8fafc',
    roofColor: '#ef4444',
  },
];

export const BUILDING_STYLE_LABELS: Array<{ id: BuildingStyle; label: string }> = [
  { id: 'HOUSE', label: 'House' },
  { id: 'COMMERCIAL', label: 'Commercial' },
  { id: 'APARTMENT', label: 'Apartment' },
  { id: 'BRICK', label: 'Historic Brick' },
  { id: 'MODERN_GLASS', label: 'Modern Glass' },
  { id: 'TOWER', label: 'High-Rise Tower' },
  { id: 'WAREHOUSE', label: 'Warehouse' },
  { id: 'GAS_STATION', label: 'Gas Station' },
];

export const WALL_COLOR_SWATCHES = [
  '#e2d6c1',
  '#cbd5e1',
  '#94a3b8',
  '#b45309',
  '#9a3412',
  '#475569',
  '#38bdf8',
  '#f8fafc',
];

export function createEmptyBuildingEdits(): BuildingEditsState {
  return { added: [], overrides: {}, deletedIds: [] };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

const VALID_STYLES = new Set<BuildingStyle>([
  'BRICK',
  'MODERN_GLASS',
  'WAREHOUSE',
  'HOUSE',
  'COMMERCIAL',
  'APARTMENT',
  'GAS_STATION',
  'DOME',
  'TOWER',
]);

function isValidStyle(s: unknown): s is BuildingStyle {
  return typeof s === 'string' && VALID_STYLES.has(s as BuildingStyle);
}

export function loadBuildingEdits(): BuildingEditsState {
  try {
    if (typeof localStorage === 'undefined') return createEmptyBuildingEdits();
    const raw = localStorage.getItem(BUILDING_EDITS_STORAGE_KEY);
    if (!raw) return createEmptyBuildingEdits();
    const parsed = JSON.parse(raw) as Partial<BuildingEditsState> | null;
    if (!parsed || typeof parsed !== 'object') return createEmptyBuildingEdits();

    const added: CustomBuildingDef[] = [];
    if (Array.isArray(parsed.added)) {
      for (const item of parsed.added) {
        if (!item || typeof item !== 'object') continue;
        const b = item as unknown as Record<string, unknown>;
        if (
          typeof b.id !== 'string' ||
          typeof b.x !== 'number' ||
          typeof b.z !== 'number' ||
          !Number.isFinite(b.x) ||
          !Number.isFinite(b.z)
        ) {
          continue;
        }
        added.push({
          id: b.id,
          x: clamp(b.x, -14900, 4700),
          z: clamp(b.z, -17900, 17900),
          w: typeof b.w === 'number' && Number.isFinite(b.w) ? clamp(b.w, 6, 260) : 20,
          d: typeof b.d === 'number' && Number.isFinite(b.d) ? clamp(b.d, 6, 260) : 18,
          angle: typeof b.angle === 'number' && Number.isFinite(b.angle) ? b.angle : undefined,
          height:
            typeof b.height === 'number' && Number.isFinite(b.height)
              ? clamp(b.height, 4, 140)
              : 12,
          roofColor: typeof b.roofColor === 'string' ? b.roofColor : '#475569',
          wallColor: typeof b.wallColor === 'string' ? b.wallColor : '#cbd5e1',
          style: isValidStyle(b.style) && b.style !== 'DOME' ? b.style : 'COMMERCIAL',
          label: typeof b.label === 'string' && b.label.trim() ? b.label.trim().slice(0, 48) : undefined,
          createdAt: typeof b.createdAt === 'number' ? b.createdAt : Date.now(),
        });
      }
    }

    const overrides: Record<string, BuildingEditOverride> = {};
    if (parsed.overrides && typeof parsed.overrides === 'object') {
      for (const [id, ovRaw] of Object.entries(parsed.overrides)) {
        if (PROTECTED_HERO_BUILDING_IDS.has(id)) continue;
        if (!ovRaw || typeof ovRaw !== 'object') continue;
        const ov = ovRaw as Record<string, unknown>;
        const clean: BuildingEditOverride = {};
        if (typeof ov.x === 'number' && Number.isFinite(ov.x)) clean.x = clamp(ov.x, -14900, 4700);
        if (typeof ov.z === 'number' && Number.isFinite(ov.z)) clean.z = clamp(ov.z, -17900, 17900);
        if (typeof ov.w === 'number' && Number.isFinite(ov.w)) clean.w = clamp(ov.w, 6, 260);
        if (typeof ov.d === 'number' && Number.isFinite(ov.d)) clean.d = clamp(ov.d, 6, 260);
        if (typeof ov.angle === 'number' && Number.isFinite(ov.angle)) clean.angle = ov.angle;
        if (typeof ov.height === 'number' && Number.isFinite(ov.height)) clean.height = clamp(ov.height, 4, 140);
        if (typeof ov.wallColor === 'string') clean.wallColor = ov.wallColor;
        if (typeof ov.roofColor === 'string') clean.roofColor = ov.roofColor;
        if (isValidStyle(ov.style) && ov.style !== 'DOME') clean.style = ov.style;
        if (typeof ov.label === 'string') clean.label = ov.label.trim().slice(0, 48) || undefined;
        overrides[id] = clean;
      }
    }

    const deletedIds = Array.isArray(parsed.deletedIds)
      ? parsed.deletedIds.filter(
          (id): id is string => typeof id === 'string' && !PROTECTED_HERO_BUILDING_IDS.has(id)
        )
      : [];

    return { added, overrides, deletedIds };
  } catch {
    return createEmptyBuildingEdits();
  }
}

export function saveBuildingEdits(edits: BuildingEditsState): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(BUILDING_EDITS_STORAGE_KEY, JSON.stringify(edits));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildMergedBuildings(
  baseBuildings: Building[],
  edits: BuildingEditsState,
  computePad?: (x: number, z: number, w: number, d: number) => { baseY: number; foundationDepth: number }
): Building[] {
  const deletedSet = new Set(edits.deletedIds);
  const out: Building[] = [];

  for (const b of baseBuildings) {
    if (deletedSet.has(b.id) && !PROTECTED_HERO_BUILDING_IDS.has(b.id)) continue;
    const ov = !PROTECTED_HERO_BUILDING_IDS.has(b.id) ? edits.overrides[b.id] : undefined;
    if (!ov) {
      out.push(b);
      continue;
    }
    const nx = ov.x ?? b.x;
    const nz = ov.z ?? b.z;
    const nw = ov.w ?? b.w;
    const nd = ov.d ?? b.d;
    const needsRePad =
      computePad &&
      (ov.x !== undefined || ov.z !== undefined || ov.w !== undefined || ov.d !== undefined);
    const pad = needsRePad ? computePad(nx, nz, nw, nd) : { baseY: b.baseY, foundationDepth: b.foundationDepth };
    out.push({
      ...b,
      x: nx,
      z: nz,
      w: nw,
      d: nd,
      angle: ov.angle ?? b.angle,
      height: ov.height ?? b.height,
      wallColor: ov.wallColor ?? b.wallColor,
      roofColor: ov.roofColor ?? b.roofColor,
      style: ov.style ?? b.style,
      label: ov.label !== undefined ? ov.label : b.label,
      baseY: pad.baseY,
      foundationDepth: pad.foundationDepth,
    });
  }

  for (const cb of edits.added) {
    const pad = computePad ? computePad(cb.x, cb.z, cb.w, cb.d) : { baseY: 0, foundationDepth: 4 };
    out.push({
      id: cb.id,
      x: cb.x,
      z: cb.z,
      w: cb.w,
      d: cb.d,
      angle: cb.angle,
      height: cb.height,
      wallColor: cb.wallColor,
      roofColor: cb.roofColor,
      style: cb.style,
      label: cb.label,
      baseY: pad.baseY,
      foundationDepth: pad.foundationDepth,
      isCustom: true,
    });
  }

  return out;
}

export function snapBuildingToNeighbors(
  x: number,
  z: number,
  w: number,
  d: number,
  candidates: Building[],
  excludeId: string | undefined,
  snapDist: number
): { x: number; z: number; snapped: boolean } {
  let bestX = x;
  let bestZ = z;
  let bestDx = snapDist;
  let bestDz = snapDist;
  let snapped = false;

  for (let i = 0; i < candidates.length; i++) {
    const b = candidates[i];
    if (b.id === excludeId) continue;
    if (Math.abs(b.x - x) > 180 || Math.abs(b.z - z) > 180) continue;

    // Align left/right edges to neighbor left/right edges
    const xCandidates = [b.x, b.x + b.w - w, b.x - w - 6, b.x + b.w + 6];
    for (const cx of xCandidates) {
      const diff = Math.abs(cx - x);
      if (diff < bestDx) {
        bestDx = diff;
        bestX = cx;
        snapped = true;
      }
    }

    const zCandidates = [b.z, b.z + b.d - d, b.z - d - 6, b.z + b.d + 6];
    for (const cz of zCandidates) {
      const diff = Math.abs(cz - z);
      if (diff < bestDz) {
        bestDz = diff;
        bestZ = cz;
        snapped = true;
      }
    }
  }

  return { x: bestX, z: bestZ, snapped };
}
