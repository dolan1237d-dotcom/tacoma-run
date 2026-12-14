import * as THREE from 'three';

export interface TacomaTexturePack {
  grassTex: THREE.CanvasTexture;
  sandTex: THREE.CanvasTexture;
  waterBumpTex: THREE.CanvasTexture;
  roadStreetTex: THREE.CanvasTexture;
  roadHighwayTex: THREE.CanvasTexture;
  sidewalkTex: THREE.CanvasTexture;
  parkingLotTex: THREE.CanvasTexture;
  towerTex: THREE.CanvasTexture;
  modernGlassTex: THREE.CanvasTexture;
  brickTex: THREE.CanvasTexture;
  apartmentTex: THREE.CanvasTexture;
  commercialTex: THREE.CanvasTexture;
  houseTex: THREE.CanvasTexture;
  warehouseTex: THREE.CanvasTexture;
  gasStationTex: THREE.CanvasTexture;
  highwaySignTex: THREE.CanvasTexture;
  allTextures: THREE.Texture[];
}

function makeCanvasTex(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  maxAniso: number,
  options: {
    srgb?: boolean;
    repeatX?: number;
    repeatY?: number;
  } = {}
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, width, height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = options.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(options.repeatX ?? 1, options.repeatY ?? 1);
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

// Deterministic pseudo-random helper for crisp repeatable procedural textures
function createRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createTacomaTexturePack(maxAniso: number): TacomaTexturePack {
  const allTextures: THREE.Texture[] = [];
  const track = (t: THREE.CanvasTexture) => {
    allTextures.push(t);
    return t;
  };

  // 1. Lush PNW Grass & Ground Terrain
  const grassTex = track(
    makeCanvasTex(
      512,
      512,
      (ctx, w, h) => {
        const rand = createRng(101);
        ctx.fillStyle = '#253b27';
        ctx.fillRect(0, 0, w, h);

        // Soft organic moss & earth patches
        for (let i = 0; i < 160; i++) {
          const x = rand() * w;
          const y = rand() * h;
          const r = 10 + rand() * 34;
          ctx.fillStyle =
            rand() > 0.45 ? 'rgba(46, 84, 48, 0.28)' : 'rgba(30, 44, 32, 0.30)';
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }

        // Fine grass blades & aggregate soil
        for (let i = 0; i < 6500; i++) {
          const x = rand() * w;
          const y = rand() * h;
          ctx.fillStyle =
            rand() > 0.5
              ? 'rgba(110, 165, 92, 0.14)'
              : 'rgba(15, 28, 16, 0.18)';
          ctx.fillRect(x, y, 2, 3);
        }
      },
      maxAniso,
      { srgb: true, repeatX: 520, repeatY: 580 }
    )
  );

  // 2. Puget Sound Sandy Beach (Owen & Titlow)
  const sandTex = track(
    makeCanvasTex(
      256,
      256,
      (ctx, w, h) => {
        const rand = createRng(202);
        ctx.fillStyle = '#b99d73';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 2400; i++) {
          ctx.fillStyle =
            rand() > 0.5 ? 'rgba(245, 232, 204, 0.22)' : 'rgba(78, 62, 42, 0.20)';
          ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 2, 2);
        }
      },
      maxAniso,
      { srgb: true, repeatX: 28, repeatY: 28 }
    )
  );

  // 3. Seamless Wavy Puget Sound Water Bump Map (Linear NoColorSpace)
  const waterBumpTex = track(
    makeCanvasTex(
      512,
      512,
      (ctx, w, h) => {
        const img = ctx.createImageData(w, h);
        const data = img.data;
        for (let y = 0; y < h; y++) {
          const v = (y / h) * Math.PI * 2;
          for (let x = 0; x < w; x++) {
            const u = (x / w) * Math.PI * 2;
            const wave1 = Math.sin(u * 4 + Math.sin(v * 2) * 1.1);
            const wave2 = Math.cos(v * 6 - Math.cos(u * 3) * 0.9);
            const wave3 = Math.sin((u + v) * 9) * 0.45;
            const wave4 = Math.cos((u * 2 - v * 5) * 2) * 0.3;
            const val = 128 + (wave1 * 34 + wave2 * 28 + wave3 * 22 + wave4 * 16);
            const clamped = Math.max(0, Math.min(255, Math.round(val)));
            const idx = (y * w + x) * 4;
            data[idx] = clamped;
            data[idx + 1] = clamped;
            data[idx + 2] = clamped;
            data[idx + 3] = 255;
          }
        }
        ctx.putImageData(img, 0, 0);
      },
      maxAniso,
      { srgb: false, repeatX: 45, repeatY: 45 }
    )
  );

  // 4. City Street Asphalt Texture (Curb lines, double yellow center, dashed white lanes)
  const roadStreetTex = track(
    makeCanvasTex(
      512,
      512,
      (ctx, w, h) => {
        const rand = createRng(303);
        ctx.fillStyle = '#252b34';
        ctx.fillRect(0, 0, w, h);

        // Asphalt aggregate speckle
        for (let i = 0; i < 6000; i++) {
          ctx.fillStyle =
            rand() > 0.5 ? 'rgba(255,255,255,0.038)' : 'rgba(0,0,0,0.075)';
          ctx.fillRect(rand() * w, rand() * h, 2, 2);
        }

        // Subtle wheel-track wear & tar seams
        ctx.fillStyle = 'rgba(15, 20, 28, 0.25)';
        ctx.fillRect(90, 0, 75, h);
        ctx.fillRect(347, 0, 75, h);

        ctx.strokeStyle = 'rgba(12, 16, 22, 0.45)';
        ctx.lineWidth = 2;
        for (let k = 0; k < 4; k++) {
          ctx.beginPath();
          const sy = rand() * h;
          ctx.moveTo(40 + rand() * 80, sy);
          ctx.lineTo(180 + rand() * 240, sy + (rand() - 0.5) * 40);
          ctx.stroke();
        }

        // Gutter curbs
        ctx.fillStyle = '#525d6d';
        ctx.fillRect(0, 0, 14, h);
        ctx.fillRect(w - 14, 0, 14, h);
        ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
        ctx.fillRect(18, 0, 4, h);
        ctx.fillRect(w - 22, 0, 4, h);

        // Double yellow centerlines
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(249, 0, 5, h);
        ctx.fillRect(258, 0, 5, h);

        // Crisp white dashed lane markers
        ctx.fillStyle = 'rgba(241, 245, 249, 0.78)';
        for (let y = 18; y < h; y += 96) {
          ctx.fillRect(132, y, 5, 46);
          ctx.fillRect(375, y, 5, 46);
        }
      },
      maxAniso,
      { srgb: true, repeatX: 1, repeatY: 1 }
    )
  );

  // 5. Interstate / SR-16 Multi-Lane Highway Texture
  const roadHighwayTex = track(
    makeCanvasTex(
      512,
      512,
      (ctx, w, h) => {
        const rand = createRng(404);
        ctx.fillStyle = '#2c333f';
        ctx.fillRect(0, 0, w, h);

        for (let i = 0; i < 6500; i++) {
          ctx.fillStyle =
            rand() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.07)';
          ctx.fillRect(rand() * w, rand() * h, 2, 2);
        }

        // Asphalt paved shoulders
        ctx.fillStyle = '#1f252e';
        ctx.fillRect(0, 0, 26, h);
        ctx.fillRect(w - 26, 0, 26, h);

        // Solid shoulder fog lines
        ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
        ctx.fillRect(28, 0, 5, h);
        ctx.fillRect(w - 33, 0, 5, h);

        // Center divider yellow lines + concrete median strip
        ctx.fillStyle = '#64748b';
        ctx.fillRect(250, 0, 12, h);
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(244, 0, 4, h);
        ctx.fillRect(264, 0, 4, h);

        // Dashed multi-lane dividers
        ctx.fillStyle = 'rgba(241, 245, 249, 0.82)';
        for (let y = 16; y < h; y += 84) {
          ctx.fillRect(104, y, 4, 38);
          ctx.fillRect(174, y, 4, 38);
          ctx.fillRect(334, y, 4, 38);
          ctx.fillRect(404, y, 4, 38);
        }
      },
      maxAniso,
      { srgb: true, repeatX: 1, repeatY: 1 }
    )
  );

  // 6. Scored Urban Sidewalk Concrete
  const sidewalkTex = track(
    makeCanvasTex(
      256,
      256,
      (ctx, w, h) => {
        const rand = createRng(505);
        ctx.fillStyle = '#8b95a3';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 2000; i++) {
          ctx.fillStyle =
            rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
          ctx.fillRect(rand() * w, rand() * h, 2, 2);
        }
        // Curb edge bevel on outer borders
        ctx.fillStyle = '#64748b';
        ctx.fillRect(0, 0, 14, h);
        ctx.fillRect(w - 14, 0, 14, h);
        // Expansion joint grooves
        ctx.fillStyle = 'rgba(30, 41, 59, 0.38)';
        for (let y = 0; y < h; y += 64) {
          ctx.fillRect(0, y, w, 3);
        }
        ctx.fillRect(126, 0, 2, h);
      },
      maxAniso,
      { srgb: true, repeatX: 1, repeatY: 1 }
    )
  );

  // 7. Striped Parking Lot Asphalt
  const parkingLotTex = track(
    makeCanvasTex(
      512,
      512,
      (ctx, w, h) => {
        const rand = createRng(606);
        ctx.fillStyle = '#272e3a';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 4000; i++) {
          ctx.fillStyle =
            rand() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
          ctx.fillRect(rand() * w, rand() * h, 2, 2);
        }
        // Parking stall bays
        ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
        for (let x = 24; x < w; x += 64) {
          ctx.fillRect(x, 36, 4, 110);
          ctx.fillRect(x, 366, 4, 110);
        }
        // Center lane stripe
        ctx.fillStyle = 'rgba(251, 191, 36, 0.65)';
        ctx.fillRect(0, 254, w, 4);
      },
      maxAniso,
      { srgb: true, repeatX: 4, repeatY: 3 }
    )
  );

  // 8. Building Facades (Detailed multi-story architecture)
  const towerTex = track(
    makeCanvasTex(
      512,
      512,
      (ctx, w, h) => {
        const rand = createRng(701);
        ctx.fillStyle = '#1b2434';
        ctx.fillRect(0, 0, w, h);
        for (let y = 12; y < h - 8; y += 24) {
          // Floor spandrel band
          ctx.fillStyle = '#2d3a4f';
          ctx.fillRect(0, y - 5, w, 4);
          for (let x = 10; x < w - 12; x += 28) {
            const r = rand();
            if (r > 0.56) {
              ctx.fillStyle = r > 0.8 ? '#fef08a' : '#bae6fd';
            } else {
              ctx.fillStyle = '#0f172a';
            }
            ctx.fillRect(x, y, 20, 15);
            ctx.fillStyle = 'rgba(255,255,255,0.14)';
            ctx.fillRect(x, y, 20, 3);
          }
        }
      },
      maxAniso,
      { srgb: true, repeatX: 2, repeatY: 4 }
    )
  );

  const modernGlassTex = track(
    makeCanvasTex(
      512,
      512,
      (ctx, w, h) => {
        const rand = createRng(702);
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#0f2942');
        grad.addColorStop(0.5, '#1e4a6d');
        grad.addColorStop(1, '#12304a');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        for (let y = 0; y < h; y += 32) {
          for (let x = 0; x < w; x += 32) {
            const lit = rand() > 0.62;
            ctx.fillStyle = lit
              ? 'rgba(186, 230, 253, 0.45)'
              : 'rgba(15, 23, 42, 0.42)';
            ctx.fillRect(x + 3, y + 3, 26, 26);
          }
        }
        // Aluminum curtain wall mullions
        ctx.fillStyle = '#64748b';
        for (let x = 0; x < w; x += 32) ctx.fillRect(x, 0, 3, h);
        for (let y = 0; y < h; y += 32) ctx.fillRect(0, y, w, 4);
      },
      maxAniso,
      { srgb: true, repeatX: 2, repeatY: 3 }
    )
  );

  const brickTex = track(
    makeCanvasTex(
      512,
      512,
      (ctx, w, h) => {
        const rand = createRng(703);
        ctx.fillStyle = '#8b3722';
        ctx.fillRect(0, 0, w, h);
        // Brick courses & mortar
        for (let y = 0; y < h; y += 16) {
          ctx.fillStyle = 'rgba(226, 210, 195, 0.22)';
          ctx.fillRect(0, y, w, 2);
          const offset = (y / 16) % 2 === 0 ? 0 : 16;
          for (let x = offset; x < w; x += 32) {
            ctx.fillStyle =
              rand() > 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,210,180,0.06)';
            ctx.fillRect(x + 2, y + 2, 28, 12);
          }
        }
        // Historic arched/trimmed loft windows
        for (let y = 26; y < h - 30; y += 64) {
          for (let x = 24; x < w - 24; x += 64) {
            ctx.fillStyle = '#d6cfc2';
            ctx.fillRect(x - 3, y - 3, 40, 44);
            ctx.fillStyle = rand() > 0.45 ? '#fde68a' : '#1e293b';
            ctx.fillRect(x, y, 34, 38);
            ctx.fillStyle = '#475569';
            ctx.fillRect(x + 16, y, 2, 38);
            ctx.fillRect(x, y + 18, 34, 2);
          }
        }
      },
      maxAniso,
      { srgb: true, repeatX: 2, repeatY: 2 }
    )
  );

  const apartmentTex = track(
    makeCanvasTex(
      512,
      512,
      (ctx, w, h) => {
        const rand = createRng(704);
        ctx.fillStyle = '#b9afa2';
        ctx.fillRect(0, 0, w, h);
        // Horizontal architectural siding + PNW cedar accent columns
        ctx.fillStyle = '#7c4a2b';
        ctx.fillRect(0, 0, 44, h);
        ctx.fillRect(240, 0, 40, h);
        for (let y = 16; y < h - 16; y += 56) {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
          ctx.fillRect(0, y + 48, w, 4);
          for (let x = 56; x < w - 36; x += 68) {
            if (x > 225 && x < 285) continue;
            // Window + balcony railing
            ctx.fillStyle = '#1e293b';
            ctx.fillRect(x - 2, y - 2, 46, 36);
            ctx.fillStyle = rand() > 0.42 ? '#fef08a' : '#334155';
            ctx.fillRect(x, y, 42, 32);
            // Balcony guardrail
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(x - 4, y + 24, 50, 12);
            ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
            for (let rx = x; rx < x + 44; rx += 8) {
              ctx.fillRect(rx, y + 25, 2, 10);
            }
          }
        }
      },
      maxAniso,
      { srgb: true, repeatX: 2, repeatY: 2 }
    )
  );

  const commercialTex = track(
    makeCanvasTex(
      256,
      256,
      (ctx, w, h) => {
        const rand = createRng(705);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(0, 0, w, h);
        // Fascia band & awning stripe
        ctx.fillStyle = '#334155';
        ctx.fillRect(0, 0, w, 44);
        ctx.fillStyle = '#b91c1c';
        ctx.fillRect(0, 120, w, 16);
        // Storefront display glass bays
        for (let x = 14; x < w - 20; x += 60) {
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(x - 2, 146, 48, 86);
          ctx.fillStyle = rand() > 0.3 ? '#bae6fd' : '#fde68a';
          ctx.fillRect(x, 148, 44, 82);
          ctx.fillStyle = '#334155';
          ctx.fillRect(x, 62, 44, 34);
        }
      },
      maxAniso,
      { srgb: true, repeatX: 2, repeatY: 1 }
    )
  );

  const houseTex = track(
    makeCanvasTex(
      256,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = '#cfd8e3';
        ctx.fillRect(0, 0, w, h);
        // Craftsman horizontal lap siding
        for (let y = 0; y < h; y += 12) {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.10)';
          ctx.fillRect(0, y, w, 2);
        }
        // Trim & windows
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(28, 46, 44, 52);
        ctx.fillRect(184, 46, 44, 52);
        ctx.fillRect(108, 134, 40, 90); // Front porch door trim
        ctx.fillStyle = '#fde68a';
        ctx.fillRect(34, 52, 32, 40);
        ctx.fillRect(190, 52, 32, 40);
        ctx.fillStyle = '#475569';
        ctx.fillRect(114, 140, 28, 84);
      },
      maxAniso,
      { srgb: true, repeatX: 1, repeatY: 1 }
    )
  );

  const warehouseTex = track(
    makeCanvasTex(
      256,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = '#475569';
        ctx.fillRect(0, 0, w, h);
        // Corrugated steel panels
        for (let x = 0; x < w; x += 10) {
          ctx.fillStyle = 'rgba(0,0,0,0.16)';
          ctx.fillRect(x, 0, 3, h);
          ctx.fillStyle = 'rgba(255,255,255,0.06)';
          ctx.fillRect(x + 3, 0, 2, h);
        }
        // Roll-up freight bay doors
        for (let bx = 28; bx < w - 30; bx += 110) {
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(bx, 118, 74, 138);
          ctx.fillStyle = '#64748b';
          for (let ry = 126; ry < 252; ry += 14) {
            ctx.fillRect(bx + 4, ry, 66, 9);
          }
        }
        // Safety yellow stripe
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(0, 96, w, 8);
      },
      maxAniso,
      { srgb: true, repeatX: 3, repeatY: 1 }
    )
  );

  const gasStationTex = track(
    makeCanvasTex(
      256,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = '#f1f5f9';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(0, 0, w, 46);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(0, 46, w, 10);
        // Glass mini-mart storefront
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(20, 88, w - 40, 150);
        ctx.fillStyle = '#fde68a';
        ctx.fillRect(26, 94, 92, 138);
        ctx.fillRect(134, 94, 96, 138);
      },
      maxAniso,
      { srgb: true, repeatX: 1, repeatY: 1 }
    )
  );

  const highwaySignTex = track(
    makeCanvasTex(
      128,
      64,
      (ctx, w, h) => {
        ctx.fillStyle = '#065f46';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 4;
        ctx.strokeRect(4, 4, w - 8, h - 8);
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 16px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('TACOMA 253', w / 2, 29);
        ctx.fillStyle = '#fbbf24';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText('I-5  ·  SR-16', w / 2, 49);
      },
      maxAniso,
      { srgb: true, repeatX: 1, repeatY: 1 }
    )
  );

  return {
    grassTex,
    sandTex,
    waterBumpTex,
    roadStreetTex,
    roadHighwayTex,
    sidewalkTex,
    parkingLotTex,
    towerTex,
    modernGlassTex,
    brickTex,
    apartmentTex,
    commercialTex,
    houseTex,
    warehouseTex,
    gasStationTex,
    highwaySignTex,
    allTextures,
  };
}
