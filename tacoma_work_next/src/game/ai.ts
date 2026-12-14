import { generateRandomNpcAppearance } from './characterPresets';
import { GEO } from './geoTacoma';
import {
  getDrivableElevation,
  getNearbyBuildings,
  getNearbyRoads,
  isPointInWater,
  ROADS,
  STADIUM_BOWL_CENTER,
  terrainModel,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
} from './mapData';
import { Building, Pedestrian, PlayerState, Vehicle, VehicleClass } from './types';
import { createVehicle, VEHICLE_SPECS } from './vehicles';

const TRAFFIC_CLASSES: VehicleClass[] = [
  'COUPE_90S',
  'TACOMA_MUSCLE',
  'RAINIER_4X4',
  'PORT_BOX_TRUCK',
  'RUSTON_ROADSTER',
];

function getTrafficRoadIndices(): number[] {
  const out: number[] = [];
  for (let i = 0; i < ROADS.length; i++) {
    const r = ROADS[i];
    if (!r.isCustom && (r.mapClass ?? 8) <= 5 && r.points.length >= 3) {
      out.push(i);
    }
  }
  return out.length > 0 ? out : ROADS.map((_, i) => i);
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function isBlockedByBuilding(
  x: number,
  z: number,
  buildingGrid?: Map<string, Building[]>
): boolean {
  if (!buildingGrid) return false;
  const nearby = getNearbyBuildings(buildingGrid, x, z, 36);
  for (const b of nearby) {
    if (b.angle) {
      const cx = b.x + b.w * 0.5;
      const cz = b.z + b.d * 0.5;
      const cosA = Math.cos(b.angle);
      const sinA = Math.sin(b.angle);
      const dx = x - cx;
      const dz = z - cz;
      const lx = dx * cosA + dz * sinA;
      const lz = -dx * sinA + dz * cosA;
      if (
        Math.abs(lx) < b.w * 0.5 + 1.0 &&
        Math.abs(lz) < b.d * 0.5 + 1.0
      ) {
        return true;
      }
    } else if (
      x > b.x - 1.0 &&
      x < b.x + b.w + 1.0 &&
      z > b.z - 1.0 &&
      z < b.z + b.d + 1.0
    ) {
      return true;
    }
  }
  return false;
}

export function spawnInitialWorldTraffic(
  playerX: number,
  playerZ: number
): { vehicles: Vehicle[]; pedestrians: Pedestrian[] } {
  const vehicles: Vehicle[] = [];
  const pedestrians: Pedestrian[] = [];

  // Parked hero rides across key Tacoma & Pierce County towns & landmarks (clear of buildings & water)
  const parkedSpots: Array<[VehicleClass, number, number, number, string | undefined]> = [
    ['TACOMA_MUSCLE', GEO.unionStation.x - 65, GEO.unionStation.z + 8, -Math.PI / 2, '#b91c1c'],
    ['RUSTON_ROADSTER', GEO.pointRuston.x, GEO.pointRuston.z + 95, -Math.PI * 0.85, '#f59e0b'],
    ['RAINIER_4X4', -4100, -10600, -Math.PI * 0.6, '#166534'],
    ['PORT_BOX_TRUCK', GEO.portTacomaTerminal.x, GEO.portTacomaTerminal.z + 195, Math.PI, '#e2e8f0'],
    ['PATROL_CRUISER', GEO.tacomaDome.x - 30, GEO.tacomaDome.z + 110, Math.PI / 2, undefined],
    ['TACOMA_MUSCLE', GEO.customs253.x + 12, GEO.customs253.z + 18, -0.6, '#18181b'],
    ['COUPE_90S', GEO.lakewoodTowne.x + 18, GEO.lakewoodTowne.z + 18, 0, '#2563eb'],
    ['RAINIER_4X4', GEO.spanaway176thPacific.x - 210, GEO.spanaway176thPacific.z - 80, -Math.PI / 2, '#7c2d12'],
    ['RUSTON_ROADSTER', GEO.stadiumHigh.x - 62, GEO.stadiumHigh.z + 4, -Math.PI * 0.75, '#0ea5e9'],
    ['COUPE_90S', GEO.proctorDistrict.x + 14, GEO.proctorDistrict.z + 12, 0, '#f43f5e'],
    ['COUPE_90S', GEO.pluCampus.x + 210, GEO.pluCampus.z + 150, -Math.PI / 2, '#eab308'],
    ['TACOMA_MUSCLE', GEO.steilacoomTown.x + 18, GEO.steilacoomTown.z + 12, Math.PI / 4, '#6366f1'],
  ];
  for (const [spec, px, pz, ang, col] of parkedSpots) {
    vehicles.push(
      createVehicle(spec, px, pz, ang, 'PARKED', col, getDrivableElevation(px, pz))
    );
  }

  // Active road traffic across major Tacoma & Pierce County corridors
  const trafficIndices = getTrafficRoadIndices();
  for (let i = 0; i < 60; i++) {
    const roadIdx = trafficIndices[Math.floor((i / 60) * trafficIndices.length) % trafficIndices.length];
    const road = ROADS[roadIdx];
    if (!road || road.points.length < 2) continue;
    const ptIdx = Math.floor(Math.random() * (road.points.length - 1));
    const a = road.points[ptIdx];
    const b = road.points[ptIdx + 1];
    const t = 0.2 + Math.random() * 0.6;
    const dir: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
    const ang = Math.atan2(b.z - a.z, b.x - a.x) + (dir === -1 ? Math.PI : 0);
    const laneOffset = road.width * 0.24;
    const nx = -Math.sin(ang);
    const nz = Math.cos(ang);

    const x = a.x + (b.x - a.x) * t + nx * laneOffset;
    const z = a.z + (b.z - a.z) * t + nz * laneOffset;

    if (Math.hypot(x - playerX, z - playerZ) < 40) continue;

    const specId =
      i % 9 === 0
        ? 'PATROL_CRUISER'
        : TRAFFIC_CLASSES[Math.floor(Math.random() * TRAFFIC_CLASSES.length)];
    const veh = createVehicle(
      specId,
      x,
      z,
      ang,
      'TRAFFIC',
      undefined,
      getDrivableElevation(x, z)
    );
    veh.aiTargetRoadIdx = roadIdx;
    veh.aiTargetPtIdx = dir === 1 ? ptIdx + 1 : ptIdx;
    veh.aiDir = dir;
    vehicles.push(veh);
  }

  // Diverse Tacoma & Pierce County Pedestrians across every town & commercial corridor
  const pedCenters = [
    { x: GEO.unionStation.x - 55, z: GEO.unionStation.z }, // Downtown / Union Station
    { x: GEO.stadiumHigh.x - 58, z: GEO.stadiumHigh.z }, // Stadium District
    { x: GEO.tacomaDome.x, z: GEO.tacomaDome.z + 115 }, // Tacoma Dome
    { x: GEO.sixthAveStrip.x, z: GEO.sixthAveStrip.z }, // 6th Ave
    { x: GEO.proctorDistrict.x, z: GEO.proctorDistrict.z }, // Proctor
    { x: GEO.pointRuston.x, z: GEO.pointRuston.z + 90 }, // Ruston Way / Point Ruston
    { x: -4100, z: -10600 }, // Point Defiance Park
    { x: GEO.lakewoodTowne.x, z: GEO.lakewoodTowne.z }, // Lakewood Towne Center
    { x: GEO.customs253.x, z: GEO.customs253.z }, // South Tacoma Way
    { x: GEO.tacomaMall.x, z: GEO.tacomaMall.z + 90 }, // Tacoma Mall
    { x: GEO.spanaway176thPacific.x - 180, z: GEO.spanaway176thPacific.z - 60 }, // Spanaway / SR-7
    { x: GEO.pluCampus.x + 120, z: GEO.pluCampus.z + 60 }, // Parkland PLU
    { x: GEO.universityPlace.x, z: GEO.universityPlace.z }, // University Place
    { x: GEO.steilacoomTown.x, z: GEO.steilacoomTown.z }, // Steilacoom
    { x: GEO.eastsidePortland56th.x, z: GEO.eastsidePortland56th.z }, // Eastside
    { x: GEO.midlandPortland112th.x, z: GEO.midlandPortland112th.z }, // Midland
  ];

  let pId = 1;
  for (const c of pedCenters) {
    for (let k = 0; k < 12; k++) {
      const px = c.x + (Math.random() - 0.5) * 180;
      const pz = c.z + (Math.random() - 0.5) * 180;
      if (isPointInWater(px, pz)) continue;
      if (Math.hypot(px - STADIUM_BOWL_CENTER.x, pz - STADIUM_BOWL_CENTER.z) < 90) continue;
      const angle = Math.random() * Math.PI * 2;
      const look = generateRandomNpcAppearance();
      pedestrians.push({
        id: `ped_${pId++}`,
        x: px,
        z: pz,
        vx: Math.cos(angle) * 1.4,
        vz: Math.sin(angle) * 1.4,
        angle,
        shirtColor: look.shirtColor,
        pantsColor: look.pantsColor,
        skinTone: look.skinTone,
        hairStyle: look.hairStyle,
        hairColor: look.hairColor,
        outfit: look.outfit,
        facialHair: look.facialHair,
        sunglasses: look.sunglasses,
        walkPhase: Math.random() * 10,
        panicTimer: 0,
        hp: 100,
        alive: true,
        ragdollTimer: 0,
        groundY: getDrivableElevation(px, pz),
        vy: 0,
        yOffset: 0,
      });
    }
  }

  return { vehicles, pedestrians };
}

let nextCopId = 1;

export function updateTrafficAndPoliceAI(
  vehicles: Vehicle[],
  pedestrians: Pedestrian[],
  player: PlayerState,
  dt: number,
  maxActivePolice: number,
  buildingGrid?: Map<string, Building[]>
): void {
  const targetX = player.x;
  const targetZ = player.z;
  const playerSpeed = Math.hypot(player.vx, player.vz);

  let activePoliceCount = 0;
  for (const v of vehicles) {
    if (v.aiType === 'POLICE' && v.id !== player.inVehicleId) {
      activePoliceCount++;
    }
  }

  if (player.wantedLevel > 0 && activePoliceCount < maxActivePolice) {
    let spawnPt: { x: number; z: number; ang: number; roadIdx: number; ptIdx: number } | null = null;
    const nearbyRoads = getNearbyRoads(targetX, targetZ, 450);
    for (let nr = 0; nr < nearbyRoads.length; nr++) {
      const road = nearbyRoads[nr];
      if (road.points.length < 2) continue;
      for (let pIdx = 0; pIdx < road.points.length - 1; pIdx++) {
        const a = road.points[pIdx];
        const b = road.points[pIdx + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const lenSq = dx * dx + dz * dz;
        if (lenSq < 1) continue;
        const t = Math.max(0.05, Math.min(0.95, ((targetX - a.x) * dx + (targetZ - a.z) * dz) / lenSq));
        const px = a.x + t * dx;
        const pz = a.z + t * dz;
        const d = Math.hypot(px - targetX, pz - targetZ);
        if (d < 450) {
          const offsetDir = Math.random() > 0.5 ? 1 : -1;
          const len = Math.sqrt(lenSq);
          const sx = px + (dx / len) * 140 * offsetDir;
          const sz = pz + (dz / len) * 140 * offsetDir;
          const roadIdx = ROADS.indexOf(road);
          spawnPt = {
            x: sx,
            z: sz,
            ang: Math.atan2(targetZ - sz, targetX - sx),
            roadIdx: roadIdx >= 0 ? roadIdx : 0,
            ptIdx: pIdx + 1,
          };
          break;
        }
      }
      if (spawnPt) break;
    }

    if (spawnPt) {
      const cop = createVehicle(
        'PATROL_CRUISER',
        spawnPt.x,
        spawnPt.z,
        spawnPt.ang,
        'POLICE',
        undefined,
        getDrivableElevation(spawnPt.x, spawnPt.z)
      );
      cop.sirenOn = true;
      cop.aiTargetRoadIdx = spawnPt.roadIdx;
      cop.aiTargetPtIdx = spawnPt.ptIdx;
      vehicles.push(cop);
    }
  }

  let aliveArmedCops = 0;
  for (const p of pedestrians) {
    if (p.isArmedCop && p.alive) aliveArmedCops++;
  }
  const maxArmedCops = player.wantedLevel > 0 ? Math.min(7, player.wantedLevel * 2 + 1) : 0;

  for (let i = vehicles.length - 1; i >= 0; i--) {
    const v = vehicles[i];
    if (v.id === player.inVehicleId) continue;

    if (v.aiType === 'POLICE' && player.wantedLevel === 0) {
      v.sirenOn = false;
      v.aiType = 'TRAFFIC';
      v.copOfficersDeployed = false;
    }

    if (v.aiType === 'PARKED') {
      v.throttle = 0;
      v.brake = 0.6;
      v.steerAngle = 0;
      continue;
    }

    if (v.health <= 5) {
      v.throttle = 0;
      v.brake = 1;
      v.sirenOn = false;
      continue;
    }

    const spec = VEHICLE_SPECS[v.specId];

    if (v.aiType === 'POLICE') {
      v.sirenOn = true;
      v.sirenPhase += dt * 7.5;

      const dx = targetX - v.x;
      const dz = targetZ - v.z;
      const dist = Math.hypot(dx, dz);

      // Police officers dismount on foot when closing in on an on-foot / stopped suspect or disabled cruiser
      const shouldDeployOfficers =
        player.wantedLevel > 0 &&
        !v.copOfficersDeployed &&
        aliveArmedCops < maxArmedCops &&
        ((dist < 28 && (!player.inVehicleId || playerSpeed < 6.8)) ||
          (v.health <= 32 && dist < 85));

      if (shouldDeployOfficers) {
        const officersToSpawn = player.wantedLevel >= 2 && aliveArmedCops + 2 <= maxArmedCops ? 2 : 1;
        const sideSigns = officersToSpawn === 2 ? [-1, 1] : [Math.random() > 0.5 ? 1 : -1];
        const perpX = -Math.sin(v.angle);
        const perpZ = Math.cos(v.angle);

        let spawnedAny = false;
        for (const sgn of sideSigns) {
          const sx = v.x + perpX * 2.5 * sgn - Math.cos(v.angle) * 0.6;
          const sz = v.z + perpZ * 2.5 * sgn - Math.sin(v.angle) * 0.6;
          if (isPointInWater(sx, sz) || isBlockedByBuilding(sx, sz, buildingGrid)) continue;
          const aimAng = Math.atan2(targetZ - sz, targetX - sx);
          pedestrians.push({
            id: `cop_${nextCopId++}`,
            x: sx,
            z: sz,
            vx: 0,
            vz: 0,
            angle: aimAng,
            aimAngle: aimAng,
            shirtColor: '#1e3a8a',
            pantsColor: '#0f172a',
            skinTone: Math.random() > 0.5 ? '#d9a077' : '#8d5524',
            hairStyle: 'CAP',
            hairColor: '#0f172a',
            outfit: 'TACTICAL_VEST',
            facialHair: Math.random() > 0.65 ? 'STUBBLE' : 'NONE',
            sunglasses: Math.random() > 0.4,
            walkPhase: 0,
            panicTimer: 0,
            hp: 105,
            alive: true,
            ragdollTimer: 0,
            groundY: getDrivableElevation(sx, sz),
            vy: 0,
            yOffset: 0,
            isArmedCop: true,
            shootCooldown: 0.55 + Math.random() * 0.55,
            sourceVehicleId: v.id,
          });
          aliveArmedCops++;
          spawnedAny = true;
        }
        if (spawnedAny) {
          v.copOfficersDeployed = true;
        }
      }

      // If suspect speeds far away and patrol cruiser is drivable, resume car pursuit
      if (v.copOfficersDeployed && dist > 68 && v.health > 25) {
        v.copOfficersDeployed = false;
      }

      if (v.copOfficersDeployed && dist < 34) {
        // Cruiser stays braked as tactical cover while dismounted officers engage on foot
        v.throttle = 0;
        v.brake = 0.9;
        v.handbrake = false;
      } else {
        const leadX = targetX + player.vx * 0.35;
        const leadZ = targetZ + player.vz * 0.35;
        const desiredAngle = Math.atan2(leadZ - v.z, leadX - v.x);
        const diff = normalizeAngle(desiredAngle - v.angle);

        const targetSteer = Math.max(
          -spec.maxSteerAngle,
          Math.min(spec.maxSteerAngle, diff * 1.4)
        );
        v.steerAngle += (targetSteer - v.steerAngle) * Math.min(1, 8 * dt);

        if (Math.abs(diff) > 2.1 && v.speedMph < 18) {
          v.throttle = 0;
          v.brake = 0.7;
          v.steerAngle = -Math.sign(diff) * spec.maxSteerAngle;
        } else {
          v.throttle = dist > 15 ? 0.94 : 0.35;
          v.brake = dist < 11 ? 0.85 : 0;
        }
        v.handbrake = false;
      }

      if (dist > 1400 && vehicles.length > 56) {
        vehicles.splice(i, 1);
      }
    } else if (v.aiType === 'TRAFFIC') {
      const roadIdx = v.aiTargetRoadIdx ?? 0;
      const road = ROADS[roadIdx] ?? ROADS[0];
      let ptIdx = v.aiTargetPtIdx ?? 1;
      let dir = v.aiDir ?? 1;

      if (ptIdx < 0 || ptIdx >= road.points.length) {
        dir = dir === 1 ? -1 : 1;
        ptIdx = dir === 1 ? 1 : road.points.length - 2;
        v.aiDir = dir;
        v.aiTargetPtIdx = ptIdx;
      }

      const wp = road.points[ptIdx];
      const prevWp = road.points[Math.max(0, Math.min(road.points.length - 1, ptIdx - dir))];
      const segAng = Math.atan2(wp.z - prevWp.z, wp.x - prevWp.x);
      const laneOffset = road.width * 0.24;
      const tx = wp.x + -Math.sin(segAng) * laneOffset;
      const tz = wp.z + Math.cos(segAng) * laneOffset;

      const distToWp = Math.hypot(tx - v.x, tz - v.z);
      if (distToWp < 32) {
        let nextIdx = ptIdx + dir;
        if (nextIdx >= road.points.length || nextIdx < 0) {
          const connected = getNearbyRoads(wp.x, wp.z, 26).filter(
            (cand) =>
              cand !== road &&
              !cand.isDirt &&
              cand.points.length >= 2 &&
              (cand.mapClass ?? 8) <= 6
          );
          let switched = false;
          if (connected.length > 0) {
            const pick = connected[Math.floor(Math.random() * connected.length)];
            const dStart = Math.hypot(pick.points[0].x - wp.x, pick.points[0].z - wp.z);
            const dEnd = Math.hypot(
              pick.points[pick.points.length - 1].x - wp.x,
              pick.points[pick.points.length - 1].z - wp.z
            );
            if (Math.min(dStart, dEnd) < 24) {
              const newRoadIdx = ROADS.indexOf(pick);
              if (newRoadIdx >= 0) {
                v.aiTargetRoadIdx = newRoadIdx;
                if (dStart <= dEnd) {
                  v.aiDir = 1;
                  v.aiTargetPtIdx = 1;
                } else {
                  v.aiDir = -1;
                  v.aiTargetPtIdx = pick.points.length - 2;
                }
                switched = true;
              }
            }
          }
          if (!switched) {
            dir = dir === 1 ? -1 : 1;
            nextIdx = ptIdx + dir;
            v.aiDir = dir;
            v.aiTargetPtIdx = Math.max(0, Math.min(road.points.length - 1, nextIdx));
          }
        } else {
          v.aiDir = dir;
          v.aiTargetPtIdx = Math.max(0, Math.min(road.points.length - 1, nextIdx));
        }
      }

      const desiredAngle = Math.atan2(tz - v.z, tx - v.x);
      const diff = normalizeAngle(desiredAngle - v.angle);
      const targetSteer = Math.max(
        -spec.maxSteerAngle,
        Math.min(spec.maxSteerAngle, diff * 1.25)
      );
      v.steerAngle += (targetSteer - v.steerAngle) * Math.min(1, 6.5 * dt);

      let blocked = false;
      const fx = Math.cos(v.angle);
      const fz = Math.sin(v.angle);
      for (const other of vehicles) {
        if (other.id === v.id) continue;
        const ox = other.x - v.x;
        const oz = other.z - v.z;
        const fwdDist = ox * fx + oz * fz;
        const latDist = Math.abs(-ox * fz + oz * fx);
        if (fwdDist > 0 && fwdDist < 16 && latDist < 4.5) {
          blocked = true;
          break;
        }
      }

      const targetMph = blocked ? 0 : Math.min(road.speedLimitMph * 0.85, 48);
      if (blocked) {
        v.throttle = 0;
        v.brake = 0.85;
      } else if (v.speedMph < targetMph) {
        v.throttle = 0.56;
        v.brake = 0;
      } else {
        v.throttle = 0.08;
        v.brake = 0;
      }
      v.handbrake = false;

      if (
        spec.isPolice &&
        player.wantedLevel > 0 &&
        Math.hypot(player.x - v.x, player.z - v.z) < 420
      ) {
        v.aiType = 'POLICE';
      }
    }
  }
}

export function updatePedestrians(
  pedestrians: Pedestrian[],
  vehicles: Vehicle[],
  player: PlayerState,
  dt: number,
  buildingGrid?: Map<string, Building[]>,
  onCopShoot?: (cop: Pedestrian, distToPlayer: number) => void
): void {
  // Keep a vibrant, diverse bubble of civilians around the player (never overwrite live armed cops)
  let nearbyAlive = 0;
  for (const p of pedestrians) {
    if (p.alive && !p.isArmedCop && Math.hypot(p.x - player.x, p.z - player.z) < 165) {
      nearbyAlive++;
    }
  }

  if (nearbyAlive < 20) {
    for (const p of pedestrians) {
      if (p.isArmedCop && p.alive && Math.hypot(p.x - player.x, p.z - player.z) < 150) {
        continue;
      }
      if (Math.hypot(p.x - player.x, p.z - player.z) > 650 || (!p.alive && p.ragdollTimer <= 0)) {
        const ang = Math.random() * Math.PI * 2;
        const dist = 30 + Math.random() * 105;
        const nx = player.x + Math.cos(ang) * dist;
        const nz = player.z + Math.sin(ang) * dist;
        if (
          !isPointInWater(nx, nz) &&
          !isBlockedByBuilding(nx, nz, buildingGrid) &&
          Math.hypot(nx - STADIUM_BOWL_CENTER.x, nz - STADIUM_BOWL_CENTER.z) > 90
        ) {
          const look = generateRandomNpcAppearance();
          p.x = nx;
          p.z = nz;
          p.vx = 0;
          p.vz = 0;
          p.vy = 0;
          p.yOffset = 0;
          p.hp = 100;
          p.alive = true;
          p.isArmedCop = false;
          p.sourceVehicleId = undefined;
          p.ragdollTimer = 0;
          p.groundY = getDrivableElevation(nx, nz);
          p.panicTimer = 0;
          p.skinTone = look.skinTone;
          p.hairStyle = look.hairStyle;
          p.hairColor = look.hairColor;
          p.outfit = look.outfit;
          p.shirtColor = look.shirtColor;
          p.pantsColor = look.pantsColor;
          p.facialHair = look.facialHair;
          p.sunglasses = look.sunglasses;
          nearbyAlive++;
          if (nearbyAlive >= 20) break;
        }
      }
    }
  }

  for (let i = pedestrians.length - 1; i >= 0; i--) {
    const p = pedestrians[i];

    // Prune dead or far-flung dynamically spawned cops so the array stays compact
    if (p.id.startsWith('cop_') && ((!p.alive && p.ragdollTimer <= 0) || Math.hypot(p.x - player.x, p.z - player.z) > 220)) {
      pedestrians.splice(i, 1);
      continue;
    }

    if (p.ragdollTimer > 0 || p.yOffset > 0) {
      p.ragdollTimer = Math.max(0, p.ragdollTimer - dt);
      const nextX = p.x + p.vx * dt;
      const nextZ = p.z + p.vz * dt;
      if (!isBlockedByBuilding(nextX, nextZ, buildingGrid)) {
        p.x = nextX;
        p.z = nextZ;
      }
      p.vx *= Math.exp(-3.2 * dt);
      p.vz *= Math.exp(-3.2 * dt);
      // Sync ground height during ragdoll so NPCs never float above hills
      p.groundY = getDrivableElevation(p.x, p.z);

      p.vy -= 22 * dt;
      p.yOffset += p.vy * dt;
      if (p.yOffset <= 0) {
        p.yOffset = 0;
        p.vy = 0;
      }
      if (!p.alive || p.ragdollTimer > 0) continue;
    }

    if (!p.alive) continue;

    if (p.isArmedCop) {
      const dx = player.x - p.x;
      const dz = player.z - p.z;
      const dist = Math.hypot(dx, dz);

      if (player.wantedLevel === 0 || dist > 145) {
        p.isArmedCop = false;
        p.sourceVehicleId = undefined;
        p.panicTimer = 0;
      } else {
        const aimAng = Math.atan2(dz, dx);
        p.aimAngle = aimAng;
        p.angle = aimAng;

        // Move toward 14-21m combat distance & strafe slightly so multiple officers fan out
        let moveVx = 0;
        let moveVz = 0;
        let moveSpeed = 0;
        const hashOffset = (p.id.charCodeAt(p.id.length - 1) % 3) - 1;
        const strafeDir = hashOffset === 0 ? 0.35 : hashOffset * 0.65;
        const perpX = -Math.sin(aimAng);
        const perpZ = Math.cos(aimAng);

        if (dist > 19) {
          moveSpeed = 4.9;
          moveVx = Math.cos(aimAng) * 0.9 + perpX * strafeDir * 0.3;
          moveVz = Math.sin(aimAng) * 0.9 + perpZ * strafeDir * 0.3;
        } else if (dist < 10) {
          moveSpeed = 2.6;
          moveVx = -Math.cos(aimAng) * 0.8 + perpX * strafeDir * 0.5;
          moveVz = -Math.sin(aimAng) * 0.8 + perpZ * strafeDir * 0.5;
        } else {
          // Strafe slowly at optimal range
          moveSpeed = 1.8;
          moveVx = perpX * strafeDir;
          moveVz = perpZ * strafeDir;
        }

        const mLen = Math.hypot(moveVx, moveVz);
        if (mLen > 0.01 && moveSpeed > 0) {
          const stepX = (moveVx / mLen) * moveSpeed * dt;
          const stepZ = (moveVz / mLen) * moveSpeed * dt;
          const nx = p.x + stepX;
          const nz = p.z + stepZ;
          if (
            nx > WORLD_MIN_X + 60 &&
            nx < WORLD_MAX_X - 60 &&
            nz > WORLD_MIN_Z + 60 &&
            nz < WORLD_MAX_Z - 60 &&
            (terrainModel.isBridgeDeckAt(nx, nz) || !isPointInWater(nx, nz)) &&
            !isBlockedByBuilding(nx, nz, buildingGrid)
          ) {
            const nextGY = getDrivableElevation(nx, nz);
            if (nextGY - p.groundY < 1.1 || terrainModel.isBridgeDeckAt(nx, nz)) {
              p.x = nx;
              p.z = nz;
              p.groundY = nextGY;
              p.walkPhase += moveSpeed * dt * 2.3;
            }
          }
        } else {
          p.groundY = getDrivableElevation(p.x, p.z);
        }

        // Dismounted foot-officer shooting cadence
        p.shootCooldown = (p.shootCooldown ?? 0.8) - dt;
        if (p.shootCooldown <= 0 && dist < 58) {
          p.shootCooldown =
            Math.max(0.85, 1.75 - player.wantedLevel * 0.14) + Math.random() * 0.7;
          onCopShoot?.(p, dist);
        }
        continue;
      }
    }

    if (p.panicTimer > 0) p.panicTimer = Math.max(0, p.panicTimer - dt);

    let fleeX = 0;
    let fleeZ = 0;
    let threatened = false;
    for (const v of vehicles) {
      if (Math.hypot(v.vx, v.vz) < 4) continue;
      const dx = p.x - v.x;
      const dz = p.z - v.z;
      const d = Math.hypot(dx, dz);
      if (d < 16 && d > 0.1) {
        threatened = true;
        fleeX += dx / d;
        fleeZ += dz / d;
      }
    }

    if (threatened) {
      p.panicTimer = 2.5;
      p.angle = Math.atan2(fleeZ, fleeX);
    } else if (Math.random() < 0.015) {
      p.angle += (Math.random() - 0.5) * 1.4;
    }

    const speed = p.panicTimer > 0 ? 5.2 : 1.5;
    const nx = p.x + Math.cos(p.angle) * speed * dt;
    const nz = p.z + Math.sin(p.angle) * speed * dt;

    if (
      nx > WORLD_MIN_X + 60 &&
      nx < WORLD_MAX_X - 60 &&
      nz > WORLD_MIN_Z + 60 &&
      nz < WORLD_MAX_Z - 60 &&
      (terrainModel.isBridgeDeckAt(nx, nz) || !isPointInWater(nx, nz)) &&
      !isBlockedByBuilding(nx, nz, buildingGrid)
    ) {
      const nextGY = getDrivableElevation(nx, nz);
      if (Math.abs(nextGY - p.groundY) < 1.1 || terrainModel.isBridgeDeckAt(nx, nz)) {
        p.x = nx;
        p.z = nz;
        p.groundY = nextGY;
      } else {
        p.angle += Math.PI * 0.75;
      }
    } else {
      p.angle += Math.PI * 0.75;
    }
    p.walkPhase += speed * dt * 2.2;
  }
}
