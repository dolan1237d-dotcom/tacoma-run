import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GEO } from './geoTacoma';
import {
  getWaterSurfaceHeight,
  LANDMARKS,
  MISSIONS,
  PARKING_LOTS,
  PARK_ZONES,
  pointInPolygon,
  ROADS,
  STADIUM_BOWL_CENTER,
  terrainModel,
  WATER_BODIES,
  WorldArchitecture,
} from './mapData';
import { createTacomaTexturePack, TacomaTexturePack } from './textures';
import {
  ActiveMission,
  Building,
  BulletTracer,
  CharacterAppearance,
  Particle3D,
  Pedestrian,
  PickupItem,
  PlayerState,
  RoadSegment,
  Vehicle,
  WeaponId,
  WeatherMode,
} from './types';
import { VEHICLE_SPECS } from './vehicles';

interface VehicleMeshRig {
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  tailMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  frontWheelPivots: THREE.Group[];
  wheelMeshes: THREE.Mesh[];
  sirenRed?: THREE.MeshStandardMaterial;
  sirenBlue?: THREE.MeshStandardMaterial;
}

interface CharacterMeshRig {
  group: THREE.Group;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  weaponGroup?: THREE.Group;
  weaponBarrel?: THREE.Mesh;
  appearanceKey: string;
  armedRig: boolean;
}

function appearanceToKey(
  a: Omit<CharacterAppearance, 'shoeColor'> & { shoeColor?: string }
): string {
  return `${a.skinTone}|${a.hairStyle}|${a.hairColor}|${a.outfit}|${a.shirtColor}|${a.pantsColor}|${a.shoeColor ?? '#18181b'}|${a.facialHair}|${a.sunglasses ? 1 : 0}`;
}

export class Tacoma3DScene {
  public readonly isSoftwareGl: boolean;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private texPack: TacomaTexturePack;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private headlightSpot: THREE.SpotLight;
  private headlightTarget: THREE.Object3D;
  private muzzleLight: THREE.PointLight;

  private skyDomeMesh: THREE.Mesh;
  private skyNormalizedY: Float32Array;
  private sunDiscMesh: THREE.Mesh;
  private starPoints: THREE.Points;
  private starMat: THREE.PointsMaterial;

  private waterMat: THREE.MeshPhysicalMaterial;
  private terrainXs: Float32Array = new Float32Array(0);
  private terrainZs: Float32Array = new Float32Array(0);
  private terrainHeights: Float32Array = new Float32Array(0);
  private terrainSegX = 0;
  private terrainSegZ = 0;
  private roadMats: THREE.MeshStandardMaterial[] = [];
  private customRoadsGroup = new THREE.Group();
  private customRoadGeos: THREE.BufferGeometry[] = [];
  private customRoadMats: THREE.MeshStandardMaterial[] = [];
  private customAsphaltMats: THREE.MeshStandardMaterial[] = [];
  private buildingsGroup = new THREE.Group();
  private buildingGeos: THREE.BufferGeometry[] = [];
  private buildingMats: THREE.Material[] = [];
  private streetLampMat: THREE.MeshStandardMaterial;
  private signalGreenMat: THREE.MeshStandardMaterial;
  private signalRedMat: THREE.MeshStandardMaterial;
  private rainPoints: THREE.Points;
  private rainPositions: Float32Array;

  private vehicleRigs = new Map<string, VehicleMeshRig>();
  private pedRigs = new Map<string, CharacterMeshRig>();
  private playerRig: CharacterMeshRig;
  private pickupMeshes = new Map<string, THREE.Group>();
  private beaconGroup: THREE.Group;
  private missionBeaconMesh: THREE.Mesh;
  private ferryGroup: THREE.Group;

  private tracerGroup = new THREE.Group();
  private particleGroup = new THREE.Group();
  private tracerPool: THREE.Mesh[] = [];
  private particlePool: THREE.Mesh[] = [];

  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();

  private _skyZenith = new THREE.Color();
  private _skyHorizon = new THREE.Color();
  private _skyTemp = new THREE.Color();
  private _sunColor = new THREE.Color();
  private _fogColor = new THREE.Color();
  private _waterColor = new THREE.Color();

  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];
  private envTexture: THREE.Texture | null = null;
  private contextLost = false;
  private handleContextLostBound = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };
  private handleContextRestoredBound = () => {
    this.contextLost = false;
  };

  constructor(
    container: HTMLElement,
    arch: WorldArchitecture,
    initialAppearance: CharacterAppearance
  ) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });

    // Query active renderer GPU info without creating/killing a throwaway WebGL2 context
    const gl = this.renderer.getContext();
    const dbgExt = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererParam = dbgExt ? dbgExt.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpuName = String(gl.getParameter(rendererParam) ?? '');
    this.isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpuName);
    this.contextLost = gl.isContextLost();

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLostBound, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestoredBound, false);

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#3c5678');
    this.scene.fog = new THREE.FogExp2('#4b6584', 0.00052);

    this.camera = new THREE.PerspectiveCamera(
      64,
      (container.clientWidth || window.innerWidth) /
        Math.max(1, container.clientHeight || window.innerHeight),
      0.5,
      14500
    );

    if (!this.isSoftwareGl && !this.contextLost) {
      try {
        const roomEnv = new RoomEnvironment();
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.envTexture = pmrem.fromScene(roomEnv, 0.04).texture;
        this.scene.environment = this.envTexture;
        pmrem.dispose();
        roomEnv.dispose();
      } catch {
        // Fallback cleanly to directional + hemisphere lighting if PMREM setup fails
      }
    }

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.texPack = createTacomaTexturePack(maxAniso);

    const skyResult = this.buildSkyDome();
    this.skyDomeMesh = skyResult.skyMesh;
    this.skyNormalizedY = skyResult.normalizedY;
    this.sunDiscMesh = skyResult.sunDisc;
    this.starPoints = skyResult.starPoints;
    this.starMat = skyResult.starMat;

    this.hemiLight = new THREE.HemisphereLight('#a5d8ff', '#2d3b2e', 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#ffd8a8', 1.95);
    this.sunLight.position.set(160, 220, 120);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 700;
    const d = 165;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.headlightTarget = new THREE.Object3D();
    this.scene.add(this.headlightTarget);
    this.headlightSpot = new THREE.SpotLight('#fef08a', 0, 110, Math.PI / 5, 0.45, 1.35);
    this.headlightSpot.target = this.headlightTarget;
    this.scene.add(this.headlightSpot);

    this.muzzleLight = new THREE.PointLight('#fbbf24', 0, 20, 2);
    this.scene.add(this.muzzleLight);

    this.streetLampMat = new THREE.MeshStandardMaterial({
      color: '#fef3c7',
      emissive: '#fbbf24',
      emissiveIntensity: 1.5,
      roughness: 0.25,
    });
    this.signalGreenMat = new THREE.MeshStandardMaterial({
      color: '#10b981',
      emissive: '#10b981',
      emissiveIntensity: 1.6,
    });
    this.signalRedMat = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#ef4444',
      emissiveIntensity: 0.2,
    });
    this.disposableMats.push(this.streetLampMat, this.signalGreenMat, this.signalRedMat);

    this.waterMat = this.buildTerrainAndWater();
    this.buildRoadsSidewalksAndLots();
    this.buildInstancedCityTreesAndProps(arch);
    this.ferryGroup = this.buildHeroLandmarks(arch);
    this.buildMountRainier();

    this.beaconGroup = new THREE.Group();
    this.scene.add(this.beaconGroup);
    const beaconGeo = new THREE.CylinderGeometry(7, 7, 45, 24, 1, true);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: '#22c55e',
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposableGeos.push(beaconGeo);
    this.disposableMats.push(beaconMat);
    this.missionBeaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
    this.missionBeaconMesh.visible = false;
    this.beaconGroup.add(this.missionBeaconMesh);

    this.initPickups(arch.pickups);

    this.playerRig = this.createCharacterRig(initialAppearance, true);
    this.scene.add(this.playerRig.group);

    this.scene.add(this.tracerGroup);
    this.scene.add(this.particleGroup);

    const rainCount = this.isSoftwareGl ? 450 : 1050;
    this.rainPositions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 145;
      this.rainPositions[i * 3 + 1] = Math.random() * 65;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 145;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: '#bae6fd',
      size: 0.42,
      transparent: true,
      opacity: 0.52,
    });
    this.disposableGeos.push(rainGeo);
    this.disposableMats.push(rainMat);
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.visible = false;
    this.scene.add(this.rainPoints);
  }

  private buildSkyDome(): {
    skyMesh: THREE.Mesh;
    normalizedY: Float32Array;
    sunDisc: THREE.Mesh;
    starPoints: THREE.Points;
    starMat: THREE.PointsMaterial;
  } {
    const geo = new THREE.SphereGeometry(11500, 24, 16);
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const count = posAttr.count;
    const colors = new Float32Array(count * 3);
    const normalizedY = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const y = posAttr.getY(i);
      normalizedY[i] = Math.max(0, Math.min(1, (y + 1200) / 12700));
      colors[i * 3] = 0.25;
      colors[i * 3 + 1] = 0.35;
      colors[i * 3 + 2] = 0.55;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.disposableGeos.push(geo);
    this.disposableMats.push(mat);

    const skyMesh = new THREE.Mesh(geo, mat);
    skyMesh.frustumCulled = false;
    this.scene.add(skyMesh);

    const sunDiscGeo = new THREE.CircleGeometry(420, 24);
    const sunDiscMat = new THREE.MeshBasicMaterial({
      color: '#fde68a',
      fog: false,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.disposableGeos.push(sunDiscGeo);
    this.disposableMats.push(sunDiscMat);
    const sunDisc = new THREE.Mesh(sunDiscGeo, sunDiscMat);
    this.scene.add(sunDisc);

    const starCount = 380;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.44;
      const r = 9800;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi) + 400;
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: '#e2e8f0',
      size: 46,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    this.disposableGeos.push(starGeo);
    this.disposableMats.push(starMat);
    const starPoints = new THREE.Points(starGeo, starMat);
    starPoints.frustumCulled = false;
    this.scene.add(starPoints);

    return { skyMesh, normalizedY, sunDisc, starPoints, starMat };
  }

  private buildTerrainAndWater(): THREE.MeshPhysicalMaterial {
    // High-resolution adaptive 3D Tacoma terrain mesh concentrating bluff detail around Stadium, Downtown & waterfront
    const segX = this.isSoftwareGl ? 240 : 400;
    const segZ = this.isSoftwareGl ? 280 : 490;
    const minX = -16500;
    const maxX = 6000;
    const minZ = -20000;
    const maxZ = 20000;
    const spanX = maxX - minX;
    const spanZ = maxZ - minZ;

    const { xs, zs, heights } = terrainModel.buildAdaptiveTerrainGrid(
      segX,
      segZ,
      minX,
      maxX,
      minZ,
      maxZ
    );
    this.terrainXs = xs;
    this.terrainZs = zs;
    this.terrainHeights = heights;
    this.terrainSegX = segX;
    this.terrainSegZ = segZ;

    const terrainGeo = new THREE.PlaneGeometry(spanX, spanZ, segX, segZ);
    terrainGeo.rotateX(-Math.PI / 2);

    const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
    const uvAttr = terrainGeo.attributes.uv as THREE.BufferAttribute;
    let idx = 0;
    for (let iz = 0; iz <= segZ; iz++) {
      const z = zs[iz];
      const vCoord = 1 - (z - minZ) / spanZ;
      for (let ix = 0; ix <= segX; ix++) {
        const x = xs[ix];
        const uCoord = (x - minX) / spanX;
        posAttr.setXYZ(idx, x, heights[idx], z);
        uvAttr.setXY(idx, uCoord, vCoord);
        idx++;
      }
    }
    terrainGeo.computeVertexNormals();

    // Paint geological bluffs, sandy beaches & lush PNW parks via vertex colors
    const normAttr = terrainGeo.attributes.normal as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);
    const grassTint = new THREE.Color('#a4c49c');
    const bluffRockTint = new THREE.Color('#7a6f62');
    const parkTint = new THREE.Color('#78b57d');
    const sandTint = new THREE.Color('#d9c298');
    const tempCol = new THREE.Color();

    const sandZones = PARK_ZONES.filter((p) => p.surface === 'SAND');
    const parkGrassZones = PARK_ZONES.filter((p) => p.surface === 'GRASS');

    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      const vz = posAttr.getZ(i);
      const ny = normAttr.getY(i);

      tempCol.copy(grassTint);
      const pt = { x: vx, z: vz };

      let isSand = false;
      for (const sz of sandZones) {
        if (pointInPolygon(pt, sz.polygon)) {
          isSand = true;
          break;
        }
      }
      if (isSand) {
        tempCol.copy(sandTint);
      } else {
        for (const pz of parkGrassZones) {
          if (pointInPolygon(pt, pz.polygon)) {
            tempCol.copy(parkTint);
            break;
          }
        }
      }

      // Steep Tacoma hillside bluffs & cliffs show exposed basalt/clay embankments
      if (ny < 0.94 && vy > 3.5) {
        const cliffMix = Math.min(1, (0.94 - ny) / 0.14);
        tempCol.lerp(bluffRockTint, cliffMix * 0.85);
      }

      colors[i * 3] = tempCol.r;
      colors[i * 3 + 1] = tempCol.g;
      colors[i * 3 + 2] = tempCol.b;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const terrainMat = new THREE.MeshStandardMaterial({
      map: this.texPack.grassTex,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.03,
    });
    this.disposableGeos.push(terrainGeo);
    this.disposableMats.push(terrainMat);

    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    this.scene.add(terrainMesh);

    // Distant horizon skirt beyond detailed terrain bounds
    const outerGeo = new THREE.PlaneGeometry(52000, 72000);
    outerGeo.rotateX(-Math.PI / 2);
    const outerMat = new THREE.MeshStandardMaterial({
      color: '#1f3324',
      roughness: 0.95,
    });
    this.disposableGeos.push(outerGeo);
    this.disposableMats.push(outerMat);
    const outerMesh = new THREE.Mesh(outerGeo, outerMat);
    outerMesh.position.set((minX + maxX) * 0.5, -2.6, 0);
    this.scene.add(outerMesh);

    // Shimmering Puget Sound & Highland Lakes (each placed at its true elevation)
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: '#0e4966',
      bumpMap: this.texPack.waterBumpTex,
      bumpScale: 0.35,
      roughness: 0.14,
      metalness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.35,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.disposableMats.push(waterMat);

    for (const wb of WATER_BODIES) {
      const shape = new THREE.Shape();
      wb.polygon.forEach((p, idx) => {
        if (idx === 0) shape.moveTo(p.x, -p.z);
        else shape.lineTo(p.x, -p.z);
      });
      shape.closePath();
      const geo = new THREE.ShapeGeometry(shape);
      geo.rotateX(-Math.PI / 2);
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, pos.getX(i) / 480, pos.getZ(i) / 480);
      }
      this.disposableGeos.push(geo);
      const mesh = new THREE.Mesh(geo, waterMat);
      mesh.position.y = getWaterSurfaceHeight(wb.id) + 0.08;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }

    return waterMat;
  }

  /**
   * Samples exact rendered terrain triangle elevation matching Three.js PlaneGeometry tessellation
   * so road ribbons, sidewalks, and cul-de-sacs always sit cleanly ON TOP of ground triangles.
   */
  private sampleRenderedTerrainY(x: number, z: number): number {
    const xs = this.terrainXs;
    const zs = this.terrainZs;
    const hs = this.terrainHeights;
    const sx = this.terrainSegX;
    const sz = this.terrainSegZ;
    if (sx < 1 || sz < 1 || hs.length === 0) {
      return terrainModel.getTerrainHeight(x, z);
    }

    const findCell = (arr: Float32Array, maxIdx: number, val: number): number => {
      if (val <= arr[0]) return 0;
      if (val >= arr[maxIdx]) return maxIdx - 1;
      let lo = 0;
      let hi = maxIdx - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (val < arr[mid]) hi = mid - 1;
        else if (val > arr[mid + 1]) lo = mid + 1;
        else return mid;
      }
      return Math.max(0, Math.min(maxIdx - 1, lo));
    };

    const ix = findCell(xs, sx, x);
    const iz = findCell(zs, sz, z);
    const dx = xs[ix + 1] - xs[ix];
    const dz = zs[iz + 1] - zs[iz];
    const u = dx > 1e-5 ? Math.max(0, Math.min(1, (x - xs[ix]) / dx)) : 0;
    const v = dz > 1e-5 ? Math.max(0, Math.min(1, (z - zs[iz]) / dz)) : 0;

    const stride = sx + 1;
    const h00 = hs[iz * stride + ix];
    const h10 = hs[iz * stride + ix + 1];
    const h01 = hs[(iz + 1) * stride + ix];
    const h11 = hs[(iz + 1) * stride + ix + 1];

    // PlaneGeometry diagonal runs from (ix, iz+1) to (ix+1, iz): u + v = 1
    if (u + v <= 1) {
      return (1 - u - v) * h00 + u * h10 + v * h01;
    }
    return (1 - v) * h10 + (1 - u) * h01 + (u + v - 1) * h11;
  }

  private sampleSurfaceClearedY(x: number, z: number, nx: number, nz: number, halfWidth: number): number {
    const triC = this.sampleRenderedTerrainY(x, z);
    const triL = this.sampleRenderedTerrainY(x - nx * halfWidth, z - nz * halfWidth);
    const triR = this.sampleRenderedTerrainY(x + nx * halfWidth, z + nz * halfWidth);
    return Math.max(triC, triL, triR);
  }

  private appendRoadRibbonData(
    road: RoadSegment,
    halfWidth: number,
    yBoost: number,
    repeatMeters: number,
    addSideSkirt: boolean,
    skirtDepth: number,
    stepMeters: number,
    minSubSteps: number,
    buf: { positions: number[]; uvs: number[]; indices: number[] }
  ): void {
    const samples: Array<{
      x: number;
      y: number;
      z: number;
      nx: number;
      nz: number;
      cumDist: number;
    }> = [];

    let cumDist = 0;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (segLen < 0.5) continue;
      const ang = Math.atan2(b.z - a.z, b.x - a.x);
      const nx = -Math.sin(ang);
      const nz = Math.cos(ang);
      const subSteps = Math.max(minSubSteps, Math.ceil(segLen / stepMeters));

      for (let s = 0; s <= subSteps; s++) {
        if (i > 0 && s === 0) continue;
        const t = s / subSteps;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        const deckY = terrainModel.getRoadDeckHeight(road, x, z, i, t);
        let y = deckY + yBoost;
        if (!road.isBridge) {
          const triCenter = this.sampleRenderedTerrainY(x, z);
          const triEdges = this.sampleSurfaceClearedY(x, z, nx, nz, halfWidth);
          const clampedEdge = Math.min(deckY + 1.35, triEdges);
          y = Math.max(deckY, triCenter, clampedEdge) + yBoost;
        } else {
          const triC = this.sampleRenderedTerrainY(x, z);
          if (triC > deckY - 0.15) {
            y = Math.max(deckY, triC) + yBoost;
          }
        }
        if (samples.length > 0) {
          const prev = samples[samples.length - 1];
          cumDist += Math.hypot(x - prev.x, z - prev.z);
        }
        samples.push({ x, y, z, nx, nz, cumDist });
      }
    }

    if (samples.length < 2) return;

    const topStart = buf.positions.length / 3;
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i];
      const vCoord = p.cumDist / repeatMeters;
      buf.positions.push(p.x - p.nx * halfWidth, p.y, p.z - p.nz * halfWidth);
      buf.uvs.push(0, vCoord);
      buf.positions.push(p.x + p.nx * halfWidth, p.y, p.z + p.nz * halfWidth);
      buf.uvs.push(1, vCoord);

      if (i > 0) {
        const base = topStart + (i - 1) * 2;
        buf.indices.push(base, base + 1, base + 2);
        buf.indices.push(base + 1, base + 3, base + 2);
      }
    }

    if (addSideSkirt) {
      for (const side of [-1, 1]) {
        const offsetStart = buf.positions.length / 3;
        for (let i = 0; i < samples.length; i++) {
          const p = samples[i];
          const sx = p.x + p.nx * side * halfWidth;
          const sz = p.z + p.nz * side * halfWidth;
          const vCoord = p.cumDist / repeatMeters;
          buf.positions.push(sx, p.y, sz);
          buf.uvs.push(0.05, vCoord);
          buf.positions.push(sx, p.y - skirtDepth, sz);
          buf.uvs.push(0.05, vCoord);

          if (i > 0) {
            const base = offsetStart + (i - 1) * 2;
            if (side > 0) {
              buf.indices.push(base, base + 2, base + 1);
              buf.indices.push(base + 1, base + 2, base + 3);
            } else {
              buf.indices.push(base, base + 1, base + 2);
              buf.indices.push(base + 1, base + 3, base + 2);
            }
          }
        }
      }
    }
  }

  private appendCulDeSacDiscData(
    cx: number,
    cz: number,
    radius: number,
    yBoost: number,
    skirtDepth: number,
    repeatMeters: number,
    radialSegs: number,
    rings: number,
    buf: { positions: number[]; uvs: number[]; indices: number[] }
  ): void {
    const startVert = buf.positions.length / 3;
    const centerY =
      Math.max(terrainModel.getTerrainHeight(cx, cz), this.sampleRenderedTerrainY(cx, cz)) + yBoost;
    buf.positions.push(cx, centerY, cz);
    buf.uvs.push(0.5, 0.5);

    for (let rIdx = 1; rIdx <= rings; rIdx++) {
      const r = (rIdx / rings) * radius;
      for (let s = 0; s <= radialSegs; s++) {
        const theta = (s / radialSegs) * Math.PI * 2;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        const wx = cx + cosT * r;
        const wz = cz + sinT * r;
        const wy =
          Math.max(terrainModel.getTerrainHeight(wx, wz), this.sampleRenderedTerrainY(wx, wz)) +
          yBoost;
        buf.positions.push(wx, wy, wz);
        buf.uvs.push(0.5 + (cosT * r) / repeatMeters, 0.5 + (sinT * r) / repeatMeters);
      }
    }

    const ringStride = radialSegs + 1;
    for (let s = 0; s < radialSegs; s++) {
      buf.indices.push(startVert, startVert + 1 + s + 1, startVert + 1 + s);
    }
    for (let rIdx = 1; rIdx < rings; rIdx++) {
      const innerStart = startVert + 1 + (rIdx - 1) * ringStride;
      const outerStart = startVert + 1 + rIdx * ringStride;
      for (let s = 0; s < radialSegs; s++) {
        const a = innerStart + s;
        const b = innerStart + s + 1;
        const c = outerStart + s;
        const d = outerStart + s + 1;
        buf.indices.push(a, b, c);
        buf.indices.push(b, d, c);
      }
    }

    const outerRimStart = startVert + 1 + (rings - 1) * ringStride;
    const skirtStart = buf.positions.length / 3;
    for (let s = 0; s <= radialSegs; s++) {
      const idxTop = outerRimStart + s;
      const wx = buf.positions[idxTop * 3];
      const wy = buf.positions[idxTop * 3 + 1];
      const wz = buf.positions[idxTop * 3 + 2];
      buf.positions.push(wx, wy, wz);
      buf.uvs.push(s / radialSegs, 0);
      buf.positions.push(wx, wy - skirtDepth, wz);
      buf.uvs.push(s / radialSegs, 1);
      if (s > 0) {
        const base = skirtStart + (s - 1) * 2;
        buf.indices.push(base, base + 2, base + 1);
        buf.indices.push(base + 1, base + 2, base + 3);
      }
    }
  }

  private bufferToGeometry(buf: {
    positions: number[];
    uvs: number[];
    indices: number[];
  }): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
    if (buf.positions.length / 3 > 65500) {
      geo.setIndex(new THREE.Uint32BufferAttribute(buf.indices, 1));
    } else {
      geo.setIndex(buf.indices);
    }
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  private createRoadRibbonGeometry(
    road: RoadSegment,
    halfWidth: number,
    yBoost: number,
    repeatMeters: number,
    addSideSkirt = false,
    skirtDepth = 0.45
  ): THREE.BufferGeometry {
    const buf = { positions: [] as number[], uvs: [] as number[], indices: [] as number[] };
    this.appendRoadRibbonData(
      road,
      halfWidth,
      yBoost,
      repeatMeters,
      addSideSkirt,
      skirtDepth,
      10,
      4,
      buf
    );
    return this.bufferToGeometry(buf);
  }

  private createCulDeSacDiscGeometry(
    cx: number,
    cz: number,
    radius: number,
    yBoost: number,
    skirtDepth: number,
    repeatMeters = 24
  ): THREE.BufferGeometry {
    const buf = { positions: [] as number[], uvs: [] as number[], indices: [] as number[] };
    this.appendCulDeSacDiscData(cx, cz, radius, yBoost, skirtDepth, repeatMeters, 24, 2, buf);
    return this.bufferToGeometry(buf);
  }

  public rebuildCustomRoads(customSegments: RoadSegment[]): void {
    this.customRoadsGroup.clear();
    for (const g of this.customRoadGeos) g.dispose();
    for (const m of this.customRoadMats) m.dispose();
    this.customRoadGeos = [];
    this.customRoadMats = [];
    this.customAsphaltMats = [];

    if (customSegments.length === 0) return;

    const asphaltMat = new THREE.MeshStandardMaterial({
      map: this.texPack.roadStreetTex,
      roughness: 0.8,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const culDeSacPadMat = new THREE.MeshStandardMaterial({
      color: '#2c333d',
      roughness: 0.84,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const dirtMat = new THREE.MeshStandardMaterial({
      color: '#735e4a',
      roughness: 0.96,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const sidewalkMat = new THREE.MeshStandardMaterial({
      map: this.texPack.sidewalkTex,
      roughness: 0.86,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.customRoadMats.push(asphaltMat, culDeSacPadMat, dirtMat, sidewalkMat);
    this.customAsphaltMats.push(asphaltMat, culDeSacPadMat);

    for (const r of customSegments) {
      if (r.points.length < 2) continue;
      const roadGeo = this.createRoadRibbonGeometry(
        r,
        r.width * 0.5,
        0.48,
        32,
        true,
        3.6
      );
      this.customRoadGeos.push(roadGeo);
      const roadMesh = new THREE.Mesh(roadGeo, r.isDirt ? dirtMat : asphaltMat);
      roadMesh.receiveShadow = true;
      this.customRoadsGroup.add(roadMesh);

      if (r.hasSidewalk && !r.isDirt) {
        const swGeo = this.createRoadRibbonGeometry(
          r,
          r.width * 0.5 + 3.4,
          0.26,
          18,
          true,
          3.6
        );
        this.customRoadGeos.push(swGeo);
        const swMesh = new THREE.Mesh(swGeo, sidewalkMat);
        swMesh.receiveShadow = true;
        this.customRoadsGroup.add(swMesh);
      }

      if (r.culDeSac) {
        const discGeo = this.createCulDeSacDiscGeometry(
          r.culDeSac.x,
          r.culDeSac.z,
          r.culDeSac.radius,
          0.5,
          3.6,
          28
        );
        this.customRoadGeos.push(discGeo);
        const discMesh = new THREE.Mesh(discGeo, r.isDirt ? dirtMat : culDeSacPadMat);
        discMesh.receiveShadow = true;
        this.customRoadsGroup.add(discMesh);

        if (r.hasSidewalk && !r.isDirt) {
          const swDiscGeo = this.createCulDeSacDiscGeometry(
            r.culDeSac.x,
            r.culDeSac.z,
            r.culDeSac.radius + 3.4,
            0.25,
            3.6,
            18
          );
          this.customRoadGeos.push(swDiscGeo);
          const swDiscMesh = new THREE.Mesh(swDiscGeo, sidewalkMat);
          swDiscMesh.receiveShadow = true;
          this.customRoadsGroup.add(swDiscMesh);
        }
      }
    }
  }

  private buildRoadsSidewalksAndLots(): void {
    const highwayMat = new THREE.MeshStandardMaterial({
      map: this.texPack.roadHighwayTex,
      roughness: 0.8,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const bridgeDeckMat = new THREE.MeshStandardMaterial({
      map: this.texPack.roadHighwayTex,
      roughness: 0.78,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const streetMat = new THREE.MeshStandardMaterial({
      map: this.texPack.roadStreetTex,
      roughness: 0.82,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const culDeSacMat = new THREE.MeshStandardMaterial({
      color: '#2c333d',
      roughness: 0.84,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const sidewalkMat = new THREE.MeshStandardMaterial({
      map: this.texPack.sidewalkTex,
      roughness: 0.86,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const pierMat = new THREE.MeshStandardMaterial({
      color: '#64748b',
      roughness: 0.85,
      metalness: 0.1,
    });
    this.disposableMats.push(highwayMat, bridgeDeckMat, streetMat, culDeSacMat, sidewalkMat, pierMat);
    this.roadMats.push(highwayMat, bridgeDeckMat, streetMat, culDeSacMat);

    type RoadCat = 'HIGHWAY' | 'BRIDGE' | 'STREET' | 'SIDEWALK' | 'CUL_DE_SAC';
    const catMat: Record<RoadCat, THREE.MeshStandardMaterial> = {
      HIGHWAY: highwayMat,
      BRIDGE: bridgeDeckMat,
      STREET: streetMat,
      SIDEWALK: sidewalkMat,
      CUL_DE_SAC: culDeSacMat,
    };
    const buckets = new Map<string, { cat: RoadCat; positions: number[]; uvs: number[]; indices: number[] }>();
    const ROAD_CHUNK = 1600;
    const MAX_VERTS_PER_CHUNK = 48000;

    const flushBucket = (key: string, b: { cat: RoadCat; positions: number[]; uvs: number[]; indices: number[] }) => {
      if (b.indices.length === 0) return;
      const geo = this.bufferToGeometry(b);
      this.disposableGeos.push(geo);
      const mesh = new THREE.Mesh(geo, catMat[b.cat]);
      mesh.receiveShadow = true;
      mesh.castShadow = b.cat === 'BRIDGE' && !this.isSoftwareGl;
      this.scene.add(mesh);
      b.positions = [];
      b.uvs = [];
      b.indices = [];
      void key;
    };

    const getBucket = (cat: RoadCat, wx: number, wz: number) => {
      const tx = Math.floor(wx / ROAD_CHUNK);
      const tz = Math.floor(wz / ROAD_CHUNK);
      const key = `${cat}:${tx},${tz}`;
      let b = buckets.get(key);
      if (!b) {
        b = { cat, positions: [], uvs: [], indices: [] };
        buckets.set(key, b);
      } else if (b.positions.length / 3 > MAX_VERTS_PER_CHUNK) {
        flushBucket(key, b);
      }
      return b;
    };

    const pierTransforms: Array<{ x: number; y: number; z: number; h: number; w: number; rotY: number }> = [];

    for (let rIdx = 0; rIdx < ROADS.length; rIdx++) {
      const r = ROADS[rIdx];
      if (r.isCustom || r.points.length < 2) continue;

      const midPt = r.points[r.points.length >> 1];
      const cat: RoadCat = r.isBridge ? 'BRIDGE' : r.isHighway ? 'HIGHWAY' : 'STREET';
      const mc = r.mapClass ?? 8;
      const stepMeters = r.isBridge ? 12 : mc <= 4 ? 16 : mc <= 6 ? 20 : 26;
      const yBoost = r.isBridge ? 0.45 : r.isHighway ? 0.42 : 0.36;

      const roadBuf = getBucket(cat, midPt.x, midPt.z);
      this.appendRoadRibbonData(
        r,
        r.width * 0.5,
        yBoost,
        r.isHighway ? 44 : 32,
        true,
        r.isBridge ? 3.2 : 3.6,
        stepMeters,
        r.isBridge ? 2 : 1,
        roadBuf
      );

      if (r.hasSidewalk && !r.isBridge && (mc <= 6 || r.points.length <= 6)) {
        const swBuf = getBucket('SIDEWALK', midPt.x, midPt.z);
        this.appendRoadRibbonData(
          r,
          r.width * 0.5 + 3.2,
          0.16,
          18,
          mc <= 5,
          3.6,
          stepMeters,
          1,
          swBuf
        );
      }

      if (r.culDeSac) {
        const cBuf = getBucket('CUL_DE_SAC', r.culDeSac.x, r.culDeSac.z);
        this.appendCulDeSacDiscData(
          r.culDeSac.x,
          r.culDeSac.z,
          r.culDeSac.radius,
          0.38,
          3.2,
          24,
          14,
          1,
          cBuf
        );
      }

      if (r.isBridge) {
        for (let i = 0; i < r.points.length - 1; i++) {
          const a = r.points[i];
          const b = r.points[i + 1];
          const segLen = Math.hypot(b.x - a.x, b.z - a.z);
          const pierCount = Math.max(1, Math.floor(segLen / 190));
          for (let k = 1; k < pierCount; k++) {
            const t = k / pierCount;
            const px = a.x + (b.x - a.x) * t;
            const pz = a.z + (b.z - a.z) * t;
            const deckY = terrainModel.getRoadDeckHeight(r, px, pz, i, t);
            const groundY = terrainModel.getTerrainHeight(px, pz);
            const h = deckY - groundY;
            if (h > 4.2) {
              pierTransforms.push({
                x: px,
                y: groundY + (h - 2) * 0.5,
                z: pz,
                h: h + 2,
                w: r.width * 0.72,
                rotY: -Math.atan2(b.z - a.z, b.x - a.x),
              });
            }
          }
        }
      }
    }

    for (const [key, b] of buckets.entries()) {
      flushBucket(key, b);
    }

    if (pierTransforms.length > 0) {
      const unitPierGeo = new THREE.BoxGeometry(5.5, 1, 1);
      this.disposableGeos.push(unitPierGeo);
      const pierInst = new THREE.InstancedMesh(unitPierGeo, pierMat, pierTransforms.length);
      pierInst.receiveShadow = true;
      const dummy = new THREE.Object3D();
      pierTransforms.forEach((pt, idx) => {
        dummy.position.set(pt.x, pt.y, pt.z);
        dummy.scale.set(1, pt.h, pt.w);
        dummy.rotation.set(0, pt.rotY, 0);
        dummy.updateMatrix();
        pierInst.setMatrixAt(idx, dummy.matrix);
      });
      pierInst.instanceMatrix.needsUpdate = true;
      pierInst.computeBoundingSphere();
      this.scene.add(pierInst);
    }

    this.scene.add(this.customRoadsGroup);
    this.rebuildCustomRoads(ROADS.filter((r) => Boolean(r.isCustom)));

    // Terrain-conformed Parking Lots with sloped concrete retaining aprons
    const lotMat = new THREE.MeshStandardMaterial({
      map: this.texPack.parkingLotTex,
      roughness: 0.82,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const apronMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.9,
    });
    this.disposableMats.push(lotMat, apronMat);
    this.roadMats.push(lotMat);

    for (const lot of PARKING_LOTS) {
      const lotGeo = new THREE.PlaneGeometry(lot.w, lot.d, 10, 10);
      lotGeo.rotateX(-Math.PI / 2);
      const pos = lotGeo.attributes.position as THREE.BufferAttribute;
      let minH = Infinity;
      let maxH = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const wx = lot.x + pos.getX(i);
        const wz = lot.z + pos.getZ(i);
        const wy = Math.max(terrainModel.getTerrainHeight(wx, wz), this.sampleRenderedTerrainY(wx, wz));
        pos.setY(i, wy + 0.24);
        if (wy < minH) minH = wy;
        if (wy > maxH) maxH = wy;
      }
      lotGeo.computeVertexNormals();
      this.disposableGeos.push(lotGeo);

      const m = new THREE.Mesh(lotGeo, lotMat);
      m.position.set(lot.x, 0, lot.z);
      m.receiveShadow = true;
      this.scene.add(m);

      const padH = Math.max(1.2, maxH - minH + 1.2);
      const padGeo = new THREE.BoxGeometry(lot.w, padH, lot.d);
      this.disposableGeos.push(padGeo);
      const pad = new THREE.Mesh(padGeo, apronMat);
      pad.position.set(lot.x, minH + (maxH - minH) * 0.2 - padH * 0.5, lot.z);
      this.scene.add(pad);
    }
  }

  public rebuildBuildings(buildings: Building[]): void {
    this.buildingsGroup.clear();
    for (const g of this.buildingGeos) g.dispose();
    for (const m of this.buildingMats) m.dispose();
    this.buildingGeos = [];
    this.buildingMats = [];

    if (buildings.length === 0) return;

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.buildingGeos.push(unitBox);
    // A real pitched gable roof for residential buildings instead of the old flat box cap.
    const houseRoofGeo = new THREE.BufferGeometry();
    const roofVertices = new Float32Array([
      // Left roof slope
      -0.5, 0, -0.5,  0.5, 0, -0.5,  0.5, 1, 0,
      -0.5, 0, -0.5,  0.5, 1, 0, -0.5, 1, 0,
      // Right roof slope
      -0.5, 0, 0.5,  0.5, 1, 0,  0.5, 0, 0.5,
      -0.5, 0, 0.5, -0.5, 1, 0,  0.5, 1, 0,
      // Gable end triangles
      -0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 1, 0,
       0.5, 0, -0.5,  0.5, 1, 0,  0.5, 0, 0.5,
    ]);
    houseRoofGeo.setAttribute('position', new THREE.BufferAttribute(roofVertices, 3));
    houseRoofGeo.computeVertexNormals();
    this.buildingGeos.push(houseRoofGeo);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    const plinthMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.92,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      roughness: 0.78,
      metalness: 0.1,
    });
    const houseRoofMat = new THREE.MeshStandardMaterial({
      roughness: 0.86,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    this.buildingMats.push(plinthMat, roofMat, houseRoofMat);

    const styleTextureMap: Record<Building['style'], THREE.Texture> = {
      TOWER: this.texPack.towerTex,
      MODERN_GLASS: this.texPack.modernGlassTex,
      BRICK: this.texPack.brickTex,
      APARTMENT: this.texPack.apartmentTex,
      COMMERCIAL: this.texPack.commercialTex,
      HOUSE: this.texPack.houseTex,
      WAREHOUSE: this.texPack.warehouseTex,
      GAS_STATION: this.texPack.gasStationTex,
      DOME: this.texPack.brickTex,
    };

    const styleMatCache = new Map<Building['style'], THREE.MeshStandardMaterial>();
    const getStyleMat = (style: Building['style']) => {
      let mat = styleMatCache.get(style);
      if (!mat) {
        mat = new THREE.MeshStandardMaterial({
          map: styleTextureMap[style],
          roughness: style === 'MODERN_GLASS' ? 0.22 : style === 'TOWER' ? 0.35 : 0.75,
          metalness: style === 'MODERN_GLASS' ? 0.48 : style === 'TOWER' ? 0.32 : 0.08,
        });
        styleMatCache.set(style, mat);
        this.buildingMats.push(mat);
      }
      return mat;
    };

    // Partition buildings into 1800m x 1800m spatial tiles so Three.js frustum culls out-of-view neighborhoods!
    const BLD_CHUNK = 1800;
    const chunkedPlinths = new Map<string, Building[]>();
    const chunkedRoofs = new Map<string, Building[]>();
    const chunkedHouseRoofs = new Map<string, Building[]>();
    const chunkedStyles = new Map<string, { style: Building['style']; list: Building[] }>();
    const gasStations: Building[] = [];

    const pushChunk = (map: Map<string, Building[]>, key: string, b: Building) => {
      let arr = map.get(key);
      if (!arr) {
        arr = [];
        map.set(key, arr);
      }
      arr.push(b);
    };

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const cx = b.x + b.w * 0.5;
      const cz = b.z + b.d * 0.5;
      const tileKey = `${Math.floor(cx / BLD_CHUNK)},${Math.floor(cz / BLD_CHUNK)}`;

      pushChunk(chunkedPlinths, tileKey, b);

      if (
        b.style === 'DOME' ||
        b.id === 'b_glass_museum' ||
        b.id === 'b_union_station' ||
        b.id === 'b_stadium_high'
      ) {
        continue;
      }

      if (b.style === 'GAS_STATION') {
        gasStations.push(b);
      }

      if (b.style === 'HOUSE') pushChunk(chunkedHouseRoofs, tileKey, b);
      else pushChunk(chunkedRoofs, tileKey, b);
      const sKey = `${tileKey}:${b.style}`;
      let sb = chunkedStyles.get(sKey);
      if (!sb) {
        sb = { style: b.style, list: [] };
        chunkedStyles.set(sKey, sb);
      }
      sb.list.push(b);
    }

    const whiteMix = new THREE.Color('#ffffff');

    for (const list of chunkedPlinths.values()) {
      const plinthInst = new THREE.InstancedMesh(unitBox, plinthMat, list.length);
      plinthInst.receiveShadow = true;
      for (let idx = 0; idx < list.length; idx++) {
        const b = list[idx];
        dummy.position.set(
          b.x + b.w * 0.5,
          b.baseY - b.foundationDepth * 0.5 + 0.35,
          b.z + b.d * 0.5
        );
        dummy.scale.set(b.w + 0.8, b.foundationDepth + 0.7, b.d + 0.8);
        dummy.rotation.set(0, -(b.angle ?? 0), 0);
        dummy.updateMatrix();
        plinthInst.setMatrixAt(idx, dummy.matrix);
      }
      plinthInst.instanceMatrix.needsUpdate = true;
      plinthInst.computeBoundingSphere();
      this.buildingsGroup.add(plinthInst);
    }

    for (const { style, list } of chunkedStyles.values()) {
      const inst = new THREE.InstancedMesh(unitBox, getStyleMat(style), list.length);
      inst.castShadow = !this.isSoftwareGl;
      inst.receiveShadow = true;
      for (let idx = 0; idx < list.length; idx++) {
        const b = list[idx];
        dummy.position.set(b.x + b.w * 0.5, b.baseY + b.height * 0.5, b.z + b.d * 0.5);
        dummy.scale.set(b.w, b.height, b.d);
        dummy.rotation.set(0, -(b.angle ?? 0), 0);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);
        color.set(b.wallColor).lerp(whiteMix, 0.35);
        inst.setColorAt(idx, color);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      this.buildingsGroup.add(inst);
    }

    // Pitched roofs, window glass, front doors and occasional garage doors make
    // residential footprints read as homes rather than featureless rectangular blocks.
    const houseWindowMat = new THREE.MeshStandardMaterial({
      color: '#8fc7dc', roughness: 0.28, metalness: 0.12,
      emissive: '#163747', emissiveIntensity: 0.12,
    });
    const houseDoorMat = new THREE.MeshStandardMaterial({ color: '#59402f', roughness: 0.82 });
    const garageDoorMat = new THREE.MeshStandardMaterial({ color: '#c7cbd0', roughness: 0.72 });
    const detailGeo = new THREE.BoxGeometry(1, 1, 0.14);
    this.buildingGeos.push(detailGeo);
    this.buildingMats.push(houseWindowMat, houseDoorMat, garageDoorMat);

    for (const list of chunkedHouseRoofs.values()) {
      const roofInst = new THREE.InstancedMesh(houseRoofGeo, houseRoofMat, list.length);
      roofInst.castShadow = !this.isSoftwareGl;
      roofInst.receiveShadow = true;
      const windows = new THREE.InstancedMesh(detailGeo, houseWindowMat, list.length * 2);
      const doors = new THREE.InstancedMesh(detailGeo, houseDoorMat, list.length);
      const garages = new THREE.InstancedMesh(detailGeo, garageDoorMat, list.length);
      let windowIndex = 0;
      let doorIndex = 0;
      let garageIndex = 0;

      for (let idx = 0; idx < list.length; idx++) {
        const b = list[idx];
        const cx = b.x + b.w * 0.5;
        const cz = b.z + b.d * 0.5;
        const roofH = Math.max(1.8, Math.min(b.w, b.d) * 0.24);
        dummy.position.set(cx, b.baseY + b.height + roofH * 0.5, cz);
        dummy.scale.set(b.w + 0.8, roofH, b.d + 0.8);
        dummy.rotation.set(0, -(b.angle ?? 0), 0);
        dummy.updateMatrix();
        roofInst.setMatrixAt(idx, dummy.matrix);
        color.set(b.roofColor || '#475569');
        roofInst.setColorAt(idx, color);

        const angle = -(b.angle ?? 0);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const frontZ = b.d * 0.5 + 0.09;
        for (const localX of [-b.w * 0.23, b.w * 0.23]) {
          dummy.position.set(
            cx + localX * cos + frontZ * sin,
            b.baseY + b.height * 0.58,
            cz - localX * sin + frontZ * cos
          );
          dummy.scale.set(Math.max(0.85, Math.min(1.8, b.w * 0.105)), Math.max(0.9, Math.min(1.5, b.height * 0.22)), 1);
          dummy.rotation.set(0, angle, 0);
          dummy.updateMatrix();
          windows.setMatrixAt(windowIndex++, dummy.matrix);
        }

        const doorX = -b.w * 0.22;
        dummy.position.set(
          cx + doorX * cos + (frontZ + 0.025) * sin,
          b.baseY + Math.min(1.05, b.height * 0.22),
          cz - doorX * sin + (frontZ + 0.025) * cos
        );
        dummy.scale.set(0.95, Math.min(2.1, b.height * 0.48), 1);
        dummy.rotation.set(0, angle, 0);
        dummy.updateMatrix();
        doors.setMatrixAt(doorIndex++, dummy.matrix);

        if (b.w >= 12 && b.height >= 5) {
          const garageX = b.w * 0.23;
          dummy.position.set(
            cx + garageX * cos + (frontZ + 0.035) * sin,
            b.baseY + Math.min(1.15, b.height * 0.23),
            cz - garageX * sin + (frontZ + 0.035) * cos
          );
          dummy.scale.set(Math.min(3.8, b.w * 0.32), Math.min(2.2, b.height * 0.42), 1);
          dummy.rotation.set(0, angle, 0);
          dummy.updateMatrix();
          garages.setMatrixAt(garageIndex++, dummy.matrix);
        }
      }
      roofInst.instanceMatrix.needsUpdate = true;
      if (roofInst.instanceColor) roofInst.instanceColor.needsUpdate = true;
      roofInst.computeBoundingSphere();
      this.buildingsGroup.add(roofInst);
      windows.count = windowIndex;
      doors.count = doorIndex;
      garages.count = garageIndex;
      windows.instanceMatrix.needsUpdate = true;
      doors.instanceMatrix.needsUpdate = true;
      garages.instanceMatrix.needsUpdate = true;
      windows.computeBoundingSphere();
      doors.computeBoundingSphere();
      garages.computeBoundingSphere();
      this.buildingsGroup.add(windows, doors, garages);
    }

    for (const list of chunkedRoofs.values()) {
      const roofInst = new THREE.InstancedMesh(unitBox, roofMat, list.length);
      roofInst.receiveShadow = true;
      for (let idx = 0; idx < list.length; idx++) {
        const b = list[idx];
        const capH = 0.55;
        dummy.position.set(b.x + b.w * 0.5, b.baseY + b.height + capH * 0.4, b.z + b.d * 0.5);
        dummy.scale.set(b.w + 0.4, capH, b.d + 0.4);
        dummy.rotation.set(0, -(b.angle ?? 0), 0);
        dummy.updateMatrix();
        roofInst.setMatrixAt(idx, dummy.matrix);
        color.set(b.roofColor || '#475569');
        roofInst.setColorAt(idx, color);
      }
      roofInst.instanceMatrix.needsUpdate = true;
      if (roofInst.instanceColor) roofInst.instanceColor.needsUpdate = true;
      roofInst.computeBoundingSphere();
      this.buildingsGroup.add(roofInst);
    }

    // Gas Station Canopies, Terrain-Conformed Fuel Aprons & Pump Islands
    if (gasStations.length > 0) {
      const canopyMat = new THREE.MeshStandardMaterial({
        color: '#dc2626',
        roughness: 0.4,
        metalness: 0.25,
      });
      const pillarMat = new THREE.MeshStandardMaterial({
        color: '#e2e8f0',
        roughness: 0.45,
        metalness: 0.35,
      });
      const pumpMat = new THREE.MeshStandardMaterial({
        color: '#f59e0b',
        roughness: 0.4,
      });
      const fuelPadMat = new THREE.MeshStandardMaterial({
        map: this.texPack.sidewalkTex,
        color: '#94a3b8',
        roughness: 0.85,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const canopyGeo = new THREE.BoxGeometry(22, 1.3, 12);
      const pillarGeo = new THREE.BoxGeometry(0.9, 5.8, 0.9);
      const pumpGeo = new THREE.BoxGeometry(1.4, 2.0, 0.9);
      this.buildingGeos.push(canopyGeo, pillarGeo, pumpGeo);
      this.buildingMats.push(canopyMat, pillarMat, pumpMat, fuelPadMat);

      for (const gs of gasStations) {
        const grp = new THREE.Group();
        const cx = gs.x + gs.w / 2;
        const cz = gs.z + gs.d + 11;
        const gy = terrainModel.getTerrainHeight(cx, cz);
        grp.position.set(cx, gy, cz);
        grp.rotation.y = -(gs.angle ?? 0);

        const apronGeo = new THREE.PlaneGeometry(gs.w + 18, gs.d + 28, 6, 6);
        apronGeo.rotateX(-Math.PI / 2);
        const aPos = apronGeo.attributes.position as THREE.BufferAttribute;
        const apronCenterZ = gs.z + gs.d * 0.5 + 8;
        for (let i = 0; i < aPos.count; i++) {
          const wx = cx + aPos.getX(i);
          const wz = apronCenterZ + aPos.getZ(i);
          aPos.setY(i, terrainModel.getTerrainHeight(wx, wz) + 0.18);
        }
        apronGeo.computeVertexNormals();
        this.buildingGeos.push(apronGeo);
        const apronMesh = new THREE.Mesh(apronGeo, fuelPadMat);
        apronMesh.position.set(cx, 0, apronCenterZ);
        apronMesh.receiveShadow = true;
        this.buildingsGroup.add(apronMesh);

        const roof = new THREE.Mesh(canopyGeo, canopyMat);
        roof.position.y = 5.4;
        roof.castShadow = !this.isSoftwareGl;
        grp.add(roof);

        for (const px of [-7, 7]) {
          const pillar = new THREE.Mesh(pillarGeo, pillarMat);
          pillar.position.set(px, 2.5, 0);
          grp.add(pillar);
        }
        for (const px of [-3.5, 3.5]) {
          const pump = new THREE.Mesh(pumpGeo, pumpMat);
          pump.position.set(px, 1.0, 0);
          grp.add(pump);
        }
        this.buildingsGroup.add(grp);
      }
    }
  }

  private buildInstancedCityTreesAndProps(arch: WorldArchitecture): void {
    this.scene.add(this.buildingsGroup);
    this.rebuildBuildings(arch.buildings);

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.disposableGeos.push(unitBox);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    // Concrete Hillside Retaining Walls
    if (arch.retainingWalls.length > 0) {
      const wallMat = new THREE.MeshStandardMaterial({
        color: '#64748b',
        roughness: 0.9,
      });
      this.disposableMats.push(wallMat);
      const wallInst = new THREE.InstancedMesh(unitBox, wallMat, arch.retainingWalls.length);
      wallInst.receiveShadow = true;
      wallInst.castShadow = !this.isSoftwareGl;

      arch.retainingWalls.forEach((rw, idx) => {
        const dx = rw.x2 - rw.x1;
        const dz = rw.z2 - rw.z1;
        const len = Math.hypot(dx, dz) + 1.2;
        const ang = Math.atan2(dz, dx);
        const avgY = (rw.y1 + rw.y2) * 0.5;
        dummy.position.set((rw.x1 + rw.x2) * 0.5, avgY + rw.height * 0.5 - 0.8, (rw.z1 + rw.z2) * 0.5);
        dummy.scale.set(len, rw.height + 1.6, 1.4);
        dummy.rotation.set(0, -ang, 0);
        dummy.updateMatrix();
        wallInst.setMatrixAt(idx, dummy.matrix);
      });
      wallInst.instanceMatrix.needsUpdate = true;
      wallInst.computeBoundingSphere();
      this.scene.add(wallInst);
    }

    // Tacoma Public Hillside Stairways (Spanish Steps / Stadium / Old Town)
    if (arch.stairways.length > 0) {
      const stairMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.85 });
      const railMat = new THREE.MeshStandardMaterial({
        color: '#1e293b',
        metalness: 0.7,
        roughness: 0.35,
      });
      this.disposableMats.push(stairMat, railMat);

      for (const sw of arch.stairways) {
        const grp = new THREE.Group();
        grp.position.set(sw.x, sw.baseY, sw.z);
        grp.rotation.y = -sw.angle;
        const rise = sw.topY - sw.baseY;
        const stepRun = sw.length / sw.steps;
        const stepRise = rise / sw.steps;

        for (let s = 0; s < sw.steps; s++) {
          const stepH = (s + 1) * stepRise;
          const stepMesh = new THREE.Mesh(
            new THREE.BoxGeometry(stepRun + 0.15, stepH + 1.2, sw.width),
            stairMat
          );
          stepMesh.position.set(-sw.length * 0.5 + (s + 0.5) * stepRun, stepH * 0.5 - 0.6, 0);
          stepMesh.receiveShadow = true;
          grp.add(stepMesh);
        }

        // Steel handrails on both edges
        const railLen = Math.hypot(sw.length, rise);
        const railPitch = Math.atan2(rise, sw.length);
        for (const zSide of [-sw.width * 0.48, sw.width * 0.48]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(railLen, 0.12, 0.12), railMat);
          rail.position.set(0, rise * 0.5 + 1.05, zSide);
          rail.rotation.z = railPitch;
          grp.add(rail);
        }
        this.scene.add(grp);
      }
    }

    // Instanced Two-Tier Evergreen Douglas Firs & Deciduous Trees conformed to Terrain Y
    if (arch.trees.length > 0) {
      const trunkGeo = new THREE.CylinderGeometry(0.32, 0.58, 1, 7);
      const foliageGeo = new THREE.ConeGeometry(1, 1, 8);
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#452b18', roughness: 0.95 });
      const foliageMat = new THREE.MeshStandardMaterial({ color: '#1b4f33', roughness: 0.86 });
      this.disposableGeos.push(trunkGeo, foliageGeo);
      this.disposableMats.push(trunkMat, foliageMat);

      const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, arch.trees.length);
      const lowerConeInst = new THREE.InstancedMesh(foliageGeo, foliageMat, arch.trees.length);
      const upperConeInst = new THREE.InstancedMesh(foliageGeo, foliageMat, arch.trees.length);
      lowerConeInst.castShadow = !this.isSoftwareGl;
      lowerConeInst.receiveShadow = true;

      arch.trees.forEach((t, idx) => {
        const trunkH = t.height * 0.34;
        dummy.position.set(t.x, t.y + trunkH / 2 - 0.4, t.z);
        dummy.scale.set(1, trunkH + 0.8, 1);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(idx, dummy.matrix);

        const lowerH = t.height * 0.56;
        dummy.position.set(t.x, t.y + trunkH + lowerH * 0.42, t.z);
        dummy.scale.set(t.radius * 1.05, lowerH, t.radius * 1.05);
        dummy.updateMatrix();
        lowerConeInst.setMatrixAt(idx, dummy.matrix);

        const upperH = t.height * 0.46;
        dummy.position.set(t.x, t.y + trunkH + lowerH * 0.65 + upperH * 0.35, t.z);
        dummy.scale.set(t.radius * 0.74, upperH, t.radius * 0.74);
        dummy.updateMatrix();
        upperConeInst.setMatrixAt(idx, dummy.matrix);

        color.set(t.variant === 'FIR' ? '#194d32' : '#2f6d36');
        color.offsetHSL(((idx * 17) % 10 - 5) * 0.005, 0, ((idx * 13) % 10 - 5) * 0.008);
        lowerConeInst.setColorAt(idx, color);
        upperConeInst.setColorAt(idx, color);
      });

      trunkInst.instanceMatrix.needsUpdate = true;
      lowerConeInst.instanceMatrix.needsUpdate = true;
      upperConeInst.instanceMatrix.needsUpdate = true;
      if (lowerConeInst.instanceColor) lowerConeInst.instanceColor.needsUpdate = true;
      if (upperConeInst.instanceColor) upperConeInst.instanceColor.needsUpdate = true;
      trunkInst.computeBoundingSphere();
      lowerConeInst.computeBoundingSphere();
      upperConeInst.computeBoundingSphere();
      this.scene.add(trunkInst, lowerConeInst, upperConeInst);
    }

    // Instanced Streetlights, Traffic Signals & Highway Signs placed at Terrain Y
    const streetlights = arch.streetProps.filter((p) => p.kind === 'STREETLIGHT');
    const trafficLights = arch.streetProps.filter((p) => p.kind === 'TRAFFIC_LIGHT');
    const signs = arch.streetProps.filter((p) => p.kind === 'SIGN');

    const poleMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      metalness: 0.65,
      roughness: 0.35,
    });
    this.disposableMats.push(poleMat);

    if (streetlights.length > 0) {
      const poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 8.2, 6);
      const armGeo = new THREE.BoxGeometry(2.8, 0.16, 0.16);
      const bulbGeo = new THREE.BoxGeometry(0.95, 0.2, 0.48);
      this.disposableGeos.push(poleGeo, armGeo, bulbGeo);

      const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, streetlights.length);
      const armInst = new THREE.InstancedMesh(armGeo, poleMat, streetlights.length);
      const bulbInst = new THREE.InstancedMesh(bulbGeo, this.streetLampMat, streetlights.length);

      streetlights.forEach((sp, idx) => {
        dummy.position.set(sp.x, sp.y + 4.1, sp.z);
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, sp.angle, 0);
        dummy.updateMatrix();
        poleInst.setMatrixAt(idx, dummy.matrix);

        const armOffX = Math.cos(sp.angle) * 1.25;
        const armOffZ = -Math.sin(sp.angle) * 1.25;
        dummy.position.set(sp.x + armOffX, sp.y + 8.15, sp.z + armOffZ);
        dummy.updateMatrix();
        armInst.setMatrixAt(idx, dummy.matrix);

        const bulbOffX = Math.cos(sp.angle) * 2.25;
        const bulbOffZ = -Math.sin(sp.angle) * 2.25;
        dummy.position.set(sp.x + bulbOffX, sp.y + 8.0, sp.z + bulbOffZ);
        dummy.updateMatrix();
        bulbInst.setMatrixAt(idx, dummy.matrix);
      });

      poleInst.instanceMatrix.needsUpdate = true;
      armInst.instanceMatrix.needsUpdate = true;
      bulbInst.instanceMatrix.needsUpdate = true;
      poleInst.computeBoundingSphere();
      armInst.computeBoundingSphere();
      bulbInst.computeBoundingSphere();
      this.scene.add(poleInst, armInst, bulbInst);
    }

    if (trafficLights.length > 0) {
      const tPoleGeo = new THREE.CylinderGeometry(0.18, 0.24, 7.6, 6);
      const tArmGeo = new THREE.BoxGeometry(6.8, 0.22, 0.22);
      const tHeadGeo = new THREE.BoxGeometry(0.45, 1.35, 0.45);
      const tLampGeo = new THREE.BoxGeometry(0.28, 0.34, 0.52);
      this.disposableGeos.push(tPoleGeo, tArmGeo, tHeadGeo, tLampGeo);

      const tHeadMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.5 });
      this.disposableMats.push(tHeadMat);

      const tPoleInst = new THREE.InstancedMesh(tPoleGeo, poleMat, trafficLights.length);
      const tArmInst = new THREE.InstancedMesh(tArmGeo, poleMat, trafficLights.length);
      const tHeadInst = new THREE.InstancedMesh(tHeadGeo, tHeadMat, trafficLights.length);
      const tGreenInst = new THREE.InstancedMesh(
        tLampGeo,
        this.signalGreenMat,
        trafficLights.length
      );
      const tRedInst = new THREE.InstancedMesh(tLampGeo, this.signalRedMat, trafficLights.length);

      trafficLights.forEach((tl, idx) => {
        dummy.position.set(tl.x, tl.y + 3.8, tl.z);
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, tl.angle, 0);
        dummy.updateMatrix();
        tPoleInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(
          tl.x + Math.cos(tl.angle) * 3.1,
          tl.y + 7.5,
          tl.z - Math.sin(tl.angle) * 3.1
        );
        dummy.updateMatrix();
        tArmInst.setMatrixAt(idx, dummy.matrix);

        const hx = tl.x + Math.cos(tl.angle) * 4.4;
        const hz = tl.z - Math.sin(tl.angle) * 4.4;
        dummy.position.set(hx, tl.y + 6.75, hz);
        dummy.updateMatrix();
        tHeadInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(hx, tl.y + 6.38, hz);
        dummy.updateMatrix();
        tGreenInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(hx, tl.y + 7.12, hz);
        dummy.updateMatrix();
        tRedInst.setMatrixAt(idx, dummy.matrix);
      });

      tPoleInst.instanceMatrix.needsUpdate = true;
      tArmInst.instanceMatrix.needsUpdate = true;
      tHeadInst.instanceMatrix.needsUpdate = true;
      tGreenInst.instanceMatrix.needsUpdate = true;
      tRedInst.instanceMatrix.needsUpdate = true;
      tPoleInst.computeBoundingSphere();
      tArmInst.computeBoundingSphere();
      tHeadInst.computeBoundingSphere();
      tGreenInst.computeBoundingSphere();
      tRedInst.computeBoundingSphere();
      this.scene.add(tPoleInst, tArmInst, tHeadInst, tGreenInst, tRedInst);
    }

    if (signs.length > 0) {
      const sPostGeo = new THREE.CylinderGeometry(0.14, 0.14, 5.4, 6);
      const sBoardGeo = new THREE.BoxGeometry(4.8, 2.4, 0.18);
      const sBoardMat = new THREE.MeshStandardMaterial({
        map: this.texPack.highwaySignTex,
        roughness: 0.45,
      });
      this.disposableGeos.push(sPostGeo, sBoardGeo);
      this.disposableMats.push(sBoardMat);

      const sPostInst = new THREE.InstancedMesh(sPostGeo, poleMat, signs.length);
      const sBoardInst = new THREE.InstancedMesh(sBoardGeo, sBoardMat, signs.length);

      signs.forEach((sg, idx) => {
        dummy.position.set(sg.x, sg.y + 2.7, sg.z);
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, sg.angle, 0);
        dummy.updateMatrix();
        sPostInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(sg.x, sg.y + 4.9, sg.z);
        dummy.updateMatrix();
        sBoardInst.setMatrixAt(idx, dummy.matrix);
      });

      sPostInst.instanceMatrix.needsUpdate = true;
      sBoardInst.instanceMatrix.needsUpdate = true;
      sPostInst.computeBoundingSphere();
      sBoardInst.computeBoundingSphere();
      this.scene.add(sPostInst, sBoardInst);
    }
  }

  private createStadiumFieldTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    // Terracotta oval running track around the field
    ctx.fillStyle = '#9a3412';
    ctx.fillRect(0, 0, 512, 256);

    // Outer white track lane rings
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.38)';
    ctx.lineWidth = 2;
    for (const inset of [8, 16, 24]) {
      ctx.strokeRect(inset, inset, 512 - inset * 2, 256 - inset * 2);
    }

    // Lush striped football turf
    const fx = 36;
    const fy = 32;
    const fw = 440;
    const fh = 192;
    for (let s = 0; s < 12; s++) {
      ctx.fillStyle = s % 2 === 0 ? '#15803d' : '#166534';
      ctx.fillRect(fx + (fw / 12) * s, fy, fw / 12 + 1, fh);
    }

    // Navy & gold endzones
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(fx, fy, fw / 12, fh);
    ctx.fillRect(fx + fw - fw / 12, fy, fw / 12, fh);

    // Crisp yard lines
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(fx, fy, fw, fh);
    for (let s = 1; s < 12; s++) {
      const lx = fx + (fw / 12) * s;
      ctx.beginPath();
      ctx.moveTo(lx, fy);
      ctx.lineTo(lx, fy + fh);
      ctx.stroke();
    }

    // Midfield Stadium Tigers emblem
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(fx + fw / 2, fy + fh / 2, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('S', fx + fw / 2, fy + fh / 2 + 1);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  private buildHeroLandmarks(arch: WorldArchitecture): THREE.Group {
    const getBuilding = (id: string) => arch.buildings.find((b) => b.id === id);

    // 1. Tacoma Dome (on Dome Basin floor)
    const bDome = getBuilding('b_tacoma_dome');
    const domeX = bDome ? bDome.x + bDome.w * 0.5 : GEO.tacomaDome.x;
    const domeZ = bDome ? bDome.z + bDome.d * 0.5 : GEO.tacomaDome.z;
    const domeY = bDome ? bDome.baseY : terrainModel.getTerrainHeight(domeX, domeZ);
    const domeGroup = new THREE.Group();
    domeGroup.position.set(domeX, domeY, domeZ);
    const domeBase = new THREE.Mesh(
      new THREE.CylinderGeometry(82, 85, 16, 32),
      new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.72 })
    );
    domeBase.position.y = 6;
    const domeCap = new THREE.Mesh(
      new THREE.SphereGeometry(81, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshStandardMaterial({ color: '#e2d7c1', roughness: 0.46, metalness: 0.08 })
    );
    domeCap.position.y = 13;
    domeCap.scale.y = 0.48;
    const domeRing = new THREE.Mesh(
      new THREE.TorusGeometry(81.5, 1.8, 8, 36),
      new THREE.MeshStandardMaterial({
        color: '#f59e0b',
        emissive: '#d97706',
        emissiveIntensity: 0.4,
        roughness: 0.35,
        metalness: 0.45,
      })
    );
    domeRing.rotation.x = Math.PI / 2;
    domeRing.position.y = 14;
    domeGroup.add(domeBase, domeCap, domeRing);
    this.scene.add(domeGroup);

    // 2. Museum of Glass Tilted Cone & Chihuly Bridge of Glass (Thea Foss waterfront)
    const bMog = getBuilding('b_glass_museum');
    const mogX = bMog ? bMog.x + bMog.w * 0.5 : GEO.museumOfGlass.x;
    const mogZ = bMog ? bMog.z + bMog.d * 0.5 : GEO.museumOfGlass.z;
    const mogY = bMog ? bMog.baseY : terrainModel.getTerrainHeight(mogX, mogZ);
    const mogGroup = new THREE.Group();
    mogGroup.position.set(mogX, mogY, mogZ);
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(19, 40, 24),
      new THREE.MeshStandardMaterial({ color: '#38bdf8', metalness: 0.85, roughness: 0.18 })
    );
    cone.position.y = 19;
    cone.rotation.z = 0.22;
    const mogBase = new THREE.Mesh(
      new THREE.BoxGeometry(46, 10, 46),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.6 })
    );
    mogBase.position.y = 3;
    mogGroup.add(cone, mogBase);
    this.scene.add(mogGroup);

    const bogMesh = new THREE.Mesh(
      new THREE.BoxGeometry(160, 4, 12),
      new THREE.MeshPhysicalMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.72,
        roughness: 0.14,
        clearcoat: 0.9,
        transparent: true,
        opacity: 0.82,
      })
    );
    bogMesh.position.set(GEO.bridgeOfGlass.x, Math.max(mogY + 14, 24), GEO.bridgeOfGlass.z);
    this.scene.add(bogMesh);

    // 3. Union Station (Downtown Pacific Ave terrace with full plinth foundation)
    const bUnion = getBuilding('b_union_station');
    const unionX = bUnion ? bUnion.x + bUnion.w * 0.5 : GEO.unionStation.x;
    const unionZ = bUnion ? bUnion.z + bUnion.d * 0.5 : GEO.unionStation.z;
    const unionY = bUnion ? bUnion.baseY : terrainModel.getTerrainHeight(unionX, unionZ);
    const unionGroup = new THREE.Group();
    unionGroup.position.set(unionX, unionY, unionZ);
    const uBody = new THREE.Mesh(
      new THREE.BoxGeometry(68, 18, 44),
      new THREE.MeshStandardMaterial({ map: this.texPack.brickTex, roughness: 0.76 })
    );
    uBody.position.y = 9;
    const uDome = new THREE.Mesh(
      new THREE.SphereGeometry(15, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshStandardMaterial({ color: '#2dd4bf', roughness: 0.34, metalness: 0.55 })
    );
    uDome.position.y = 18;
    unionGroup.add(uBody, uDome);
    this.scene.add(unionGroup);

    // 4. Historic Stadium High School Castle (model preserved!) seated on bluff terrace above Stadium Bowl
    const bStadium = getBuilding('b_stadium_high');
    const stX = bStadium ? bStadium.x + bStadium.w * 0.5 : GEO.stadiumHigh.x;
    const stZ = bStadium ? bStadium.z + bStadium.d * 0.5 : GEO.stadiumHigh.z;
    const stadiumY = bStadium ? bStadium.baseY : terrainModel.getTerrainHeight(stX, stZ);
    const stadiumGrp = new THREE.Group();
    stadiumGrp.position.set(stX, stadiumY, stZ);
    const castleMat = new THREE.MeshStandardMaterial({
      map: this.texPack.brickTex,
      color: '#d97706',
      roughness: 0.72,
    });
    const roofSlateMat = new THREE.MeshStandardMaterial({
      color: '#3f1d1d',
      roughness: 0.75,
    });
    const mainHall = new THREE.Mesh(new THREE.BoxGeometry(86, 22, 40), castleMat);
    mainHall.position.y = 11;
    const pitchRoof = new THREE.Mesh(new THREE.ConeGeometry(52, 12, 4), roofSlateMat);
    pitchRoof.position.y = 28;
    pitchRoof.rotation.y = Math.PI / 4;
    pitchRoof.scale.set(1.2, 1, 0.58);
    stadiumGrp.add(mainHall, pitchRoof);
    for (const tx of [-40, 40]) {
      const turret = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 6, 30, 12), castleMat);
      turret.position.set(tx, 15, 16);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(6.5, 11, 12), roofSlateMat);
      spire.position.set(tx, 35.5, 16);
      stadiumGrp.add(turret, spire);
    }
    this.scene.add(stadiumGrp);

    // 4b. Historic Stadium Bowl Athletic Amphitheater built into the bluff below Stadium High School
    const bowlGrp = new THREE.Group();
    const bowlFloorY = 37.55;
    bowlGrp.position.set(STADIUM_BOWL_CENTER.x, bowlFloorY, STADIUM_BOWL_CENTER.z);
    bowlGrp.rotation.y = -STADIUM_BOWL_CENTER.angle;

    const fieldTex = this.createStadiumFieldTexture();
    this.texPack.allTextures.push(fieldTex);
    const fieldMat = new THREE.MeshStandardMaterial({
      map: fieldTex,
      roughness: 0.88,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const concreteStandMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.86 });
    const brickWallMat = new THREE.MeshStandardMaterial({
      map: this.texPack.brickTex,
      color: '#b45309',
      roughness: 0.78,
    });
    const goalPostMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      roughness: 0.35,
      metalness: 0.45,
    });
    this.disposableMats.push(fieldMat, concreteStandMat, brickWallMat, goalPostMat);

    // Athletic field + running track apron sitting flush on carved bowl floor
    const fieldMesh = new THREE.Mesh(new THREE.BoxGeometry(118, 1.4, 72), fieldMat);
    fieldMesh.position.y = -0.6;
    fieldMesh.receiveShadow = true;
    bowlGrp.add(fieldMesh);

    // Football goalposts at east & west endzones
    for (const gx of [-42, 42]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 3.2, 8), goalPostMat);
      post.position.set(gx, 1.6, 0);
      const crossbar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 6.2), goalPostMat);
      crossbar.position.set(gx, 3.1, 0);
      bowlGrp.add(post, crossbar);
      for (const gz of [-3.0, 3.0]) {
        const upright = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 6.2, 8), goalPostMat);
        upright.position.set(gx, 6.1, gz);
        bowlGrp.add(upright);
      }
    }

    // Tiered U-shaped horseshoe concrete bleachers climbing the surrounding hillside slopes
    const tiers = 7;
    for (let t = 0; t < tiers; t++) {
      const riseY = 1.2 + t * 2.15;
      const stepOut = t * 3.1;
      const standH = riseY + 3.2;

      for (const side of [-1, 1]) {
        const stand = new THREE.Mesh(
          new THREE.BoxGeometry(116 + stepOut * 1.4, standH, 3.4),
          concreteStandMat
        );
        stand.position.set(-4, standH * 0.5 - 1.5, side * (39.5 + stepOut));
        stand.receiveShadow = true;
        stand.castShadow = !this.isSoftwareGl;
        bowlGrp.add(stand);
      }

      const westStand = new THREE.Mesh(
        new THREE.BoxGeometry(3.5, standH, 82 + stepOut * 2),
        concreteStandMat
      );
      westStand.position.set(-(61.5 + stepOut), standH * 0.5 - 1.5, 0);
      westStand.receiveShadow = true;
      westStand.castShadow = !this.isSoftwareGl;
      bowlGrp.add(westStand);
    }

    const outerBrickRim = new THREE.Mesh(new THREE.BoxGeometry(4, 18.5, 118), brickWallMat);
    outerBrickRim.position.set(-82, 7.2, 0);
    const pressBox = new THREE.Mesh(new THREE.BoxGeometry(7, 4.8, 28), brickWallMat);
    pressBox.position.set(-79, 18.5, 0);
    bowlGrp.add(outerBrickRim, pressBox);

    const bayOverlookWall = new THREE.Mesh(new THREE.BoxGeometry(4, 6.5, 86), brickWallMat);
    bayOverlookWall.position.set(62, -2.2, 0);
    bowlGrp.add(bayOverlookWall);

    const towerPoleMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.6 });
    const lampMat = new THREE.MeshStandardMaterial({
      color: '#fef9c3',
      emissive: '#fef08a',
      emissiveIntensity: 1.5,
    });
    this.disposableMats.push(towerPoleMat, lampMat);
    for (const [lx, lz] of [
      [-55, -48],
      [-55, 48],
      [42, -46],
      [42, 46],
    ]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.7, 28, 8), towerPoleMat);
      pole.position.set(lx, 14, lz);
      const bank = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.4, 5.5), lampMat);
      bank.position.set(lx, 28.2, lz);
      bowlGrp.add(pole, bank);
    }

    this.scene.add(bowlGrp);

    // 5. Tacoma Narrows Twin Suspension Bridge Towers & Catenary Cables aligned to real diagonal SR-16 GIS spans
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      metalness: 0.74,
      roughness: 0.3,
    });
    this.disposableMats.push(steelMat);
    const towerLegGeo = new THREE.BoxGeometry(6, 154, 6);
    const crossTopGeo = new THREE.BoxGeometry(6, 6, 30);
    const crossMidGeo = new THREE.BoxGeometry(5, 5, 28);
    const crossDeckGeo = new THREE.BoxGeometry(6, 5, 28);
    this.disposableGeos.push(towerLegGeo, crossTopGeo, crossMidGeo, crossDeckGeo);

    const narrowsSpans = [
      { ax: -6045.5, az: -7119.5, bx: -7136.5, bz: -8411.5 }, // SR 16 W
      { ax: -6073.0, az: -7065.0, bx: -7103.0, bz: -8280.0 }, // SR 16 E
    ];
    for (const sp of narrowsSpans) {
      const spanGrp = new THREE.Group();
      const midX = (sp.ax + sp.bx) * 0.5;
      const midZ = (sp.az + sp.bz) * 0.5;
      const spanAngle = Math.atan2(sp.bz - sp.az, sp.bx - sp.ax);
      spanGrp.position.set(midX, 0, midZ);
      spanGrp.rotation.y = -spanAngle;

      for (const lx of [-425, 425]) {
        for (const lz of [-13, 13]) {
          const leg = new THREE.Mesh(towerLegGeo, steelMat);
          leg.position.set(lx, 77, lz);
          spanGrp.add(leg);
        }
        const crossTop = new THREE.Mesh(crossTopGeo, steelMat);
        crossTop.position.set(lx, 148, 0);
        const crossMid = new THREE.Mesh(crossMidGeo, steelMat);
        crossMid.position.set(lx, 102, 0);
        const crossDeck = new THREE.Mesh(crossDeckGeo, steelMat);
        crossDeck.position.set(lx, 62, 0);
        spanGrp.add(crossTop, crossMid, crossDeck);
      }

      for (const lz of [-13, 13]) {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-835, 64, lz),
          new THREE.Vector3(-425, 150, lz),
          new THREE.Vector3(0, 74, lz),
          new THREE.Vector3(425, 150, lz),
          new THREE.Vector3(835, 64, lz),
        ]);
        const cableGeo = new THREE.TubeGeometry(curve, 48, 0.85, 6, false);
        this.disposableGeos.push(cableGeo);
        spanGrp.add(new THREE.Mesh(cableGeo, steelMat));
      }
      this.scene.add(spanGrp);
    }

    // 6. Port of Tacoma Gantry Cranes & Containers (sea-level tideflats)
    const craneMat = new THREE.MeshStandardMaterial({
      color: '#ea580c',
      roughness: 0.4,
      metalness: 0.5,
    });
    const portX = GEO.portTacomaTerminal.x;
    const portZ = GEO.portTacomaTerminal.z;
    for (const cx of [portX - 130, portX, portX + 130]) {
      const cz = portZ - 110;
      const cy = terrainModel.getTerrainHeight(cx, cz);
      const crane = new THREE.Group();
      crane.position.set(cx, cy, cz);
      const legs = new THREE.Mesh(new THREE.BoxGeometry(10, 42, 14), craneMat);
      legs.position.y = 21;
      const boom = new THREE.Mesh(new THREE.BoxGeometry(14, 5, 58), craneMat);
      boom.position.set(0, 42, -16);
      crane.add(legs, boom);
      this.scene.add(crane);
    }

    const contColors = ['#dc2626', '#2563eb', '#d97706', '#059669'];
    for (let i = 0; i < 16; i++) {
      const x = portX - 90 + (i % 4) * 16;
      const z = portZ + 185 - Math.floor((i % 8) / 4) * 8;
      const cy = terrainModel.getTerrainHeight(x, z);
      const cMesh = new THREE.Mesh(
        new THREE.BoxGeometry(12, 5.5, 4.5),
        new THREE.MeshStandardMaterial({
          color: contColors[i % contColors.length],
          roughness: 0.55,
          metalness: 0.25,
        })
      );
      cMesh.position.set(x, cy + 2.75 + Math.floor(i / 8) * 5.5, z);
      this.scene.add(cMesh);
    }

    // 7. 253 Customs Repair Pad Glow
    const custY = terrainModel.getDrivableHeight(GEO.customs253.x, GEO.customs253.z);
    const customsMat = new THREE.MeshBasicMaterial({
      color: '#f59e0b',
      transparent: true,
      opacity: 0.4,
      side: THREE.DoubleSide,
    });
    const customsRing = new THREE.Mesh(new THREE.RingGeometry(9, 12, 32), customsMat);
    customsRing.rotation.x = -Math.PI / 2;
    customsRing.position.set(GEO.customs253.x, custY + 0.3, GEO.customs253.z);
    this.scene.add(customsRing);

    // 8. Point Defiance Vashon Washington State Ferry (Commencement Bay y=0)
    const ferry = new THREE.Group();
    ferry.position.set(GEO.ptDefianceFerry.x + 120, 0.5, GEO.ptDefianceFerry.z - 520);
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(18, 5, 68),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.45 })
    );
    hull.position.y = 2.5;
    const greenBand = new THREE.Mesh(
      new THREE.BoxGeometry(18.4, 2.4, 58),
      new THREE.MeshStandardMaterial({ color: '#047857', roughness: 0.5 })
    );
    greenBand.position.y = 5.5;
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(12, 4, 34),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.4 })
    );
    cabin.position.y = 8.5;
    ferry.add(hull, greenBand, cabin);
    this.scene.add(ferry);

    // 9. Wright Park Seymour Conservatory Glass Dome atop Hilltop Ridge!
    const wpY = terrainModel.getTerrainHeight(GEO.wrightPark.x, GEO.wrightPark.z);
    const cons = new THREE.Mesh(
      new THREE.SphereGeometry(18, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshPhysicalMaterial({
        color: '#bae6fd',
        roughness: 0.1,
        metalness: 0.1,
        transparent: true,
        opacity: 0.72,
      })
    );
    cons.position.set(GEO.wrightPark.x, wpY, GEO.wrightPark.z);
    this.scene.add(cons);

    return ferry;
  }

  private buildMountRainier(): void {
    const rainierGroup = new THREE.Group();
    rainierGroup.position.set(GEO.mountRainierBackdrop.x, 60, GEO.mountRainierBackdrop.z);
    const baseSlope = new THREE.Mesh(
      new THREE.ConeGeometry(4200, 1750, 12),
      new THREE.MeshStandardMaterial({ color: '#3b495e', roughness: 0.95, fog: false })
    );
    baseSlope.position.y = 875;
    const snowCap = new THREE.Mesh(
      new THREE.ConeGeometry(2100, 920, 12),
      new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.75, fog: false })
    );
    snowCap.position.y = 1350;
    rainierGroup.add(baseSlope, snowCap);
    this.scene.add(rainierGroup);
  }

  private initPickups(pickups: PickupItem[]): void {
    for (const p of pickups) {
      const grp = new THREE.Group();
      grp.position.set(p.x, p.y + 1.2, p.z);
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.85, 1.1),
        new THREE.MeshStandardMaterial({
          color: p.kind === 'HEALTH' ? '#10b981' : '#f59e0b',
          emissive: p.kind === 'HEALTH' ? '#059669' : '#d97706',
          emissiveIntensity: 0.65,
          roughness: 0.3,
        })
      );
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.1, 1.35, 20),
        new THREE.MeshBasicMaterial({
          color: p.kind === 'HEALTH' ? '#34d399' : '#fbbf24',
          side: THREE.DoubleSide,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -1.0;
      grp.add(box, ring);
      this.scene.add(grp);
      this.pickupMeshes.set(p.id, grp);
    }
  }

  private createVehicleRig(v: Vehicle): VehicleMeshRig {
    const spec = VEHICLE_SPECS[v.specId];
    const group = new THREE.Group();
    group.rotation.order = 'YZX'; // Yaw -> Slope Pitch -> Lateral Roll cleanly!

    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: v.color,
      metalness: 0.58,
      roughness: 0.24,
      clearcoat: 0.95,
      clearcoatRoughness: 0.12,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      roughness: 0.62,
      metalness: 0.32,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#0f172a',
      roughness: 0.08,
      metalness: 0.25,
      clearcoat: 1.0,
    });
    const wheelMat = new THREE.MeshStandardMaterial({
      color: '#18181b',
      roughness: 0.85,
    });
    const rimMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.86,
      roughness: 0.18,
    });

    const L = spec.length;
    const W = spec.width;
    const H = spec.height;

    const chassisH = v.specId === 'PORT_BOX_TRUCK' ? H * 0.35 : H * 0.46;
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(L, chassisH, W), bodyMat);
    chassis.position.y = chassisH * 0.5 + 0.34;
    chassis.castShadow = !this.isSoftwareGl;
    chassis.receiveShadow = true;
    group.add(chassis);

    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, W * 0.94), trimMat);
    frontBumper.position.set(L * 0.5 + 0.03, 0.42, 0);
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, W * 0.94), trimMat);
    rearBumper.position.set(-L * 0.5 - 0.03, 0.42, 0);
    group.add(frontBumper, rearBumper);

    if (v.specId === 'PORT_BOX_TRUCK') {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(L * 0.68, H * 0.68, W * 0.98),
        new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.5 })
      );
      box.position.set(-L * 0.14, chassisH + H * 0.34 + 0.3, 0);
      box.castShadow = !this.isSoftwareGl;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(L * 0.25, H * 0.45, W * 0.92), bodyMat);
      cab.position.set(L * 0.35, chassisH + H * 0.22 + 0.3, 0);
      group.add(box, cab);
    } else if (v.specId === 'RAINIER_4X4') {
      const cab = new THREE.Mesh(new THREE.BoxGeometry(L * 0.44, H * 0.42, W * 0.86), bodyMat);
      cab.position.set(L * 0.05, chassisH + H * 0.2 + 0.32, 0);
      cab.castShadow = !this.isSoftwareGl;
      const glass = new THREE.Mesh(new THREE.BoxGeometry(L * 0.46, H * 0.34, W * 0.88), glassMat);
      glass.position.copy(cab.position);
      const bed = new THREE.Mesh(new THREE.BoxGeometry(L * 0.34, 0.18, W * 0.82), trimMat);
      bed.position.set(-L * 0.3, chassisH + 0.28, 0);
      group.add(cab, glass, bed);
    } else {
      const cab = new THREE.Mesh(new THREE.BoxGeometry(L * 0.5, H * 0.42, W * 0.84), bodyMat);
      cab.position.set(-L * 0.06, chassisH + H * 0.2 + 0.32, 0);
      cab.castShadow = !this.isSoftwareGl;
      const glass = new THREE.Mesh(new THREE.BoxGeometry(L * 0.52, H * 0.34, W * 0.86), glassMat);
      glass.position.copy(cab.position);
      group.add(cab, glass);
    }

    let sirenRed: THREE.MeshStandardMaterial | undefined;
    let sirenBlue: THREE.MeshStandardMaterial | undefined;
    if (v.specId === 'RUSTON_ROADSTER') {
      const spoiler = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.08, W * 0.94), trimMat);
      spoiler.position.set(-L * 0.45, chassisH + 0.56, 0);
      group.add(spoiler);
    } else if (v.specId === 'TACOMA_MUSCLE') {
      const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 0.6), trimMat);
      scoop.position.set(L * 0.22, chassisH + 0.4, 0);
      group.add(scoop);
    } else if (spec.isPolice) {
      const doorWhite = new THREE.Mesh(
        new THREE.BoxGeometry(L * 0.38, chassisH * 0.9, W + 0.03),
        new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.35 })
      );
      doorWhite.position.set(-L * 0.04, chassisH * 0.5 + 0.34, 0);
      sirenRed = new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#ef4444',
        emissiveIntensity: 0.4,
      });
      sirenBlue = new THREE.MeshStandardMaterial({
        color: '#3b82f6',
        emissive: '#3b82f6',
        emissiveIntensity: 0.4,
      });
      const barL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, W * 0.36), sirenRed);
      barL.position.set(-L * 0.04, chassisH + H * 0.42 + 0.38, -W * 0.18);
      const barR = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, W * 0.36), sirenBlue);
      barR.position.set(-L * 0.04, chassisH + H * 0.42 + 0.38, W * 0.18);
      group.add(doorWhite, barL, barR);
    }

    const headMat = new THREE.MeshStandardMaterial({
      color: '#fef08a',
      emissive: '#fef08a',
      emissiveIntensity: 1.5,
    });
    const tailMat = new THREE.MeshStandardMaterial({
      color: '#991b1b',
      emissive: '#ef4444',
      emissiveIntensity: 0.5,
    });
    for (const zSign of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.32), headMat);
      hl.position.set(L * 0.5, 0.62, zSign * W * 0.35);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.34), tailMat);
      tl.position.set(-L * 0.5, 0.65, zSign * W * 0.35);
      group.add(hl, tl);
    }

    const wheelR = v.specId === 'RAINIER_4X4' ? 0.44 : 0.36;
    const wheelGeo = new THREE.CylinderGeometry(wheelR, wheelR, 0.28, 16);
    wheelGeo.rotateX(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(wheelR * 0.56, wheelR * 0.56, 0.3, 10);
    rimGeo.rotateX(Math.PI / 2);

    const frontWheelPivots: THREE.Group[] = [];
    const wheelMeshes: THREE.Mesh[] = [];

    const wheelCoords = [
      { x: L * 0.33, z: -W * 0.48, front: true },
      { x: L * 0.33, z: W * 0.48, front: true },
      { x: -L * 0.33, z: -W * 0.48, front: false },
      { x: -L * 0.33, z: W * 0.48, front: false },
    ];

    for (const wc of wheelCoords) {
      const pivot = new THREE.Group();
      pivot.position.set(wc.x, wheelR, wc.z);
      const tire = new THREE.Mesh(wheelGeo, wheelMat);
      const rim = new THREE.Mesh(rimGeo, rimMat);
      tire.add(rim);
      pivot.add(tire);
      group.add(pivot);
      wheelMeshes.push(tire);
      if (wc.front) frontWheelPivots.push(pivot);
    }

    return {
      group,
      bodyMat,
      tailMat,
      headMat,
      frontWheelPivots,
      wheelMeshes,
      sirenRed,
      sirenBlue,
    };
  }

  private createCharacterRig(
    appearance: Omit<CharacterAppearance, 'shoeColor'> & { shoeColor?: string },
    withWeaponSlot = false
  ): CharacterMeshRig {
    const group = new THREE.Group();
    const skinMat = new THREE.MeshStandardMaterial({
      color: appearance.skinTone,
      roughness: 0.72,
    });
    const shirtMat = new THREE.MeshStandardMaterial({
      color: appearance.shirtColor,
      roughness: 0.78,
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: appearance.pantsColor,
      roughness: 0.85,
    });
    const shoeMat = new THREE.MeshStandardMaterial({
      color: appearance.shoeColor ?? '#18181b',
      roughness: 0.75,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: appearance.hairColor,
      roughness: 0.88,
    });

    const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.72, 0.21), pantsMat);
    leftLeg.position.set(0, 0.38, -0.14);
    const leftShoe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.22), shoeMat);
    leftShoe.position.set(0.03, -0.32, 0);
    leftLeg.add(leftShoe);

    const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.72, 0.21), pantsMat);
    rightLeg.position.set(0, 0.38, 0.14);
    const rightShoe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.22), shoeMat);
    rightShoe.position.set(0.03, -0.32, 0);
    rightLeg.add(rightShoe);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.66, 0.5), shirtMat);
    torso.position.set(0, 1.07, 0);
    torso.castShadow = !this.isSoftwareGl;

    if (appearance.outfit === 'TACOMA_HOODIE') {
      const hood = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.36), shirtMat);
      hood.position.set(-0.14, 0.32, 0);
      torso.add(hood);
    } else if (appearance.outfit === 'LEATHER_JACKET') {
      const lapel = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.54, 0.22),
        new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.45 })
      );
      lapel.position.set(0.16, 0.02, 0);
      torso.add(lapel);
    } else if (appearance.outfit === 'FLANNEL_PNW') {
      const tee = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.58, 0.18),
        new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.85 })
      );
      tee.position.set(0.16, 0.01, 0);
      torso.add(tee);
    } else if (appearance.outfit === 'VARSITY_253') {
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.12, 0.51),
        new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.75 })
      );
      stripe.position.set(0, 0.12, 0);
      torso.add(stripe);
    } else if (appearance.outfit === 'SUIT_EXECUTIVE') {
      const tie = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.42, 0.1),
        new THREE.MeshStandardMaterial({ color: '#b91c1c', roughness: 0.5 })
      );
      tie.position.set(0.16, 0.05, 0);
      torso.add(tie);
    } else if (appearance.outfit === 'TACTICAL_VEST') {
      const vest = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.48, 0.53),
        new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.65 })
      );
      vest.position.set(0, 0.04, 0);
      torso.add(vest);
    }

    const armMat =
      appearance.outfit === 'VARSITY_253'
        ? new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.8 })
        : shirtMat;
    const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.54, 0.17), armMat);
    leftArm.position.set(0, 1.08, -0.35);
    const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.14), skinMat);
    leftHand.position.set(0, -0.31, 0);
    leftArm.add(leftHand);

    const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.54, 0.17), armMat);
    rightArm.position.set(0, 1.08, 0.35);
    const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.14), skinMat);
    rightHand.position.set(0, -0.31, 0);
    rightArm.add(rightHand);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), skinMat);
    head.position.set(0, 1.6, 0);
    head.castShadow = !this.isSoftwareGl;

    if (appearance.hairStyle === 'SHORT_FADE') {
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.11, 0.32), hairMat);
      top.position.set(-0.01, 0.16, 0);
      head.add(top);
    } else if (appearance.hairStyle === 'LONG_WAVY') {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), hairMat);
      cap.position.set(-0.02, 0.05, 0);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.38, 0.38), hairMat);
      back.position.set(-0.14, -0.08, 0);
      head.add(cap, back);
    } else if (appearance.hairStyle === 'AFRO') {
      const afro = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), hairMat);
      afro.position.set(-0.02, 0.08, 0);
      head.add(afro);
    } else if (appearance.hairStyle === 'PONYTAIL') {
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.21, 10, 8), hairMat);
      top.position.set(-0.01, 0.05, 0);
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.04, 0.28, 6), hairMat);
      tail.position.set(-0.24, -0.02, 0);
      tail.rotation.z = -0.45;
      head.add(top, tail);
    } else if (appearance.hairStyle === 'BEANIE') {
      const beanieMat = new THREE.MeshStandardMaterial({
        color: appearance.shirtColor,
        roughness: 0.9,
      });
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.225, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
        beanieMat
      );
      dome.position.set(0, 0.04, 0);
      head.add(dome);
    } else if (appearance.hairStyle === 'CAP') {
      const capMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.65 });
      const crown = new THREE.Mesh(
        new THREE.SphereGeometry(0.215, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
        capMat
      );
      crown.position.set(0, 0.05, 0);
      const brim = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.34), capMat);
      brim.position.set(0.18, 0.06, 0);
      head.add(crown, brim);
    } else if (appearance.hairStyle === 'BUZZ') {
      const buzz = new THREE.Mesh(
        new THREE.SphereGeometry(0.208, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
        hairMat
      );
      buzz.position.set(-0.01, 0.02, 0);
      head.add(buzz);
    }

    if (appearance.facialHair === 'STUBBLE' || appearance.facialHair === 'BEARD') {
      const bH = appearance.facialHair === 'BEARD' ? 0.16 : 0.09;
      const beard = new THREE.Mesh(new THREE.BoxGeometry(0.18, bH, 0.26), hairMat);
      beard.position.set(0.11, -0.1, 0);
      head.add(beard);
    }

    if (appearance.sunglasses) {
      const shadeMat = new THREE.MeshStandardMaterial({
        color: '#09090b',
        roughness: 0.12,
        metalness: 0.65,
      });
      const shades = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.28), shadeMat);
      shades.position.set(0.18, 0.03, 0);
      head.add(shades);
    }

    group.add(leftLeg, rightLeg, torso, head, leftArm, rightArm);

    let weaponGroup: THREE.Group | undefined;
    let weaponBarrel: THREE.Mesh | undefined;
    if (withWeaponSlot) {
      weaponGroup = new THREE.Group();
      weaponGroup.position.set(0.32, 1.08, 0.34);
      weaponBarrel = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.11, 0.09),
        new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.85, roughness: 0.25 })
      );
      weaponGroup.add(weaponBarrel);
      group.add(weaponGroup);
    }

    return {
      group,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      weaponGroup,
      weaponBarrel,
      appearanceKey: appearanceToKey(appearance),
      armedRig: withWeaponSlot,
    };
  }

  private disposeGroupResources(grp: THREE.Object3D): void {
    grp.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
      }
    });
  }

  public rebuildPlayerAppearance(appearance: CharacterAppearance): void {
    const prevVis = this.playerRig.group.visible;
    const prevPos = this.playerRig.group.position.clone();
    const prevRot = this.playerRig.group.rotation.clone();
    this.scene.remove(this.playerRig.group);
    this.disposeGroupResources(this.playerRig.group);

    this.playerRig = this.createCharacterRig(appearance, true);
    this.playerRig.group.visible = prevVis;
    this.playerRig.group.position.copy(prevPos);
    this.playerRig.group.rotation.copy(prevRot);
    this.scene.add(this.playerRig.group);
  }

  private updatePlayerWeaponMesh(weaponId: WeaponId): void {
    if (!this.playerRig.weaponBarrel) return;
    if (weaponId === 'PISTOL') {
      this.playerRig.weaponBarrel.scale.set(0.65, 1, 0.9);
    } else if (weaponId === 'SMG') {
      this.playerRig.weaponBarrel.scale.set(0.95, 1.15, 1.05);
    } else if (weaponId === 'SHOTGUN') {
      this.playerRig.weaponBarrel.scale.set(1.45, 1.25, 1.1);
    } else if (weaponId === 'RIFLE') {
      this.playerRig.weaponBarrel.scale.set(1.65, 1.2, 1.1);
    }
  }

  public flashMuzzle(x: number, y: number, z: number): void {
    this.muzzleLight.position.set(x, y + 1.8, z);
    this.muzzleLight.intensity = 6;
  }

  private updateAtmosphere(
    dt: number,
    timeSec: number,
    weather: WeatherMode,
    dayTimeHours: number,
    playerX: number,
    playerY: number,
    playerZ: number
  ): void {
    this.texPack.waterBumpTex.offset.x = (this.texPack.waterBumpTex.offset.x + dt * 0.016) % 1;
    this.texPack.waterBumpTex.offset.y = (this.texPack.waterBumpTex.offset.y + dt * 0.011) % 1;

    const greenActive = Math.floor(timeSec / 8) % 2 === 0;
    this.signalGreenMat.emissiveIntensity = greenActive ? 1.8 : 0.12;
    this.signalRedMat.emissiveIntensity = greenActive ? 0.12 : 1.8;

    const isRain = weather === 'PNW_RAIN';
    const targetRoadRough = isRain ? 0.28 : 0.8;
    const targetRoadMetal = isRain ? 0.24 : 0.06;
    if (this.roadMats.length > 0 && Math.abs(this.roadMats[0].roughness - targetRoadRough) > 0.02) {
      for (const rm of this.roadMats) {
        rm.roughness = targetRoadRough;
        rm.metalness = targetRoadMetal;
      }
    }
    for (const rm of this.customAsphaltMats) {
      if (Math.abs(rm.roughness - targetRoadRough) > 0.02) {
        rm.roughness = targetRoadRough;
        rm.metalness = targetRoadMetal;
      }
    }

    const hourNorm = ((dayTimeHours % 24) + 24) % 24;
    const sunTheta = ((hourNorm - 6) / 12) * Math.PI;
    const sunElev = Math.sin(sunTheta);
    const sunCos = Math.cos(sunTheta);

    const dayFactor = THREE.MathUtils.clamp((sunElev + 0.12) / 0.65, 0, 1);
    const duskFactor = THREE.MathUtils.clamp(1 - Math.abs(sunElev) * 3.4, 0, 1);

    if (isRain) {
      this._skyZenith.set('#1e293b');
      this._skyHorizon.set('#475569');
      this._fogColor.set('#334155');
      this._sunColor.set('#cbd5e1');
      this.sunLight.intensity = 0.95 * (0.45 + 0.55 * dayFactor);
      this.hemiLight.intensity = 0.72 * (0.55 + 0.45 * dayFactor);
      (this.scene.fog as THREE.FogExp2).density = 0.00105;
      this._waterColor.set('#0a2d42');
      this.starMat.opacity = 0;
    } else {
      this._skyZenith
        .set('#070d1a')
        .lerp(new THREE.Color('#1d4ed8'), dayFactor * 0.85)
        .lerp(new THREE.Color('#2c244f'), duskFactor * 0.5);
      this._skyHorizon
        .set('#0f172a')
        .lerp(new THREE.Color('#7dd3fc'), dayFactor)
        .lerp(new THREE.Color('#f97316'), duskFactor * 0.65);
      this._fogColor.copy(this._skyHorizon).lerp(this._skyZenith, 0.35);

      this._sunColor
        .set('#93c5fd')
        .lerp(new THREE.Color('#fffbeb'), dayFactor)
        .lerp(new THREE.Color('#fb923c'), duskFactor * 0.75);

      this.sunLight.intensity = 0.52 + dayFactor * 1.65;
      this.hemiLight.intensity = 0.44 + dayFactor * 0.58;
      (this.scene.fog as THREE.FogExp2).density = 0.00038 + (1 - dayFactor) * 0.00042;
      this._waterColor.set('#071b2a').lerp(new THREE.Color('#0e5a7a'), dayFactor);
      this.starMat.opacity = THREE.MathUtils.clamp((0.2 - sunElev) * 2.2, 0, 0.9);
    }

    (this.scene.background as THREE.Color).copy(this._fogColor);
    (this.scene.fog as THREE.FogExp2).color.copy(this._fogColor);
    this.sunLight.color.copy(this._sunColor);
    this.waterMat.color.copy(this._waterColor);

    const nightOrRain = isRain ? 0.65 : THREE.MathUtils.clamp(1 - dayFactor * 1.15, 0, 1);
    this.streetLampMat.emissiveIntensity = 0.25 + nightOrRain * 2.4;

    this.skyDomeMesh.position.set(playerX, playerY * 0.3, playerZ);
    this.starPoints.position.set(playerX, playerY * 0.3, playerZ);

    const colorAttr = this.skyDomeMesh.geometry.attributes.color as THREE.BufferAttribute;
    const arr = colorAttr.array as Float32Array;
    for (let i = 0; i < this.skyNormalizedY.length; i++) {
      this._skyTemp
        .copy(this._skyHorizon)
        .lerp(this._skyZenith, Math.pow(this.skyNormalizedY[i], 0.65));
      arr[i * 3] = this._skyTemp.r;
      arr[i * 3 + 1] = this._skyTemp.g;
      arr[i * 3 + 2] = this._skyTemp.b;
    }
    colorAttr.needsUpdate = true;

    const sunDirX = sunCos * 0.78;
    const sunDirY = Math.max(0.14, Math.abs(sunElev));
    const sunDirZ = 0.46;
    const sunLen = Math.hypot(sunDirX, sunDirY, sunDirZ);
    const sx = sunDirX / sunLen;
    const sy = sunDirY / sunLen;
    const sz = sunDirZ / sunLen;

    this.sunLight.position.set(playerX + sx * 220, playerY + sy * 220, playerZ + sz * 220);
    this.sunLight.target.position.set(playerX, playerY, playerZ);
    this.sunLight.target.updateMatrixWorld();

    this.sunDiscMesh.visible = !isRain && sunElev > -0.15;
    this.sunDiscMesh.position.set(playerX + sx * 9200, sunElev * 9200, playerZ + sz * 9200);
    this.sunDiscMesh.lookAt(playerX, playerY, playerZ);
    (this.sunDiscMesh.material as THREE.MeshBasicMaterial).color.copy(this._sunColor);
  }

  public updateAndRender(params: {
    dt: number;
    timeSec: number;
    weather: WeatherMode;
    dayTimeHours: number;
    player: PlayerState;
    vehicles: Vehicle[];
    pedestrians: Pedestrian[];
    pickups: PickupItem[];
    tracers: BulletTracer[];
    particles: Particle3D[];
    activeMission: ActiveMission | null;
    camYaw: number;
    camPitch: number;
    camZoomBias: number;
  }): void {
    if (this.contextLost || this.renderer.getContext().isContextLost()) {
      return;
    }
    const {
      dt,
      timeSec,
      weather,
      dayTimeHours,
      player,
      vehicles,
      pedestrians,
      activeMission,
    } = params;

    this.rainPoints.visible = weather === 'PNW_RAIN';
    this.updateAtmosphere(dt, timeSec, weather, dayTimeHours, player.x, player.y, player.z);

    this.ferryGroup.position.y = 0.45 + Math.sin(timeSec * 1.4) * 0.25;

    if (this.muzzleLight.intensity > 0) {
      this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 55);
    }

    const isDarkOutside =
      weather === 'MIDNIGHT_NEON' ||
      weather === 'PNW_RAIN' ||
      dayTimeHours < 6.8 ||
      dayTimeHours > 18.2;

    // 2. Sync Vehicles on 3D hills & bridges (with pitch & roll!)
    const activeVehIds = new Set<string>();
    let playerVehicle: Vehicle | undefined;
    for (const v of vehicles) {
      if (v.id === player.inVehicleId) playerVehicle = v;
      const dist = Math.hypot(v.x - player.x, v.z - player.z);
      if (dist > 850 && v.id !== player.inVehicleId) continue;
      activeVehIds.add(v.id);

      let rig = this.vehicleRigs.get(v.id);
      if (!rig) {
        rig = this.createVehicleRig(v);
        this.scene.add(rig.group);
        this.vehicleRigs.set(v.id, rig);
      }

      rig.group.position.set(v.x, v.y, v.z);
      rig.group.rotation.set(-v.roll, -v.angle, v.pitch);
      rig.bodyMat.color.set(v.color);
      rig.tailMat.emissiveIntensity = v.brake > 0.1 || v.handbrake ? 2.8 : 0.45;
      rig.headMat.emissiveIntensity = isDarkOutside || v.headlightsOn ? 2.2 : 0.5;

      for (const fp of rig.frontWheelPivots) {
        fp.rotation.y = -v.steerAngle * 0.85;
      }
      for (const wm of rig.wheelMeshes) {
        wm.rotation.z = -v.wheelSpin;
      }

      if (rig.sirenRed && rig.sirenBlue) {
        const flash = Math.sin(timeSec * 15 + v.sirenPhase) > 0;
        rig.sirenRed.emissiveIntensity = v.sirenOn ? (flash ? 4.0 : 0.2) : 0.1;
        rig.sirenBlue.emissiveIntensity = v.sirenOn ? (flash ? 0.2 : 4.0) : 0.1;
      }
    }

    for (const [id, rig] of this.vehicleRigs.entries()) {
      if (!activeVehIds.has(id)) {
        this.scene.remove(rig.group);
        this.disposeGroupResources(rig.group);
        this.vehicleRigs.delete(id);
      }
    }

    if (playerVehicle && (isDarkOutside || playerVehicle.headlightsOn)) {
      const fx = Math.cos(playerVehicle.angle);
      const fz = Math.sin(playerVehicle.angle);
      this.headlightSpot.intensity =
        weather === 'MIDNIGHT_NEON' || dayTimeHours > 20 || dayTimeHours < 5
          ? 44
          : weather === 'PNW_RAIN'
          ? 24
          : 12;
      this.headlightSpot.position.set(
        playerVehicle.x + fx * 2.2,
        playerVehicle.y + 1.15,
        playerVehicle.z + fz * 2.2
      );
      this.headlightTarget.position.set(
        playerVehicle.x + fx * 38,
        playerVehicle.y + Math.sin(playerVehicle.pitch) * 38 + 0.15,
        playerVehicle.z + fz * 38
      );
      this.headlightTarget.updateMatrixWorld();
    } else {
      this.headlightSpot.intensity = 0;
    }

    // 3. Sync Player Character on Hills
    if (player.inVehicleId) {
      this.playerRig.group.visible = false;
    } else {
      this.playerRig.group.visible = true;
      this.playerRig.group.position.set(player.x, player.y, player.z);
      this.playerRig.group.rotation.y = -player.angle;
      const swing =
        Math.hypot(player.vx, player.vz) > 0.4 ? Math.sin(player.walkAnim) * 0.6 : 0;
      this.playerRig.leftLeg.rotation.z = swing;
      this.playerRig.rightLeg.rotation.z = -swing;
      this.playerRig.leftArm.rotation.z = -swing * 0.7;

      const activeWeapon = player.weapons[player.activeWeaponIdx];
      const armed = activeWeapon && activeWeapon.id !== 'FISTS';
      if (this.playerRig.weaponGroup) {
        this.playerRig.weaponGroup.visible = armed;
        if (armed) this.updatePlayerWeaponMesh(activeWeapon.id);
      }
      if (armed) {
        this.playerRig.rightArm.rotation.z = 1.35;
      } else if (player.meleeAnimTimer > 0) {
        this.playerRig.rightArm.rotation.z = 1.7;
      } else {
        this.playerRig.rightArm.rotation.z = swing * 0.7;
      }
    }

    // 4. Sync Diverse Pedestrians on Terrain
    const activePedIds = new Set<string>();
    for (const p of pedestrians) {
      if (Math.hypot(p.x - player.x, p.z - player.z) > 240) continue;
      activePedIds.add(p.id);
      const pKey = appearanceToKey({
        skinTone: p.skinTone,
        hairStyle: p.hairStyle,
        hairColor: p.hairColor,
        outfit: p.outfit,
        shirtColor: p.shirtColor,
        pantsColor: p.pantsColor,
        facialHair: p.facialHair,
        sunglasses: p.sunglasses,
      });

      const wantsWeapon = Boolean(p.isArmedCop);
      let rig = this.pedRigs.get(p.id);
      if (!rig || rig.appearanceKey !== pKey || rig.armedRig !== wantsWeapon) {
        if (rig) {
          this.scene.remove(rig.group);
          this.disposeGroupResources(rig.group);
        }
        rig = this.createCharacterRig(
          {
            skinTone: p.skinTone,
            hairStyle: p.hairStyle,
            hairColor: p.hairColor,
            outfit: p.outfit,
            shirtColor: p.shirtColor,
            pantsColor: p.pantsColor,
            facialHair: p.facialHair,
            sunglasses: p.sunglasses,
          },
          wantsWeapon
        );
        this.scene.add(rig.group);
        this.pedRigs.set(p.id, rig);
      }

      rig.group.position.set(p.x, p.groundY + p.yOffset, p.z);
      if (!p.alive || p.ragdollTimer > 0) {
        rig.group.rotation.set(0, -p.angle, Math.PI * 0.48);
        if (rig.weaponGroup) rig.weaponGroup.visible = false;
      } else {
        rig.group.rotation.set(0, -(p.aimAngle ?? p.angle), 0);
        const sw = Math.hypot(p.vx, p.vz) > 0.35 ? Math.sin(p.walkPhase) * 0.5 : 0;
        rig.leftLeg.rotation.z = sw;
        rig.rightLeg.rotation.z = -sw;
        rig.leftArm.rotation.z = -sw * 0.6;
        if (wantsWeapon) {
          if (rig.weaponGroup) rig.weaponGroup.visible = true;
          rig.rightArm.rotation.z = 1.38;
        } else {
          rig.rightArm.rotation.z = sw * 0.6;
        }
      }
    }
    for (const [id, rig] of this.pedRigs.entries()) {
      if (!activePedIds.has(id)) {
        this.scene.remove(rig.group);
        this.disposeGroupResources(rig.group);
        this.pedRigs.delete(id);
      }
    }

    // 5. Pickups rotation & visibility
    const activePickupIds = new Set(params.pickups.map((p) => p.id));
    for (const [id, mesh] of this.pickupMeshes.entries()) {
      mesh.visible = activePickupIds.has(id);
    }
    for (const pk of params.pickups) {
      const mesh = this.pickupMeshes.get(pk.id);
      if (!mesh) continue;
      mesh.position.y = pk.y + 1.1 + Math.sin(timeSec * 3 + pk.bobPhase) * 0.28;
      mesh.rotation.y = timeSec * 2.1;
    }

    // 6. Active Mission Beacon
    if (activeMission && activeMission.phase !== 'ESCAPE_POLICE') {
      let tx = activeMission.def.targetX;
      let tz = activeMission.def.targetZ;
      if (activeMission.def.type === 'CHECKPOINT_SPRINT' && activeMission.def.checkpoints) {
        const cp = activeMission.def.checkpoints[activeMission.checkpointIdx];
        if (cp) {
          tx = cp.x;
          tz = cp.z;
        }
      }
      const beaconY = terrainModel.getDrivableHeight(tx, tz);
      this.missionBeaconMesh.visible = true;
      this.missionBeaconMesh.position.set(tx, beaconY + 22, tz);
    } else {
      this.missionBeaconMesh.visible = false;
    }

    // 7. Bullet Tracers & 3D Particles
    while (this.tracerPool.length < params.tracers.length) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(1, 0.08, 0.08),
        new THREE.MeshBasicMaterial({ color: '#fde047' })
      );
      this.tracerGroup.add(m);
      this.tracerPool.push(m);
    }
    this.tracerPool.forEach((m, idx) => {
      const tr = params.tracers[idx];
      if (!tr) {
        m.visible = false;
        return;
      }
      m.visible = true;
      const dx = tr.x2 - tr.x1;
      const dy = tr.y2 - tr.y1;
      const dz = tr.z2 - tr.z1;
      const len = Math.hypot(dx, dy, dz);
      m.position.set((tr.x1 + tr.x2) / 2, (tr.y1 + tr.y2) / 2, (tr.z1 + tr.z2) / 2);
      m.scale.set(Math.max(0.2, len), 1, 1);
      m.rotation.set(0, -Math.atan2(dz, dx), Math.atan2(dy, Math.hypot(dx, dz)));
    });

    while (this.particlePool.length < params.particles.length) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.5, 6, 6),
        new THREE.MeshBasicMaterial({ color: '#e2e8f0', transparent: true, opacity: 0.55 })
      );
      this.particleGroup.add(m);
      this.particlePool.push(m);
    }
    this.particlePool.forEach((m, idx) => {
      const pt = params.particles[idx];
      if (!pt) {
        m.visible = false;
        return;
      }
      m.visible = true;
      const prog = pt.life / pt.maxLife;
      m.position.set(pt.x, pt.y, pt.z);
      m.scale.setScalar(pt.size * (0.7 + prog * 1.4));
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.set(pt.color);
      mat.opacity = Math.max(0, 0.65 * (1 - prog));
    });

    // 8. Rain particle update around player elevation
    if (this.rainPoints.visible) {
      this.rainPoints.position.set(player.x, player.y, player.z);
      for (let i = 0; i < this.rainPositions.length; i += 3) {
        this.rainPositions[i + 1] -= 48 * dt;
        if (this.rainPositions[i + 1] < -10) {
          this.rainPositions[i + 1] = 58;
        }
      }
      this.rainPoints.geometry.attributes.position.needsUpdate = true;
    }

    // 9. GTA 5 Third-Person Chase Camera with Hilltop Anti-Clip Protection
    const inCar = Boolean(playerVehicle);
    const speedMph = playerVehicle ? playerVehicle.speedMph : 0;
    const dist =
      (inCar ? 10.5 + Math.min(3.5, speedMph * 0.025) : player.aiming ? 4.1 : 5.6) *
      params.camZoomBias;
    const height = inCar ? 4.1 : player.aiming ? 2.15 : 2.55;

    const totalYaw = params.camYaw;
    const pitch = THREE.MathUtils.clamp(params.camPitch, -0.15, 0.72);
    const targetCamX = player.x - Math.cos(totalYaw) * Math.cos(pitch) * dist;
    const targetCamY = player.y + Math.max(1.2, height + Math.sin(pitch) * dist);
    const targetCamZ = player.z - Math.sin(totalYaw) * Math.cos(pitch) * dist;

    const shoulder = inCar ? 0 : player.aiming ? 0.85 : 0.45;
    const rightX = -Math.sin(totalYaw) * shoulder;
    const rightZ = Math.cos(totalYaw) * shoulder;

    const dampK = inCar ? 9.5 : 14;
    this.camPos.x = THREE.MathUtils.damp(
      this.camPos.x || targetCamX,
      targetCamX + rightX,
      dampK,
      dt
    );
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y || targetCamY, targetCamY, dampK, dt);
    this.camPos.z = THREE.MathUtils.damp(
      this.camPos.z || targetCamZ,
      targetCamZ + rightZ,
      dampK,
      dt
    );

    const minCamFloor = terrainModel.getDrivableHeight(this.camPos.x, this.camPos.z) + 1.25;
    if (this.camPos.y < minCamFloor) {
      this.camPos.y = minCamFloor;
    }

    const lookAhead = inCar ? 5.5 : 8.0;
    const targetLookX = player.x + Math.cos(totalYaw) * lookAhead + rightX;
    const targetLookY = player.y + 1.65;
    const targetLookZ = player.z + Math.sin(totalYaw) * lookAhead + rightZ;

    this.camLook.x = THREE.MathUtils.damp(this.camLook.x || targetLookX, targetLookX, 14, dt);
    this.camLook.y = THREE.MathUtils.damp(this.camLook.y || targetLookY, targetLookY, 14, dt);
    this.camLook.z = THREE.MathUtils.damp(this.camLook.z || targetLookZ, targetLookZ, 14, dt);

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    const targetFov = inCar ? 62 + Math.min(15, speedMph * 0.11) : player.aiming ? 52 : 64;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
      this.camera.updateProjectionMatrix();
    }

    void LANDMARKS;
    void MISSIONS;

    this.renderer.render(this.scene, this.camera);
  }

  public resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  public dispose(): void {
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLostBound, false);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestoredBound, false);
    this.envTexture?.dispose();
    this.envTexture = null;
    this.disposableGeos.forEach((g) => g.dispose());
    this.disposableMats.forEach((m) => m.dispose());
    this.customRoadGeos.forEach((g) => g.dispose());
    this.customRoadMats.forEach((m) => m.dispose());
    this.buildingGeos.forEach((g) => g.dispose());
    this.buildingMats.forEach((m) => m.dispose());
    this.texPack.allTextures.forEach((t) => t.dispose());
    this.vehicleRigs.forEach((r) => this.disposeGroupResources(r.group));
    this.pedRigs.forEach((r) => this.disposeGroupResources(r.group));
    this.disposeGroupResources(this.playerRig.group);
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
