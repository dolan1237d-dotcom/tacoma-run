export type GameState = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'MISSION_COMPLETE' | 'BUSTED';

export type WeatherMode = 'DAYLIGHT_CLEAR' | 'GOLDEN_DUSK' | 'PNW_RAIN' | 'MIDNIGHT_NEON';

export type WeaponId = 'FISTS' | 'PISTOL' | 'SHOTGUN' | 'SMG' | 'RIFLE';

export type HairStyle =
  | 'SHORT_FADE'
  | 'LONG_WAVY'
  | 'AFRO'
  | 'PONYTAIL'
  | 'BEANIE'
  | 'CAP'
  | 'BUZZ';

export type OutfitStyle =
  | 'TACOMA_HOODIE'
  | 'LEATHER_JACKET'
  | 'FLANNEL_PNW'
  | 'VARSITY_253'
  | 'SUIT_EXECUTIVE'
  | 'TACTICAL_VEST';

export type FacialHairStyle = 'NONE' | 'STUBBLE' | 'BEARD';

export interface CharacterAppearance {
  skinTone: string;
  hairStyle: HairStyle;
  hairColor: string;
  outfit: OutfitStyle;
  shirtColor: string;
  pantsColor: string;
  shoeColor: string;
  facialHair: FacialHairStyle;
  sunglasses?: boolean;
}

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  shortName: string;
  damage: number;
  range: number; // meters
  fireRate: number; // shots per sec
  pellets: number;
  spread: number; // radians
  ammoMax: number; // -1 for melee
  isMelee?: boolean;
  canDriveBy?: boolean;
}

export type VehicleClass =
  | 'COUPE_90S'
  | 'TACOMA_MUSCLE'
  | 'PATROL_CRUISER'
  | 'RUSTON_ROADSTER'
  | 'RAINIER_4X4'
  | 'PORT_BOX_TRUCK';

export interface VehicleSpec {
  id: VehicleClass;
  name: string;
  subtitle: string;
  length: number; // meters
  width: number; // meters
  height: number; // meters
  mass: number; // kg
  maxEngineAccel: number; // m/s^2
  maxBrakeAccel: number;
  maxReverseAccel: number;
  topSpeed: number; // m/s (1 m/s = 2.237 mph)
  frontGrip: number;
  rearGrip: number;
  driftGrip: number;
  steerSpeed: number;
  maxSteerAngle: number;
  drag: number;
  rollingResistance: number;
  offroadPenalty: number;
  isPolice?: boolean;
  defaultColors: string[];
}

export interface Vehicle {
  id: string;
  specId: VehicleClass;
  x: number; // East-West (meters)
  y: number; // Vertical terrain elevation (meters)
  z: number; // North-South (meters, negative = North toward Point Defiance)
  angle: number; // yaw radians (0 = +X, PI/2 = +Z)
  pitch: number; // slope pitch (radians, + = nose up)
  roll: number; // slope lateral roll (radians)
  vx: number;
  vy: number;
  vz: number;
  angularVelocity: number;
  steerAngle: number;
  throttle: number;
  brake: number;
  handbrake: boolean;
  rpm: number;
  gear: number;
  speedMph: number;
  slipAngle: number;
  isDrifting: boolean;
  color: string;
  health: number;
  maxHealth: number;
  sirenOn: boolean;
  sirenPhase: number;
  isPlayerOwned: boolean;
  aiType: 'NONE' | 'TRAFFIC' | 'POLICE' | 'PARKED';
  aiTargetRoadIdx?: number;
  aiTargetPtIdx?: number;
  aiDir?: 1 | -1;
  headlightsOn: boolean;
  wheelSpin: number;
  copOfficersDeployed?: boolean;
}

export interface WeaponSlot {
  id: WeaponId;
  ammo: number;
}

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  angle: number;
  vx: number;
  vy: number;
  vz: number;
  health: number;
  maxHealth: number;
  cash: number;
  inVehicleId: string | null;
  walkAnim: number;
  isSprinting: boolean;
  wantedLevel: number;
  wantedHeat: number;
  wantedCooldown: number;
  discoveredLandmarks: string[];
  completedMissions: string[];
  totalDriftScore: number;
  bestDriftChain: number;
  tripMiles: number;
  weapons: WeaponSlot[];
  activeWeaponIdx: number;
  fireCooldown: number;
  meleeAnimTimer: number;
  aiming: boolean;
  appearance: CharacterAppearance;
}

export interface Point2D {
  x: number;
  z: number;
}

export interface RoadSegment {
  id: string;
  name: string;
  district: string;
  points: Point2D[];
  width: number; // meters
  lanes: number;
  mapClass?: number;
  isHighway?: boolean;
  isBridge?: boolean;
  isDirt?: boolean;
  hasSidewalk?: boolean;
  speedLimitMph: number;
  isCustom?: boolean;
  customRoadId?: string;
  culDeSac?: {
    x: number;
    z: number;
    radius: number;
  };
}

export type CustomRoadPreset =
  | 'RESIDENTIAL'
  | 'SIDE_ROAD'
  | 'CUL_DE_SAC'
  | 'AVENUE'
  | 'DIRT';

export interface CustomRoadDef {
  id: string;
  name: string;
  preset: CustomRoadPreset;
  controlPoints: Point2D[];
  width: number; // meters (6..22)
  curveSmoothness: number; // 0..1
  culDeSacRadius?: number; // meters (10..26) when preset === 'CUL_DE_SAC'
  hasSidewalk: boolean;
  isDirt: boolean;
  speedLimitMph: number;
  createdAt: number;
}

export interface WaterBody {
  id: string;
  name: string;
  polygon: Point2D[];
  isBay?: boolean;
}

export interface ParkZone {
  id: string;
  name: string;
  polygon: Point2D[];
  surface: 'GRASS' | 'SAND';
}

export type BuildingStyle =
  | 'BRICK'
  | 'MODERN_GLASS'
  | 'WAREHOUSE'
  | 'HOUSE'
  | 'COMMERCIAL'
  | 'APARTMENT'
  | 'GAS_STATION'
  | 'DOME'
  | 'TOWER';

export interface Building {
  id: string;
  x: number;
  z: number;
  baseY: number; // Elevation of building floor / roof pad
  foundationDepth: number; // Retaining foundation height down to lowest slope corner
  w: number;
  d: number; // depth along Z
  angle?: number; // footprint rotation in radians around vertical Y axis
  height: number; // 3D Y height in meters
  roofColor: string;
  wallColor: string;
  style: BuildingStyle;
  label?: string;
  isCustom?: boolean;
}

export interface CustomBuildingDef {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  angle?: number;
  height: number;
  roofColor: string;
  wallColor: string;
  style: BuildingStyle;
  label?: string;
  createdAt: number;
}

export interface BuildingEditOverride {
  x?: number;
  z?: number;
  w?: number;
  d?: number;
  angle?: number;
  height?: number;
  roofColor?: string;
  wallColor?: string;
  style?: BuildingStyle;
  label?: string;
}

export interface BuildingEditsState {
  added: CustomBuildingDef[];
  overrides: Record<string, BuildingEditOverride>;
  deletedIds: string[];
}

export interface TreeProp {
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  variant: 'FIR' | 'DECIDUOUS';
}

export interface StreetProp {
  kind: 'STREETLIGHT' | 'TRAFFIC_LIGHT' | 'SIGN';
  x: number;
  y: number;
  z: number;
  angle: number;
  label?: string;
}

export interface RetainingWallDef {
  x1: number;
  z1: number;
  y1: number;
  x2: number;
  z2: number;
  y2: number;
  height: number;
}

export interface StairwayDef {
  x: number;
  z: number;
  baseY: number;
  topY: number;
  length: number;
  width: number;
  angle: number;
  steps: number;
}

export interface ParkingLotDef {
  x: number;
  z: number;
  w: number;
  d: number;
  angle?: number;
}

export interface Landmark {
  id: string;
  name: string;
  town: string;
  description: string;
  x: number;
  z: number;
  radius: number;
  kind:
    | 'TACOMA_DOME'
    | 'BRIDGE_OF_GLASS'
    | 'NARROWS_BRIDGE'
    | 'POINT_DEFIANCE'
    | 'RUSTON_WAY'
    | 'PORT_TACOMA'
    | 'UNION_STATION'
    | 'STADIUM_HIGH'
    | 'WRIGHT_PARK'
    | 'SIXTH_AVE'
    | 'TACOMA_MALL'
    | 'CUSTOMS_253'
    | 'LAKEWOOD_TOWNE'
    | 'GRAVELLY_LAKE'
    | 'PLU_CAMPUS'
    | 'SPANAWAY_LAKE'
    | 'PROCTOR_DISTRICT'
    | 'JBLM_GATE';
}

export interface MissionDef {
  id: string;
  title: string;
  district: string;
  summary: string;
  type: 'TIME_TRIAL' | 'DRIFT_RUN' | 'GETAWAY' | 'CHECKPOINT_SPRINT' | 'REPO_RUN';
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  checkpoints?: Point2D[];
  timeLimitSec: number;
  rewardCash: number;
  targetDriftPoints?: number;
  wantedStars?: number;
  spawnVehicle?: VehicleClass;
}

export interface ActiveMission {
  def: MissionDef;
  timeRemaining: number;
  checkpointIdx: number;
  driftPointsEarned: number;
  phase: 'GO_TO_TARGET' | 'ESCAPE_POLICE';
  missionVehicleId?: string;
}

export interface Pedestrian {
  id: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  angle: number;
  shirtColor: string;
  pantsColor: string;
  skinTone: string;
  hairStyle: HairStyle;
  hairColor: string;
  outfit: OutfitStyle;
  facialHair: FacialHairStyle;
  sunglasses?: boolean;
  walkPhase: number;
  panicTimer: number;
  hp: number;
  alive: boolean;
  ragdollTimer: number; // > 0 when knocked down / launched
  groundY: number;
  vy: number;
  yOffset: number;
  isArmedCop?: boolean;
  shootCooldown?: number;
  sourceVehicleId?: string;
  aimAngle?: number;
}

export interface PickupItem {
  id: string;
  x: number;
  y: number;
  z: number;
  kind: 'CASH' | 'AMMO' | 'HEALTH';
  value: number;
  weaponId?: WeaponId;
  bobPhase: number;
}

export interface BulletTracer {
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface Particle3D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface InputState {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  moveX: number;
  moveY: number;
  sprint: boolean;
  camYawDelta: number;
  camPitchDelta: number;
  fireHeld: boolean;
  firePressed: boolean;
  aimHeld: boolean;
  weaponSwitchIdx: number | null;
  weaponCycleDelta: number;
  enterExitPressed: boolean;
  interactPressed: boolean;
  sirenHornPressed: boolean;
  mapTogglePressed: boolean;
  pausePressed: boolean;
  weatherCyclePressed: boolean;
  zoomCyclePressed: boolean;
  gamepadConnected: boolean;
  gamepadName: string;
}

export interface HudSnapshot {
  cash: number;
  health: number;
  vehicleHealth: number | null;
  vehicleName: string | null;
  speedMph: number;
  gear: number;
  rpmRatio: number;
  isDrifting: boolean;
  driftChainPoints: number;
  wantedLevel: number;
  wantedFlashing: boolean;
  district: string;
  street: string;
  weather: WeatherMode;
  timeOfDayLabel: string;
  autoTimeCycle: boolean;
  discoveredCount: number;
  totalLandmarks: number;
  tripMiles: number;
  activeWeapon: WeaponSpec;
  activeAmmo: number;
  targetDistanceMiles: number | null;
  activeMission: {
    title: string;
    objective: string;
    timeRemaining: number;
    progressLabel?: string;
    distanceMiles: number;
  } | null;
  nearbyPrompt: string | null;
  gamepadConnected: boolean;
  gamepadName: string;
  muted: boolean;
}

export interface SaveProgress {
  cash: number;
  discoveredLandmarks: string[];
  completedMissions: string[];
  bestDriftChain: number;
  totalDriftScore: number;
  tripMiles: number;
  appearance?: CharacterAppearance;
}
