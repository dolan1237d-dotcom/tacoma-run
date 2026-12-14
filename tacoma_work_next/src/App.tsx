import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { MobileTouchControls } from './components/MobileTouchControls';
import { PWAInstallButton } from './components/PWAInstallButton';
import { MapModalTab, TacomaFullMapModal } from './components/TacomaFullMapModal';
import { SpawnPreset, TitleScreen } from './components/TitleScreen';
import {
  spawnInitialWorldTraffic,
  updatePedestrians,
  updateTrafficAndPoliceAI,
} from './game/ai';
import { GameAudioEngine } from './game/audio';
import {
  CHARACTER_PRESETS,
  DEFAULT_APPEARANCE,
  HAIR_STYLES,
  OUTFIT_STYLES,
  SKIN_TONES,
} from './game/characterPresets';
import { GameInputManager, TouchInputValues } from './game/input';
import {
  applyBuildingEdits,
  applyCustomRoads,
  generateWorldArchitecture,
  getDrivableElevation,
  getLocationInfo,
  getNearbyBuildings,
  isPointInWater,
  LANDMARKS,
  METERS_PER_MILE,
  MISSIONS,
} from './game/mapData';
import {
  findSafePlayerExitSpot,
  PhysicsCallbacks,
  resolveVehicleBuildingCollisions,
  resolveVehiclePairCollisions,
  resolveVehiclePedestrianCollisions,
  stepPlayerOnFootPhysics,
  stepVehiclePhysics,
} from './game/physics';
import { renderMinimap } from './game/renderer';
import { Tacoma3DScene } from './game/threeScene';
import {
  ActiveMission,
  BuildingEditsState,
  BulletTracer,
  CharacterAppearance,
  CustomRoadDef,
  GameState,
  HudSnapshot,
  Particle3D,
  Pedestrian,
  PickupItem,
  PlayerState,
  SaveProgress,
  Vehicle,
  VehicleClass,
  WeatherMode,
} from './game/types';
import { createVehicle, VEHICLE_SPECS } from './game/vehicles';
import { WEAPON_ORDER, WEAPONS } from './game/weapons';

const SAVE_STORAGE_KEY = 'tacoma_run_253_save_v2';

const DEFAULT_SAVE: SaveProgress = {
  cash: 750,
  discoveredLandmarks: [],
  completedMissions: [],
  bestDriftChain: 0,
  totalDriftScore: 0,
  tripMiles: 0,
  appearance: { ...DEFAULT_APPEARANCE },
};

function loadSaveProgress(): SaveProgress {
  try {
    const raw = localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE };
    const parsed = JSON.parse(raw) as Partial<SaveProgress>;
    return {
      cash: typeof parsed.cash === 'number' ? parsed.cash : DEFAULT_SAVE.cash,
      discoveredLandmarks: Array.isArray(parsed.discoveredLandmarks)
        ? parsed.discoveredLandmarks
        : [],
      completedMissions: Array.isArray(parsed.completedMissions)
        ? parsed.completedMissions
        : [],
      bestDriftChain:
        typeof parsed.bestDriftChain === 'number' ? parsed.bestDriftChain : 0,
      totalDriftScore:
        typeof parsed.totalDriftScore === 'number' ? parsed.totalDriftScore : 0,
      tripMiles: typeof parsed.tripMiles === 'number' ? parsed.tripMiles : 0,
      appearance: parsed.appearance
        ? { ...DEFAULT_APPEARANCE, ...parsed.appearance }
        : { ...DEFAULT_APPEARANCE },
    };
  } catch {
    return { ...DEFAULT_SAVE };
  }
}

function saveProgressToDisk(p: SaveProgress): void {
  try {
    localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(p));
  } catch {
    // Ignore storage quota errors
  }
}

function formatTimeOfDay(hours: number): string {
  const h24 = ((hours % 24) + 24) % 24;
  const hFloor = Math.floor(h24);
  const mins = Math.floor((h24 - hFloor) * 60);
  const ampm = hFloor >= 12 ? 'PM' : 'AM';
  const h12 = hFloor % 12 === 0 ? 12 : hFloor % 12;
  return `${h12}:${mins.toString().padStart(2, '0')} ${ampm}`;
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function createInitialWeapons() {
  return [
    { id: 'FISTS' as const, ammo: -1 },
    { id: 'PISTOL' as const, ammo: 60 },
    { id: 'SHOTGUN' as const, ammo: 18 },
    { id: 'SMG' as const, ammo: 90 },
    { id: 'RIFLE' as const, ammo: 45 },
  ];
}

export default function App() {
  const [gameState, setGameState] = useState<GameState>('TITLE_MENU');
  const [mapOpen, setMapOpen] = useState(false);
  const [mapInitialTab, setMapInitialTab] = useState<MapModalTab>('ATLAS');
  const [savedProgress, setSavedProgress] = useState<SaveProgress>(() =>
    loadSaveProgress()
  );
  const [toast, setToast] = useState<{ title: string; subtitle: string } | null>(
    null
  );
  const [bustedReason, setBustedReason] = useState<string>(
    'Tacoma PD boxed you in.'
  );
  const [gamepadConnectedUI, setGamepadConnectedUI] = useState(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [touchMode, setTouchMode] = useState<'AUTO' | 'ALWAYS_ON' | 'ALWAYS_OFF'>(
    'AUTO'
  );

  const [hud, setHud] = useState<HudSnapshot>({
    cash: savedProgress.cash,
    health: 100,
    vehicleHealth: 100,
    vehicleName: '70 Grit V8',
    speedMph: 0,
    gear: 1,
    rpmRatio: 0.12,
    isDrifting: false,
    driftChainPoints: 0,
    wantedLevel: 0,
    wantedFlashing: false,
    district: 'Downtown Tacoma',
    street: 'Pacific Ave',
    weather: 'GOLDEN_DUSK',
    timeOfDayLabel: '5:45 PM',
    autoTimeCycle: true,
    discoveredCount: savedProgress.discoveredLandmarks.length,
    totalLandmarks: LANDMARKS.length,
    tripMiles: savedProgress.tripMiles,
    activeWeapon: WEAPONS.PISTOL,
    activeAmmo: 60,
    targetDistanceMiles: null,
    activeMission: null,
    nearbyPrompt: null,
    gamepadConnected: false,
    gamepadName: '',
    muted: false,
  });

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const minimapCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const architecture = useMemo(() => generateWorldArchitecture(), []);
  const threeRef = useRef<Tacoma3DScene | null>(null);
  const inputRef = useRef<GameInputManager | null>(null);
  const audioRef = useRef<GameAudioEngine | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const simRef = useRef<{
    player: PlayerState;
    vehicles: Vehicle[];
    pedestrians: Pedestrian[];
    tracers: BulletTracer[];
    particles: Particle3D[];
    pickupCooldowns: Map<string, number>;
    activeMission: ActiveMission | null;
    weather: WeatherMode;
    dayTimeHours: number;
    autoTimeCycle: boolean;
    camYaw: number;
    camPitch: number;
    camOrbitOverrideTimer: number;
    userZoomBias: number;
    timeSec: number;
    driftChain: number;
    driftResetTimer: number;
    bustedHoldTimer: number;
    policeShotTimer: number;
    lastSpawn: { x: number; z: number; angle: number; vehicleClass: VehicleClass };
  } | null>(null);

  const gameStateRef = useRef<GameState>(gameState);
  gameStateRef.current = gameState;
  const mapOpenRef = useRef<boolean>(mapOpen);
  mapOpenRef.current = mapOpen;

  const showToast = useCallback((title: string, subtitle: string, ms = 4200) => {
    setToast({ title, subtitle });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, ms);
  }, []);

  const persistPlayerProgress = useCallback((player: PlayerState) => {
    const next: SaveProgress = {
      cash: player.cash,
      discoveredLandmarks: [...player.discoveredLandmarks],
      completedMissions: [...player.completedMissions],
      bestDriftChain: player.bestDriftChain,
      totalDriftScore: player.totalDriftScore,
      tripMiles: player.tripMiles,
      appearance: { ...player.appearance },
    };
    setSavedProgress(next);
    saveProgressToDisk(next);
  }, []);

  const initSimulation = useCallback(
    (
      spawn: SpawnPreset,
      starterVehicle: VehicleClass,
      appearance: CharacterAppearance
    ) => {
      const save = loadSaveProgress();
      const spawnY = getDrivableElevation(spawn.x, spawn.z);
      const playerCar = createVehicle(
        starterVehicle,
        spawn.x,
        spawn.z,
        spawn.angle,
        'NONE',
        undefined,
        spawnY
      );
      const { vehicles, pedestrians } = spawnInitialWorldTraffic(
        spawn.x,
        spawn.z
      );
      vehicles.unshift(playerCar);

      const player: PlayerState = {
        x: spawn.x,
        y: spawnY,
        z: spawn.z,
        angle: spawn.angle,
        vx: 0,
        vy: 0,
        vz: 0,
        health: 100,
        maxHealth: 100,
        cash: save.cash,
        inVehicleId: playerCar.id,
        walkAnim: 0,
        isSprinting: false,
        wantedLevel: 0,
        wantedHeat: 0,
        wantedCooldown: 0,
        discoveredLandmarks: [...save.discoveredLandmarks],
        completedMissions: [...save.completedMissions],
        totalDriftScore: save.totalDriftScore,
        bestDriftChain: save.bestDriftChain,
        tripMiles: save.tripMiles,
        weapons: createInitialWeapons(),
        activeWeaponIdx: 1, // Pistol ready
        fireCooldown: 0,
        meleeAnimTimer: 0,
        aiming: false,
        appearance: { ...appearance },
      };

      simRef.current = {
        player,
        vehicles,
        pedestrians,
        tracers: [],
        particles: [],
        pickupCooldowns: new Map(),
        activeMission: null,
        weather: 'GOLDEN_DUSK',
        dayTimeHours: 17.75,
        autoTimeCycle: true,
        camYaw: spawn.angle,
        camPitch: 0.22,
        camOrbitOverrideTimer: 0,
        userZoomBias: 1.0,
        timeSec: 0,
        driftChain: 0,
        driftResetTimer: 0,
        bustedHoldTimer: 0,
        policeShotTimer: 0,
        lastSpawn: {
          x: spawn.x,
          z: spawn.z,
          angle: spawn.angle,
          vehicleClass: starterVehicle,
        },
      };
    },
    []
  );

  // Initialize Input & Audio managers once, plus touch & gamepad listeners
  useEffect(() => {
    const input = new GameInputManager();
    const audio = new GameAudioEngine();
    inputRef.current = input;
    audioRef.current = audio;

    const detectTouch = () => {
      const coarse = window.matchMedia?.('(pointer: coarse)').matches;
      const touchCapable =
        Boolean(coarse) || 'ontouchstart' in window || navigator.maxTouchPoints > 0;
      setIsTouchDevice(touchCapable);
    };
    detectTouch();

    const handleFirstTouch = () => setIsTouchDevice(true);
    window.addEventListener('touchstart', handleFirstTouch, {
      passive: true,
      once: true,
    });

    let prevPadState = false;
    const padCheck = window.setInterval(() => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      let found = false;
      for (const p of pads) {
        if (p && p.connected) {
          found = true;
          break;
        }
      }
      if (found !== prevPadState) {
        prevPadState = found;
        setGamepadConnectedUI(found);
        if (found) {
          inputRef.current?.resetTouchValues();
          if (gameStateRef.current === 'PLAYING') {
            showToast(
              'Xbox Controller Connected',
              'On-screen touch controls automatically hidden',
              2800
            );
          }
        } else if (gameStateRef.current === 'PLAYING') {
          showToast(
            'Xbox Controller Disconnected',
            'Touch controls restored',
            2600
          );
        }
      }
    }, 350);

    return () => {
      window.clearInterval(padCheck);
      window.removeEventListener('touchstart', handleFirstTouch);
      input.destroy();
      audio.silenceContinuous();
    };
  }, [showToast]);

  const handleStartGame = useCallback(
    (
      spawn: SpawnPreset,
      vehicle: VehicleClass,
      appearance: CharacterAppearance
    ) => {
      audioRef.current?.init();
      initSimulation(spawn, vehicle, appearance);
      const existing = loadSaveProgress();
      const updatedSave: SaveProgress = { ...existing, appearance };
      setSavedProgress(updatedSave);
      saveProgressToDisk(updatedSave);
      threeRef.current?.rebuildPlayerAppearance(appearance);
      setMapOpen(false);
      setGameState('PLAYING');
      requestAnimationFrame(() => {
        threeRef.current?.resize(window.innerWidth, window.innerHeight);
      });
      showToast(
        `Welcome to ${spawn.label}`,
        'WASD/Controller to drive · Drag mouse or Right Stick to orbit 3D view'
      );
    },
    [initSimulation, showToast]
  );

  const handleUpdateAppearanceInGame = useCallback(
    (partial: Partial<CharacterAppearance>) => {
      const sim = simRef.current;
      if (!sim) return;
      sim.player.appearance = { ...sim.player.appearance, ...partial };
      threeRef.current?.rebuildPlayerAppearance(sim.player.appearance);
      persistPlayerProgress(sim.player);
    },
    [persistPlayerProgress]
  );

  const handleResetProgress = useCallback(() => {
    const fresh = { ...DEFAULT_SAVE };
    setSavedProgress(fresh);
    saveProgressToDisk(fresh);
    showToast('Save Data Cleared', 'Starting fresh across Pierce County');
  }, [showToast]);

  const handleCycleWeather = useCallback(() => {
    const sim = simRef.current;
    if (!sim) return;
    const order: WeatherMode[] = [
      'DAYLIGHT_CLEAR',
      'GOLDEN_DUSK',
      'PNW_RAIN',
      'MIDNIGHT_NEON',
    ];
    const next = order[(order.indexOf(sim.weather) + 1) % order.length];
    sim.weather = next;
    const presetHours: Record<WeatherMode, number> = {
      DAYLIGHT_CLEAR: 13.0,
      GOLDEN_DUSK: 17.75,
      PNW_RAIN: 15.5,
      MIDNIGHT_NEON: 22.5,
    };
    sim.dayTimeHours = presetHours[next];
    const names: Record<WeatherMode, string> = {
      DAYLIGHT_CLEAR: 'Clear Pacific Northwest Day (1:00 PM)',
      GOLDEN_DUSK: 'Golden Dusk Sunset (5:45 PM)',
      PNW_RAIN: 'PNW Rain & Wet Roads (3:30 PM)',
      MIDNIGHT_NEON: 'Midnight Neon (10:30 PM)',
    };
    showToast('Atmosphere Updated', names[next], 2400);
  }, [showToast]);

  const handleToggleAutoTime = useCallback(() => {
    const sim = simRef.current;
    if (!sim) return;
    sim.autoTimeCycle = !sim.autoTimeCycle;
    showToast(
      sim.autoTimeCycle ? 'Day/Night Cycle Live' : 'Clock Paused',
      sim.autoTimeCycle
        ? `Time advancing from ${formatTimeOfDay(sim.dayTimeHours)}`
        : `Locked at ${formatTimeOfDay(sim.dayTimeHours)}`,
      2200
    );
  }, [showToast]);

  const handleToggleMute = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.init();
    audio.setMuted(!audio.muted);
  }, []);

  const handleFastTravel = useCallback(
    (x: number, z: number, label: string) => {
      const sim = simRef.current;
      if (!sim) return;
      const destY = getDrivableElevation(x, z);
      if (sim.player.inVehicleId) {
        const veh = sim.vehicles.find((v) => v.id === sim.player.inVehicleId);
        if (veh) {
          veh.x = x;
          veh.y = destY;
          veh.z = z;
          veh.vx = 0;
          veh.vy = 0;
          veh.vz = 0;
          veh.pitch = 0;
          veh.roll = 0;
          veh.angularVelocity = 0;
        }
      }
      sim.player.x = x;
      sim.player.y = destY;
      sim.player.z = z;
      sim.player.vx = 0;
      sim.player.vy = 0;
      sim.player.vz = 0;
      setMapOpen(false);
      showToast(
        `Arrived at ${label}`,
        'Explore 3D Tacoma landmarks or start a nearby contract'
      );
    },
    [showToast]
  );

  const handleSaveCustomRoads = useCallback(
    (customRoads: CustomRoadDef[]) => {
      const compiled = applyCustomRoads(customRoads);
      threeRef.current?.rebuildCustomRoads(compiled);
      showToast(
        'Road Network Updated',
        `${compiled.length} custom road${compiled.length === 1 ? '' : 's'} live in 3D`
      );
    },
    [showToast]
  );

  const handleSaveBuildingEdits = useCallback(
    (edits: BuildingEditsState) => {
      const updatedBuildings = applyBuildingEdits(architecture, edits);
      threeRef.current?.rebuildBuildings(updatedBuildings);
      showToast(
        'City Buildings Updated',
        `${edits.added.length} custom · ${Object.keys(edits.overrides).length} edited · live in 3D`
      );
    },
    [architecture, showToast]
  );

  const handleRespawnAfterBust = useCallback(() => {
    const sim = simRef.current;
    if (!sim) return;
    const pl = sim.player;
    pl.wantedLevel = 0;
    pl.wantedHeat = 0;
    pl.health = 100;
    pl.cash = Math.max(0, pl.cash - 200);
    sim.activeMission = null;
    sim.bustedHoldTimer = 0;

    const rx = sim.lastSpawn.x;
    const rz = sim.lastSpawn.z;
    const respawnY = getDrivableElevation(rx, rz);
    const freshCar = createVehicle(
      sim.lastSpawn.vehicleClass,
      rx,
      rz,
      sim.lastSpawn.angle,
      'NONE',
      undefined,
      respawnY
    );
    sim.vehicles.unshift(freshCar);
    pl.inVehicleId = freshCar.id;
    pl.x = rx;
    pl.y = respawnY;
    pl.z = rz;
    pl.vx = 0;
    pl.vy = 0;
    pl.vz = 0;
    sim.camYaw = sim.lastSpawn.angle;

    for (const v of sim.vehicles) {
      if (v.aiType === 'POLICE') {
        v.aiType = 'TRAFFIC';
        v.sirenOn = false;
      }
    }

    persistPlayerProgress(pl);
    setGameState('PLAYING');
    showToast(
      'Released from Pierce County Holding',
      '$200 bail deducted · Back on the streets'
    );
  }, [persistPlayerProgress, showToast]);

  // Initialize Three.js Scene & Main 3D Simulation Loop
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const threeScene = new Tacoma3DScene(
      mount,
      architecture,
      loadSaveProgress().appearance ?? DEFAULT_APPEARANCE
    );
    threeRef.current = threeScene;

    const handleResize = () => {
      threeScene.resize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    let rafId = 0;
    let timerId = 0;
    let lastTime = performance.now();
    let hudSyncAccum = 0;
    let disposed = false;

    const fireWeapon = (
      sim: NonNullable<typeof simRef.current>,
      inCar: boolean,
      audio: GameAudioEngine | null
    ) => {
      const pl = sim.player;
      const slot = pl.weapons[pl.activeWeaponIdx] ?? pl.weapons[0];
      const spec = WEAPONS[slot.id];

      if (inCar && !spec.canDriveBy) {
        // Auto-select Pistol or SMG for drive-by if available
        const dbIdx = pl.weapons.findIndex(
          (w) => WEAPONS[w.id].canDriveBy && w.ammo !== 0
        );
        if (dbIdx === -1) return;
        pl.activeWeaponIdx = dbIdx;
      }

      const activeSlot = pl.weapons[pl.activeWeaponIdx];
      const activeSpec = WEAPONS[activeSlot.id];

      if (activeSlot.ammo === 0) {
        pl.activeWeaponIdx = 0; // Drop to fists when empty
        return;
      }

      if (activeSlot.ammo > 0) {
        activeSlot.ammo -= 1;
      }
      pl.fireCooldown = 1 / activeSpec.fireRate;
      audio?.playWeaponFire(activeSpec.id);
      inputRef.current?.triggerRumble(
        activeSpec.id === 'SHOTGUN' ? 0.55 : 0.22,
        0.2,
        70
      );

      const aimAngle = inCar ? sim.camYaw : pl.aiming ? sim.camYaw : pl.angle;
      pl.angle = aimAngle;

      if (activeSpec.isMelee) {
        pl.meleeAnimTimer = 0.24;
        for (const ped of sim.pedestrians) {
          if (!ped.alive) continue;
          const dx = ped.x - pl.x;
          const dz = ped.z - pl.z;
          const d = Math.hypot(dx, dz);
          if (d < activeSpec.range) {
            const dirDot =
              (dx * Math.cos(aimAngle) + dz * Math.sin(aimAngle)) / Math.max(0.1, d);
            if (dirDot > 0.25 || d < 1.2) {
              ped.hp -= activeSpec.damage;
              ped.vx = Math.cos(aimAngle) * 7.5;
              ped.vz = Math.sin(aimAngle) * 7.5;
              ped.vy = 3.2;
              ped.yOffset = 0.1;
              ped.ragdollTimer = 1.9;
              ped.panicTimer = 5;
              if (ped.hp <= 0) {
                ped.hp = 0;
                ped.alive = false;
                pl.cash += 15 + Math.floor(Math.random() * 20);
              }
              pl.wantedHeat = Math.min(1000, pl.wantedHeat + 110);
              pl.wantedLevel = Math.max(pl.wantedLevel, 1);
              pl.wantedCooldown = 14;
            }
          }
        }
        return;
      }

      // Firearm raycast & muzzle flash
      const muzzleX = pl.x + Math.cos(aimAngle) * 0.9;
      const muzzleZ = pl.z + Math.sin(aimAngle) * 0.9;
      threeScene.flashMuzzle(muzzleX, pl.y, muzzleZ);

      for (let pIdx = 0; pIdx < activeSpec.pellets; pIdx++) {
        const shotAng = aimAngle + (Math.random() - 0.5) * activeSpec.spread;
        const rdx = Math.cos(shotAng);
        const rdz = Math.sin(shotAng);
        let bestT = activeSpec.range;
        let hitPed: Pedestrian | null = null;
        let hitVeh: Vehicle | null = null;

        // Check building occlusion along shot
        const nearbyB = getNearbyBuildings(
          architecture.buildingGrid,
          pl.x + rdx * (activeSpec.range * 0.5),
          pl.z + rdz * (activeSpec.range * 0.5),
          activeSpec.range * 0.65
        );
        for (const b of nearbyB) {
          let lx = muzzleX;
          let lz = muzzleZ;
          let ldx = rdx;
          let ldz = rdz;
          let minX = b.x;
          let maxX = b.x + b.w;
          let minZ = b.z;
          let maxZ = b.z + b.d;
          if (b.angle) {
            const cx = b.x + b.w * 0.5;
            const cz = b.z + b.d * 0.5;
            const ca = Math.cos(b.angle);
            const sa = Math.sin(b.angle);
            const dx = muzzleX - cx;
            const dz = muzzleZ - cz;
            lx = dx * ca + dz * sa;
            lz = -dx * sa + dz * ca;
            ldx = rdx * ca + rdz * sa;
            ldz = -rdx * sa + rdz * ca;
            minX = -b.w * 0.5;
            maxX = b.w * 0.5;
            minZ = -b.d * 0.5;
            maxZ = b.d * 0.5;
          }
          const tMinX =
            Math.abs(ldx) > 1e-5
              ? Math.min((minX - lx) / ldx, (maxX - lx) / ldx)
              : lx >= minX && lx <= maxX
              ? -Infinity
              : Infinity;
          const tMaxX =
            Math.abs(ldx) > 1e-5
              ? Math.max((minX - lx) / ldx, (maxX - lx) / ldx)
              : lx >= minX && lx <= maxX
              ? Infinity
              : -Infinity;
          const tMinZ =
            Math.abs(ldz) > 1e-5
              ? Math.min((minZ - lz) / ldz, (maxZ - lz) / ldz)
              : lz >= minZ && lz <= maxZ
              ? -Infinity
              : Infinity;
          const tMaxZ =
            Math.abs(ldz) > 1e-5
              ? Math.max((minZ - lz) / ldz, (maxZ - lz) / ldz)
              : lz >= minZ && lz <= maxZ
              ? Infinity
              : -Infinity;
          const tEnter = Math.max(tMinX, tMinZ);
          const tExit = Math.min(tMaxX, tMaxZ);
          if (tExit >= Math.max(0, tEnter) && tEnter > 0 && tEnter < bestT) {
            bestT = tEnter;
          }
        }

        // Check pedestrians along ray
        for (const ped of sim.pedestrians) {
          if (!ped.alive) continue;
          const px = ped.x - muzzleX;
          const pz = ped.z - muzzleZ;
          const proj = px * rdx + pz * rdz;
          if (proj < 0 || proj > bestT) continue;
          const perpSq = px * px + pz * pz - proj * proj;
          if (perpSq < 0.72 * 0.72) {
            bestT = proj;
            hitPed = ped;
            hitVeh = null;
          }
        }

        // Check vehicles along ray
        for (const v of sim.vehicles) {
          if (v.id === pl.inVehicleId) continue;
          const vx = v.x - muzzleX;
          const vz = v.z - muzzleZ;
          const proj = vx * rdx + vz * rdz;
          if (proj < 0 || proj > bestT) continue;
          const specV = VEHICLE_SPECS[v.specId];
          const rad = (specV.length + specV.width) * 0.28;
          const perpSq = vx * vx + vz * vz - proj * proj;
          if (perpSq < rad * rad) {
            bestT = proj;
            hitVeh = v;
            hitPed = null;
          }
        }

        const hitX = muzzleX + rdx * bestT;
        const hitZ = muzzleZ + rdz * bestT;
        const targetY = hitPed
          ? hitPed.groundY + hitPed.yOffset
          : hitVeh
          ? hitVeh.y
          : getDrivableElevation(hitX, hitZ);
        sim.tracers.push({
          x1: muzzleX,
          y1: pl.y + 1.32,
          z1: muzzleZ,
          x2: hitX,
          y2: targetY + 1.25,
          z2: hitZ,
          life: 0,
          maxLife: 0.07,
          color: '#fde047',
        });

        if (hitPed) {
          hitPed.hp -= activeSpec.damage;
          hitPed.vx = rdx * 9;
          hitPed.vz = rdz * 9;
          hitPed.vy = 3.8;
          hitPed.yOffset = 0.15;
          hitPed.ragdollTimer = 2.4;
          hitPed.panicTimer = 6;
          if (hitPed.hp <= 0) {
            hitPed.hp = 0;
            hitPed.alive = false;
            pl.cash += 20 + Math.floor(Math.random() * 25);
          }
          pl.wantedHeat = Math.min(1000, pl.wantedHeat + 160);
          pl.wantedLevel = Math.max(pl.wantedLevel, pl.wantedHeat > 450 ? 2 : 1);
          pl.wantedCooldown = 16;

          sim.particles.push({
            x: hitX,
            y: hitPed.groundY + 1.1,
            z: hitZ,
            vx: (Math.random() - 0.5) * 4,
            vy: 2.5,
            vz: (Math.random() - 0.5) * 4,
            size: 0.4,
            life: 0,
            maxLife: 0.25,
            color: '#ef4444',
          });
        } else if (hitVeh) {
          const prevHp = hitVeh.health;
          hitVeh.health = Math.max(0, hitVeh.health - activeSpec.damage * 0.55);
          if (hitVeh.aiType === 'POLICE') {
            pl.wantedLevel = Math.max(pl.wantedLevel, 2);
            pl.wantedHeat = Math.min(1000, pl.wantedHeat + 200);
          } else {
            pl.wantedHeat = Math.min(1000, pl.wantedHeat + 80);
            if (pl.wantedHeat > 180) pl.wantedLevel = Math.max(pl.wantedLevel, 1);
          }
          pl.wantedCooldown = 16;

          sim.particles.push({
            x: hitX,
            y: hitVeh.y + 1.0,
            z: hitZ,
            vx: (Math.random() - 0.5) * 6,
            vy: 3.5,
            vz: (Math.random() - 0.5) * 6,
            size: 0.45,
            life: 0,
            maxLife: 0.25,
            color: '#fbbf24',
          });

          if (prevHp > 0 && hitVeh.health <= 0) {
            // Vehicle explosion burst!
            audio?.playCollision(1.0);
            for (let k = 0; k < 14; k++) {
              sim.particles.push({
                x: hitVeh.x + (Math.random() - 0.5) * 3,
                y: hitVeh.y + 0.9,
                z: hitVeh.z + (Math.random() - 0.5) * 3,
                vx: (Math.random() - 0.5) * 14,
                vy: 4 + Math.random() * 8,
                vz: (Math.random() - 0.5) * 14,
                size: 1.3 + Math.random() * 1.1,
                life: 0,
                maxLife: 0.75,
                color: k % 2 === 0 ? '#f97316' : '#1e293b',
              });
            }
          }
        } else if (bestT < activeSpec.range - 0.5) {
          // Wall impact spark
          sim.particles.push({
            x: hitX,
            y: targetY + 1.2,
            z: hitZ,
            vx: (Math.random() - 0.5) * 4,
            vy: 2.2,
            vz: (Math.random() - 0.5) * 4,
            size: 0.35,
            life: 0,
            maxLife: 0.2,
            color: '#fde047',
          });
        }
      }
    };

    const scheduleNext = () => {
      if (disposed) return;
      if (threeScene.isSoftwareGl) {
        if (gameStateRef.current === 'PLAYING' && !mapOpenRef.current) {
          const gl = threeScene.renderer.getContext() as WebGL2RenderingContext;
          if (!gl.isContextLost() && typeof gl.fenceSync === 'function') {
            const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
            gl.flush();
            if (sync) gl.deleteSync(sync);
          }
        }
        timerId = window.setTimeout(frame, 80);
      } else {
        rafId = requestAnimationFrame(frame);
      }
    };

    const frame = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const sim = simRef.current;
      const inputMgr = inputRef.current;
      const audio = audioRef.current;

      if (!sim || !inputMgr) {
        scheduleNext();
        return;
      }

      const input = inputMgr.poll(Boolean(sim.player.inVehicleId));

      if (
        input.pausePressed &&
        gameStateRef.current !== 'TITLE_MENU' &&
        gameStateRef.current !== 'BUSTED'
      ) {
        if (mapOpenRef.current) {
          setMapOpen(false);
        } else {
          setGameState((prev) => (prev === 'PLAYING' ? 'PAUSED' : 'PLAYING'));
        }
      }
      if (input.mapTogglePressed && gameStateRef.current === 'PLAYING') {
        setMapInitialTab('ATLAS');
        setMapOpen((prev) => !prev);
      }

      if (gameStateRef.current !== 'PLAYING' || mapOpenRef.current) {
        audio?.silenceContinuous();
        scheduleNext();
        return;
      }

      sim.timeSec += dt;
      if (sim.autoTimeCycle) {
        sim.dayTimeHours = (sim.dayTimeHours + dt * 0.045) % 24;
      }
      const pl = sim.player;
      const prevPlayerX = pl.x;
      const prevPlayerZ = pl.z;

      if (input.weatherCyclePressed) handleCycleWeather();
      if (input.zoomCyclePressed) {
        const levels = [0.82, 1.0, 1.28];
        const idx = levels.indexOf(sim.userZoomBias);
        sim.userZoomBias = levels[(idx + 1) % levels.length];
      }

      // Camera Orbit Input
      if (
        Math.abs(input.camYawDelta) > 0.0005 ||
        Math.abs(input.camPitchDelta) > 0.0005
      ) {
        sim.camYaw = normalizeAngle(sim.camYaw + input.camYawDelta);
        sim.camPitch = Math.max(-0.12, Math.min(0.68, sim.camPitch + input.camPitchDelta));
        sim.camOrbitOverrideTimer = 2.4;
      } else if (sim.camOrbitOverrideTimer > 0) {
        sim.camOrbitOverrideTimer = Math.max(0, sim.camOrbitOverrideTimer - dt);
      }

      // Weapon Switching
      if (input.weaponSwitchIdx !== null) {
        pl.activeWeaponIdx = Math.max(
          0,
          Math.min(pl.weapons.length - 1, input.weaponSwitchIdx)
        );
      } else if (input.weaponCycleDelta !== 0) {
        const len = pl.weapons.length;
        pl.activeWeaponIdx = ((pl.activeWeaponIdx + input.weaponCycleDelta) % len + len) % len;
      }
      if (pl.fireCooldown > 0) pl.fireCooldown = Math.max(0, pl.fireCooldown - dt);
      if (pl.meleeAnimTimer > 0) pl.meleeAnimTimer = Math.max(0, pl.meleeAnimTimer - dt);
      pl.aiming = input.aimHeld && !pl.inVehicleId;

      // 1. Player Control (Vehicle vs On Foot)
      let playerVehicle: Vehicle | undefined;
      if (pl.inVehicleId) {
        playerVehicle = sim.vehicles.find((v) => v.id === pl.inVehicleId);
        if (!playerVehicle) pl.inVehicleId = null;
      }

      if (input.enterExitPressed) {
        audio?.init();
        if (playerVehicle) {
          const exitSpot = findSafePlayerExitSpot(playerVehicle, architecture);
          pl.x = exitSpot.x;
          pl.y = exitSpot.y;
          pl.z = exitSpot.z;
          pl.vx = playerVehicle.vx * 0.2;
          pl.vy = 0;
          pl.vz = playerVehicle.vz * 0.2;
          pl.inVehicleId = null;
          playerVehicle.throttle = 0;
          playerVehicle.brake = 0.5;
          playerVehicle.handbrake = false;
          playerVehicle = undefined;
        } else {
          let bestV: Vehicle | null = null;
          let bestD = 7.5;
          for (const v of sim.vehicles) {
            const d = Math.hypot(v.x - pl.x, v.z - pl.z);
            if (d < bestD) {
              bestD = d;
              bestV = v;
            }
          }
          if (bestV) {
            if (bestV.aiType === 'POLICE' || bestV.aiType === 'TRAFFIC') {
              pl.wantedHeat = Math.min(
                1000,
                pl.wantedHeat + (bestV.aiType === 'POLICE' ? 360 : 140)
              );
              pl.wantedLevel = Math.max(
                pl.wantedLevel,
                bestV.aiType === 'POLICE' ? 2 : 1
              );
              pl.wantedCooldown = 14;
            }
            bestV.aiType = 'NONE';
            bestV.isPlayerOwned = true;
            pl.inVehicleId = bestV.id;
            playerVehicle = bestV;
            sim.lastSpawn.vehicleClass = bestV.specId;
          }
        }
      }

      if (playerVehicle) {
        const spec = VEHICLE_SPECS[playerVehicle.specId];
        playerVehicle.throttle = input.throttle;
        playerVehicle.brake = input.brake;
        playerVehicle.handbrake = input.handbrake;

        const targetSteer = input.steer * spec.maxSteerAngle;
        const steerRate =
          Math.abs(input.steer) > 0.05 ? spec.steerSpeed : spec.steerSpeed * 1.45;
        playerVehicle.steerAngle +=
          (targetSteer - playerVehicle.steerAngle) * Math.min(1, steerRate * dt);

        if (input.sirenHornPressed) {
          if (spec.isPolice) {
            playerVehicle.sirenOn = !playerVehicle.sirenOn;
          } else {
            audio?.playChime('HORN');
          }
        }

        if (playerVehicle.isDrifting && playerVehicle.speedMph > 25) {
          inputMgr.triggerRumble(0.18, 0.35, 85);
        }

        // Smoothly follow car heading with GTA chase camera unless user is orbiting
        if (sim.camOrbitOverrideTimer <= 0 && playerVehicle.speedMph > 4) {
          const diff = normalizeAngle(playerVehicle.angle - sim.camYaw);
          sim.camYaw = normalizeAngle(sim.camYaw + diff * Math.min(1, 3.8 * dt));
        }

        // Drive-by shooting!
        if ((input.fireHeld || input.firePressed) && pl.fireCooldown <= 0) {
          audio?.init();
          fireWeapon(sim, true, audio);
        }
      } else {
        // On-foot camera-relative movement (m/s)
        const swimming = isPointInWater(pl.x, pl.z);
        const walkSpeed = swimming ? (input.sprint ? 3.2 : 2.2) : (input.sprint ? 10.5 : 5.4);
        pl.isSprinting = input.sprint;
        const fwdX = Math.cos(sim.camYaw);
        const fwdZ = Math.sin(sim.camYaw);
        const rightX = -fwdZ;
        const rightZ = fwdX;

        const wishX = fwdX * -input.moveY + rightX * input.moveX;
        const wishZ = fwdZ * -input.moveY + rightZ * input.moveX;
        const wishLen = Math.hypot(wishX, wishZ);
        if (wishLen > 0.05) {
          pl.vx = (wishX / wishLen) * walkSpeed;
          pl.vz = (wishZ / wishLen) * walkSpeed;
          if (!pl.aiming) {
            pl.angle = Math.atan2(pl.vz, pl.vx);
          }
          pl.walkAnim += dt * (input.sprint ? 14 : 9);
        } else {
          pl.vx = 0;
          pl.vz = 0;
        }
        if (pl.aiming) {
          pl.angle = sim.camYaw;
        }

        const nx = pl.x + pl.vx * dt;
        const nz = pl.z + pl.vz * dt;
        stepPlayerOnFootPhysics(pl, nx, nz, dt, architecture);

        // Fire equipped weapon or melee punch
        if ((input.fireHeld || input.firePressed) && pl.fireCooldown <= 0) {
          audio?.init();
          fireWeapon(sim, false, audio);
        }
      }

      // 2. AI Traffic, Police Pursuit & Pedestrians
      const resolvePoliceShot = (
        srcX: number,
        srcY: number,
        srcZ: number,
        range: number,
        spreadRad: number,
        footDamage: number,
        vehDamage: number
      ) => {
        const aimAng = Math.atan2(pl.z - srcZ, pl.x - srcX);
        const speedPenalty = Math.min(0.24, Math.hypot(pl.vx, pl.vz) * 0.014);
        const shotAng = aimAng + (Math.random() - 0.5) * (spreadRad + speedPenalty);
        const rdx = Math.cos(shotAng);
        const rdz = Math.sin(shotAng);
        const muzzleX = srcX + Math.cos(aimAng) * 0.75;
        const muzzleZ = srcZ + Math.sin(aimAng) * 0.75;

        threeScene.flashMuzzle(muzzleX, srcY, muzzleZ);
        if (Math.hypot(pl.x - srcX, pl.z - srcZ) < 65) {
          audio?.playWeaponFire('PISTOL');
        }

        let bestT = range;
        let hitWall = false;
        const nearbyB = getNearbyBuildings(
          architecture.buildingGrid,
          muzzleX + rdx * (range * 0.5),
          muzzleZ + rdz * (range * 0.5),
          range * 0.65
        );
        for (const b of nearbyB) {
          let lx = muzzleX;
          let lz = muzzleZ;
          let ldx = rdx;
          let ldz = rdz;
          let minX = b.x;
          let maxX = b.x + b.w;
          let minZ = b.z;
          let maxZ = b.z + b.d;
          if (b.angle) {
            const cx = b.x + b.w * 0.5;
            const cz = b.z + b.d * 0.5;
            const ca = Math.cos(b.angle);
            const sa = Math.sin(b.angle);
            const dx = muzzleX - cx;
            const dz = muzzleZ - cz;
            lx = dx * ca + dz * sa;
            lz = -dx * sa + dz * ca;
            ldx = rdx * ca + rdz * sa;
            ldz = -rdx * sa + rdz * ca;
            minX = -b.w * 0.5;
            maxX = b.w * 0.5;
            minZ = -b.d * 0.5;
            maxZ = b.d * 0.5;
          }
          const tMinX =
            Math.abs(ldx) > 1e-5
              ? Math.min((minX - lx) / ldx, (maxX - lx) / ldx)
              : lx >= minX && lx <= maxX
              ? -Infinity
              : Infinity;
          const tMaxX =
            Math.abs(ldx) > 1e-5
              ? Math.max((minX - lx) / ldx, (maxX - lx) / ldx)
              : lx >= minX && lx <= maxX
              ? Infinity
              : -Infinity;
          const tMinZ =
            Math.abs(ldz) > 1e-5
              ? Math.min((minZ - lz) / ldz, (maxZ - lz) / ldz)
              : lz >= minZ && lz <= maxZ
              ? -Infinity
              : Infinity;
          const tMaxZ =
            Math.abs(ldz) > 1e-5
              ? Math.max((minZ - lz) / ldz, (maxZ - lz) / ldz)
              : lz >= minZ && lz <= maxZ
              ? Infinity
              : -Infinity;
          const tEnter = Math.max(tMinX, tMinZ);
          const tExit = Math.min(tMaxX, tMaxZ);
          if (tExit >= Math.max(0, tEnter) && tEnter > 0 && tEnter < bestT) {
            bestT = tEnter;
            hitWall = true;
          }
        }

        // Check if stray/aimed ray intersects the player or player's vehicle
        const px = pl.x - muzzleX;
        const pz = pl.z - muzzleZ;
        const proj = px * rdx + pz * rdz;
        const playerRad = playerVehicle
          ? (VEHICLE_SPECS[playerVehicle.specId].length + VEHICLE_SPECS[playerVehicle.specId].width) * 0.24
          : 0.78;
        const vertJitter = (Math.random() - 0.5) * 0.95;
        let hitPlayer = false;
        if (proj > 0 && proj < bestT) {
          const perpSq = px * px + pz * pz - proj * proj;
          if (perpSq < playerRad * playerRad && Math.abs(vertJitter) < (playerVehicle ? 0.48 : 0.36)) {
            bestT = proj;
            hitPlayer = true;
            hitWall = false;
          }
        }

        const hitX = muzzleX + rdx * bestT;
        const hitZ = muzzleZ + rdz * bestT;
        const hitY = hitPlayer
          ? pl.y + 1.15 + vertJitter * 0.4
          : getDrivableElevation(hitX, hitZ) + 1.15 + vertJitter;

        sim.tracers.push({
          x1: muzzleX,
          y1: srcY + 1.32,
          z1: muzzleZ,
          x2: hitX,
          y2: hitY,
          z2: hitZ,
          life: 0,
          maxLife: 0.08,
          color: '#38bdf8',
        });

        if (hitPlayer) {
          if (playerVehicle) {
            playerVehicle.health = Math.max(0, playerVehicle.health - vehDamage);
          } else {
            pl.health = Math.max(0, pl.health - footDamage);
          }
          sim.particles.push({
            x: hitX,
            y: hitY,
            z: hitZ,
            vx: (Math.random() - 0.5) * 4,
            vy: 2.4,
            vz: (Math.random() - 0.5) * 4,
            size: 0.38,
            life: 0,
            maxLife: 0.22,
            color: playerVehicle ? '#fbbf24' : '#ef4444',
          });
        } else if (hitWall || Math.random() < 0.45) {
          sim.particles.push({
            x: hitX,
            y: hitY,
            z: hitZ,
            vx: (Math.random() - 0.5) * 4,
            vy: 2.0,
            vz: (Math.random() - 0.5) * 4,
            size: 0.3,
            life: 0,
            maxLife: 0.18,
            color: '#fbbf24',
          });
        }
      };

      const maxPolice = pl.wantedLevel === 0 ? 0 : Math.min(5, pl.wantedLevel + 1);
      updateTrafficAndPoliceAI(
        sim.vehicles,
        sim.pedestrians,
        pl,
        dt,
        maxPolice,
        architecture.buildingGrid
      );
      updatePedestrians(
        sim.pedestrians,
        sim.vehicles,
        pl,
        dt,
        architecture.buildingGrid,
        (cop) => {
          resolvePoliceShot(cop.x, cop.groundY, cop.z, 62, 0.28, 6, 4);
        }
      );

      // 3. Physics Step for Vehicles + Building + Vehicle + Pedestrian Collisions!
      const physicsCallbacks: PhysicsCallbacks = {
        onParticle: (p) => {
          sim.particles.push(p);
          if (sim.particles.length > 260) sim.particles.shift();
        },
        onDriftPoints: (pts) => {
          sim.driftChain += pts;
          sim.driftResetTimer = 1.6;
          if (sim.activeMission?.def.type === 'DRIFT_RUN') {
            sim.activeMission.driftPointsEarned += pts;
          }
        },
        onHitPedestrian: (ped, impactSpeedMs, byPlayer) => {
          if (byPlayer) {
            audio?.playCollision(Math.min(1, impactSpeedMs / 18));
            inputMgr.triggerRumble(0.5, 0.35, 110);
            pl.wantedHeat = Math.min(1000, pl.wantedHeat + 145);
            pl.wantedLevel = Math.max(pl.wantedLevel, pl.wantedHeat > 480 ? 2 : 1);
            pl.wantedCooldown = 16;
            if (!ped.alive) {
              pl.cash += 15 + Math.floor(Math.random() * 25);
            }
          }
          sim.particles.push({
            x: ped.x,
            y: ped.groundY + 1.0,
            z: ped.z,
            vx: (Math.random() - 0.5) * 4,
            vy: 3.0,
            vz: (Math.random() - 0.5) * 4,
            size: 0.45,
            life: 0,
            maxLife: 0.35,
            color: '#ef4444',
          });
        },
        onCollision: (v, intensity, hitVeh) => {
          if (v.id === pl.inVehicleId || hitVeh?.id === pl.inVehicleId) {
            audio?.playCollision(intensity);
            inputMgr.triggerRumble(intensity * 0.85, intensity * 0.55, 160);
            if (hitVeh && hitVeh.aiType === 'POLICE' && intensity > 0.25) {
              pl.wantedLevel = Math.max(pl.wantedLevel, 2);
              pl.wantedHeat = Math.min(1000, pl.wantedHeat + 260);
              pl.wantedCooldown = 16;
            } else if (hitVeh && hitVeh.aiType === 'TRAFFIC' && intensity > 0.45) {
              pl.wantedHeat = Math.min(1000, pl.wantedHeat + 95);
              if (pl.wantedHeat > 150) {
                pl.wantedLevel = Math.max(pl.wantedLevel, 1);
                pl.wantedCooldown = 12;
              }
            }
          }
          for (let k = 0; k < 4; k++) {
            sim.particles.push({
              x: v.x + (Math.random() - 0.5) * 2.2,
              y: v.y + 0.8,
              z: v.z + (Math.random() - 0.5) * 2.2,
              vx: (Math.random() - 0.5) * 9,
              vy: 2 + Math.random() * 4,
              vz: (Math.random() - 0.5) * 9,
              size: 0.4,
              life: 0,
              maxLife: 0.25,
              color: '#fbbf24',
            });
          }
        },
      };

      for (const v of sim.vehicles) {
        const isPl = v.id === pl.inVehicleId;
        stepVehiclePhysics(v, dt, sim.weather, isPl, physicsCallbacks);
        resolveVehicleBuildingCollisions(
          v,
          architecture.buildingGrid,
          physicsCallbacks,
          architecture.wallGrid
        );
      }
      resolveVehiclePairCollisions(sim.vehicles, physicsCallbacks);
      resolveVehiclePedestrianCollisions(
        sim.vehicles,
        sim.pedestrians,
        pl.inVehicleId,
        physicsCallbacks
      );

      // Sync player position to vehicle & accumulate real odometer miles
      if (playerVehicle) {
        pl.x = playerVehicle.x;
        pl.y = playerVehicle.y;
        pl.z = playerVehicle.z;
        pl.vx = playerVehicle.vx;
        pl.vy = playerVehicle.vy;
        pl.vz = playerVehicle.vz;
        pl.angle = playerVehicle.angle;

        if (playerVehicle.health <= 0) {
          pl.inVehicleId = null;
          const exitSpot = findSafePlayerExitSpot(playerVehicle, architecture);
          pl.x = exitSpot.x;
          pl.y = exitSpot.y;
          pl.z = exitSpot.z;
          pl.vy = 0;
          pl.health = Math.max(25, pl.health - 20);
          showToast(
            'Vehicle Wrecked!',
            'Find another ride or head to 253 Customs'
          );
        }
      }

      const stepMeters = Math.hypot(pl.x - prevPlayerX, pl.z - prevPlayerZ);
      if (stepMeters > 0.01 && stepMeters < 80) {
        pl.tripMiles += stepMeters / METERS_PER_MILE;
      }

      // Bank drift chain
      if (sim.driftChain > 0) {
        if (playerVehicle?.isDrifting) {
          sim.driftResetTimer = 1.6;
        } else {
          sim.driftResetTimer -= dt;
          if (sim.driftResetTimer <= 0) {
            const banked = Math.round(sim.driftChain);
            if (banked >= 50) {
              const cashBonus = Math.min(450, Math.round(banked * 0.08));
              pl.cash += cashBonus;
              pl.totalDriftScore += banked;
              if (banked > pl.bestDriftChain) pl.bestDriftChain = banked;
              persistPlayerProgress(pl);
              showToast(
                `Clean Drift · +$${cashBonus}`,
                `${banked.toLocaleString()} drift points banked`,
                2200
              );
            }
            sim.driftChain = 0;
          }
        }
      }

      // 4. Pickups (Health & Weapon Ammo)
      for (const [id, cd] of sim.pickupCooldowns.entries()) {
        if (cd - dt <= 0) sim.pickupCooldowns.delete(id);
        else sim.pickupCooldowns.set(id, cd - dt);
      }

      const activePickups: PickupItem[] = [];
      for (const pk of architecture.pickups) {
        if (sim.pickupCooldowns.has(pk.id)) continue;
        if (Math.hypot(pk.x - pl.x, pk.z - pl.z) < 4.5) {
          sim.pickupCooldowns.set(pk.id, 40);
          audio?.playChime('REPAIR');
          if (pk.kind === 'HEALTH') {
            pl.health = Math.min(pl.maxHealth, pl.health + pk.value);
            showToast('First Aid Kit', `+${pk.value} Health restored`, 2200);
          } else if (pk.kind === 'AMMO' && pk.weaponId) {
            const slot = pl.weapons.find((w) => w.id === pk.weaponId);
            const specW = WEAPONS[pk.weaponId];
            if (slot) {
              slot.ammo = Math.min(specW.ammoMax, slot.ammo + pk.value);
              const idx = pl.weapons.indexOf(slot);
              if (idx >= 0) pl.activeWeaponIdx = idx;
              showToast(
                `${specW.name} Resupply`,
                `+${pk.value} rounds loaded`,
                2200
              );
            }
          }
        } else {
          activePickups.push(pk);
        }
      }

      // 5. Tracers & Particles decay
      for (let i = sim.tracers.length - 1; i >= 0; i--) {
        sim.tracers[i].life += dt;
        if (sim.tracers[i].life >= sim.tracers[i].maxLife) {
          sim.tracers.splice(i, 1);
        }
      }
      for (let i = sim.particles.length - 1; i >= 0; i--) {
        const pt = sim.particles[i];
        pt.life += dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.z += pt.vz * dt;
        if (pt.life >= pt.maxLife) {
          sim.particles.splice(i, 1);
        }
      }

      // 6. Wanted Level Cooling, Police Fire & Busted Detection
      if (pl.wantedLevel > 0) {
        let nearestCopDist = Infinity;
        let nearestCop: Vehicle | null = null;
        for (const v of sim.vehicles) {
          if (v.aiType === 'POLICE' && v.id !== pl.inVehicleId && v.health > 5) {
            const d = Math.hypot(v.x - pl.x, v.z - pl.z);
            if (d < nearestCopDist) {
              nearestCopDist = d;
              nearestCop = v;
            }
          }
        }

        if (nearestCopDist < 180) {
          pl.wantedCooldown = Math.min(18, pl.wantedCooldown + dt * 0.5);
        } else {
          pl.wantedCooldown -= dt;
          if (pl.wantedCooldown <= 0) {
            pl.wantedLevel = 0;
            pl.wantedHeat = 0;
            showToast('Heat Cleared', 'You lost Tacoma PD', 2800);
          }
        }

        // Patrol cruiser drive-by fire (only while officers haven't dismounted onto foot)
        if (
          pl.wantedLevel >= 2 &&
          nearestCop &&
          !nearestCop.copOfficersDeployed &&
          nearestCopDist < 44
        ) {
          sim.policeShotTimer -= dt;
          if (sim.policeShotTimer <= 0) {
            sim.policeShotTimer = Math.max(0.75, 1.9 - pl.wantedLevel * 0.2) + Math.random() * 0.45;
            resolvePoliceShot(nearestCop.x, nearestCop.y, nearestCop.z, 54, 0.42, 6, 4);
          }
        }

        if (pl.health <= 0) {
          setBustedReason('You were taken down by Tacoma PD.');
          setGameState('BUSTED');
          scheduleNext();
          return;
        }

        const playerSpeed = Math.hypot(pl.vx, pl.vz);
        if (nearestCopDist < 15 && playerSpeed < 3.5) {
          sim.bustedHoldTimer += dt;
          if (sim.bustedHoldTimer >= 2.2) {
            setBustedReason('Tacoma Police boxed in your ride.');
            setGameState('BUSTED');
            scheduleNext();
            return;
          }
        } else {
          sim.bustedHoldTimer = Math.max(0, sim.bustedHoldTimer - dt * 1.5);
        }
      }

      // 7. Landmark Discovery & 253 Customs Armory/Repair
      let nearbyPrompt: string | null = null;
      const customsLm = LANDMARKS.find((l) => l.kind === 'CUSTOMS_253');
      if (
        customsLm &&
        Math.hypot(pl.x - customsLm.x, pl.z - customsLm.z) < 42
      ) {
        nearbyPrompt = playerVehicle
          ? 'Press R / Xbox B — 253 Customs Repair, Respray, Full Ammo & Clear Heat ($150)'
          : 'Press R / Xbox B — 253 Armory Full Ammo & Medkit ($100)';
        if (input.interactPressed) {
          const cost = playerVehicle ? 150 : 100;
          if (pl.cash >= cost) {
            pl.cash -= cost;
            if (playerVehicle) {
              playerVehicle.health = 100;
              const palette = VEHICLE_SPECS[playerVehicle.specId].defaultColors;
              playerVehicle.color =
                palette[Math.floor(Math.random() * palette.length)];
            }
            pl.health = pl.maxHealth;
            for (const slot of pl.weapons) {
              if (WEAPONS[slot.id].ammoMax > 0) {
                slot.ammo = WEAPONS[slot.id].ammoMax;
              }
            }
            pl.wantedLevel = 0;
            pl.wantedHeat = 0;
            audio?.playChime('REPAIR');
            persistPlayerProgress(pl);
            showToast(
              '253 Customs & Armory Complete',
              'Vehicle repaired, ammo stocked & Wanted heat cleared'
            );
          } else {
            showToast(`Need $${cost}`, 'Bank drift points or run a contract for cash');
          }
        }
      }

      for (const lm of LANDMARKS) {
        if (!pl.discoveredLandmarks.includes(lm.id)) {
          if (Math.hypot(pl.x - lm.x, pl.z - lm.z) < lm.radius) {
            pl.discoveredLandmarks.push(lm.id);
            pl.cash += 250;
            audio?.playChime('LANDMARK');
            persistPlayerProgress(pl);
            showToast(
              `Landmark Discovered: ${lm.name}`,
              `${lm.town} · +$250 Discovery Bonus`
            );
          }
        }
      }

      // Enter Vehicle Prompt
      if (!playerVehicle && !nearbyPrompt) {
        let closestV: Vehicle | null = null;
        let bestD = 7.5;
        for (const v of sim.vehicles) {
          const d = Math.hypot(v.x - pl.x, v.z - pl.z);
          if (d < bestD) {
            bestD = d;
            closestV = v;
          }
        }
        if (closestV) {
          nearbyPrompt = `Press F / Xbox Y to enter ${VEHICLE_SPECS[closestV.specId].name}`;
        }
      }

      // 8. Missions
      let targetDistMiles: number | null = null;
      if (!sim.activeMission) {
        for (const m of MISSIONS) {
          if (Math.hypot(pl.x - m.startX, pl.z - m.startZ) < 28) {
            nearbyPrompt = `Press R / Xbox B — Start "${m.title}" ($${m.rewardCash.toLocaleString()})`;
            if (input.interactPressed) {
              audio?.init();
              let missionVehId: string | undefined;
              if (m.spawnVehicle) {
                const mv = createVehicle(
                  m.spawnVehicle,
                  m.startX,
                  m.startZ,
                  -Math.PI / 2,
                  'NONE',
                  undefined,
                  getDrivableElevation(m.startX, m.startZ)
                );
                sim.vehicles.unshift(mv);
                pl.inVehicleId = mv.id;
                playerVehicle = mv;
                missionVehId = mv.id;
              }
              if (m.wantedStars) {
                pl.wantedLevel = Math.max(pl.wantedLevel, m.wantedStars);
                pl.wantedCooldown = 20;
              }
              sim.activeMission = {
                def: m,
                timeRemaining: m.timeLimitSec,
                checkpointIdx: 0,
                driftPointsEarned: 0,
                phase: 'GO_TO_TARGET',
                missionVehicleId: missionVehId,
              };
              showToast(`Contract Started: ${m.title}`, m.summary, 4800);
            }
            break;
          }
        }
      } else {
        const am = sim.activeMission;
        am.timeRemaining -= dt;

        let tx = am.def.targetX;
        let tz = am.def.targetZ;
        if (am.def.type === 'CHECKPOINT_SPRINT' && am.def.checkpoints) {
          const cp = am.def.checkpoints[am.checkpointIdx];
          if (cp) {
            tx = cp.x;
            tz = cp.z;
          }
        }
        targetDistMiles = Math.hypot(tx - pl.x, tz - pl.z) / METERS_PER_MILE;

        if (am.timeRemaining <= 0) {
          sim.activeMission = null;
          showToast(
            'Contract Time Expired',
            'Head back to any gold marker to try again'
          );
        } else if (am.def.type === 'CHECKPOINT_SPRINT' && am.def.checkpoints) {
          const cp = am.def.checkpoints[am.checkpointIdx];
          if (cp && Math.hypot(pl.x - cp.x, pl.z - cp.z) < 32) {
            am.checkpointIdx++;
            audio?.playChime('LANDMARK');
            if (am.checkpointIdx >= am.def.checkpoints.length) {
              pl.cash += am.def.rewardCash;
              if (!pl.completedMissions.includes(am.def.id)) {
                pl.completedMissions.push(am.def.id);
              }
              audio?.playChime('MISSION');
              persistPlayerProgress(pl);
              showToast(
                `Contract Complete: +$${am.def.rewardCash.toLocaleString()}`,
                am.def.title
              );
              sim.activeMission = null;
            }
          }
        } else if (am.def.type === 'DRIFT_RUN') {
          const reachedEnd =
            Math.hypot(pl.x - am.def.targetX, pl.z - am.def.targetZ) < 38;
          const targetPts = am.def.targetDriftPoints ?? 2500;
          if (reachedEnd && am.driftPointsEarned >= targetPts) {
            pl.cash += am.def.rewardCash;
            if (!pl.completedMissions.includes(am.def.id)) {
              pl.completedMissions.push(am.def.id);
            }
            audio?.playChime('MISSION');
            persistPlayerProgress(pl);
            showToast(
              `Ruston Drift Cleared: +$${am.def.rewardCash.toLocaleString()}`,
              `${Math.round(am.driftPointsEarned).toLocaleString()} drift pts`
            );
            sim.activeMission = null;
          }
        } else {
          if (am.phase === 'GO_TO_TARGET') {
            if (Math.hypot(pl.x - am.def.targetX, pl.z - am.def.targetZ) < 35) {
              if (am.def.type === 'GETAWAY' && pl.wantedLevel > 0) {
                am.phase = 'ESCAPE_POLICE';
                showToast(
                  'Reached Lakewood Safe Zone',
                  'Now shake Tacoma PD to finish the contract!'
                );
              } else {
                pl.cash += am.def.rewardCash;
                if (!pl.completedMissions.includes(am.def.id)) {
                  pl.completedMissions.push(am.def.id);
                }
                audio?.playChime('MISSION');
                persistPlayerProgress(pl);
                showToast(
                  `Contract Complete: +$${am.def.rewardCash.toLocaleString()}`,
                  am.def.title
                );
                sim.activeMission = null;
              }
            }
          } else if (am.phase === 'ESCAPE_POLICE' && pl.wantedLevel === 0) {
            pl.cash += am.def.rewardCash;
            if (!pl.completedMissions.includes(am.def.id)) {
              pl.completedMissions.push(am.def.id);
            }
            audio?.playChime('MISSION');
            persistPlayerProgress(pl);
            showToast(
              `Clean Getaway: +$${am.def.rewardCash.toLocaleString()}`,
              am.def.title
            );
            sim.activeMission = null;
          }
        }
      }

      // 9. Audio Update
      const speedMph = playerVehicle ? playerVehicle.speedMph : 0;
      const anySiren =
        Boolean(playerVehicle?.sirenOn) ||
        (pl.wantedLevel > 0 &&
          sim.vehicles.some(
            (v) =>
              v.aiType === 'POLICE' && Math.hypot(v.x - pl.x, v.z - pl.z) < 260
          ));
      audio?.updateContinuous(
        Boolean(playerVehicle),
        playerVehicle?.rpm ?? 900,
        playerVehicle?.throttle ?? 0,
        Boolean(playerVehicle?.isDrifting),
        speedMph,
        anySiren,
        sim.timeSec
      );

      // 10. Render 3D World & 2D Radar Minimap
      threeScene.updateAndRender({
        dt,
        timeSec: sim.timeSec,
        weather: sim.weather,
        dayTimeHours: sim.dayTimeHours,
        player: pl,
        vehicles: sim.vehicles,
        pedestrians: sim.pedestrians,
        pickups: activePickups,
        tracers: sim.tracers,
        particles: sim.particles,
        activeMission: sim.activeMission,
        camYaw: sim.camYaw,
        camPitch: sim.camPitch,
        camZoomBias: sim.userZoomBias,
      });

      const miniCanvas = minimapCanvasRef.current;
      if (miniCanvas) {
        const mctx = miniCanvas.getContext('2d');
        if (mctx) {
          renderMinimap(
            mctx,
            miniCanvas.width,
            pl,
            sim.vehicles,
            sim.activeMission,
            architecture.buildingGrid,
            sim.pedestrians
          );
        }
      }

      // 11. Throttled HUD Sync
      hudSyncAccum += dt;
      if (hudSyncAccum >= 0.065) {
        hudSyncAccum = 0;
        const loc = getLocationInfo(pl.x, pl.z);
        const activeSlot = pl.weapons[pl.activeWeaponIdx] ?? pl.weapons[0];
        const activeWep = WEAPONS[activeSlot.id];

        let missionHud: HudSnapshot['activeMission'] = null;
        if (sim.activeMission) {
          const am = sim.activeMission;
          let objective = 'Reach the green destination beacon';
          let progressLabel: string | undefined;
          if (am.def.type === 'CHECKPOINT_SPRINT' && am.def.checkpoints) {
            objective = `Hit checkpoint ${am.checkpointIdx + 1} of ${am.def.checkpoints.length}`;
          } else if (am.def.type === 'DRIFT_RUN') {
            const target = am.def.targetDriftPoints ?? 2500;
            objective =
              am.driftPointsEarned >= target
                ? 'Drift target met! Cross the Point Defiance finish beacon'
                : 'Drift Ruston Way curves, then reach Point Defiance';
            progressLabel = `Drift: ${Math.round(am.driftPointsEarned).toLocaleString()} / ${target.toLocaleString()}`;
          } else if (am.phase === 'ESCAPE_POLICE') {
            objective = 'Lose Tacoma PD to complete the getaway';
          }
          missionHud = {
            title: am.def.title,
            objective,
            timeRemaining: am.timeRemaining,
            progressLabel,
            distanceMiles: targetDistMiles ?? 0,
          };
        }

        setHud({
          cash: pl.cash,
          health: pl.health,
          vehicleHealth: playerVehicle ? playerVehicle.health : null,
          vehicleName: playerVehicle
            ? VEHICLE_SPECS[playerVehicle.specId].name
            : null,
          speedMph: playerVehicle ? playerVehicle.speedMph : 0,
          gear: playerVehicle ? playerVehicle.gear : 1,
          rpmRatio: playerVehicle ? playerVehicle.rpm / 7500 : 0,
          isDrifting: Boolean(playerVehicle?.isDrifting),
          driftChainPoints: sim.driftChain,
          wantedLevel: pl.wantedLevel,
          wantedFlashing: pl.wantedLevel > 0,
          district: loc.district,
          street: loc.street,
          weather: sim.weather,
          timeOfDayLabel: formatTimeOfDay(sim.dayTimeHours),
          autoTimeCycle: sim.autoTimeCycle,
          discoveredCount: pl.discoveredLandmarks.length,
          totalLandmarks: LANDMARKS.length,
          tripMiles: pl.tripMiles,
          activeWeapon: activeWep,
          activeAmmo: activeSlot.ammo,
          targetDistanceMiles: targetDistMiles,
          activeMission: missionHud,
          nearbyPrompt,
          gamepadConnected: input.gamepadConnected,
          gamepadName: input.gamepadName,
          muted: Boolean(audio?.muted),
        });
      }

      scheduleNext();
    };

    scheduleNext();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      window.removeEventListener('resize', handleResize);
      threeScene.dispose();
      threeRef.current = null;
    };
  }, [architecture, handleCycleWeather, persistPlayerProgress, showToast]);

  const handleTouchUpdate = useCallback((partial: Partial<TouchInputValues>) => {
    audioRef.current?.init();
    inputRef.current?.setTouchValues(partial);
  }, []);

  const handleTouchAction = useCallback(
    (action: 'ENTER_EXIT' | 'INTERACT' | 'SIREN_HORN' | 'WEAPON_CYCLE') => {
      audioRef.current?.init();
      inputRef.current?.triggerTouchAction(action);
    },
    []
  );

  const touchControlsVisible =
    gameState === 'PLAYING' &&
    !mapOpen &&
    (touchMode === 'ALWAYS_ON' ||
      (touchMode === 'AUTO' &&
        isTouchDevice &&
        !gamepadConnectedUI &&
        !hud.gamepadConnected));

  void WEAPON_ORDER;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-950">
      {gameState === 'TITLE_MENU' && (
        <TitleScreen
          savedProgress={savedProgress}
          gamepadConnected={gamepadConnectedUI}
          onStartGame={handleStartGame}
          onResetProgress={handleResetProgress}
        />
      )}

      {/* Main 3D WebGL Canvas Mount */}
      <div
        ref={canvasMountRef}
        className={`w-full h-full ${
          gameState === 'TITLE_MENU'
            ? 'fixed inset-0 invisible pointer-events-none'
            : 'block'
        }`}
      />

      {gameState !== 'TITLE_MENU' && (
        <GameHud
          hud={hud}
          minimapCanvasRef={minimapCanvasRef}
          toast={toast}
          touchControlsVisible={touchControlsVisible}
          onOpenMap={() => {
            setMapInitialTab('ATLAS');
            setMapOpen(true);
          }}
          onOpenRoadEditor={() => {
            setMapInitialTab('ROADS');
            setMapOpen(true);
          }}
          onOpenBuildingEditor={() => {
            setMapInitialTab('BUILDINGS');
            setMapOpen(true);
          }}
          onPause={() =>
            setGameState((p) => (p === 'PLAYING' ? 'PAUSED' : 'PLAYING'))
          }
          onToggleMute={handleToggleMute}
          onCycleWeather={handleCycleWeather}
          onToggleAutoTime={handleToggleAutoTime}
        />
      )}

      {/* Mobile Touch Controls — automatically hidden whenever an Xbox controller is connected */}
      {touchControlsVisible && (
        <MobileTouchControls
          inVehicle={Boolean(hud.vehicleName)}
          hasNearbyAction={Boolean(
            hud.nearbyPrompt && !hud.nearbyPrompt.includes('to enter')
          )}
          activeWeaponShort={hud.activeWeapon.shortName}
          onUpdateTouch={handleTouchUpdate}
          onTriggerAction={handleTouchAction}
        />
      )}

      {/* Full Tacoma & Pierce County Interactive Atlas + Road & Building Editor Modal */}
      {mapOpen && simRef.current && (
        <TacomaFullMapModal
          playerX={simRef.current.player.x}
          playerZ={simRef.current.player.z}
          playerAngle={simRef.current.player.angle}
          baseBuildings={architecture.baseBuildings}
          vehicles={simRef.current.vehicles}
          discoveredLandmarks={simRef.current.player.discoveredLandmarks}
          completedMissions={simRef.current.player.completedMissions}
          initialEditorTab={mapInitialTab}
          onClose={() => setMapOpen(false)}
          onFastTravel={handleFastTravel}
          onSaveCustomRoads={handleSaveCustomRoads}
          onSaveBuildingEdits={handleSaveBuildingEdits}
        />
      )}

      {/* Pause Modal */}
      {gameState === 'PAUSED' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/88 p-6">
          <div className="bg-slate-900 border border-slate-700 rounded-xl p-7 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-3xl font-extrabold text-white">
                  Game Paused
                </h2>
                <p className="text-sm text-slate-400 mt-1">
                  {hud.district} · {hud.tripMiles.toFixed(1)} mi driven ·{' '}
                  {hud.discoveredCount}/{LANDMARKS.length} spots
                </p>
              </div>
              <PWAInstallButton compact />
            </div>

            <div className="mt-5 p-4 rounded-lg bg-slate-950/70 border border-slate-800 text-xs text-slate-300 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-amber-400">Touch Controls</span>
                <span className="text-[11px] text-slate-400">
                  {gamepadConnectedUI
                    ? 'Xbox Active'
                    : isTouchDevice
                    ? 'Touch Ready'
                    : 'Desktop'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['AUTO', 'ALWAYS_ON', 'ALWAYS_OFF'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setTouchMode(m)}
                    className={`px-2 py-1.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                      touchMode === m
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {m === 'AUTO'
                      ? 'Auto (Hide Xbox)'
                      : m === 'ALWAYS_ON'
                      ? 'Always Show'
                      : 'Always Hide'}
                  </button>
                ))}
              </div>
            </div>

            {simRef.current && (
              <div className="mt-4 p-4 rounded-lg bg-slate-950/70 border border-slate-800 text-xs text-slate-300 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-amber-400">Character Skin</span>
                  <button
                    onClick={handleToggleAutoTime}
                    className="text-[11px] text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    Clock: {hud.timeOfDayLabel} ({hud.autoTimeCycle ? 'Live' : 'Paused'})
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {CHARACTER_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      onClick={() => handleUpdateAppearanceInGame(preset.appearance)}
                      className="px-2 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-200 text-left cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-400">Skin Tone</span>
                  <div className="flex items-center gap-1.5">
                    {SKIN_TONES.map((st) => (
                      <button
                        key={st.id}
                        onClick={() => handleUpdateAppearanceInGame({ skinTone: st.hex })}
                        className={`w-4 h-4 rounded-full border cursor-pointer ${
                          simRef.current?.player.appearance.skinTone === st.hex
                            ? 'border-amber-400 scale-110'
                            : 'border-slate-700'
                        }`}
                        style={{ backgroundColor: st.hex }}
                        title={st.label}
                      />
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={simRef.current.player.appearance.outfit}
                    onChange={(e) =>
                      handleUpdateAppearanceInGame({
                        outfit: e.target.value as CharacterAppearance['outfit'],
                      })
                    }
                    className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-200"
                  >
                    {OUTFIT_STYLES.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={simRef.current.player.appearance.hairStyle}
                    onChange={(e) =>
                      handleUpdateAppearanceInGame({
                        hairStyle: e.target.value as CharacterAppearance['hairStyle'],
                      })
                    }
                    className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-200"
                  >
                    {HAIR_STYLES.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="mt-4 p-4 rounded-lg bg-slate-950/70 border border-slate-800 text-xs text-slate-300 space-y-1.5">
              <div className="font-semibold text-amber-400 mb-1">
                3D Controls & Combat
              </div>
              <div>Drive / Walk: WASD or Left Stick · Camera: Mouse Drag or Right Stick</div>
              <div>Weapons (1–5 / Tab / D-Pad L-R): Fists, Pistol, Shotgun, SMG, Carbine</div>
              <div>Shoot / Punch: Left Click, G, Xbox RT (On Foot), or LB (Drive-By)</div>
              <div>Drift / Sprint: Space or Xbox A/RB · Enter Car: F / E or Xbox Y</div>
              <div>Contracts / 253 Customs: R / Xbox B · Atlas Map: M / View</div>
            </div>

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                onClick={() => setGameState('PLAYING')}
                className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
              >
                Resume Game
              </button>
              <button
                onClick={() => {
                  setGameState('PLAYING');
                  setMapInitialTab('ATLAS');
                  setMapOpen(true);
                }}
                className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-medium text-sm transition-colors cursor-pointer"
              >
                Open Tacoma Atlas
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => {
                    setGameState('PLAYING');
                    setMapInitialTab('ROADS');
                    setMapOpen(true);
                  }}
                  className="py-2.5 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 border border-sky-500/40 text-sky-200 font-medium text-xs sm:text-sm transition-colors cursor-pointer"
                >
                  Road Editor
                </button>
                <button
                  onClick={() => {
                    setGameState('PLAYING');
                    setMapInitialTab('BUILDINGS');
                    setMapOpen(true);
                  }}
                  className="py-2.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/40 text-emerald-200 font-medium text-xs sm:text-sm transition-colors cursor-pointer"
                >
                  Building Editor
                </button>
              </div>
              <button
                onClick={() => {
                  audioRef.current?.silenceContinuous();
                  setGameState('TITLE_MENU');
                }}
                className="w-full py-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 font-medium text-sm transition-colors cursor-pointer"
              >
                Return to Title Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Busted / Downed Modal */}
      {gameState === 'BUSTED' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/88 p-6">
          <div className="bg-slate-900 border border-red-500/50 rounded-xl p-7 max-w-md w-full shadow-2xl text-center">
            <div className="font-display text-4xl font-extrabold text-red-500 tracking-wide">
              BUSTED
            </div>
            <p className="text-sm text-slate-300 mt-2">{bustedReason}</p>
            <p className="text-xs text-slate-400 mt-1">
              Pierce County bail costs $200. Your discovered landmarks, miles driven, and remaining cash are saved.
            </p>
            <div className="mt-6 flex gap-3">
              <button
                onClick={handleRespawnAfterBust}
                className="flex-1 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
              >
                Post Bail & Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
