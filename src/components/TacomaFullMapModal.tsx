import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  Hand,
  LocateFixed,
  Magnet,
  MapPin,
  Minus,
  MousePointer,
  Move,
  Navigation,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Undo2,
  Wrench,
  X,
} from 'lucide-react';
import {
  BUILDING_PRESETS,
  BUILDING_STYLE_LABELS,
  buildMergedBuildings,
  BuildingPresetSpec,
  createEmptyBuildingEdits,
  loadBuildingEdits,
  PROTECTED_HERO_BUILDING_IDS,
  saveBuildingEdits,
  snapBuildingToNeighbors,
  WALL_COLOR_SWATCHES,
} from '../game/customBuildings';
import {
  closestControlSegmentForInsert,
  compileCustomRoadSegment,
  CUSTOM_ROAD_PRESETS,
  distToPolyline,
  evaluateSmoothRoadPoints,
  getPresetSpec,
  loadCustomRoads,
  saveCustomRoads,
  snapPointToRoadNetwork,
} from '../game/customRoads';
import { GEO } from '../game/geoTacoma';
import {
  BASE_ROADS,
  getDrivableElevation,
  getLocationInfo,
  getNearbyBuildings,
  getNearbyRoads,
  LANDMARKS,
  METERS_PER_MILE,
  MISSIONS,
  NEIGHBORHOOD_BOUNDARIES,
  PARK_ZONES,
  PARKING_LOTS,
  rebuildBuildingGrid,
  STADIUM_BOWL_CENTER,
  WATER_BODIES,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
} from '../game/mapData';
import { getTopographicMapCanvas } from '../game/mapRelief';
import {
  Building,
  BuildingEditOverride,
  BuildingEditsState,
  BuildingStyle,
  CustomBuildingDef,
  CustomRoadDef,
  CustomRoadPreset,
  Landmark,
  MissionDef,
  Point2D,
  RoadSegment,
  Vehicle,
} from '../game/types';

export type MapModalTab = 'ATLAS' | 'ROADS' | 'BUILDINGS';

interface TacomaFullMapModalProps {
  playerX: number;
  playerZ: number;
  playerAngle: number;
  baseBuildings: Building[];
  vehicles?: Vehicle[];
  discoveredLandmarks: string[];
  completedMissions: string[];
  initialEditorTab?: MapModalTab;
  onClose: () => void;
  onFastTravel: (x: number, z: number, label: string) => void;
  onSaveCustomRoads: (roads: CustomRoadDef[]) => void;
  onSaveBuildingEdits: (edits: BuildingEditsState) => void;
}

type MapPresetMode = 'LOCAL' | 'STADIUM_DT' | 'CORRIDOR';
type RoadEditorTool = 'DRAW' | 'EDIT' | 'DELETE' | 'PAN';
type BuildingEditorTool = 'PLACE' | 'EDIT' | 'DELETE' | 'PAN';
type ResizeCorner = 'NW' | 'NE' | 'SW' | 'SE';

interface DraftRoadSettings {
  name: string;
  preset: CustomRoadPreset;
  width: number;
  curveSmoothness: number;
  culDeSacRadius: number;
  hasSidewalk: boolean;
  isDirt: boolean;
  speedLimitMph: number;
}

interface DraftBuildingSettings {
  presetId: string;
  label: string;
  style: BuildingStyle;
  w: number;
  d: number;
  height: number;
  wallColor: string;
  roofColor: string;
}

type DragOperation =
  | { kind: 'NONE' }
  | { kind: 'PAN'; lastClientX: number; lastClientY: number; didMove: boolean }
  | { kind: 'VERTEX'; roadId: string; ptIdx: number }
  | { kind: 'MOVE_ROAD'; roadId: string; startWX: number; startWZ: number; origPoints: Point2D[] }
  | {
      kind: 'MOVE_BUILDING';
      buildingId: string;
      isCustom: boolean;
      startWX: number;
      startWZ: number;
      origX: number;
      origZ: number;
      origW: number;
      origD: number;
    }
  | {
      kind: 'RESIZE_BUILDING';
      buildingId: string;
      isCustom: boolean;
      corner: ResizeCorner;
      origX: number;
      origZ: number;
      origW: number;
      origD: number;
    };

function makeDefaultDraftRoadSettings(preset: CustomRoadPreset = 'RESIDENTIAL'): DraftRoadSettings {
  const spec = getPresetSpec(preset);
  return {
    name: '',
    preset,
    width: spec.width,
    curveSmoothness: spec.curveSmoothness,
    culDeSacRadius: spec.culDeSacRadius ?? 16,
    hasSidewalk: spec.hasSidewalk,
    isDirt: spec.isDirt,
    speedLimitMph: spec.speedLimitMph,
  };
}

function makeDraftBuildingSettings(spec: BuildingPresetSpec = BUILDING_PRESETS[0]): DraftBuildingSettings {
  return {
    presetId: spec.id,
    label: '',
    style: spec.style,
    w: spec.w,
    d: spec.d,
    height: spec.height,
    wallColor: spec.wallColor,
    roofColor: spec.roofColor,
  };
}

function getRoadCentroid(pts: Point2D[]): Point2D {
  if (pts.length === 0) return { x: 0, z: 0 };
  let sx = 0;
  let sz = 0;
  for (const p of pts) {
    sx += p.x;
    sz += p.z;
  }
  return { x: sx / pts.length, z: sz / pts.length };
}

function clampVal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getBuildingCorners(b: Building): Array<{ corner: ResizeCorner; x: number; z: number }> {
  return [
    { corner: 'NW', x: b.x, z: b.z },
    { corner: 'NE', x: b.x + b.w, z: b.z },
    { corner: 'SW', x: b.x, z: b.z + b.d },
    { corner: 'SE', x: b.x + b.w, z: b.z + b.d },
  ];
}

function pointInBuildingOBB(wx: number, wz: number, b: Building, pad = 0): boolean {
  if (!b.angle) {
    return wx >= b.x - pad && wx <= b.x + b.w + pad && wz >= b.z - pad && wz <= b.z + b.d + pad;
  }
  const cx = b.x + b.w * 0.5;
  const cz = b.z + b.d * 0.5;
  const ca = Math.cos(b.angle);
  const sa = Math.sin(b.angle);
  const dx = wx - cx;
  const dz = wz - cz;
  const lx = dx * ca + dz * sa;
  const lz = -dx * sa + dz * ca;
  return Math.abs(lx) <= b.w * 0.5 + pad && Math.abs(lz) <= b.d * 0.5 + pad;
}

const MODAL_BLDG_CELL = 280;

function getBuildingsInViewport(
  grid: Map<string, Building[]>,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): Building[] {
  const minCx = Math.floor(minX / MODAL_BLDG_CELL);
  const maxCx = Math.floor(maxX / MODAL_BLDG_CELL);
  const minCz = Math.floor(minZ / MODAL_BLDG_CELL);
  const maxCz = Math.floor(maxZ / MODAL_BLDG_CELL);
  const seen = new Set<Building>();
  const out: Building[] = [];
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = grid.get(`${cx},${cz}`);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (!seen.has(b)) {
          seen.add(b);
          out.push(b);
        }
      }
    }
  }
  return out;
}

export const TacomaFullMapModal: React.FC<TacomaFullMapModalProps> = ({
  playerX,
  playerZ,
  playerAngle,
  baseBuildings,
  vehicles = [],
  discoveredLandmarks,
  completedMissions,
  initialEditorTab = 'ATLAS',
  onClose,
  onFastTravel,
  onSaveCustomRoads,
  onSaveBuildingEdits,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [selectedLandmark, setSelectedLandmark] = useState<Landmark | null>(
    LANDMARKS.find((l) => l.kind === 'STADIUM_HIGH') ?? LANDMARKS[0]
  );
  const [selectedMission, setSelectedMission] = useState<MissionDef | null>(null);

  const worldW = WORLD_MAX_X - WORLD_MIN_X;
  const worldH = WORLD_MAX_Z - WORLD_MIN_Z;
  const mapW = 580;
  const mapH = 696;
  const baseScale = Math.min(mapW / worldW, mapH / worldH);

  // Active tab: Atlas View | Road Editor | Building Editor
  const [activeTab, setActiveTab] = useState<MapModalTab>(initialEditorTab);
  const isEditing = activeTab !== 'ATLAS';

  // Road Editor state
  const [roadTool, setRoadTool] = useState<RoadEditorTool>('DRAW');
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [moveWholeMode, setMoveWholeMode] = useState<boolean>(false);
  const [customRoads, setCustomRoads] = useState<CustomRoadDef[]>(() => loadCustomRoads());
  const [roadsDirty, setRoadsDirty] = useState<boolean>(false);
  const [selectedRoadId, setSelectedRoadId] = useState<string | null>(null);
  const [draftPoints, setDraftPoints] = useState<Point2D[]>([]);
  const [draftRoadSettings, setDraftRoadSettings] = useState<DraftRoadSettings>(() =>
    makeDefaultDraftRoadSettings('RESIDENTIAL')
  );

  // Building Editor state
  const [buildingTool, setBuildingTool] = useState<BuildingEditorTool>('PLACE');
  const [buildingSnapEnabled, setBuildingSnapEnabled] = useState<boolean>(true);
  const [buildingEdits, setBuildingEdits] = useState<BuildingEditsState>(() => loadBuildingEdits());
  const [buildingsDirty, setBuildingsDirty] = useState<boolean>(false);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string | null>(null);
  const [draftBuildingSettings, setDraftBuildingSettings] = useState<DraftBuildingSettings>(() =>
    makeDraftBuildingSettings(BUILDING_PRESETS[0])
  );
  const [confirmResetBuildings, setConfirmResetBuildings] = useState<boolean>(false);

  // Shared editor feedback & modal state
  const [cursorWorld, setCursorWorld] = useState<{ x: number; z: number } | null>(null);
  const [spacePanHeld, setSpacePanHeld] = useState<boolean>(false);
  const [editorStatus, setEditorStatus] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState<boolean>(false);
  const [confirmClearAllRoads, setConfirmClearAllRoads] = useState<boolean>(false);
  const [confirmClosePrompt, setConfirmClosePrompt] = useState<boolean>(false);

  const hasUnsavedChanges = roadsDirty || buildingsDirty;

  // View controls (default local around player)
  const [viewMode, setViewMode] = useState<MapPresetMode>('LOCAL');
  const [zoom, setZoom] = useState<number>(initialEditorTab === 'ATLAS' ? 6.5 : 8.5);
  const [center, setCenter] = useState<{ x: number; z: number }>({
    x: playerX,
    z: playerZ,
  });

  const dragOpRef = useRef<DragOperation>({ kind: 'NONE' });
  const suppressNextClickRef = useRef<boolean>(false);

  const playerLoc = useMemo(() => getLocationInfo(playerX, playerZ), [playerX, playerZ]);
  const playerElevM = useMemo(() => getDrivableElevation(playerX, playerZ), [playerX, playerZ]);

  const compiledCustomSegments = useMemo<RoadSegment[]>(
    () => customRoads.map(compileCustomRoadSegment),
    [customRoads]
  );

  const baseRoadBBoxes = useMemo(
    () =>
      BASE_ROADS.map((road) => {
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (const pt of road.points) {
          if (pt.x < minX) minX = pt.x;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.z < minZ) minZ = pt.z;
          if (pt.z > maxZ) maxZ = pt.z;
        }
        if (road.culDeSac) {
          minX = Math.min(minX, road.culDeSac.x - road.culDeSac.radius);
          maxX = Math.max(maxX, road.culDeSac.x + road.culDeSac.radius);
          minZ = Math.min(minZ, road.culDeSac.z - road.culDeSac.radius);
          maxZ = Math.max(maxZ, road.culDeSac.z + road.culDeSac.radius);
        }
        const pad = road.width + 12;
        return {
          road,
          mc: road.mapClass ?? 8,
          minX: minX - pad,
          maxX: maxX + pad,
          minZ: minZ - pad,
          maxZ: maxZ + pad,
        };
      }),
    []
  );

  const selectedRoad = useMemo(
    () => customRoads.find((r) => r.id === selectedRoadId) ?? null,
    [customRoads, selectedRoadId]
  );

  const previewBuildings = useMemo<Building[]>(
    () => buildMergedBuildings(baseBuildings, buildingEdits),
    [baseBuildings, buildingEdits]
  );

  const previewBuildingGrid = useMemo(
    () => rebuildBuildingGrid(previewBuildings),
    [previewBuildings]
  );

  const selectedBuilding = useMemo(
    () => previewBuildings.find((b) => b.id === selectedBuildingId) ?? null,
    [previewBuildings, selectedBuildingId]
  );

  const editedBaseCount = useMemo(
    () => Object.keys(buildingEdits.overrides).length,
    [buildingEdits.overrides]
  );

  const totalBuildingModsCount =
    buildingEdits.added.length + editedBaseCount + buildingEdits.deletedIds.length;

  // Snap threshold in world meters (~15px screen radius)
  const snapRadiusMeters = useMemo(() => {
    const effScale = baseScale * zoom;
    return Math.max(12, 16 / effScale);
  }, [baseScale, zoom]);

  const activeSnap = useMemo(() => {
    if (activeTab !== 'ROADS' || !snapEnabled || !cursorWorld) return null;
    if (roadTool === 'DRAW' || (roadTool === 'EDIT' && dragOpRef.current.kind === 'VERTEX')) {
      const candidateRoads = [
        ...getNearbyRoads(cursorWorld.x, cursorWorld.z, snapRadiusMeters + 90).filter(
          (r) => !r.isCustom
        ),
        ...compiledCustomSegments,
      ];
      return snapPointToRoadNetwork(
        cursorWorld.x,
        cursorWorld.z,
        candidateRoads,
        snapRadiusMeters,
        roadTool === 'EDIT' && dragOpRef.current.kind === 'VERTEX'
          ? dragOpRef.current.roadId
          : undefined
      );
    }
    return null;
  }, [activeTab, compiledCustomSegments, cursorWorld, roadTool, snapEnabled, snapRadiusMeters]);

  const effectiveCursorPoint = useMemo(() => {
    if (!cursorWorld) return null;
    return activeSnap ? { x: activeSnap.x, z: activeSnap.z } : cursorWorld;
  }, [activeSnap, cursorWorld]);

  // Placement preview footprint in Building Editor PLACE mode
  const placementPreview = useMemo(() => {
    if (activeTab !== 'BUILDINGS' || buildingTool !== 'PLACE' || !cursorWorld) return null;
    const rawX = cursorWorld.x - draftBuildingSettings.w * 0.5;
    const rawZ = cursorWorld.z - draftBuildingSettings.d * 0.5;
    if (buildingSnapEnabled) {
      const nearbyB = getNearbyBuildings(
        previewBuildingGrid,
        cursorWorld.x,
        cursorWorld.z,
        Math.max(draftBuildingSettings.w, draftBuildingSettings.d) + 140
      );
      const snapped = snapBuildingToNeighbors(
        rawX,
        rawZ,
        draftBuildingSettings.w,
        draftBuildingSettings.d,
        nearbyB,
        undefined,
        Math.max(8, snapRadiusMeters * 0.75)
      );
      return {
        x: Math.round(snapped.x * 10) / 10,
        z: Math.round(snapped.z * 10) / 10,
        w: draftBuildingSettings.w,
        d: draftBuildingSettings.d,
        snapped: snapped.snapped,
      };
    }
    return {
      x: Math.round(rawX * 10) / 10,
      z: Math.round(rawZ * 10) / 10,
      w: draftBuildingSettings.w,
      d: draftBuildingSettings.d,
      snapped: false,
    };
  }, [
    activeTab,
    buildingSnapEnabled,
    buildingTool,
    cursorWorld,
    draftBuildingSettings.d,
    draftBuildingSettings.w,
    previewBuildingGrid,
    snapRadiusMeters,
  ]);

  const showTempStatus = useCallback((msg: string) => {
    setEditorStatus(msg);
  }, []);

  useEffect(() => {
    if (!editorStatus) return;
    const t = window.setTimeout(() => setEditorStatus(null), 3200);
    return () => window.clearTimeout(t);
  }, [editorStatus]);

  const screenToWorld = useCallback(
    (clientX: number, clientY: number, canvasEl: HTMLCanvasElement): Point2D => {
      const rect = canvasEl.getBoundingClientRect();
      const canvasX = ((clientX - rect.left) / rect.width) * mapW;
      const canvasY = ((clientY - rect.top) / rect.height) * mapH;
      const effScale = baseScale * zoom;
      return {
        x: Math.max(WORLD_MIN_X + 100, Math.min(WORLD_MAX_X - 100, center.x + (canvasX - mapW * 0.5) / effScale)),
        z: Math.max(WORLD_MIN_Z + 100, Math.min(WORLD_MAX_Z - 100, center.z + (canvasY - mapH * 0.5) / effScale)),
      };
    },
    [baseScale, center.x, center.z, zoom]
  );

  // Building Edit Mutators
  const deleteBuildingById = useCallback(
    (b: Building) => {
      if (PROTECTED_HERO_BUILDING_IDS.has(b.id)) {
        showTempStatus(`Cannot delete protected landmark (${b.label ?? 'Tacoma Landmark'}).`);
        return;
      }
      setBuildingEdits((prev) => {
        if (b.isCustom) {
          return {
            ...prev,
            added: prev.added.filter((item) => item.id !== b.id),
          };
        }
        const nextOverrides = { ...prev.overrides };
        delete nextOverrides[b.id];
        const deletedIds = prev.deletedIds.includes(b.id)
          ? prev.deletedIds
          : [...prev.deletedIds, b.id];
        return {
          ...prev,
          overrides: nextOverrides,
          deletedIds,
        };
      });
      if (selectedBuildingId === b.id) setSelectedBuildingId(null);
      setBuildingsDirty(true);
      setSavedFeedback(false);
      showTempStatus(`Removed "${b.label ?? b.style.toLowerCase()}".`);
    },
    [selectedBuildingId, showTempStatus]
  );

  const patchBuildingById = useCallback(
    (buildingId: string, isCustom: boolean, patch: BuildingEditOverride) => {
      if (PROTECTED_HERO_BUILDING_IDS.has(buildingId)) return;
      setBuildingEdits((prev) => {
        if (isCustom) {
          return {
            ...prev,
            added: prev.added.map((item) =>
              item.id === buildingId ? { ...item, ...patch } : item
            ),
          };
        }
        return {
          ...prev,
          overrides: {
            ...prev.overrides,
            [buildingId]: {
              ...(prev.overrides[buildingId] ?? {}),
              ...patch,
            },
          },
        };
      });
      setBuildingsDirty(true);
      setSavedFeedback(false);
    },
    []
  );

  const handleSelectBuildingPreset = (spec: BuildingPresetSpec) => {
    if (selectedBuilding && buildingTool === 'EDIT' && !PROTECTED_HERO_BUILDING_IDS.has(selectedBuilding.id)) {
      patchBuildingById(selectedBuilding.id, Boolean(selectedBuilding.isCustom), {
        style: spec.style,
        w: spec.w,
        d: spec.d,
        height: spec.height,
        wallColor: spec.wallColor,
        roofColor: spec.roofColor,
      });
    } else {
      setDraftBuildingSettings((prev) => ({
        ...prev,
        presetId: spec.id,
        style: spec.style,
        w: spec.w,
        d: spec.d,
        height: spec.height,
        wallColor: spec.wallColor,
        roofColor: spec.roofColor,
      }));
    }
  };

  const updateSelectedOrDraftBuilding = (patch: Partial<DraftBuildingSettings>) => {
    if (selectedBuilding && !PROTECTED_HERO_BUILDING_IDS.has(selectedBuilding.id)) {
      const ov: BuildingEditOverride = {};
      if (patch.label !== undefined) ov.label = patch.label;
      if (patch.style !== undefined) ov.style = patch.style;
      if (patch.w !== undefined) ov.w = patch.w;
      if (patch.d !== undefined) ov.d = patch.d;
      if (patch.height !== undefined) ov.height = patch.height;
      if (patch.wallColor !== undefined) ov.wallColor = patch.wallColor;
      if (patch.roofColor !== undefined) ov.roofColor = patch.roofColor;
      patchBuildingById(selectedBuilding.id, Boolean(selectedBuilding.isCustom), ov);
    } else {
      setDraftBuildingSettings((prev) => ({
        ...prev,
        ...patch,
      }));
    }
  };

  const activeBuildingSource = useMemo(() => {
    if (selectedBuilding && !PROTECTED_HERO_BUILDING_IDS.has(selectedBuilding.id)) {
      return {
        label: selectedBuilding.label ?? '',
        style: selectedBuilding.style,
        w: selectedBuilding.w,
        d: selectedBuilding.d,
        height: selectedBuilding.height,
        wallColor: selectedBuilding.wallColor,
        roofColor: selectedBuilding.roofColor,
        isEditingExisting: true,
      };
    }
    return {
      label: draftBuildingSettings.label,
      style: draftBuildingSettings.style,
      w: draftBuildingSettings.w,
      d: draftBuildingSettings.d,
      height: draftBuildingSettings.height,
      wallColor: draftBuildingSettings.wallColor,
      roofColor: draftBuildingSettings.roofColor,
      isEditingExisting: false,
    };
  }, [draftBuildingSettings, selectedBuilding]);

  const handleDuplicateSelectedBuilding = () => {
    if (!selectedBuilding) return;
    const idx = buildingEdits.added.length + 1;
    const dup: CustomBuildingDef = {
      id: `cb_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      x: Math.round((selectedBuilding.x + selectedBuilding.w + 8) * 10) / 10,
      z: Math.round(selectedBuilding.z * 10) / 10,
      w: selectedBuilding.w,
      d: selectedBuilding.d,
      height: selectedBuilding.height,
      wallColor: selectedBuilding.wallColor,
      roofColor: selectedBuilding.roofColor,
      style: selectedBuilding.style === 'DOME' ? 'COMMERCIAL' : selectedBuilding.style,
      label: selectedBuilding.label ? `${selectedBuilding.label} Copy` : `Custom Bldg ${idx}`,
      createdAt: Date.now(),
    };
    setBuildingEdits((prev) => ({ ...prev, added: [...prev.added, dup] }));
    setSelectedBuildingId(dup.id);
    setBuildingTool('EDIT');
    setBuildingsDirty(true);
    setSavedFeedback(false);
    showTempStatus(`Duplicated building as "${dup.label}".`);
  };

  const handleResetSingleBaseBuilding = (buildingId: string) => {
    setBuildingEdits((prev) => {
      const nextOverrides = { ...prev.overrides };
      delete nextOverrides[buildingId];
      return {
        ...prev,
        overrides: nextOverrides,
      };
    });
    setBuildingsDirty(true);
    setSavedFeedback(false);
    showTempStatus('Restored building to original Tacoma dimensions.');
  };

  const handleResetAllBuildingEdits = () => {
    if (!confirmResetBuildings) {
      setConfirmResetBuildings(true);
      return;
    }
    setBuildingEdits(createEmptyBuildingEdits());
    setSelectedBuildingId(null);
    setBuildingsDirty(true);
    setSavedFeedback(false);
    setConfirmResetBuildings(false);
    showTempStatus('Reset all buildings (click Save & Apply to rebuild 3D world).');
  };

  const finishDraftRoad = useCallback(() => {
    if (draftPoints.length < 2) {
      showTempStatus('Click at least 2 points on the map to create a road.');
      return;
    }
    const spec = getPresetSpec(draftRoadSettings.preset);
    const nextIdx = customRoads.length + 1;
    const roadName =
      draftRoadSettings.name.trim() ||
      (draftRoadSettings.preset === 'CUL_DE_SAC'
        ? `Custom Ct ${nextIdx}`
        : draftRoadSettings.preset === 'DIRT'
        ? `Custom Trail ${nextIdx}`
        : `Custom St ${nextIdx}`);

    const newRoad: CustomRoadDef = {
      id: `cr_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      name: roadName,
      preset: draftRoadSettings.preset,
      controlPoints: draftPoints.map((p) => ({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 })),
      width: draftRoadSettings.width,
      curveSmoothness: draftRoadSettings.curveSmoothness,
      culDeSacRadius:
        draftRoadSettings.preset === 'CUL_DE_SAC'
          ? draftRoadSettings.culDeSacRadius ?? spec.culDeSacRadius ?? 16
          : undefined,
      hasSidewalk: draftRoadSettings.hasSidewalk,
      isDirt: draftRoadSettings.isDirt,
      speedLimitMph: draftRoadSettings.speedLimitMph,
      createdAt: Date.now(),
    };

    setCustomRoads((prev) => [...prev, newRoad]);
    setDraftPoints([]);
    setDraftRoadSettings((prev) => ({ ...prev, name: '' }));
    setSelectedRoadId(newRoad.id);
    setRoadsDirty(true);
    setSavedFeedback(false);
    showTempStatus(`Added "${newRoad.name}". Click Save & Apply to build in 3D.`);
  }, [customRoads.length, draftPoints, draftRoadSettings, showTempStatus]);

  // Editor hotkeys (capture phase so Esc cancels draft without closing modal)
  useEffect(() => {
    if (!isEditing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setSpacePanHeld(true);
        return;
      }

      if (activeTab === 'ROADS') {
        if (e.code === 'Backspace' && roadTool === 'DRAW' && draftPoints.length > 0) {
          e.preventDefault();
          setDraftPoints((prev) => prev.slice(0, -1));
        } else if (e.code === 'Enter' && roadTool === 'DRAW' && draftPoints.length >= 2) {
          e.preventDefault();
          finishDraftRoad();
        } else if (e.code === 'Escape') {
          if (draftPoints.length > 0) {
            e.preventDefault();
            e.stopPropagation();
            setDraftPoints([]);
            showTempStatus('Canceled road draft.');
          } else if (selectedRoadId) {
            e.preventDefault();
            e.stopPropagation();
            setSelectedRoadId(null);
          }
        } else if (
          (e.code === 'Delete' || e.code === 'Backspace') &&
          roadTool === 'EDIT' &&
          selectedRoadId
        ) {
          e.preventDefault();
          setCustomRoads((prev) => prev.filter((r) => r.id !== selectedRoadId));
          setSelectedRoadId(null);
          setRoadsDirty(true);
          setSavedFeedback(false);
          showTempStatus('Deleted selected road.');
        }
      } else if (activeTab === 'BUILDINGS') {
        if (e.code === 'Escape' && selectedBuildingId) {
          e.preventDefault();
          e.stopPropagation();
          setSelectedBuildingId(null);
        } else if (
          (e.code === 'Delete' || e.code === 'Backspace') &&
          selectedBuilding
        ) {
          e.preventDefault();
          deleteBuildingById(selectedBuilding);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePanHeld(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [
    activeTab,
    deleteBuildingById,
    draftPoints.length,
    finishDraftRoad,
    isEditing,
    roadTool,
    selectedBuilding,
    selectedBuildingId,
    selectedRoadId,
    showTempStatus,
  ]);

  const applyPreset = (mode: MapPresetMode) => {
    setViewMode(mode);
    if (mode === 'LOCAL') {
      setCenter({ x: playerX, z: playerZ });
      setZoom(isEditing ? 8.5 : 6.5);
    } else if (mode === 'STADIUM_DT') {
      setCenter({
        x: Math.round((GEO.stadiumHigh.x + GEO.unionStation.x) * 0.5),
        z: Math.round((GEO.stadiumHigh.z + GEO.unionStation.z) * 0.5),
      });
      setZoom(6.2);
    } else {
      setCenter({
        x: Math.round((WORLD_MIN_X + WORLD_MAX_X) * 0.5),
        z: 0,
      });
      setZoom(1.0);
    }
  };

  // Update either selected road or draft brush preset/settings
  const handleSelectRoadPreset = (preset: CustomRoadPreset) => {
    const spec = getPresetSpec(preset);
    if (selectedRoad && roadTool !== 'DRAW') {
      setCustomRoads((prev) =>
        prev.map((r) =>
          r.id === selectedRoad.id
            ? {
                ...r,
                preset,
                width: spec.width,
                hasSidewalk: spec.hasSidewalk,
                isDirt: spec.isDirt,
                speedLimitMph: spec.speedLimitMph,
                culDeSacRadius:
                  preset === 'CUL_DE_SAC'
                    ? r.culDeSacRadius ?? spec.culDeSacRadius ?? 16
                    : undefined,
              }
            : r
        )
      );
      setRoadsDirty(true);
      setSavedFeedback(false);
    } else {
      setDraftRoadSettings((prev) => ({
        ...prev,
        preset,
        width: spec.width,
        curveSmoothness: spec.curveSmoothness,
        culDeSacRadius: spec.culDeSacRadius ?? 16,
        hasSidewalk: spec.hasSidewalk,
        isDirt: spec.isDirt,
        speedLimitMph: spec.speedLimitMph,
      }));
    }
  };

  const updateSelectedOrDraftRoad = (patch: Partial<CustomRoadDef>) => {
    if (selectedRoad && (roadTool === 'EDIT' || draftPoints.length === 0)) {
      setCustomRoads((prev) =>
        prev.map((r) => (r.id === selectedRoad.id ? { ...r, ...patch } : r))
      );
      setRoadsDirty(true);
      setSavedFeedback(false);
    } else {
      setDraftRoadSettings((prev) => ({
        ...prev,
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.width !== undefined ? { width: patch.width } : {}),
        ...(patch.curveSmoothness !== undefined ? { curveSmoothness: patch.curveSmoothness } : {}),
        ...(patch.culDeSacRadius !== undefined ? { culDeSacRadius: patch.culDeSacRadius } : {}),
        ...(patch.hasSidewalk !== undefined ? { hasSidewalk: patch.hasSidewalk } : {}),
        ...(patch.isDirt !== undefined ? { isDirt: patch.isDirt } : {}),
        ...(patch.speedLimitMph !== undefined ? { speedLimitMph: patch.speedLimitMph } : {}),
      }));
    }
  };

  const activeRoadPropSource =
    selectedRoad && (roadTool === 'EDIT' || draftPoints.length === 0)
      ? selectedRoad
      : draftRoadSettings;

  const handleSaveChanges = () => {
    const savedRoadsNow = roadsDirty;
    const savedBuildingsNow = buildingsDirty;
    if (roadsDirty || !buildingsDirty) {
      saveCustomRoads(customRoads);
      onSaveCustomRoads(customRoads);
      setRoadsDirty(false);
    }
    if (buildingsDirty || !roadsDirty) {
      saveBuildingEdits(buildingEdits);
      onSaveBuildingEdits(buildingEdits);
      setBuildingsDirty(false);
    }
    setSavedFeedback(true);
    setConfirmClearAllRoads(false);
    setConfirmResetBuildings(false);
    setConfirmClosePrompt(false);

    if (savedRoadsNow && savedBuildingsNow) {
      showTempStatus('Saved roads & buildings and rebuilt 3D Tacoma!');
    } else if (activeTab === 'BUILDINGS' || savedBuildingsNow) {
      showTempStatus('Saved building edits & rebuilt 3D collisions!');
    } else {
      showTempStatus(
        customRoads.length === 0
          ? 'Saved! Custom road layer cleared.'
          : `Saved ${customRoads.length} custom road${customRoads.length === 1 ? '' : 's'} & rebuilt 3D world!`
      );
    }
  };

  const handleRevertChanges = () => {
    setCustomRoads(loadCustomRoads());
    setBuildingEdits(loadBuildingEdits());
    setDraftPoints([]);
    setSelectedRoadId(null);
    setSelectedBuildingId(null);
    setRoadsDirty(false);
    setBuildingsDirty(false);
    setSavedFeedback(false);
    setConfirmClearAllRoads(false);
    setConfirmResetBuildings(false);
    showTempStatus('Reverted to last saved map edits.');
  };

  const handleClearAllRoads = () => {
    if (!confirmClearAllRoads) {
      setConfirmClearAllRoads(true);
      return;
    }
    setCustomRoads([]);
    setDraftPoints([]);
    setSelectedRoadId(null);
    setRoadsDirty(true);
    setSavedFeedback(false);
    setConfirmClearAllRoads(false);
    showTempStatus('Cleared all custom roads (click Save & Apply to confirm).');
  };

  const handleDuplicateSelectedRoad = () => {
    if (!selectedRoad) return;
    const offset = Math.max(24, selectedRoad.width * 2);
    const dup: CustomRoadDef = {
      ...selectedRoad,
      id: `cr_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      name: `${selectedRoad.name} Copy`,
      controlPoints: selectedRoad.controlPoints.map((p) => ({
        x: p.x + offset,
        z: p.z + offset,
      })),
      createdAt: Date.now(),
    };
    setCustomRoads((prev) => [...prev, dup]);
    setSelectedRoadId(dup.id);
    setRoadsDirty(true);
    setSavedFeedback(false);
    showTempStatus(`Duplicated "${selectedRoad.name}".`);
  };

  const handleRequestClose = () => {
    if (hasUnsavedChanges) {
      setConfirmClosePrompt(true);
      return;
    }
    onClose();
  };

  // Main Canvas Render Effect
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const effScale = baseScale * zoom;
    const invScale = 1 / effScale;
    const halfViewW = mapW * 0.5 * invScale;
    const halfViewH = mapH * 0.5 * invScale;
    const minVisX = center.x - halfViewW;
    const maxVisX = center.x + halfViewW;
    const minVisZ = center.z - halfViewH;
    const maxVisZ = center.z + halfViewH;

    ctx.fillStyle = '#090e1a';
    ctx.fillRect(0, 0, mapW, mapH);

    ctx.save();
    ctx.translate(mapW * 0.5, mapH * 0.5);
    ctx.scale(effScale, effScale);
    ctx.translate(-center.x, -center.z);

    // 1. Elevation-aware topographic hillshade & contour layer
    const relief = getTopographicMapCanvas();
    if (relief) {
      ctx.drawImage(relief, WORLD_MIN_X, WORLD_MIN_Z, worldW, worldH);
    }

    // 2. Water bodies
    for (const wb of WATER_BODIES) {
      ctx.beginPath();
      wb.polygon.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
      ctx.closePath();
      ctx.fillStyle = '#0c3a52';
      ctx.fill();
      ctx.strokeStyle = '#1e6b8f';
      ctx.lineWidth = Math.max(14, 18 * invScale * 1.4);
      ctx.stroke();
    }

    // 3. Parks & Beaches
    for (const pk of PARK_ZONES) {
      ctx.beginPath();
      pk.polygon.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
      ctx.closePath();
      ctx.fillStyle = pk.surface === 'SAND' ? 'rgba(138, 118, 86, 0.82)' : 'rgba(20, 83, 45, 0.72)';
      ctx.fill();
    }

    // 4. Parking Lots & Plazas
    ctx.fillStyle = '#1e293b';
    for (const lot of PARKING_LOTS) {
      ctx.fillRect(lot.x - lot.w / 2, lot.z - lot.d / 2, lot.w, lot.d);
    }

    // 5. Neighborhood boundaries
    ctx.save();
    ctx.setLineDash([Math.max(40, 14 * invScale), Math.max(24, 9 * invScale)]);
    ctx.lineWidth = Math.max(8, 2.2 * invScale);
    for (const nb of NEIGHBORHOOD_BOUNDARIES) {
      ctx.beginPath();
      nb.polygon.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
      ctx.closePath();
      ctx.fillStyle = `${nb.color}14`;
      ctx.fill();
      ctx.strokeStyle = `${nb.color}aa`;
      ctx.stroke();
    }
    ctx.restore();

    // 6. World Buildings (spatially queried in viewport with zoom LOD + rotation)
    const visibleBuildings =
      effScale >= 0.085
        ? getBuildingsInViewport(previewBuildingGrid, minVisX - 80, maxVisX + 80, minVisZ - 80, maxVisZ + 80)
        : previewBuildings.filter(
            (b) =>
              b.isCustom ||
              PROTECTED_HERO_BUILDING_IDS.has(b.id) ||
              Boolean(buildingEdits.overrides[b.id])
          );

    for (const b of visibleBuildings) {
      const isHero = PROTECTED_HERO_BUILDING_IDS.has(b.id);
      const isEditedBase = !b.isCustom && Boolean(buildingEdits.overrides[b.id]);
      const isSelected = activeTab === 'BUILDINGS' && b.id === selectedBuildingId;

      if (activeTab === 'BUILDINGS') {
        ctx.fillStyle = b.wallColor || '#64748b';
      } else if (b.isCustom) {
        ctx.fillStyle = '#10b981';
      } else if (b.style === 'DOME' || isHero) {
        ctx.fillStyle = '#d97706';
      } else if (b.style === 'TOWER' || b.style === 'MODERN_GLASS') {
        ctx.fillStyle = '#64748b';
      } else if (b.style === 'WAREHOUSE') {
        ctx.fillStyle = '#475569';
      } else {
        ctx.fillStyle = '#3b4a62';
      }

      let strokeColor: string | null = null;
      let strokeWidth = 1;
      if (isSelected) {
        strokeColor = '#38bdf8';
        strokeWidth = Math.max(1.5, 2.6 * invScale);
      } else if (activeTab === 'BUILDINGS' && b.isCustom) {
        strokeColor = '#34d399';
        strokeWidth = Math.max(1.2, 1.8 * invScale);
      } else if (activeTab === 'BUILDINGS' && isEditedBase) {
        strokeColor = '#fbbf24';
        strokeWidth = Math.max(1.2, 1.6 * invScale);
      } else if (activeTab === 'BUILDINGS' && isHero) {
        strokeColor = '#f59e0b';
        strokeWidth = Math.max(1.4, 2.0 * invScale);
      } else if (zoom >= 2.8 || activeTab === 'BUILDINGS') {
        strokeColor = '#090e1a';
        strokeWidth = Math.max(1.0, 0.9 * invScale);
      }

      if (b.angle) {
        const cx = b.x + b.w * 0.5;
        const cz = b.z + b.d * 0.5;
        ctx.save();
        ctx.translate(cx, cz);
        ctx.rotate(b.angle);
        ctx.fillRect(-b.w * 0.5, -b.d * 0.5, b.w, b.d);
        if (strokeColor) {
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = strokeWidth;
          ctx.strokeRect(-b.w * 0.5, -b.d * 0.5, b.w, b.d);
        }
        ctx.restore();
      } else {
        ctx.fillRect(b.x, b.z, b.w, b.d);
        if (strokeColor) {
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = strokeWidth;
          ctx.strokeRect(b.x, b.z, b.w, b.d);
        }
      }
    }

    // 6B. Selected Building Corner Resize Handles & Label in Building Editor
    if (activeTab === 'BUILDINGS' && selectedBuilding) {
      const b = selectedBuilding;
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
      if (b.angle) {
        ctx.save();
        ctx.translate(b.x + b.w * 0.5, b.z + b.d * 0.5);
        ctx.rotate(b.angle);
        ctx.fillRect(-b.w * 0.5, -b.d * 0.5, b.w, b.d);
        ctx.restore();
      } else {
        ctx.fillRect(b.x, b.z, b.w, b.d);
      }

      if (!PROTECTED_HERO_BUILDING_IDS.has(b.id) && buildingTool === 'EDIT') {
        const corners = getBuildingCorners(b);
        const hSize = 5.4 * invScale;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 2 * invScale;
        for (const c of corners) {
          ctx.fillRect(c.x - hSize, c.z - hSize, hSize * 2, hSize * 2);
          ctx.strokeRect(c.x - hSize, c.z - hSize, hSize * 2, hSize * 2);
        }
      }

      ctx.font = `700 ${Math.round(10.5 * invScale)}px "Inter", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const dimTag = `${b.label ? `${b.label} · ` : ''}${Math.round(b.w)}×${Math.round(b.d)}m (${Math.round(b.height)}m H)`;
      ctx.fillStyle = 'rgba(9, 14, 26, 0.9)';
      ctx.fillText(dimTag, b.x + b.w * 0.5 + 1.2 * invScale, b.z - 5 * invScale + 1.2 * invScale);
      ctx.fillStyle = '#7dd3fc';
      ctx.fillText(dimTag, b.x + b.w * 0.5, b.z - 5 * invScale);
      ctx.restore();
    }

    // 6C. Live Placement Footprint Preview in Building PLACE mode
    if (placementPreview) {
      ctx.save();
      ctx.fillStyle = placementPreview.snapped
        ? 'rgba(34, 211, 238, 0.34)'
        : 'rgba(52, 211, 153, 0.32)';
      ctx.strokeStyle = placementPreview.snapped ? '#22d3ee' : '#34d399';
      ctx.lineWidth = 2.2 * invScale;
      ctx.setLineDash([5 * invScale, 3.5 * invScale]);
      ctx.fillRect(placementPreview.x, placementPreview.z, placementPreview.w, placementPreview.d);
      ctx.strokeRect(placementPreview.x, placementPreview.z, placementPreview.w, placementPreview.d);
      ctx.restore();
    }

    // 7. Stadium Bowl athletic amphitheater
    ctx.save();
    ctx.translate(STADIUM_BOWL_CENTER.x, STADIUM_BOWL_CENTER.z);
    ctx.rotate(STADIUM_BOWL_CENTER.angle);
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.ellipse(0, 0, 74, 52, 0, Math.PI * 0.22, Math.PI * 1.78, false);
    ctx.ellipse(0, 0, 56, 36, 0, Math.PI * 1.78, Math.PI * 0.22, true);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#9a3412';
    ctx.beginPath();
    ctx.ellipse(0, 0, 54, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#15803d';
    ctx.fillRect(-38, -22, 76, 44);
    ctx.restore();

    // 8A. Base Tacoma Roads & Bridges (viewport culled + zoom LOD)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const maxRoadClass = effScale < 0.038 ? 4 : effScale < 0.085 ? 6 : 8;
    const drawCulDeSacs = effScale >= 0.085;
    for (let i = 0; i < baseRoadBBoxes.length; i++) {
      const item = baseRoadBBoxes[i];
      if (item.mc > maxRoadClass) continue;
      if (
        item.maxX < minVisX ||
        item.minX > maxVisX ||
        item.maxZ < minVisZ ||
        item.minZ > maxVisZ
      ) {
        continue;
      }
      const r = item.road;
      if (r.isBridge) {
        ctx.lineWidth = Math.max(r.width * 1.45, 5.2 * invScale);
        ctx.strokeStyle = '#090d16';
        ctx.beginPath();
        r.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
        ctx.stroke();
      }
      ctx.lineWidth = Math.max(
        r.width * 1.05,
        (r.isHighway ? 3.8 : item.mc <= 5 ? 2.3 : 1.35) * invScale
      );
      ctx.strokeStyle = r.isHighway
        ? '#f59e0b'
        : r.isDirt
        ? '#78716c'
        : item.mc <= 6
        ? '#64748b'
        : '#475569';
      ctx.beginPath();
      r.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
      ctx.stroke();
      if (drawCulDeSacs && r.culDeSac) {
        ctx.fillStyle = r.isDirt ? '#78716c' : '#475569';
        ctx.beginPath();
        ctx.arc(r.culDeSac.x, r.culDeSac.z, Math.max(r.culDeSac.radius, 2.2 * invScale), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 8B. User-Created Custom Roads & Cul-de-sacs
    for (const seg of compiledCustomSegments) {
      const isSelected = activeTab === 'ROADS' && seg.customRoadId === selectedRoadId;

      if (isSelected) {
        ctx.lineWidth = Math.max(seg.width * 1.6, 8 * invScale);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.beginPath();
        seg.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
        ctx.stroke();
        if (seg.culDeSac) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.38)';
          ctx.beginPath();
          ctx.arc(seg.culDeSac.x, seg.culDeSac.z, Math.max(seg.culDeSac.radius + 4, 10 * invScale), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (seg.hasSidewalk && !seg.isDirt) {
        ctx.lineWidth = Math.max(seg.width + 5, 4.2 * invScale);
        ctx.strokeStyle = '#94a3b8';
        ctx.beginPath();
        seg.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
        ctx.stroke();
        if (seg.culDeSac) {
          ctx.fillStyle = '#94a3b8';
          ctx.beginPath();
          ctx.arc(seg.culDeSac.x, seg.culDeSac.z, Math.max(seg.culDeSac.radius + 2.5, 6 * invScale), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.lineWidth = Math.max(seg.width * 1.05, 2.8 * invScale);
      ctx.strokeStyle = seg.isDirt ? '#a8896c' : activeTab === 'ROADS' ? '#38bdf8' : '#78889c';
      ctx.beginPath();
      seg.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
      ctx.stroke();

      if (seg.culDeSac) {
        ctx.fillStyle = seg.isDirt ? '#a8896c' : activeTab === 'ROADS' ? '#38bdf8' : '#78889c';
        ctx.beginPath();
        ctx.arc(seg.culDeSac.x, seg.culDeSac.z, Math.max(seg.culDeSac.radius, 5 * invScale), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 8C. Live Draft Road Preview while Drawing
    if (activeTab === 'ROADS' && roadTool === 'DRAW' && draftPoints.length > 0) {
      const previewCtrl =
        effectiveCursorPoint &&
        (draftPoints.length === 0 ||
          Math.hypot(
            effectiveCursorPoint.x - draftPoints[draftPoints.length - 1].x,
            effectiveCursorPoint.z - draftPoints[draftPoints.length - 1].z
          ) > 1)
          ? [...draftPoints, effectiveCursorPoint]
          : draftPoints;
      const previewSmooth = evaluateSmoothRoadPoints(
        previewCtrl,
        draftRoadSettings.curveSmoothness
      );

      if (previewSmooth.length >= 2) {
        ctx.save();
        ctx.setLineDash([Math.max(6, 5 * invScale), Math.max(4, 3.5 * invScale)]);
        ctx.lineWidth = Math.max(draftRoadSettings.width, 3.2 * invScale);
        ctx.strokeStyle = draftRoadSettings.isDirt
          ? 'rgba(217, 169, 114, 0.82)'
          : 'rgba(52, 211, 153, 0.82)';
        ctx.beginPath();
        previewSmooth.forEach((p, i) =>
          i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)
        );
        ctx.stroke();
        ctx.restore();
      }

      if (draftRoadSettings.preset === 'CUL_DE_SAC' && previewCtrl.length >= 1) {
        const endPt = previewCtrl[previewCtrl.length - 1];
        ctx.save();
        ctx.fillStyle = 'rgba(52, 211, 153, 0.32)';
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 2 * invScale;
        ctx.beginPath();
        ctx.arc(endPt.x, endPt.z, draftRoadSettings.culDeSacRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      for (let i = 0; i < draftPoints.length; i++) {
        const pt = draftPoints[i];
        ctx.fillStyle = i === 0 ? '#fbbf24' : '#34d399';
        ctx.strokeStyle = '#090e1a';
        ctx.lineWidth = 1.8 * invScale;
        ctx.beginPath();
        ctx.arc(pt.x, pt.z, 5.2 * invScale, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 8D. Selected Custom Road Vertex Handles, Midpoint '+' Handles, & Whole-Road Move Handle
    if (activeTab === 'ROADS' && selectedRoad && roadTool === 'EDIT') {
      const pts = selectedRoad.controlPoints;

      ctx.save();
      ctx.setLineDash([4 * invScale, 4 * invScale]);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.4 * invScale;
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
      ctx.stroke();
      ctx.restore();

      for (let i = 0; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) * 0.5;
        const mz = (pts[i].z + pts[i + 1].z) * 0.5;
        ctx.fillStyle = 'rgba(14, 165, 233, 0.85)';
        ctx.strokeStyle = '#090e1a';
        ctx.lineWidth = 1.4 * invScale;
        ctx.beginPath();
        ctx.arc(mx, mz, 4.2 * invScale, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        ctx.fillStyle = i === pts.length - 1 && selectedRoad.preset === 'CUL_DE_SAC' ? '#fbbf24' : '#ffffff';
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 2.2 * invScale;
        ctx.beginPath();
        ctx.arc(p.x, p.z, 5.8 * invScale, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      const cent = getRoadCentroid(pts);
      ctx.fillStyle = moveWholeMode ? '#f59e0b' : 'rgba(245, 158, 11, 0.9)';
      ctx.strokeStyle = '#090e1a';
      ctx.lineWidth = 2 * invScale;
      const boxR = 6.5 * invScale;
      ctx.fillRect(cent.x - boxR, cent.z - boxR, boxR * 2, boxR * 2);
      ctx.strokeRect(cent.x - boxR, cent.z - boxR, boxR * 2, boxR * 2);
    }

    // 8E. Road Snap Indicator Ring
    if (activeTab === 'ROADS' && activeSnap) {
      ctx.save();
      ctx.strokeStyle = activeSnap.kind === 'ENDPOINT' ? '#22d3ee' : '#34d399';
      ctx.lineWidth = 2.4 * invScale;
      ctx.beginPath();
      ctx.arc(activeSnap.x, activeSnap.z, 10 * invScale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 9. Street labels when zoomed into neighborhood scale (spatially culled & deduplicated)
    if (zoom >= 3.5 || isEditing) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${Math.round(10.5 * invScale)}px "Inter", sans-serif`;
      const seenLabels = new Set<string>();
      let labelCount = 0;
      const maxLabelClass = zoom >= 6.0 ? 8 : 5;
      const labelCandidates = [
        ...compiledCustomSegments,
        ...baseRoadBBoxes
          .filter(
            (item) =>
              item.mc <= maxLabelClass &&
              item.maxX >= minVisX &&
              item.minX <= maxVisX &&
              item.maxZ >= minVisZ &&
              item.minZ <= maxVisZ
          )
          .map((item) => item.road),
      ];
      for (const r of labelCandidates) {
        if (labelCount >= 45) break;
        if (!r.isCustom && zoom < 3.5) continue;
        if (seenLabels.has(r.name)) continue;
        const midIdx = Math.floor(r.points.length / 2);
        const a = r.points[Math.max(0, midIdx - 1)];
        const b = r.points[Math.min(r.points.length - 1, midIdx)];
        if (!a || !b) continue;
        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        if (mx < minVisX || mx > maxVisX || mz < minVisZ || mz > maxVisZ) continue;
        seenLabels.add(r.name);
        labelCount++;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.fillText(r.name, mx + 1.5 * invScale, mz + 1.5 * invScale);
        ctx.fillStyle = r.isCustom ? '#7dd3fc' : r.isHighway ? '#fcd34d' : '#cbd5e1';
        ctx.fillText(r.name, mx, mz);
      }
    }

    // 10. Neighborhood & Regional Labels
    ctx.textAlign = 'center';
    if (zoom >= 2.2) {
      ctx.font = `700 ${Math.round(12 * invScale)}px "Barlow Condensed", sans-serif`;
      for (const nb of NEIGHBORHOOD_BOUNDARIES) {
        ctx.fillStyle = nb.color;
        ctx.fillText(nb.name, nb.labelX, nb.labelZ);
      }
    } else {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.58)';
      ctx.font = `700 ${Math.round(14 * invScale)}px "Barlow Condensed", sans-serif`;
      ctx.fillText('POINT DEFIANCE', GEO.pointDefiancePark.x, GEO.pointDefiancePark.z - 250);
      ctx.fillText('RUSTON WAY', GEO.rustonWayCenter.x - 100, GEO.rustonWayCenter.z - 250);
      ctx.fillText('BROWNS POINT', GEO.brownsPoint.x, GEO.brownsPoint.z - 320);
      ctx.fillText('PROCTOR', GEO.proctorDistrict.x, GEO.proctorDistrict.z);
      ctx.fillText('STADIUM', GEO.stadiumHigh.x, GEO.stadiumHigh.z - 220);
      ctx.fillText('DOWNTOWN', GEO.unionStation.x - 250, GEO.unionStation.z - 350);
      ctx.fillText('PORT OF TACOMA', GEO.portTacomaTerminal.x - 120, GEO.portTacomaTerminal.z - 80);
      ctx.fillText('EASTSIDE', GEO.eastsidePortland56th.x - 100, GEO.eastsidePortland56th.z - 800);
      ctx.fillText('MIDLAND', GEO.midlandPortland112th.x, GEO.midlandPortland112th.z + 420);
      ctx.fillText('6TH AVE', GEO.sixthAveStrip.x, GEO.sixthAveStrip.z);
      ctx.fillText('UNIVERSITY PLACE', GEO.universityPlace.x, GEO.universityPlace.z - 260);
      ctx.fillText('STEILACOOM', GEO.steilacoomTown.x, GEO.steilacoomTown.z - 260);
      ctx.fillText('SOUTH TACOMA', GEO.customs253.x + 350, GEO.customs253.z + 250);
      ctx.fillText('LAKEWOOD', GEO.lakewoodTowne.x - 300, GEO.lakewoodTowne.z);
      ctx.fillText('JBLM', GEO.jblmFreedomGate.x - 200, GEO.jblmFreedomGate.z + 550);
      ctx.fillText('PARKLAND / PLU', GEO.pluCampus.x + 120, GEO.pluCampus.z);
      ctx.fillText('SPANAWAY', GEO.spanaway176thPacific.x, GEO.spanaway176thPacific.z + 500);
    }

    // 11. Landmarks
    const lmRadius = (isEditing ? 5.2 : 7.5) * invScale;
    for (const lm of LANDMARKS) {
      const found = discoveredLandmarks.includes(lm.id);
      const isSelected = activeTab === 'ATLAS' && selectedLandmark?.id === lm.id;
      ctx.fillStyle = lm.kind === 'CUSTOMS_253' ? '#f59e0b' : found ? '#38bdf8' : '#94a3b8';
      ctx.beginPath();
      ctx.arc(lm.x, lm.z, isSelected ? lmRadius * 1.25 : lmRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isSelected ? '#ffffff' : '#0f172a';
      ctx.lineWidth = 2.2 * invScale;
      ctx.stroke();

      if (zoom >= 3.2 && activeTab === 'ATLAS') {
        ctx.font = `600 ${Math.round(10 * invScale)}px "Inter", sans-serif`;
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(lm.name, lm.x, lm.z - lmRadius * 1.6);
      }
    }

    // 12. Missions
    if (activeTab === 'ATLAS') {
      const mSize = 6.5 * invScale;
      for (const m of MISSIONS) {
        const done = completedMissions.includes(m.id);
        ctx.fillStyle = done ? '#10b981' : '#fbbf24';
        ctx.fillRect(m.startX - mSize, m.startZ - mSize, mSize * 2, mSize * 2);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.8 * invScale;
        ctx.strokeRect(m.startX - mSize, m.startZ - mSize, mSize * 2, mSize * 2);
      }
    }

    // 13. Active Police Cars
    for (const v of vehicles) {
      if (v.aiType === 'POLICE' && v.health > 5) {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(v.x, v.z, 5.2 * invScale, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.8 * invScale;
        ctx.stroke();
      }
    }

    // 14. Player Position + Heading Arrow
    ctx.save();
    ctx.translate(playerX, playerZ);
    ctx.rotate(playerAngle);
    const pR = 11 * invScale;
    ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
    ctx.beginPath();
    ctx.arc(0, 0, pR * 1.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2.8 * invScale;
    ctx.beginPath();
    ctx.moveTo(pR, 0);
    ctx.lineTo(-pR * 0.72, -pR * 0.68);
    ctx.lineTo(-pR * 0.35, 0);
    ctx.lineTo(-pR * 0.72, pR * 0.68);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }, [
    activeSnap,
    activeTab,
    baseRoadBBoxes,
    baseScale,
    buildingEdits.overrides,
    buildingTool,
    center,
    compiledCustomSegments,
    completedMissions,
    discoveredLandmarks,
    draftPoints,
    draftRoadSettings,
    effectiveCursorPoint,
    isEditing,
    moveWholeMode,
    placementPreview,
    playerAngle,
    playerX,
    playerZ,
    previewBuildingGrid,
    previewBuildings,
    roadTool,
    selectedBuilding,
    selectedBuildingId,
    selectedLandmark,
    selectedRoad,
    selectedRoadId,
    vehicles,
    worldH,
    worldW,
    zoom,
  ]);

  const pickCustomRoadAt = (wx: number, wz: number): CustomRoadDef | null => {
    const pickThresh = Math.max(18, 15 / (baseScale * zoom));
    let best: CustomRoadDef | null = null;
    let bestDist = Infinity;

    for (let i = 0; i < customRoads.length; i++) {
      const def = customRoads[i];
      const seg = compiledCustomSegments[i];
      if (!seg) continue;
      let d = distToPolyline(wx, wz, seg.points) - seg.width * 0.5;
      if (seg.culDeSac) {
        const cd = Math.hypot(wx - seg.culDeSac.x, wz - seg.culDeSac.z) - seg.culDeSac.radius;
        d = Math.min(d, cd);
      }
      if (d <= pickThresh && d < bestDist) {
        bestDist = d;
        best = def;
      }
    }
    return best;
  };

  const pickBuildingAt = (wx: number, wz: number): Building | null => {
    const pad = Math.max(4, 8 / (baseScale * zoom));
    const nearby = getNearbyBuildings(previewBuildingGrid, wx, wz, pad + 130);
    // Search reverse so user-added buildings take priority over overlapping ones
    for (let i = nearby.length - 1; i >= 0; i--) {
      const b = nearby[i];
      if (pointInBuildingOBB(wx, wz, b, pad)) {
        return b;
      }
    }
    return null;
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget;
    const wPt = screenToWorld(e.clientX, e.clientY, canvas);
    const effScale = baseScale * zoom;
    const handlePickR = Math.max(10, 13 / effScale);

    // Pan always on right/middle click, Space+drag, Atlas mode, or PAN tool
    const isPanTool =
      activeTab === 'ATLAS' ||
      (activeTab === 'ROADS' && roadTool === 'PAN') ||
      (activeTab === 'BUILDINGS' && buildingTool === 'PAN');

    if (isPanTool || e.button === 1 || e.button === 2 || spacePanHeld) {
      dragOpRef.current = {
        kind: 'PAN',
        lastClientX: e.clientX,
        lastClientY: e.clientY,
        didMove: false,
      };
      return;
    }

    if (e.button !== 0) return;

    // Road Editor mouse down
    if (activeTab === 'ROADS' && roadTool === 'EDIT') {
      if (selectedRoad) {
        const cent = getRoadCentroid(selectedRoad.controlPoints);
        const moveWholeHit =
          Math.hypot(wPt.x - cent.x, wPt.z - cent.z) <= handlePickR * 1.15;

        if (moveWholeMode || e.shiftKey || moveWholeHit) {
          const roadDist = distToPolyline(
            wPt.x,
            wPt.z,
            evaluateSmoothRoadPoints(selectedRoad.controlPoints, selectedRoad.curveSmoothness)
          );
          if (moveWholeHit || roadDist <= Math.max(handlePickR, selectedRoad.width)) {
            dragOpRef.current = {
              kind: 'MOVE_ROAD',
              roadId: selectedRoad.id,
              startWX: wPt.x,
              startWZ: wPt.z,
              origPoints: selectedRoad.controlPoints.map((p) => ({ ...p })),
            };
            suppressNextClickRef.current = true;
            return;
          }
        }

        for (let i = 0; i < selectedRoad.controlPoints.length; i++) {
          const vp = selectedRoad.controlPoints[i];
          if (Math.hypot(wPt.x - vp.x, wPt.z - vp.z) <= handlePickR) {
            dragOpRef.current = {
              kind: 'VERTEX',
              roadId: selectedRoad.id,
              ptIdx: i,
            };
            suppressNextClickRef.current = true;
            return;
          }
        }

        const ins = closestControlSegmentForInsert(wPt.x, wPt.z, selectedRoad.controlPoints);
        if (ins && ins.dist <= handlePickR * 0.9) {
          const updatedPts = [...selectedRoad.controlPoints];
          updatedPts.splice(ins.insertIdx, 0, { x: ins.x, z: ins.z });
          setCustomRoads((prev) =>
            prev.map((r) =>
              r.id === selectedRoad.id ? { ...r, controlPoints: updatedPts } : r
            )
          );
          setRoadsDirty(true);
          setSavedFeedback(false);
          dragOpRef.current = {
            kind: 'VERTEX',
            roadId: selectedRoad.id,
            ptIdx: ins.insertIdx,
          };
          suppressNextClickRef.current = true;
          showTempStatus('Inserted curve point.');
          return;
        }
      }

      const clickedCustom = pickCustomRoadAt(wPt.x, wPt.z);
      if (clickedCustom) {
        setSelectedRoadId(clickedCustom.id);
        suppressNextClickRef.current = true;
        return;
      }

      const baseSnap = snapPointToRoadNetwork(
        wPt.x,
        wPt.z,
        getNearbyRoads(wPt.x, wPt.z, handlePickR * 1.4 + 90).filter((r) => !r.isCustom),
        handlePickR * 1.4
      );
      if (baseSnap) {
        showTempStatus(`"${baseSnap.roadName}" is a protected Tacoma road.`);
      } else {
        setSelectedRoadId(null);
      }
      return;
    }

    // Building Editor mouse down (EDIT tool)
    if (activeTab === 'BUILDINGS' && buildingTool === 'EDIT') {
      // 1. Check 4 corner resize handles of selected editable building
      if (selectedBuilding && !PROTECTED_HERO_BUILDING_IDS.has(selectedBuilding.id)) {
        const corners = getBuildingCorners(selectedBuilding);
        for (const c of corners) {
          if (Math.hypot(wPt.x - c.x, wPt.z - c.z) <= handlePickR) {
            dragOpRef.current = {
              kind: 'RESIZE_BUILDING',
              buildingId: selectedBuilding.id,
              isCustom: Boolean(selectedBuilding.isCustom),
              corner: c.corner,
              origX: selectedBuilding.x,
              origZ: selectedBuilding.z,
              origW: selectedBuilding.w,
              origD: selectedBuilding.d,
            };
            suppressNextClickRef.current = true;
            return;
          }
        }

        // Check inside selected building box to start moving
        if (pointInBuildingOBB(wPt.x, wPt.z, selectedBuilding)) {
          dragOpRef.current = {
            kind: 'MOVE_BUILDING',
            buildingId: selectedBuilding.id,
            isCustom: Boolean(selectedBuilding.isCustom),
            startWX: wPt.x,
            startWZ: wPt.z,
            origX: selectedBuilding.x,
            origZ: selectedBuilding.z,
            origW: selectedBuilding.w,
            origD: selectedBuilding.d,
          };
          suppressNextClickRef.current = true;
          return;
        }
      }

      // 2. Pick another building & immediately allow move drag
      const clickedB = pickBuildingAt(wPt.x, wPt.z);
      if (clickedB) {
        setSelectedBuildingId(clickedB.id);
        if (PROTECTED_HERO_BUILDING_IDS.has(clickedB.id)) {
          showTempStatus(
            `"${clickedB.label ?? 'Landmark'}" is a protected 3D Tacoma landmark.`
          );
        } else {
          dragOpRef.current = {
            kind: 'MOVE_BUILDING',
            buildingId: clickedB.id,
            isCustom: Boolean(clickedB.isCustom),
            startWX: wPt.x,
            startWZ: wPt.z,
            origX: clickedB.x,
            origZ: clickedB.z,
            origW: clickedB.w,
            origD: clickedB.d,
          };
        }
        suppressNextClickRef.current = true;
      } else {
        setSelectedBuildingId(null);
      }
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget;
    const wPt = screenToWorld(e.clientX, e.clientY, canvas);
    if (isEditing) {
      setCursorWorld(wPt);
    }

    const op = dragOpRef.current;
    if (op.kind === 'PAN') {
      const dx = e.clientX - op.lastClientX;
      const dy = e.clientY - op.lastClientY;
      if (Math.hypot(dx, dy) > 2) op.didMove = true;
      op.lastClientX = e.clientX;
      op.lastClientY = e.clientY;
      const rect = canvas.getBoundingClientRect();
      const effScale = baseScale * zoom * (rect.width / mapW);
      setCenter((prev) => ({
        x: Math.max(WORLD_MIN_X, Math.min(WORLD_MAX_X, prev.x - dx / effScale)),
        z: Math.max(WORLD_MIN_Z, Math.min(WORLD_MAX_Z, prev.z - dy / effScale)),
      }));
    } else if (op.kind === 'VERTEX') {
      const snapped = snapEnabled
        ? snapPointToRoadNetwork(
            wPt.x,
            wPt.z,
            [
              ...getNearbyRoads(wPt.x, wPt.z, snapRadiusMeters + 90).filter((r) => !r.isCustom),
              ...compiledCustomSegments,
            ],
            snapRadiusMeters,
            op.roadId
          )
        : null;
      const nx = snapped ? snapped.x : wPt.x;
      const nz = snapped ? snapped.z : wPt.z;
      setCustomRoads((prev) =>
        prev.map((r) => {
          if (r.id !== op.roadId) return r;
          const pts = r.controlPoints.map((p, idx) =>
            idx === op.ptIdx ? { x: nx, z: nz } : p
          );
          return { ...r, controlPoints: pts };
        })
      );
      setRoadsDirty(true);
      setSavedFeedback(false);
    } else if (op.kind === 'MOVE_ROAD') {
      const dx = wPt.x - op.startWX;
      const dz = wPt.z - op.startWZ;
      setCustomRoads((prev) =>
        prev.map((r) => {
          if (r.id !== op.roadId) return r;
          return {
            ...r,
            controlPoints: op.origPoints.map((p) => ({
              x: Math.max(WORLD_MIN_X + 100, Math.min(WORLD_MAX_X - 100, p.x + dx)),
              z: Math.max(WORLD_MIN_Z + 100, Math.min(WORLD_MAX_Z - 100, p.z + dz)),
            })),
          };
        })
      );
      setRoadsDirty(true);
      setSavedFeedback(false);
    } else if (op.kind === 'MOVE_BUILDING') {
      const rawX = clampVal(op.origX + (wPt.x - op.startWX), WORLD_MIN_X + 100, WORLD_MAX_X - 100 - op.origW);
      const rawZ = clampVal(op.origZ + (wPt.z - op.startWZ), WORLD_MIN_Z + 100, WORLD_MAX_Z - 100 - op.origD);
      let nx = rawX;
      let nz = rawZ;
      if (buildingSnapEnabled) {
        const nearbyB = getNearbyBuildings(
          previewBuildingGrid,
          rawX + op.origW * 0.5,
          rawZ + op.origD * 0.5,
          Math.max(op.origW, op.origD) + 140
        );
        const snapped = snapBuildingToNeighbors(
          rawX,
          rawZ,
          op.origW,
          op.origD,
          nearbyB,
          op.buildingId,
          Math.max(7, snapRadiusMeters * 0.65)
        );
        nx = snapped.x;
        nz = snapped.z;
      }
      patchBuildingById(op.buildingId, op.isCustom, {
        x: Math.round(nx * 10) / 10,
        z: Math.round(nz * 10) / 10,
      });
    } else if (op.kind === 'RESIZE_BUILDING') {
      const minSize = 6;
      const maxSize = 220;
      const origRight = op.origX + op.origW;
      const origBottom = op.origZ + op.origD;
      let nx = op.origX;
      let nz = op.origZ;
      let nw = op.origW;
      let nd = op.origD;

      if (op.corner === 'SE') {
        nw = clampVal(wPt.x - op.origX, minSize, maxSize);
        nd = clampVal(wPt.z - op.origZ, minSize, maxSize);
      } else if (op.corner === 'NE') {
        nw = clampVal(wPt.x - op.origX, minSize, maxSize);
        const newTop = clampVal(wPt.z, origBottom - maxSize, origBottom - minSize);
        nz = newTop;
        nd = origBottom - newTop;
      } else if (op.corner === 'SW') {
        const newLeft = clampVal(wPt.x, origRight - maxSize, origRight - minSize);
        nx = newLeft;
        nw = origRight - newLeft;
        nd = clampVal(wPt.z - op.origZ, minSize, maxSize);
      } else {
        // NW
        const newLeft = clampVal(wPt.x, origRight - maxSize, origRight - minSize);
        const newTop = clampVal(wPt.z, origBottom - maxSize, origBottom - minSize);
        nx = newLeft;
        nz = newTop;
        nw = origRight - newLeft;
        nd = origBottom - newTop;
      }

      patchBuildingById(op.buildingId, op.isCustom, {
        x: Math.round(nx * 10) / 10,
        z: Math.round(nz * 10) / 10,
        w: Math.round(nw * 10) / 10,
        d: Math.round(nd * 10) / 10,
      });
    }
  };

  const handleMouseUp = () => {
    const op = dragOpRef.current;
    if (op.kind === 'PAN' && op.didMove) {
      suppressNextClickRef.current = true;
    }
    dragOpRef.current = { kind: 'NONE' };
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.22 : 0.82;
    setZoom((z) => Math.max(1.0, Math.min(18.0, z * factor)));
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isEditing) return;
    e.preventDefault();
    if (activeTab === 'ROADS' && roadTool === 'EDIT' && selectedRoad && selectedRoad.controlPoints.length > 2) {
      const wPt = screenToWorld(e.clientX, e.clientY, e.currentTarget);
      const handlePickR = Math.max(12, 13 / (baseScale * zoom));
      for (let i = 0; i < selectedRoad.controlPoints.length; i++) {
        const vp = selectedRoad.controlPoints[i];
        if (Math.hypot(wPt.x - vp.x, wPt.z - vp.z) <= handlePickR) {
          setCustomRoads((prev) =>
            prev.map((r) =>
              r.id === selectedRoad.id
                ? { ...r, controlPoints: r.controlPoints.filter((_, idx) => idx !== i) }
                : r
            )
          );
          setRoadsDirty(true);
          setSavedFeedback(false);
          showTempStatus('Removed curve vertex.');
          return;
        }
      }
    }
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }

    const wPt = screenToWorld(e.clientX, e.clientY, e.currentTarget);

    if (activeTab === 'ROADS') {
      if (roadTool === 'DRAW') {
        const snapped = snapEnabled
          ? snapPointToRoadNetwork(
              wPt.x,
              wPt.z,
              [
                ...getNearbyRoads(wPt.x, wPt.z, snapRadiusMeters + 90).filter((r) => !r.isCustom),
                ...compiledCustomSegments,
              ],
              snapRadiusMeters
            )
          : null;
        const pt = snapped ? { x: snapped.x, z: snapped.z } : wPt;
        setDraftPoints((prev) => {
          const last = prev[prev.length - 1];
          if (last && Math.hypot(pt.x - last.x, pt.z - last.z) < 4) {
            return prev;
          }
          return [...prev, pt];
        });
        if (snapped) {
          showTempStatus(`Connected to ${snapped.roadName}`);
        }
        return;
      }

      if (roadTool === 'DELETE') {
        const clickedCustom = pickCustomRoadAt(wPt.x, wPt.z);
        if (clickedCustom) {
          setCustomRoads((prev) => prev.filter((r) => r.id !== clickedCustom.id));
          if (selectedRoadId === clickedCustom.id) setSelectedRoadId(null);
          setRoadsDirty(true);
          setSavedFeedback(false);
          showTempStatus(`Deleted "${clickedCustom.name}".`);
        } else {
          const delThresh = Math.max(18, 16 / (baseScale * zoom));
          const baseSnap = snapPointToRoadNetwork(
            wPt.x,
            wPt.z,
            getNearbyRoads(wPt.x, wPt.z, delThresh + 90).filter((r) => !r.isCustom),
            delThresh
          );
          if (baseSnap) {
            showTempStatus(`Cannot delete protected Tacoma road (${baseSnap.roadName}).`);
          }
        }
        return;
      }
      return;
    }

    if (activeTab === 'BUILDINGS') {
      if (buildingTool === 'PLACE') {
        const nextIdx = buildingEdits.added.length + 1;
        const px = placementPreview
          ? placementPreview.x
          : Math.round((wPt.x - draftBuildingSettings.w * 0.5) * 10) / 10;
        const pz = placementPreview
          ? placementPreview.z
          : Math.round((wPt.z - draftBuildingSettings.d * 0.5) * 10) / 10;
        const presetLabel =
          BUILDING_STYLE_LABELS.find((s) => s.id === draftBuildingSettings.style)?.label ?? 'Building';
        const label = draftBuildingSettings.label.trim() || `${presetLabel} #${nextIdx}`;

        const newB: CustomBuildingDef = {
          id: `cb_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
          x: clampVal(px, WORLD_MIN_X + 100, WORLD_MAX_X - 100 - draftBuildingSettings.w),
          z: clampVal(pz, WORLD_MIN_Z + 100, WORLD_MAX_Z - 100 - draftBuildingSettings.d),
          w: draftBuildingSettings.w,
          d: draftBuildingSettings.d,
          height: draftBuildingSettings.height,
          wallColor: draftBuildingSettings.wallColor,
          roofColor: draftBuildingSettings.roofColor,
          style: draftBuildingSettings.style === 'DOME' ? 'COMMERCIAL' : draftBuildingSettings.style,
          label,
          createdAt: Date.now(),
        };

        setBuildingEdits((prev) => ({
          ...prev,
          added: [...prev.added, newB],
        }));
        setSelectedBuildingId(newB.id);
        setDraftBuildingSettings((prev) => ({ ...prev, label: '' }));
        setBuildingsDirty(true);
        setSavedFeedback(false);
        showTempStatus(`Placed "${label}". Click Save & Apply to build in 3D.`);
        return;
      }

      if (buildingTool === 'DELETE') {
        const clickedB = pickBuildingAt(wPt.x, wPt.z);
        if (clickedB) {
          deleteBuildingById(clickedB);
        }
        return;
      }
      return;
    }

    // Atlas View: select landmarks / missions
    const pickRadius = Math.max(240, 1400 / zoom);
    let closestLm: Landmark | null = null;
    let bestLmDist = pickRadius;
    for (const lm of LANDMARKS) {
      const d = Math.hypot(wPt.x - lm.x, wPt.z - lm.z);
      if (d < bestLmDist) {
        bestLmDist = d;
        closestLm = lm;
      }
    }

    let closestM: MissionDef | null = null;
    let bestMDist = pickRadius * 0.9;
    for (const m of MISSIONS) {
      const d = Math.hypot(wPt.x - m.startX, wPt.z - m.startZ);
      if (d < bestMDist) {
        bestMDist = d;
        closestM = m;
      }
    }

    if (closestM && bestMDist < bestLmDist) {
      setSelectedMission(closestM);
      setSelectedLandmark(null);
    } else if (closestLm) {
      setSelectedLandmark(closestLm);
      setSelectedMission(null);
    }
  };

  const handleCanvasDoubleClick = () => {
    if (activeTab === 'ROADS' && roadTool === 'DRAW' && draftPoints.length >= 2) {
      finishDraftRoad();
    }
  };

  const canvasCursorClass = isEditing
    ? spacePanHeld ||
      (activeTab === 'ROADS' && roadTool === 'PAN') ||
      (activeTab === 'BUILDINGS' && buildingTool === 'PAN')
      ? 'cursor-grab active:cursor-grabbing'
      : (activeTab === 'ROADS' && roadTool === 'DRAW') ||
        (activeTab === 'BUILDINGS' && buildingTool === 'PLACE')
      ? 'cursor-crosshair'
      : (activeTab === 'ROADS' && roadTool === 'DELETE') ||
        (activeTab === 'BUILDINGS' && buildingTool === 'DELETE')
      ? 'cursor-pointer'
      : 'cursor-default'
    : 'cursor-grab active:cursor-grabbing';

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/92 p-2 sm:p-4">
      <div className="flex flex-col md:flex-row bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl overflow-hidden max-w-6xl w-full max-h-[94vh]">
        {/* Left: Interactive Canvas & View/Editor Toolbar */}
        <div className="p-3 sm:p-4 bg-slate-950/85 flex flex-col items-center justify-center border-b md:border-b-0 md:border-r border-slate-800 gap-2">
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            {/* Mode Tabs: Atlas View | Road Editor | Building Editor */}
            <div className="flex items-center bg-slate-900 border border-slate-700/80 rounded-lg p-0.5">
              <button
                onClick={() => setActiveTab('ATLAS')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                  activeTab === 'ATLAS'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Atlas
              </button>
              <button
                onClick={() => {
                  setActiveTab('ROADS');
                  setZoom((z) => Math.max(z, 6.5));
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer flex items-center gap-1 transition-colors ${
                  activeTab === 'ROADS'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Wrench className="w-3.5 h-3.5" />
                Roads
                {customRoads.length > 0 && (
                  <span
                    className={`px-1.5 rounded-full text-[10px] font-bold ${
                      activeTab === 'ROADS'
                        ? 'bg-slate-950/25 text-slate-950'
                        : 'bg-sky-500/20 text-sky-300'
                    }`}
                  >
                    {customRoads.length}
                  </span>
                )}
              </button>
              <button
                onClick={() => {
                  setActiveTab('BUILDINGS');
                  setZoom((z) => Math.max(z, 7.5));
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer flex items-center gap-1 transition-colors ${
                  activeTab === 'BUILDINGS'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                Buildings
                {totalBuildingModsCount > 0 && (
                  <span
                    className={`px-1.5 rounded-full text-[10px] font-bold ${
                      activeTab === 'BUILDINGS'
                        ? 'bg-slate-950/25 text-slate-950'
                        : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    {totalBuildingModsCount}
                  </span>
                )}
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => applyPreset('LOCAL')}
                className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer flex items-center gap-1 ${
                  viewMode === 'LOCAL'
                    ? 'bg-slate-700 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
                title="Center on player"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                Me
              </button>
              <button
                onClick={() => applyPreset('STADIUM_DT')}
                className="px-2 py-1 rounded text-[11px] font-medium cursor-pointer bg-slate-800 text-slate-300 hover:bg-slate-700"
              >
                Downtown
              </button>
              <button
                onClick={() => applyPreset('CORRIDOR')}
                className="px-2 py-1 rounded text-[11px] font-medium cursor-pointer bg-slate-800 text-slate-300 hover:bg-slate-700"
              >
                Full Map
              </button>
              <button
                onClick={() => setZoom((z) => Math.max(1.0, z * 0.78))}
                className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer ml-1"
                aria-label="Zoom out"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono-tabular text-[11px] text-slate-300 w-10 text-center">
                {zoom.toFixed(1)}x
              </span>
              <button
                onClick={() => setZoom((z) => Math.min(18.0, z * 1.28))}
                className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                aria-label="Zoom in"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Road Editor Action Toolbar */}
          {activeTab === 'ROADS' && (
            <div className="w-full flex flex-wrap items-center justify-between gap-1.5 bg-slate-900/90 border border-slate-800 rounded-lg px-2 py-1.5">
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setRoadTool('DRAW')}
                  className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                    roadTool === 'DRAW'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Draw Road
                </button>
                <button
                  onClick={() => {
                    setRoadTool('EDIT');
                    setDraftPoints([]);
                  }}
                  className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                    roadTool === 'EDIT'
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <MousePointer className="w-3.5 h-3.5" />
                  Edit / Move
                </button>
                <button
                  onClick={() => {
                    setRoadTool('DELETE');
                    setDraftPoints([]);
                  }}
                  className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                    roadTool === 'DELETE'
                      ? 'bg-red-500 text-white'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
                <button
                  onClick={() => setRoadTool('PAN')}
                  className={`px-2 py-1 rounded text-xs font-medium flex items-center gap-1 cursor-pointer ${
                    roadTool === 'PAN'
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                  title="Left-drag to pan (or right-drag / Space+drag anytime)"
                >
                  <Hand className="w-3.5 h-3.5" />
                  Pan
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setSnapEnabled((s) => !s)}
                  className={`px-2 py-1 rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer border ${
                    snapEnabled
                      ? 'bg-cyan-500/20 border-cyan-500/60 text-cyan-300'
                      : 'bg-slate-800 border-slate-700 text-slate-400'
                  }`}
                  title="Snap new points & intersections onto existing roads"
                >
                  <Magnet className="w-3 h-3" />
                  Snap {snapEnabled ? 'ON' : 'OFF'}
                </button>

                {roadTool === 'DRAW' && draftPoints.length > 0 && (
                  <>
                    <button
                      onClick={() => setDraftPoints((p) => p.slice(0, -1))}
                      className="px-2 py-1 rounded text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1 cursor-pointer"
                      title="Undo last point (Backspace)"
                    >
                      <Undo2 className="w-3 h-3" />
                      Undo
                    </button>
                    <button
                      onClick={finishDraftRoad}
                      disabled={draftPoints.length < 2}
                      className={`px-2.5 py-1 rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                        draftPoints.length >= 2
                          ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                      Finish ({draftPoints.length})
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Building Editor Action Toolbar */}
          {activeTab === 'BUILDINGS' && (
            <div className="w-full flex flex-wrap items-center justify-between gap-1.5 bg-slate-900/90 border border-slate-800 rounded-lg px-2 py-1.5">
              <div className="flex items-center gap-1">
                <button
                  onClick={() => {
                    setBuildingTool('PLACE');
                    setSelectedBuildingId(null);
                  }}
                  className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                    buildingTool === 'PLACE'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Place Building
                </button>
                <button
                  onClick={() => setBuildingTool('EDIT')}
                  className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                    buildingTool === 'EDIT'
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <MousePointer className="w-3.5 h-3.5" />
                  Edit / Resize
                </button>
                <button
                  onClick={() => setBuildingTool('DELETE')}
                  className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                    buildingTool === 'DELETE'
                      ? 'bg-red-500 text-white'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
                <button
                  onClick={() => setBuildingTool('PAN')}
                  className={`px-2 py-1 rounded text-xs font-medium flex items-center gap-1 cursor-pointer ${
                    buildingTool === 'PAN'
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                  title="Left-drag to pan (or right-drag / Space+drag anytime)"
                >
                  <Hand className="w-3.5 h-3.5" />
                  Pan
                </button>
              </div>

              <button
                onClick={() => setBuildingSnapEnabled((s) => !s)}
                className={`px-2 py-1 rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer border ${
                  buildingSnapEnabled
                    ? 'bg-cyan-500/20 border-cyan-500/60 text-cyan-300'
                    : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}
                title="Align buildings flush with nearby blocks"
              >
                <Magnet className="w-3 h-3" />
                Align {buildingSnapEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          )}

          <div className="relative">
            <canvas
              ref={canvasRef}
              width={mapW}
              height={mapH}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={() => {
                handleMouseUp();
                setCursorWorld(null);
              }}
              onWheel={handleWheel}
              onClick={handleCanvasClick}
              onDoubleClick={handleCanvasDoubleClick}
              onContextMenu={handleContextMenu}
              className={`rounded-lg border border-slate-800 max-h-[68vh] w-auto select-none ${canvasCursorClass}`}
            />
            {isEditing && (editorStatus || activeSnap || placementPreview?.snapped) && (
              <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
                {editorStatus ? (
                  <span className="bg-slate-950/92 border border-sky-500/40 text-sky-200 text-[11px] font-medium px-2.5 py-1 rounded shadow">
                    {editorStatus}
                  </span>
                ) : (
                  <span />
                )}
                {activeTab === 'ROADS' && activeSnap && (
                  <span className="bg-slate-950/92 border border-cyan-400/60 text-cyan-300 text-[11px] font-semibold px-2.5 py-1 rounded shadow">
                    Snap: {activeSnap.roadName}
                  </span>
                )}
                {activeTab === 'BUILDINGS' && placementPreview?.snapped && (
                  <span className="bg-slate-950/92 border border-cyan-400/60 text-cyan-300 text-[11px] font-semibold px-2.5 py-1 rounded shadow">
                    Aligned to neighbor
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Panel: Atlas Details OR Road Editor OR Building Editor Inspector */}
        <div className="flex-1 p-4 sm:p-5 flex flex-col justify-between overflow-y-auto min-w-[300px]">
          <div>
            <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-800">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-white">
                  {activeTab === 'ROADS'
                    ? 'Tacoma Road Editor'
                    : activeTab === 'BUILDINGS'
                    ? 'Tacoma Building Editor'
                    : 'Tacoma & South Sound Atlas'}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Now at <span className="text-amber-300 font-medium">{playerLoc.district}</span> ({playerLoc.street}) · Elev{' '}
                  <span className="font-mono-tabular text-sky-300">{Math.round(playerElevM)}m</span>
                </p>
              </div>
              <button
                onClick={handleRequestClose}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
                aria-label="Close map"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {confirmClosePrompt && (
              <div className="mt-3 p-3 rounded-lg bg-amber-500/15 border border-amber-500/50 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-amber-200 font-medium">
                  You have unsaved map edits. Save before closing?
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => {
                      handleSaveChanges();
                      onClose();
                    }}
                    className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer"
                  >
                    Save & Close
                  </button>
                  <button
                    onClick={() => {
                      handleRevertChanges();
                      onClose();
                    }}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
                  >
                    Discard
                  </button>
                  <button
                    onClick={() => setConfirmClosePrompt(false)}
                    className="px-2 py-1 rounded text-slate-400 hover:text-white text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* ROAD EDITOR INSPECTOR */}
            {activeTab === 'ROADS' && (
              <div className="mt-3 space-y-3.5">
                <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800 text-[11px] text-slate-300 leading-relaxed">
                  {roadTool === 'DRAW' && (
                    <span>
                      <strong className="text-emerald-400">Draw:</strong> Click points on the map to trace a road (snaps to intersections). Double-click or press <kbd className="px-1 bg-slate-800 rounded">Enter</kbd> to finish. Right-drag to pan.
                    </span>
                  )}
                  {roadTool === 'EDIT' && (
                    <span>
                      <strong className="text-sky-400">Edit / Move:</strong> Click a custom road to select it. Drag white handles to bend or connect, click blue dots to insert points, or drag the amber square to move the whole road.
                    </span>
                  )}
                  {roadTool === 'DELETE' && (
                    <span>
                      <strong className="text-red-400">Delete:</strong> Click any user-created road to remove it. Existing Tacoma highways & streets stay protected.
                    </span>
                  )}
                  {roadTool === 'PAN' && (
                    <span>
                      <strong className="text-amber-400">Pan:</strong> Drag the map to explore Tacoma, or scroll to zoom in to neighborhood street detail.
                    </span>
                  )}
                </div>

                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    {selectedRoad && roadTool === 'EDIT' ? 'Selected Road Type' : 'Road Type Preset'}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {CUSTOM_ROAD_PRESETS.map((p) => {
                      const active = activeRoadPropSource.preset === p.id;
                      return (
                        <button
                          key={p.id}
                          onClick={() => handleSelectRoadPreset(p.id)}
                          className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-sky-500/20 border-sky-400 text-white'
                              : 'bg-slate-800/60 border-slate-700/70 text-slate-300 hover:bg-slate-800'
                          }`}
                          title={p.shortDesc}
                        >
                          <div className="text-xs font-semibold leading-tight">{p.label}</div>
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {p.width}m · {p.isDirt ? 'Dirt' : p.hasSidewalk ? 'Curbs' : 'No curbs'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-800/50 border border-slate-700/70 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      {selectedRoad && (roadTool === 'EDIT' || draftPoints.length === 0)
                        ? `Editing: ${selectedRoad.name}`
                        : 'New Road Settings'}
                    </span>
                    {selectedRoad && (roadTool === 'EDIT' || draftPoints.length === 0) && (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => setMoveWholeMode((m) => !m)}
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                            moveWholeMode
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
                          }`}
                          title="Drag anywhere on the selected road to move the whole road"
                        >
                          <Move className="w-3 h-3" />
                          Move Road
                        </button>
                        <button
                          onClick={handleDuplicateSelectedRoad}
                          className="p-1 rounded bg-slate-700 hover:bg-slate-600 text-slate-200 cursor-pointer"
                          title="Duplicate road"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            setCustomRoads((prev) => prev.filter((r) => r.id !== selectedRoad.id));
                            setSelectedRoadId(null);
                            setRoadsDirty(true);
                            setSavedFeedback(false);
                          }}
                          className="p-1 rounded bg-red-500/20 hover:bg-red-500 text-red-300 hover:text-white cursor-pointer"
                          title="Delete selected road"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Road Name</label>
                    <input
                      type="text"
                      value={activeRoadPropSource.name}
                      onChange={(e) => updateSelectedOrDraftRoad({ name: e.target.value })}
                      placeholder="e.g. N Cedar Ct, Harbor Alley..."
                      className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                        <span>Road Width</span>
                        <span className="font-mono-tabular text-sky-300">
                          {activeRoadPropSource.width.toFixed(1)}m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={6}
                        max={22}
                        step={0.5}
                        value={activeRoadPropSource.width}
                        onChange={(e) =>
                          updateSelectedOrDraftRoad({ width: parseFloat(e.target.value) })
                        }
                        className="w-full accent-sky-400 cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                        <span>Curve Smoothness</span>
                        <span className="font-mono-tabular text-sky-300">
                          {Math.round(activeRoadPropSource.curveSmoothness * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={activeRoadPropSource.curveSmoothness}
                        onChange={(e) =>
                          updateSelectedOrDraftRoad({
                            curveSmoothness: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-sky-400 cursor-pointer"
                      />
                    </div>
                  </div>

                  {activeRoadPropSource.preset === 'CUL_DE_SAC' && (
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                        <span>Cul-de-sac Turnaround Radius</span>
                        <span className="font-mono-tabular text-amber-300">
                          {(activeRoadPropSource.culDeSacRadius ?? 16).toFixed(0)}m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={26}
                        step={1}
                        value={activeRoadPropSource.culDeSacRadius ?? 16}
                        onChange={(e) =>
                          updateSelectedOrDraftRoad({
                            culDeSacRadius: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-amber-400 cursor-pointer"
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activeRoadPropSource.hasSidewalk && !activeRoadPropSource.isDirt}
                        disabled={activeRoadPropSource.isDirt}
                        onChange={(e) =>
                          updateSelectedOrDraftRoad({ hasSidewalk: e.target.checked })
                        }
                        className="accent-sky-400 cursor-pointer"
                      />
                      Sidewalks & Curbs
                    </label>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">Speed</span>
                      <select
                        value={activeRoadPropSource.speedLimitMph}
                        onChange={(e) =>
                          updateSelectedOrDraftRoad({ speedLimitMph: Number(e.target.value) })
                        }
                        className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-xs text-slate-200"
                      >
                        <option value={15}>15 mph</option>
                        <option value={20}>20 mph</option>
                        <option value={25}>25 mph</option>
                        <option value={35}>35 mph</option>
                        <option value={45}>45 mph</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    <span>Your Custom Roads ({customRoads.length})</span>
                    {customRoads.length > 0 && (
                      <button
                        onClick={handleClearAllRoads}
                        className={`text-[11px] font-semibold cursor-pointer ${
                          confirmClearAllRoads
                            ? 'text-red-400 underline'
                            : 'text-slate-400 hover:text-red-300'
                        }`}
                      >
                        {confirmClearAllRoads ? 'Click again to Clear All' : 'Clear All'}
                      </button>
                    )}
                  </div>

                  {customRoads.length === 0 ? (
                    <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800 text-xs text-slate-400 text-center">
                      No custom roads yet. Click points on the map to draw your first street or cul-de-sac!
                    </div>
                  ) : (
                    <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                      {customRoads.map((r) => {
                        const isSel = r.id === selectedRoadId;
                        const c = getRoadCentroid(r.controlPoints);
                        return (
                          <div
                            key={r.id}
                            onClick={() => {
                              setSelectedRoadId(r.id);
                              setRoadTool('EDIT');
                              setCenter({ x: c.x, z: c.z });
                              setZoom((z) => Math.max(z, 6.5));
                            }}
                            className={`flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
                              isSel
                                ? 'bg-sky-500/20 border border-sky-400/60 text-white'
                                : 'bg-slate-800/50 hover:bg-slate-800 text-slate-300 border border-transparent'
                            }`}
                          >
                            <div className="truncate">
                              <span className="font-semibold">{r.name}</span>
                              <span className="text-[10px] text-slate-400 ml-2">
                                {r.preset === 'CUL_DE_SAC' ? 'Cul-de-sac' : r.isDirt ? 'Dirt' : `${r.width}m`} · {r.controlPoints.length} pts
                              </span>
                            </div>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setCustomRoads((prev) => prev.filter((item) => item.id !== r.id));
                                if (selectedRoadId === r.id) setSelectedRoadId(null);
                                setRoadsDirty(true);
                                setSavedFeedback(false);
                              }}
                              className="p-1 text-slate-400 hover:text-red-400 cursor-pointer"
                              title="Delete road"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* BUILDING EDITOR INSPECTOR */}
            {activeTab === 'BUILDINGS' && (
              <div className="mt-3 space-y-3">
                <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800 text-[11px] text-slate-300 leading-relaxed">
                  {buildingTool === 'PLACE' && (
                    <span>
                      <strong className="text-emerald-400">Place:</strong> Pick a preset below and click anywhere on the map to place a building (snaps neatly beside neighbors). Right-drag to pan.
                    </span>
                  )}
                  {buildingTool === 'EDIT' && (
                    <span>
                      <strong className="text-sky-400">Edit / Resize:</strong> Click any building to select it, drag inside to move it, or drag its 4 white corner handles to resize width & depth.
                    </span>
                  )}
                  {buildingTool === 'DELETE' && (
                    <span>
                      <strong className="text-red-400">Delete:</strong> Click any custom or regular city building to remove it. Iconic 3D Tacoma landmarks stay protected.
                    </span>
                  )}
                  {buildingTool === 'PAN' && (
                    <span>
                      <strong className="text-amber-400">Pan:</strong> Drag to explore neighborhoods, or scroll to zoom in to individual lots.
                    </span>
                  )}
                </div>

                {/* Protected landmark notice */}
                {selectedBuilding && PROTECTED_HERO_BUILDING_IDS.has(selectedBuilding.id) && (
                  <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-xs text-amber-200 flex items-center justify-between gap-2">
                    <span>
                      <strong>{selectedBuilding.label ?? 'Tacoma Landmark'}</strong> is a protected custom 3D landmark and cannot be edited or deleted.
                    </span>
                    <button
                      onClick={handleDuplicateSelectedBuilding}
                      className="px-2 py-1 rounded bg-amber-500 text-slate-950 font-semibold text-[11px] shrink-0 cursor-pointer"
                    >
                      Duplicate Copy
                    </button>
                  </div>
                )}

                {/* Presets */}
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    {activeBuildingSource.isEditingExisting ? 'Apply Preset to Selected' : 'Building Presets'}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {BUILDING_PRESETS.map((spec) => {
                      const active =
                        !activeBuildingSource.isEditingExisting &&
                        draftBuildingSettings.presetId === spec.id &&
                        activeBuildingSource.style === spec.style;
                      return (
                        <button
                          key={spec.id}
                          onClick={() => handleSelectBuildingPreset(spec)}
                          className={`px-2 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-emerald-500/20 border-emerald-400 text-white'
                              : 'bg-slate-800/60 border-slate-700/70 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <div className="text-[11px] font-semibold leading-tight truncate">
                            {spec.label}
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {spec.w}×{spec.d}m · {spec.height}m
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Building Properties Card */}
                <div className="p-3 rounded-lg bg-slate-800/50 border border-slate-700/70 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate">
                      {activeBuildingSource.isEditingExisting && selectedBuilding
                        ? `Editing: ${selectedBuilding.label || (selectedBuilding.isCustom ? 'Custom Building' : 'City Building')}`
                        : 'New Building Settings'}
                    </span>
                    {selectedBuilding && !PROTECTED_HERO_BUILDING_IDS.has(selectedBuilding.id) && (
                      <div className="flex items-center gap-1 shrink-0">
                        {!selectedBuilding.isCustom &&
                          Boolean(buildingEdits.overrides[selectedBuilding.id]) && (
                            <button
                              onClick={() => handleResetSingleBaseBuilding(selectedBuilding.id)}
                              className="px-2 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-[11px] text-amber-300 cursor-pointer"
                              title="Restore original Tacoma building"
                            >
                              Reset
                            </button>
                          )}
                        <button
                          onClick={handleDuplicateSelectedBuilding}
                          className="p-1 rounded bg-slate-700 hover:bg-slate-600 text-slate-200 cursor-pointer"
                          title="Duplicate building"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => deleteBuildingById(selectedBuilding)}
                          className="p-1 rounded bg-red-500/20 hover:bg-red-500 text-red-300 hover:text-white cursor-pointer"
                          title="Delete building"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Label / Name</label>
                      <input
                        type="text"
                        value={activeBuildingSource.label}
                        onChange={(e) =>
                          updateSelectedOrDraftBuilding({ label: e.target.value })
                        }
                        placeholder="e.g. Corner Cafe, Loft..."
                        className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Architecture</label>
                      <select
                        value={
                          activeBuildingSource.style === 'DOME'
                            ? 'COMMERCIAL'
                            : activeBuildingSource.style
                        }
                        onChange={(e) =>
                          updateSelectedOrDraftBuilding({
                            style: e.target.value as BuildingStyle,
                          })
                        }
                        className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-emerald-400"
                      >
                        {BUILDING_STYLE_LABELS.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                        <span>Width</span>
                        <span className="font-mono-tabular text-emerald-300">
                          {Math.round(activeBuildingSource.w)}m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={6}
                        max={220}
                        step={1}
                        value={activeBuildingSource.w}
                        onChange={(e) =>
                          updateSelectedOrDraftBuilding({ w: parseFloat(e.target.value) })
                        }
                        className="w-full accent-emerald-400 cursor-pointer"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                        <span>Depth</span>
                        <span className="font-mono-tabular text-emerald-300">
                          {Math.round(activeBuildingSource.d)}m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={6}
                        max={220}
                        step={1}
                        value={activeBuildingSource.d}
                        onChange={(e) =>
                          updateSelectedOrDraftBuilding({ d: parseFloat(e.target.value) })
                        }
                        className="w-full accent-emerald-400 cursor-pointer"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                        <span>Height</span>
                        <span className="font-mono-tabular text-sky-300">
                          {activeBuildingSource.height.toFixed(0)}m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={4}
                        max={120}
                        step={1}
                        value={activeBuildingSource.height}
                        onChange={(e) =>
                          updateSelectedOrDraftBuilding({ height: parseFloat(e.target.value) })
                        }
                        className="w-full accent-sky-400 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Wall & Roof Color Pickers */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">Walls</span>
                      {WALL_COLOR_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          onClick={() => updateSelectedOrDraftBuilding({ wallColor: hex })}
                          className={`w-4 h-4 rounded-full border cursor-pointer ${
                            activeBuildingSource.wallColor.toLowerCase() === hex.toLowerCase()
                              ? 'border-white scale-110'
                              : 'border-slate-700'
                          }`}
                          style={{ backgroundColor: hex }}
                          title={hex}
                        />
                      ))}
                      <input
                        type="color"
                        value={activeBuildingSource.wallColor}
                        onChange={(e) =>
                          updateSelectedOrDraftBuilding({ wallColor: e.target.value })
                        }
                        className="w-5 h-5 rounded bg-transparent border-0 cursor-pointer p-0"
                        title="Custom wall color"
                      />
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">Roof</span>
                      <input
                        type="color"
                        value={activeBuildingSource.roofColor}
                        onChange={(e) =>
                          updateSelectedOrDraftBuilding({ roofColor: e.target.value })
                        }
                        className="w-5 h-5 rounded bg-transparent border-0 cursor-pointer p-0"
                        title="Custom roof color"
                      />
                    </div>
                  </div>
                </div>

                {/* Custom Buildings List + Summary of Base Edits */}
                <div>
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    <span>
                      Custom Buildings ({buildingEdits.added.length})
                      {(editedBaseCount > 0 || buildingEdits.deletedIds.length > 0) && (
                        <span className="text-amber-300 font-normal ml-1.5">
                          · {editedBaseCount} edited · {buildingEdits.deletedIds.length} removed
                        </span>
                      )}
                    </span>
                    {totalBuildingModsCount > 0 && (
                      <button
                        onClick={handleResetAllBuildingEdits}
                        className={`text-[11px] font-semibold cursor-pointer ${
                          confirmResetBuildings
                            ? 'text-red-400 underline'
                            : 'text-slate-400 hover:text-red-300'
                        }`}
                      >
                        {confirmResetBuildings ? 'Click again to Reset All' : 'Reset All'}
                      </button>
                    )}
                  </div>

                  {buildingEdits.added.length === 0 ? (
                    <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800 text-xs text-slate-400 text-center">
                      No new buildings placed yet. Use <strong>Place Building</strong> or switch to <strong>Edit / Resize</strong> to modify existing city buildings!
                    </div>
                  ) : (
                    <div className="space-y-1 max-h-32 overflow-y-auto pr-1">
                      {buildingEdits.added.map((cb) => {
                        const isSel = cb.id === selectedBuildingId;
                        return (
                          <div
                            key={cb.id}
                            onClick={() => {
                              setSelectedBuildingId(cb.id);
                              setBuildingTool('EDIT');
                              setCenter({ x: cb.x + cb.w * 0.5, z: cb.z + cb.d * 0.5 });
                              setZoom((z) => Math.max(z, 7.5));
                            }}
                            className={`flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
                              isSel
                                ? 'bg-emerald-500/20 border border-emerald-400/60 text-white'
                                : 'bg-slate-800/50 hover:bg-slate-800 text-slate-300 border border-transparent'
                            }`}
                          >
                            <div className="truncate flex items-center gap-2">
                              <span
                                className="w-2.5 h-2.5 rounded-sm shrink-0 border border-slate-900"
                                style={{ backgroundColor: cb.wallColor }}
                              />
                              <span className="font-semibold truncate">
                                {cb.label || cb.style}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {Math.round(cb.w)}×{Math.round(cb.d)}×{Math.round(cb.height)}m
                              </span>
                            </div>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setBuildingEdits((prev) => ({
                                  ...prev,
                                  added: prev.added.filter((item) => item.id !== cb.id),
                                }));
                                if (selectedBuildingId === cb.id) setSelectedBuildingId(null);
                                setBuildingsDirty(true);
                                setSavedFeedback(false);
                              }}
                              className="p-1 text-slate-400 hover:text-red-400 cursor-pointer"
                              title="Delete building"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ATLAS VIEW RIGHT PANEL */}
            {activeTab === 'ATLAS' && (
              <>
                {selectedLandmark && (
                  <div className="mt-4 p-4 rounded-lg bg-slate-800/70 border border-slate-700/70">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-sky-400">
                        {selectedLandmark.town} ·{' '}
                        {discoveredLandmarks.includes(selectedLandmark.id)
                          ? 'Discovered'
                          : 'Undiscovered'}
                      </span>
                      <span className="font-mono-tabular text-xs text-slate-400">
                        {(
                          Math.hypot(selectedLandmark.x - playerX, selectedLandmark.z - playerZ) /
                          METERS_PER_MILE
                        ).toFixed(1)}{' '}
                        mi away
                      </span>
                    </div>
                    <h3 className="font-display text-xl font-bold text-white mt-1">
                      {selectedLandmark.name}
                    </h3>
                    <p className="text-sm text-slate-300 mt-1.5 leading-relaxed">
                      {selectedLandmark.description}
                    </p>
                    <button
                      onClick={() =>
                        onFastTravel(
                          selectedLandmark.x,
                          selectedLandmark.z + 35,
                          selectedLandmark.name
                        )
                      }
                      className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
                    >
                      <Navigation className="w-4 h-4" />
                      Fast Travel Here
                    </button>
                  </div>
                )}

                {selectedMission && (
                  <div className="mt-4 p-4 rounded-lg bg-slate-800/70 border border-amber-500/40">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-amber-400">
                        Street Contract · {selectedMission.district} · ${selectedMission.rewardCash.toLocaleString()}
                      </span>
                      <span className="font-mono-tabular text-xs text-slate-400">
                        {(
                          Math.hypot(selectedMission.startX - playerX, selectedMission.startZ - playerZ) /
                          METERS_PER_MILE
                        ).toFixed(1)}{' '}
                        mi away
                      </span>
                    </div>
                    <h3 className="font-display text-xl font-bold text-white mt-1">
                      {selectedMission.title}
                    </h3>
                    <p className="text-sm text-slate-300 mt-1.5 leading-relaxed">
                      {selectedMission.summary}
                    </p>
                    <button
                      onClick={() =>
                        onFastTravel(
                          selectedMission.startX,
                          selectedMission.startZ,
                          selectedMission.title
                        )
                      }
                      className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
                    >
                      <Navigation className="w-4 h-4" />
                      Jump to Contract Start
                    </button>
                  </div>
                )}

                <div className="mt-5">
                  <div className="text-xs font-semibold text-slate-400 mb-2">
                    Landmarks & Neighborhoods ({discoveredLandmarks.length}/{LANDMARKS.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
                    {LANDMARKS.map((lm) => {
                      const found = discoveredLandmarks.includes(lm.id);
                      const active = selectedLandmark?.id === lm.id;
                      const distMi = (
                        Math.hypot(lm.x - playerX, lm.z - playerZ) / METERS_PER_MILE
                      ).toFixed(1);
                      return (
                        <button
                          key={lm.id}
                          onClick={() => {
                            setSelectedLandmark(lm);
                            setSelectedMission(null);
                            setCenter({ x: lm.x, z: lm.z });
                            setZoom((z) => Math.max(4.5, z));
                          }}
                          className={`flex items-center justify-between text-left px-3 py-2 rounded-md text-xs transition-colors cursor-pointer ${
                            active
                              ? 'bg-slate-700 text-white'
                              : 'bg-slate-800/40 hover:bg-slate-800 text-slate-300'
                          }`}
                        >
                          <span className="truncate font-medium flex items-center gap-1.5">
                            <MapPin
                              className={`w-3.5 h-3.5 shrink-0 ${
                                lm.kind === 'CUSTOMS_253'
                                  ? 'text-amber-400'
                                  : found
                                  ? 'text-sky-400'
                                  : 'text-slate-500'
                              }`}
                            />
                            <span className="truncate">{lm.name}</span>
                          </span>
                          <span className="font-mono-tabular text-[11px] text-slate-400 ml-2 shrink-0">
                            {distMi}mi
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Bottom Bar: Save & Apply in Editor Modes, Help Footer in Atlas Mode */}
          {isEditing ? (
            <div className="pt-3 mt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {hasUnsavedChanges && (
                  <button
                    onClick={handleRevertChanges}
                    className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Revert
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleSaveChanges}
                  className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                    hasUnsavedChanges
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg'
                      : savedFeedback
                      ? 'bg-sky-500/25 border border-sky-400/60 text-sky-200'
                      : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                  }`}
                >
                  <Save className="w-4 h-4" />
                  {hasUnsavedChanges
                    ? 'Save & Apply to World'
                    : savedFeedback
                    ? 'Saved in 3D World'
                    : activeTab === 'BUILDINGS'
                    ? 'Save Buildings'
                    : 'Save Roads'}
                </button>
              </div>
            </div>
          ) : (
            <div className="pt-4 mt-4 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
              <span>Drag map to pan · Scroll to zoom · Switch tabs to edit Roads or Buildings</span>
              <span>Press M to close</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
