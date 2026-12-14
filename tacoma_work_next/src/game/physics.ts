import {
  getNearbyBuildings,
  getNearbyRetainingWalls,
  getSurfaceAt,
  getWaterSurfaceHeight,
  WATER_BODIES,
  isPointInWater,
  STADIUM_BOWL_CENTER,
  terrainModel,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  WorldArchitecture,
} from './mapData';
import {
  Building,
  Particle3D,
  Pedestrian,
  PlayerState,
  RetainingWallDef,
  StairwayDef,
  Vehicle,
  WeatherMode,
} from './types';
import { VEHICLE_SPECS } from './vehicles';

export interface PhysicsCallbacks {
  onParticle: (p: Particle3D) => void;
  onCollision: (vehicle: Vehicle, intensity: number, hitVehicle?: Vehicle) => void;
  onDriftPoints: (points: number) => void;
  onHitPedestrian: (ped: Pedestrian, impactSpeedMs: number, byPlayer: boolean) => void;
}

interface PushResult {
  x: number;
  z: number;
  nx: number;
  nz: number;
  hit: boolean;
}

function resolveCircleAABB2D(
  px: number,
  pz: number,
  radius: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): { pushX: number; pushZ: number; nx: number; nz: number } | null {
  if (
    px + radius < minX ||
    px - radius > maxX ||
    pz + radius < minZ ||
    pz - radius > maxZ
  ) {
    return null;
  }
  const closestX = Math.max(minX, Math.min(px, maxX));
  const closestZ = Math.max(minZ, Math.min(pz, maxZ));
  const dx = px - closestX;
  const dz = pz - closestZ;
  const distSq = dx * dx + dz * dz;
  if (distSq >= radius * radius) return null;

  const dist = Math.sqrt(distSq);
  let nx = dist > 1e-4 ? dx / dist : 0;
  let nz = dist > 1e-4 ? dz / dist : 0;
  if (dist <= 1e-4) {
    const left = Math.abs(px - minX);
    const right = Math.abs(maxX - px);
    const top = Math.abs(pz - minZ);
    const bottom = Math.abs(maxZ - pz);
    const m = Math.min(left, right, top, bottom);
    if (m === left) {
      nx = -1;
      nz = 0;
    } else if (m === right) {
      nx = 1;
      nz = 0;
    } else if (m === top) {
      nx = 0;
      nz = -1;
    } else {
      nx = 0;
      nz = 1;
    }
  }
  const overlap = radius - dist;
  return {
    pushX: nx * overlap,
    pushZ: nz * overlap,
    nx,
    nz,
  };
}

function resolveCircleSegmentWall(
  px: number,
  pz: number,
  radius: number,
  rw: RetainingWallDef
): { pushX: number; pushZ: number; nx: number; nz: number } | null {
  const vx = rw.x2 - rw.x1;
  const vz = rw.z2 - rw.z1;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-4) return null;

  const t = Math.max(0, Math.min(1, ((px - rw.x1) * vx + (pz - rw.z1) * vz) / lenSq));
  const cx = rw.x1 + t * vx;
  const cz = rw.z1 + t * vz;
  const dx = px - cx;
  const dz = pz - cz;
  const effRadius = radius + 0.72;
  const distSq = dx * dx + dz * dz;
  if (distSq >= effRadius * effRadius) return null;

  const dist = Math.sqrt(distSq);
  let nx: number;
  let nz: number;
  if (dist > 1e-4) {
    nx = dx / dist;
    nz = dz / dist;
  } else {
    const invLen = 1 / Math.sqrt(lenSq);
    nx = -vz * invLen;
    nz = vx * invLen;
  }
  const overlap = effRadius - dist;
  return {
    pushX: nx * overlap,
    pushZ: nz * overlap,
    nx,
    nz,
  };
}

function resolveStadiumBowlColliders(
  px: number,
  py: number,
  pz: number,
  radius: number
): PushResult {
  const bdx = px - STADIUM_BOWL_CENTER.x;
  const bdz = pz - STADIUM_BOWL_CENTER.z;
  if (Math.abs(bdx) > 125 || Math.abs(bdz) > 125) {
    return { x: px, z: pz, nx: 0, nz: 0, hit: false };
  }

  const cosA = Math.cos(STADIUM_BOWL_CENTER.angle);
  const sinA = Math.sin(STADIUM_BOWL_CENTER.angle);
  let lx = bdx * cosA + bdz * sinA;
  let lz = -bdx * sinA + bdz * cosA;
  let hit = false;
  let bestNx = 0;
  let bestNz = 0;

  // Colliders aligned with Bowl local axes matching threeScene.ts geometry
  const bowlBoxes: Array<{
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    maxY: number;
  }> = [
    // Outer brick concourse rim below Stadium High
    { minX: -84.2, maxX: -79.6, minZ: -59.5, maxZ: 59.5, maxY: 56.5 },
    // West endzone concrete bleachers
    { minX: -79.6, maxX: -59.5, minZ: -46.0, maxZ: 46.0, maxY: 54.5 },
    // North concrete sideline stands
    { minX: -66.0, maxX: 56.0, minZ: -58.5, maxZ: -37.8, maxY: 53.5 },
    // South concrete sideline stands
    { minX: -66.0, maxX: 56.0, minZ: 37.8, maxZ: 58.5, maxY: 53.5 },
    // Northeast bay overlook brick retaining wall
    { minX: 59.8, maxX: 64.2, minZ: -43.5, maxZ: 43.5, maxY: 42.5 },
  ];

  for (const box of bowlBoxes) {
    if (py >= box.maxY) continue;
    const res = resolveCircleAABB2D(
      lx,
      lz,
      radius,
      box.minX,
      box.maxX,
      box.minZ,
      box.maxZ
    );
    if (res) {
      lx += res.pushX;
      lz += res.pushZ;
      bestNx = res.nx * cosA - res.nz * sinA;
      bestNz = res.nx * sinA + res.nz * cosA;
      hit = true;
    }
  }

  if (!hit) return { x: px, z: pz, nx: 0, nz: 0, hit: false };
  return {
    x: STADIUM_BOWL_CENTER.x + lx * cosA - lz * sinA,
    z: STADIUM_BOWL_CENTER.z + lx * sinA + lz * cosA,
    nx: bestNx,
    nz: bestNz,
    hit: true,
  };
}

export function getStairwaySurfaceElevation(
  x: number,
  z: number,
  stairways?: StairwayDef[]
): number | null {
  if (!stairways || stairways.length === 0) return null;
  for (const sw of stairways) {
    const dx = x - sw.x;
    const dz = z - sw.z;
    if (Math.abs(dx) > sw.length && Math.abs(dz) > sw.length) continue;
    const cosA = Math.cos(sw.angle);
    const sinA = Math.sin(sw.angle);
    const lx = dx * cosA + dz * sinA;
    const lz = -dx * sinA + dz * cosA;
    if (Math.abs(lx) <= sw.length * 0.5 + 1.2 && Math.abs(lz) <= sw.width * 0.5 + 0.6) {
      const u = Math.max(0, Math.min(1, (lx + sw.length * 0.5) / sw.length));
      return sw.baseY + (sw.topY - sw.baseY) * u;
    }
  }
  return null;
}

export function getWalkableElevation(
  x: number,
  z: number,
  stairways?: StairwayDef[],
  referenceY?: number
): number {
  const groundH = terrainModel.getDrivableHeight(x, z, referenceY);
  const stairH = getStairwaySurfaceElevation(x, z, stairways);
  return stairH !== null ? Math.max(groundH, stairH) : groundH;
}

function resolveStaticStaticObstacles2D(
  startX: number,
  y: number,
  startZ: number,
  radius: number,
  buildingGrid: Map<string, Building[]>,
  wallGrid?: Map<string, RetainingWallDef[]>
): PushResult {
  let x = startX;
  let z = startZ;
  let hit = false;
  let lastNx = 0;
  let lastNz = 0;

  const nearbyB = getNearbyBuildings(buildingGrid, x, z, 110);
  for (const b of nearbyB) {
    if (y >= b.baseY + b.height) continue;
    if (b.angle) {
      const cx = b.x + b.w * 0.5;
      const cz = b.z + b.d * 0.5;
      const cosA = Math.cos(b.angle);
      const sinA = Math.sin(b.angle);
      const dx = x - cx;
      const dz = z - cz;
      const lx = dx * cosA + dz * sinA;
      const lz = -dx * sinA + dz * cosA;
      const res = resolveCircleAABB2D(lx, lz, radius, -b.w * 0.5, b.w * 0.5, -b.d * 0.5, b.d * 0.5);
      if (res) {
        x += res.pushX * cosA - res.pushZ * sinA;
        z += res.pushX * sinA + res.pushZ * cosA;
        lastNx = res.nx * cosA - res.nz * sinA;
        lastNz = res.nx * sinA + res.nz * cosA;
        hit = true;
      }
    } else {
      const res = resolveCircleAABB2D(x, z, radius, b.x, b.x + b.w, b.z, b.z + b.d);
      if (res) {
        x += res.pushX;
        z += res.pushZ;
        lastNx = res.nx;
        lastNz = res.nz;
        hit = true;
      }
    }
  }

  if (wallGrid) {
    const nearbyW = getNearbyRetainingWalls(wallGrid, x, z, 80);
    for (const rw of nearbyW) {
      const minBase = Math.min(rw.y1, rw.y2);
      const maxTop = Math.max(rw.y1, rw.y2) + rw.height;
      // Only collide horizontally when entity is within wall's vertical face (free to walk above terrace!)
      if (y + 1.5 < minBase - 0.5 || y >= maxTop - 0.35) continue;
      const res = resolveCircleSegmentWall(x, z, radius, rw);
      if (res) {
        x += res.pushX;
        z += res.pushZ;
        lastNx = res.nx;
        lastNz = res.nz;
        hit = true;
      }
    }
  }

  const bowlRes = resolveStadiumBowlColliders(x, y, z, radius);
  if (bowlRes.hit) {
    x = bowlRes.x;
    z = bowlRes.z;
    lastNx = bowlRes.nx;
    lastNz = bowlRes.nz;
    hit = true;
  }

  return { x, z, nx: lastNx, nz: lastNz, hit };
}

export function stepVehiclePhysics(
  v: Vehicle,
  dt: number,
  weather: WeatherMode,
  isPlayerControlled: boolean,
  callbacks: PhysicsCallbacks
): void {
  const spec = VEHICLE_SPECS[v.specId];
  const surface = getSurfaceAt(v.x, v.z);

  let surfaceGrip = 1.0;
  let surfaceDrag = 1.0;

  if (surface === 'ASPHALT') {
    surfaceGrip = weather === 'PNW_RAIN' ? 0.85 : 1.0;
    surfaceDrag = 1.0;
  } else if (surface === 'GRASS') {
    surfaceGrip = 1.0 - 0.36 * spec.offroadPenalty;
    surfaceDrag = 1.0 + 1.35 * spec.offroadPenalty;
  } else if (surface === 'SAND') {
    surfaceGrip = 1.0 - 0.52 * spec.offroadPenalty;
    surfaceDrag = 1.0 + 2.2 * spec.offroadPenalty;
  } else if (surface === 'WATER') {
    surfaceGrip = 0.35;
    surfaceDrag = 5.5;
  }

  const healthFactor = v.health < 40 ? 0.65 + (v.health / 40) * 0.35 : 1.0;

  const fx = Math.cos(v.angle);
  const fz = Math.sin(v.angle);
  const rx = -fz;
  const rz = fx;

  let vLong = v.vx * fx + v.vz * fz;
  let vLat = v.vx * rx + v.vz * rz;
  const speed = Math.hypot(vLong, vLat);

  const speedSteerFactor = 1 / (1 + Math.pow(Math.abs(vLong) / 34, 1.45) * 0.68);
  const clampedSteer = Math.max(
    -spec.maxSteerAngle,
    Math.min(spec.maxSteerAngle, v.steerAngle * speedSteerFactor)
  );

  const slope = terrainModel.getSurfaceSlope(
    v.x,
    v.z,
    v.angle,
    spec.length,
    spec.width,
    v.y
  );
  const wasGrounded = v.y <= slope.y + 0.45;
  const gradeGripFactor = wasGrounded ? 1.0 : 0.1;
  const effectiveSurfaceGrip = surfaceGrip * gradeGripFactor;

  let longAccel = 0;
  if (wasGrounded && v.throttle > 0.01) {
    const speedRatio = Math.max(0, vLong / spec.topSpeed);
    const torqueMult = Math.max(0.14, 1.14 - Math.pow(speedRatio, 1.65));
    const heavyHillLoad =
      slope.sinPitch > 0.04 && spec.mass > 2200 ? 0.94 : 1.0;
    longAccel +=
      v.throttle * spec.maxEngineAccel * torqueMult * healthFactor * heavyHillLoad;
  }

  if (wasGrounded && v.brake > 0.01) {
    if (vLong > 2.2) {
      longAccel -= v.brake * spec.maxBrakeAccel * effectiveSurfaceGrip;
    } else {
      const revRatio = Math.max(0, -vLong / (spec.topSpeed * 0.35));
      longAccel -=
        v.brake * spec.maxReverseAccel * Math.max(0.1, 1 - revRatio);
    }
  }

  if (wasGrounded && v.handbrake) {
    longAccel -= Math.sign(vLong) * Math.min(Math.abs(vLong) * 5, 16);
  }

  // Real gravitational slope force: climbs slow down naturally, descents gain speed
  const HILL_GRAVITY = 12.2;
  if (wasGrounded) {
    longAccel -= HILL_GRAVITY * slope.sinPitch;
    // Resist climbing sheer off-road sea bluffs (>~37 deg off-road)
    if (surface !== 'ASPHALT' && slope.sinPitch > 0.6 && vLong > 0) {
      longAccel -= 24.0 * (slope.sinPitch - 0.56);
    }
  }

  const aeroDrag = -vLong * Math.abs(vLong) * spec.drag;
  const rolling = wasGrounded
    ? -vLong * spec.rollingResistance * surfaceDrag
    : 0;
  longAccel += aeroDrag + rolling;

  vLong += longAccel * dt;

  // Hold stationary vehicles cleanly on gentle grades or when brakes/handbrake are engaged
  if (
    wasGrounded &&
    Math.abs(vLong) < 0.35 &&
    v.throttle < 0.05 &&
    v.brake < 0.05 &&
    (Math.abs(slope.sinPitch) < 0.05 || v.handbrake)
  ) {
    vLong = 0;
  }

  const activeGrip = v.handbrake
    ? spec.driftGrip * effectiveSurfaceGrip
    : spec.rearGrip * effectiveSurfaceGrip;

  const throttleOversteer =
    v.throttle > 0.7 && Math.abs(clampedSteer) > 0.12 && spec.rearGrip < 6.0
      ? 0.78
      : 1.0;

  const effectiveLatGrip = activeGrip * throttleOversteer;
  vLat *= Math.exp(-effectiveLatGrip * dt);
  if (wasGrounded) {
    vLat -= HILL_GRAVITY * slope.sinRoll * dt * 0.38;
  }

  // Bicycle yaw model
  const wheelbase = spec.length * 0.66;
  const steerYawRate =
    wasGrounded && Math.abs(vLong) > 0.8
      ? (vLong / wheelbase) * Math.sin(clampedSteer) * 1.1
      : 0;

  const driftSnap =
    wasGrounded && v.handbrake && Math.abs(vLong) > 6
      ? Math.sign(clampedSteer) * Math.abs(clampedSteer) * 2.2 * Math.sign(vLong)
      : 0;

  const targetAngVel = steerYawRate + driftSnap;
  const yawResponse = v.handbrake ? 9.5 : 13.0;
  v.angularVelocity += (targetAngVel - v.angularVelocity) * Math.min(1, yawResponse * dt);
  v.angularVelocity = Math.max(-4.8, Math.min(4.8, v.angularVelocity));

  v.angle += v.angularVelocity * dt;
  v.wheelSpin += (vLong / 0.38) * dt;

  const nfx = Math.cos(v.angle);
  const nfz = Math.sin(v.angle);
  const nrx = -nfz;
  const nrz = nfx;

  const prevX = v.x;
  const prevZ = v.z;

  v.vx = vLong * nfx + vLat * nrx;
  v.vz = vLong * nfz + vLat * nrz;

  v.x += v.vx * dt;
  v.z += v.vz * dt;

  if (v.x < WORLD_MIN_X + 30) {
    v.x = WORLD_MIN_X + 30;
    v.vx = Math.abs(v.vx) * 0.4;
  } else if (v.x > WORLD_MAX_X - 30) {
    v.x = WORLD_MAX_X - 30;
    v.vx = -Math.abs(v.vx) * 0.4;
  }
  if (v.z < WORLD_MIN_Z + 30) {
    v.z = WORLD_MIN_Z + 30;
    v.vz = Math.abs(v.vz) * 0.4;
  } else if (v.z > WORLD_MAX_Z - 30) {
    v.z = WORLD_MAX_Z - 30;
    v.vz = -Math.abs(v.vz) * 0.4;
  }

  // Smooth hill-hugging suspension + true crest ballistic launch
  const nextSlope = terrainModel.getSurfaceSlope(
    v.x,
    v.z,
    v.angle,
    spec.length,
    spec.width,
    v.y
  );
  const slopeVy = vLong * nextSlope.sinPitch;
  const launchDelta = wasGrounded ? v.vy - slopeVy : 0;

  if (wasGrounded && launchDelta <= 3.8 && nextSlope.y >= v.y - 0.55) {
    v.y = nextSlope.y;
    v.vy = slopeVy;
    v.pitch += (nextSlope.pitch - v.pitch) * Math.min(1, 15 * dt);
    v.roll += (nextSlope.roll - v.roll) * Math.min(1, 15 * dt);
  } else {
    v.vy -= 20.0 * dt;
    const projectedY = v.y + v.vy * dt;
    if (projectedY <= nextSlope.y + 0.05) {
      if (v.vy - slopeVy < -8.5 && v.y > nextSlope.y + 0.45) {
        callbacks.onCollision(v, Math.min(0.65, (-v.vy - 8) / 22));
      }
      v.y = nextSlope.y;
      v.vy = slopeVy;
      v.pitch += (nextSlope.pitch - v.pitch) * Math.min(1, 15 * dt);
      v.roll += (nextSlope.roll - v.roll) * Math.min(1, 15 * dt);
    } else {
      v.y = projectedY;
      v.pitch += (0 - v.pitch) * Math.min(1, 2.2 * dt);
      v.roll += (0 - v.roll) * Math.min(1, 2.2 * dt);
    }
  }

  v.speedMph = Math.round(speed * 2.23694);
  v.slipAngle = speed > 2.5 ? Math.atan2(vLat, Math.abs(vLong) + 0.2) : 0;

  const absSlip = Math.abs(v.slipAngle);
  v.isDrifting =
    speed > 9 && (absSlip > 0.23 || (v.handbrake && absSlip > 0.12));

  const speedRatioTop = Math.min(1.05, Math.abs(vLong) / spec.topSpeed);
  const gearThresholds = [0, 0.18, 0.38, 0.60, 0.82, 1.2];
  let gear = 1;
  for (let g = 1; g <= 5; g++) {
    if (speedRatioTop >= gearThresholds[g - 1]) gear = g;
  }
  v.gear = gear;
  const gLow = gearThresholds[gear - 1];
  const gHigh = gearThresholds[gear];
  const gearNorm = Math.max(0, Math.min(1, (speedRatioTop - gLow) / (gHigh - gLow)));
  const targetRpm = 900 + gearNorm * 5800 + (v.isDrifting ? 750 : 0) + v.throttle * 400;
  v.rpm += (Math.min(7500, targetRpm) - v.rpm) * Math.min(1, 10 * dt);

  if (v.isDrifting || (surface === 'SAND' && speed > 7) || (surface === 'WATER' && speed > 4)) {
    const rearOffset = -spec.length * 0.36;
    const cRearX = v.x + nfx * rearOffset;
    const cRearZ = v.z + nfz * rearOffset;

    if (Math.random() < (isPlayerControlled ? 0.72 : 0.25)) {
      const smokeColor =
        surface === 'SAND'
          ? '#d6b88d'
          : surface === 'WATER'
          ? '#bae6fd'
          : surface === 'GRASS'
          ? '#78716c'
          : '#e2e8f0';
      callbacks.onParticle({
        x: cRearX + (Math.random() - 0.5) * spec.width * 0.8,
        y: v.y + 0.35,
        z: cRearZ + (Math.random() - 0.5) * spec.width * 0.8,
        vx: -v.vx * 0.06 + (Math.random() - 0.5) * 2.5,
        vy: 1.5 + Math.random() * 2.0,
        vz: -v.vz * 0.06 + (Math.random() - 0.5) * 2.5,
        size: 0.55 + Math.random() * 0.7,
        life: 0,
        maxLife: 0.5 + Math.random() * 0.35,
        color: smokeColor,
      });
    }

    if (isPlayerControlled && v.isDrifting && surface === 'ASPHALT') {
      callbacks.onDriftPoints(speed * absSlip * dt * 6.5);
    }
  }

  if (surface === 'WATER' && !terrainModel.isBridgeDeckAt(v.x, v.z) && speed < 4) {
    v.x = prevX;
    v.z = prevZ;
    v.vx *= -0.5;
    v.vz *= -0.5;
  }
}

export function resolveVehicleBuildingCollisions(
  v: Vehicle,
  buildingGrid: Map<string, Building[]>,
  callbacks: PhysicsCallbacks,
  wallGrid?: Map<string, RetainingWallDef[]>
): void {
  const spec = VEHICLE_SPECS[v.specId];
  const radius = Math.max(spec.length, spec.width) * 0.38;

  const res = resolveStaticStaticObstacles2D(
    v.x,
    v.y,
    v.z,
    radius,
    buildingGrid,
    wallGrid
  );

  if (res.hit) {
    v.x = res.x;
    v.z = res.z;
    const vn = v.vx * res.nx + v.vz * res.nz;
    if (vn < 0) {
      const impactSpeed = -vn;
      v.vx -= 1.28 * vn * res.nx;
      v.vz -= 1.28 * vn * res.nz;
      v.vx *= 0.88;
      v.vz *= 0.88;

      if (impactSpeed > 7) {
        const dmg = Math.min(24, (impactSpeed - 7) * 0.55);
        v.health = Math.max(0, v.health - dmg);
        callbacks.onCollision(v, Math.min(1, impactSpeed / 36));
      }
    }
  }
}

export function stepPlayerOnFootPhysics(
  pl: PlayerState,
  targetX: number,
  targetZ: number,
  dt: number,
  arch: WorldArchitecture
): void {
  const radius = 0.68;
  const clampedX = Math.max(WORLD_MIN_X + 35, Math.min(WORLD_MAX_X - 35, targetX));
  const clampedZ = Math.max(WORLD_MIN_Z + 35, Math.min(WORLD_MAX_Z - 35, targetZ));

  const resolved = resolveStaticStaticObstacles2D(
    clampedX,
    pl.y,
    clampedZ,
    radius,
    arch.buildingGrid,
    arch.wallGrid
  );

  const canStandAt = (tx: number, tz: number): boolean => {
    const onBridge = terrainModel.isBridgeDeckAt(tx, tz);
    // Water is now traversable on foot; the player floats at the water surface.
    if (!onBridge && isPointInWater(tx, tz)) return true;

    const onStair = getStairwaySurfaceElevation(tx, tz, arch.stairways) !== null;
    const targetFloor = getWalkableElevation(tx, tz, arch.stairways, pl.y);
    // Block stepping straight up sheer vertical cliff faces unless on road, bridge, or stairway
    if (!onBridge && !onStair && targetFloor > pl.y + 0.92) {
      return false;
    }
    if (
      !onBridge &&
      !onStair &&
      targetFloor > pl.y + 0.16 &&
      terrainModel.getGroundSlopeDeg(tx, tz) > 54 &&
      getSurfaceAt(tx, tz) !== 'ASPHALT'
    ) {
      return false;
    }
    return true;
  };

  if (canStandAt(resolved.x, resolved.z)) {
    pl.x = resolved.x;
    pl.z = resolved.z;
  } else {
    // Try smooth axis sliding along cliff/shoreline contours
    const slideX = resolveStaticStaticObstacles2D(
      resolved.x,
      pl.y,
      pl.z,
      radius,
      arch.buildingGrid,
      arch.wallGrid
    );
    const slideZ = resolveStaticStaticObstacles2D(
      pl.x,
      pl.y,
      resolved.z,
      radius,
      arch.buildingGrid,
      arch.wallGrid
    );
    if (canStandAt(slideX.x, slideX.z)) {
      pl.x = slideX.x;
      pl.z = slideX.z;
    } else if (canStandAt(slideZ.x, slideZ.z)) {
      pl.x = slideZ.x;
      pl.z = slideZ.z;
    }
  }

  if (isPointInWater(pl.x, pl.z) && !terrainModel.isBridgeDeckAt(pl.x, pl.z)) {
    // Keep the character buoyant with their torso above the surface and allow free swimming.
    let waterY = 0;
    for (const body of WATER_BODIES) {
      let inside = false;
      const poly = body.polygon;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i];
        const b = poly[j];
        const crosses = (a.z > pl.z) !== (b.z > pl.z);
        if (crosses && pl.x < ((b.x - a.x) * (pl.z - a.z)) / (b.z - a.z + 1e-9) + a.x) {
          inside = !inside;
        }
      }
      if (inside) {
        waterY = getWaterSurfaceHeight(body.id);
        break;
      }
    }
    pl.y = waterY + 0.72;
    pl.vy = 0;
  } else {
    pl.vy -= 24.0 * dt;
    pl.y += pl.vy * dt;
    const floorY = getWalkableElevation(pl.x, pl.z, arch.stairways, pl.y);
    if (pl.y <= floorY + 0.08 && pl.vy <= 0) {
      pl.y = floorY;
      pl.vy = 0;
    }
  }
}

export function findSafePlayerExitSpot(
  veh: Vehicle,
  arch: WorldArchitecture
): { x: number; y: number; z: number } {
  const fx = Math.cos(veh.angle);
  const fz = Math.sin(veh.angle);
  const rx = -fz;
  const rz = fx;
  const candidates: Array<[number, number]> = [
    [veh.x - rx * 2.7, veh.z - rz * 2.7], // Driver side
    [veh.x + rx * 2.7, veh.z + rz * 2.7], // Passenger side
    [veh.x - fx * 3.8, veh.z - fz * 3.8], // Rear
    [veh.x + fx * 3.8, veh.z + fz * 3.8], // Front
    [veh.x - rx * 4.2, veh.z - rz * 4.2], // Wide left
    [veh.x + rx * 4.2, veh.z + rz * 4.2], // Wide right
  ];

  for (const [cx, cz] of candidates) {
    const onBridge = terrainModel.isBridgeDeckAt(cx, cz);
    if (!onBridge && isPointInWater(cx, cz)) continue;
    const res = resolveStaticStaticObstacles2D(
      cx,
      veh.y,
      cz,
      0.75,
      arch.buildingGrid,
      arch.wallGrid
    );
    if (!res.hit) {
      return {
        x: res.x,
        y: getWalkableElevation(res.x, res.z, arch.stairways),
        z: res.z,
      };
    }
  }

  // Fallback directly above vehicle roof/center if boxed in tightly
  return {
    x: veh.x,
    y: Math.max(veh.y + 0.4, getWalkableElevation(veh.x, veh.z, arch.stairways)),
    z: veh.z,
  };
}

export function resolveVehiclePairCollisions(
  vehicles: Vehicle[],
  callbacks: PhysicsCallbacks
): void {
  for (let i = 0; i < vehicles.length; i++) {
    const a = vehicles[i];
    const specA = VEHICLE_SPECS[a.specId];
    const rA = (specA.length + specA.width) * 0.27;

    for (let j = i + 1; j < vehicles.length; j++) {
      const b = vehicles[j];
      const specB = VEHICLE_SPECS[b.specId];
      const rB = (specB.length + specB.width) * 0.27;

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const minDist = rA + rB;
      const distSq = dx * dx + dz * dz;

      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = minDist - dist;

        const invMassA = 1 / specA.mass;
        const invMassB = 1 / specB.mass;
        const invMassSum = invMassA + invMassB;

        a.x -= nx * overlap * (invMassA / invMassSum);
        a.z -= nz * overlap * (invMassA / invMassSum);
        b.x += nx * overlap * (invMassB / invMassSum);
        b.z += nz * overlap * (invMassB / invMassSum);

        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const velAlongNormal = rvx * nx + rvz * nz;

        if (velAlongNormal < 0) {
          const jImpulse = (-1.42 * velAlongNormal) / invMassSum;

          a.vx -= jImpulse * invMassA * nx;
          a.vz -= jImpulse * invMassA * nz;
          b.vx += jImpulse * invMassB * nx;
          b.vz += jImpulse * invMassB * nz;

          const tangent = -rvx * nz + rvz * nx;
          a.angularVelocity += tangent * 0.025;
          b.angularVelocity -= tangent * 0.025;

          const impact = -velAlongNormal;
          if (impact > 6) {
            const dmgA = Math.min(18, (impact - 6) * 0.42 * (specB.mass / specA.mass));
            const dmgB = Math.min(18, (impact - 6) * 0.42 * (specA.mass / specB.mass));
            a.health = Math.max(0, a.health - dmgA);
            b.health = Math.max(0, b.health - dmgB);
            callbacks.onCollision(a, Math.min(1, impact / 32), b);
          }
        }
      }
    }
  }
}

export function resolveVehiclePedestrianCollisions(
  vehicles: Vehicle[],
  pedestrians: Pedestrian[],
  playerVehicleId: string | null,
  callbacks: PhysicsCallbacks
): void {
  for (const v of vehicles) {
    const speed = Math.hypot(v.vx, v.vz);
    if (speed < 2.8) continue;
    const spec = VEHICLE_SPECS[v.specId];
    const hitR = (spec.length + spec.width) * 0.27;
    const byPlayer = v.id === playerVehicleId;

    for (const ped of pedestrians) {
      if (!ped.alive || ped.ragdollTimer > 0.25) continue;
      const dx = ped.x - v.x;
      const dz = ped.z - v.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < hitR * hitR) {
        const d = Math.sqrt(dSq) || 0.1;
        const nx = dx / d;
        const nz = dz / d;
        // Launch pedestrian realistically!
        ped.vx = v.vx * 0.85 + nx * 6.5;
        ped.vz = v.vz * 0.85 + nz * 6.5;
        ped.vy = Math.min(9.5, 3.2 + speed * 0.26);
        ped.yOffset = 0.2;
        ped.ragdollTimer = 2.6;
        ped.hp -= Math.min(100, speed * 5.2);
        if (ped.hp <= 0) {
          ped.hp = 0;
          ped.alive = false;
        }
        callbacks.onHitPedestrian(ped, speed, byPlayer);
      }
    }
  }
}
