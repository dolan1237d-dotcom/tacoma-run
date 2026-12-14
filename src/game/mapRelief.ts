import {
  terrainModel,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
} from './mapData';

let cachedReliefCanvas: HTMLCanvasElement | null = null;

/**
 * Generates and caches a 600x720 (50m resolution) topographic hillshade + contour relief
 * map directly from terrainModel.getTerrainHeight(x, z), ensuring both the minimap
 * and full-screen Tacoma Atlas reflect the exact 3D elevation & Stadium Bluff contours.
 */
export function getTopographicMapCanvas(): HTMLCanvasElement | null {
  if (cachedReliefCanvas) return cachedReliefCanvas;
  if (typeof document === 'undefined') return null;

  const worldW = WORLD_MAX_X - WORLD_MIN_X;
  const worldH = WORLD_MAX_Z - WORLD_MIN_Z;
  const h = 720;
  const w = Math.max(240, Math.round(h * (worldW / worldH)));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(w, h);
  const data = img.data;
  const stepX = worldW / w;
  const stepZ = worldH / h;

  // Sample heights once into float grid for fast hillshading + contour detection
  const heights = new Float32Array(w * h);
  for (let py = 0; py < h; py++) {
    const wz = WORLD_MIN_Z + (py + 0.5) * stepZ;
    const rowOff = py * w;
    for (let px = 0; px < w; px++) {
      const wx = WORLD_MIN_X + (px + 0.5) * stepX;
      heights[rowOff + px] = terrainModel.getTerrainHeight(wx, wz);
    }
  }

  // Sun coming from NW (-0.65, 0.85, -0.55) to highlight Tacoma bluffs & Stadium Bowl
  const lx = -0.58;
  const ly = 0.68;
  const lz = -0.45;

  for (let py = 0; py < h; py++) {
    const py0 = Math.max(0, py - 1);
    const py1 = Math.min(h - 1, py + 1);
    const rowOff = py * w;
    for (let px = 0; px < w; px++) {
      const px0 = Math.max(0, px - 1);
      const px1 = Math.min(w - 1, px + 1);
      const elev = heights[rowOff + px];
      const dhdx = (heights[rowOff + px1] - heights[rowOff + px0]) / (stepX * (px1 - px0));
      const dhdz = (heights[py1 * w + px] - heights[py0 * w + px]) / (stepZ * (py1 - py0));

      // Surface normal from gradient
      let nx = -dhdx * 2.2;
      let ny = 1.0;
      let nz = -dhdz * 2.2;
      const nLen = Math.hypot(nx, ny, nz);
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;

      const shade = Math.max(0.55, Math.min(1.42, 0.65 + (nx * lx + ny * ly + nz * lz) * 0.72));

      // Elevation color ramp (sea-level shore -> downtown slope -> bluff plateau -> hillcrest)
      let r = 24;
      let g = 48;
      let b = 42;
      if (elev < 2) {
        r = 16;
        g = 36;
        b = 46;
      } else if (elev < 22) {
        const t = (elev - 2) / 20;
        r = 22 + t * 10;
        g = 52 + t * 16;
        b = 43 + t * 6;
      } else if (elev < 55) {
        const t = (elev - 22) / 33;
        r = 32 + t * 14;
        g = 68 + t * 18;
        b = 49 + t * 8;
      } else if (elev < 82) {
        const t = (elev - 55) / 27;
        r = 46 + t * 18;
        g = 86 + t * 14;
        b = 57 + t * 8;
      } else {
        const t = Math.min(1, (elev - 82) / 35);
        r = 64 + t * 20;
        g = 100 + t * 12;
        b = 65 + t * 10;
      }

      // Subtle 15m topographic contour lines
      const band = Math.floor(elev / 15);
      const bandRight = px + 1 < w ? Math.floor(heights[rowOff + px + 1] / 15) : band;
      const bandDown = py + 1 < h ? Math.floor(heights[(py + 1) * w + px] / 15) : band;
      const isContour = elev > 2 && (band !== bandRight || band !== bandDown);

      const mult = isContour ? shade * 0.78 : shade;
      const outIdx = (rowOff + px) * 4;
      data[outIdx] = Math.min(255, Math.max(0, Math.round(r * mult)));
      data[outIdx + 1] = Math.min(255, Math.max(0, Math.round(g * mult)));
      data[outIdx + 2] = Math.min(255, Math.max(0, Math.round(b * mult)));
      data[outIdx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  cachedReliefCanvas = canvas;
  return canvas;
}
