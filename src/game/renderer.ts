import {
  getNearbyBuildings,
  getNearbyRoads,
  LANDMARKS,
  MISSIONS,
  NEIGHBORHOOD_BOUNDARIES,
  PARK_ZONES,
  PARKING_LOTS,
  STADIUM_BOWL_CENTER,
  WATER_BODIES,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
} from './mapData';
import { getTopographicMapCanvas } from './mapRelief';
import { ActiveMission, Building, Pedestrian, PlayerState, Vehicle } from './types';

function drawStadiumBowlIcon(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.translate(STADIUM_BOWL_CENTER.x, STADIUM_BOWL_CENTER.z);
  ctx.rotate(STADIUM_BOWL_CENTER.angle);

  // Outer horseshoe concrete bleachers
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.ellipse(0, 0, 74, 52, 0, Math.PI * 0.22, Math.PI * 1.78, false);
  ctx.ellipse(0, 0, 56, 36, 0, Math.PI * 1.78, Math.PI * 0.22, true);
  ctx.closePath();
  ctx.fill();

  // Terracotta running track oval
  ctx.fillStyle = '#9a3412';
  ctx.beginPath();
  ctx.ellipse(0, 0, 54, 34, 0, 0, Math.PI * 2);
  ctx.fill();

  // Football turf
  ctx.fillStyle = '#15803d';
  ctx.fillRect(-38, -22, 76, 44);
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-38, -22, 76, 44);

  ctx.restore();
}

export function renderMinimap(
  ctx: CanvasRenderingContext2D,
  size: number,
  player: PlayerState,
  vehicles: Vehicle[],
  activeMission: ActiveMission | null,
  buildingGrid?: Map<string, Building[]>,
  pedestrians?: Pedestrian[]
): void {
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, size, size);

  const radarScale = size / 1200;
  ctx.translate(size / 2, size / 2);
  ctx.scale(radarScale, radarScale);
  ctx.translate(-player.x, -player.z);

  // 1. Real-world topographic elevation relief & contour shading
  const relief = getTopographicMapCanvas();
  if (relief) {
    ctx.drawImage(
      relief,
      WORLD_MIN_X,
      WORLD_MIN_Z,
      WORLD_MAX_X - WORLD_MIN_X,
      WORLD_MAX_Z - WORLD_MIN_Z
    );
  }

  // 2. Water bodies
  for (const wb of WATER_BODIES) {
    ctx.beginPath();
    wb.polygon.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
    ctx.closePath();
    ctx.fillStyle = '#0e3f58';
    ctx.fill();
    ctx.strokeStyle = '#1e6b8f';
    ctx.lineWidth = 6;
    ctx.stroke();
  }

  // 3. Parks & Owen/Titlow Beaches
  for (const pk of PARK_ZONES) {
    ctx.beginPath();
    pk.polygon.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
    ctx.closePath();
    ctx.fillStyle = pk.surface === 'SAND' ? 'rgba(138, 118, 86, 0.85)' : 'rgba(20, 83, 45, 0.72)';
    ctx.fill();
  }

  // 4. Parking Lots
  ctx.fillStyle = '#1e293b';
  for (const lot of PARKING_LOTS) {
    ctx.fillRect(lot.x - lot.w / 2, lot.z - lot.d / 2, lot.w, lot.d);
  }

  // 5. Neighborhood district outlines
  ctx.save();
  ctx.setLineDash([28, 18]);
  ctx.lineWidth = 4;
  for (const nb of NEIGHBORHOOD_BOUNDARIES) {
    ctx.beginPath();
    nb.polygon.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
    ctx.closePath();
    ctx.strokeStyle = `${nb.color}66`;
    ctx.stroke();
  }
  ctx.restore();

  // 6. Actual 3D World Buildings near player
  if (buildingGrid) {
    const nearby = getNearbyBuildings(buildingGrid, player.x, player.z, 760);
    for (const b of nearby) {
      if (b.style === 'DOME' || b.id.startsWith('b_')) {
        ctx.fillStyle = '#b45309';
      } else if (b.style === 'TOWER' || b.style === 'MODERN_GLASS') {
        ctx.fillStyle = '#475569';
      } else if (b.style === 'WAREHOUSE') {
        ctx.fillStyle = '#3f3f46';
      } else {
        ctx.fillStyle = '#334155';
      }
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      if (b.angle) {
        const cx = b.x + b.w * 0.5;
        const cz = b.z + b.d * 0.5;
        ctx.save();
        ctx.translate(cx, cz);
        ctx.rotate(b.angle);
        ctx.fillRect(-b.w * 0.5, -b.d * 0.5, b.w, b.d);
        ctx.strokeRect(-b.w * 0.5, -b.d * 0.5, b.w, b.d);
        ctx.restore();
      } else {
        ctx.fillRect(b.x, b.z, b.w, b.d);
        ctx.strokeRect(b.x, b.z, b.w, b.d);
      }
    }
  }

  // 7. Stadium Bowl field & bleachers synced with 3D model
  if (Math.hypot(player.x - STADIUM_BOWL_CENTER.x, player.z - STADIUM_BOWL_CENTER.z) < 950) {
    drawStadiumBowlIcon(ctx);
  }

  // 8. Roads & Bridges
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const nearbyRoads = getNearbyRoads(player.x, player.z, 760);
  for (const r of nearbyRoads) {
    if (r.isBridge) {
      ctx.lineWidth = Math.max(16, r.width * 1.45);
      ctx.strokeStyle = '#090d16';
      ctx.beginPath();
      r.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
      ctx.stroke();
    }
    ctx.lineWidth = Math.max(11, r.width * 1.15);
    ctx.strokeStyle = r.isHighway ? '#f59e0b' : r.isDirt ? '#78716c' : '#64748b';
    ctx.beginPath();
    r.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
    ctx.stroke();
    if (r.culDeSac) {
      ctx.fillStyle = r.isDirt ? '#78716c' : '#64748b';
      ctx.beginPath();
      ctx.arc(r.culDeSac.x, r.culDeSac.z, Math.max(10, r.culDeSac.radius), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 9. Landmarks
  for (const lm of LANDMARKS) {
    ctx.fillStyle =
      lm.kind === 'CUSTOMS_253'
        ? '#f59e0b'
        : player.discoveredLandmarks.includes(lm.id)
        ? '#38bdf8'
        : '#94a3b8';
    ctx.beginPath();
    ctx.arc(lm.x, lm.z, 28, 0, Math.PI * 2);
    ctx.fill();
  }

  // 10. Police cruiser blips & armed dismounted Tacoma PD officers
  for (const v of vehicles) {
    if (v.aiType === 'POLICE' && v.id !== player.inVehicleId && v.health > 5) {
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(v.x, v.z, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 6;
      ctx.stroke();
    }
  }
  if (pedestrians) {
    for (const p of pedestrians) {
      if (p.isArmedCop && p.alive) {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(p.x, p.z, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 4;
        ctx.stroke();
      }
    }
  }

  // 11. Mission target or start pads
  if (activeMission && activeMission.phase !== 'ESCAPE_POLICE') {
    let tx = activeMission.def.targetX;
    let tz = activeMission.def.targetZ;
    if (
      activeMission.def.type === 'CHECKPOINT_SPRINT' &&
      activeMission.def.checkpoints
    ) {
      const cp = activeMission.def.checkpoints[activeMission.checkpointIdx];
      if (cp) {
        tx = cp.x;
        tz = cp.z;
      }
    }
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(tx, tz, 44, 0, Math.PI * 2);
    ctx.fill();
  } else if (!activeMission) {
    for (const m of MISSIONS) {
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(m.startX, m.startZ, 30, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();

  // Off-radar destination chevron
  if (activeMission && activeMission.phase !== 'ESCAPE_POLICE') {
    let tx = activeMission.def.targetX;
    let tz = activeMission.def.targetZ;
    if (
      activeMission.def.type === 'CHECKPOINT_SPRINT' &&
      activeMission.def.checkpoints
    ) {
      const cp = activeMission.def.checkpoints[activeMission.checkpointIdx];
      if (cp) {
        tx = cp.x;
        tz = cp.z;
      }
    }
    const dx = (tx - player.x) * radarScale;
    const dz = (tz - player.z) * radarScale;
    const distOnRadar = Math.hypot(dx, dz);
    const edgeR = size * 0.43;
    if (distOnRadar > edgeR) {
      const ang = Math.atan2(dz, dx);
      const ax = size / 2 + Math.cos(ang) * edgeR;
      const az = size / 2 + Math.sin(ang) * edgeR;
      ctx.save();
      ctx.translate(ax, az);
      ctx.rotate(ang);
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.moveTo(7, 0);
      ctx.lineTo(-5, -5);
      ctx.lineTo(-5, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // Player heading chevron
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(player.angle);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(9, 0);
  ctx.lineTo(-5, -5.5);
  ctx.lineTo(-2.5, 0);
  ctx.lineTo(-5, 5.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
