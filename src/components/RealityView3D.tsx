import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CircleDot,
  Move3d,
  Navigation,
  RotateCcw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import {
  AccelerationTelemetry,
  BuildingArchetype,
  CameraSlot,
  DetectedPerceptionObject,
  DrivingState,
  LaneChangeAdvisory,
  LaneChangeDirection,
  LiveRoadContext,
  NearbyMapBuilding,
  PassByTrackerState,
  RouteSummary,
  SceneContextSummary,
  TrackedMapBuilding,
  TrafficDensityStatus,
  TrafficSignalState,
  VisionEngineSource,
  WeatherCondition,
  WorldRenderMode,
} from '../types/trip';
import {
  createBarkTexture,
  createBuildingSignboardTexture,
  createHighwaySignTexture,
  createIndianAsphaltTextures,
  createIndianBuildingFacadeTexture,
  createKerbsTexture,
  createSidewalkPaverTexture,
  createSkyDomeTexture,
  createTreeFoliageTexture,
  createVergeGroundTexture,
} from '../three/proceduralTextures';
import {
  createContactShadowTexture,
  createIndianBuildingGroup,
  createIndianStreetlight,
  createPerceptionActorGroup,
  createRealisticAvenueTree,
  createTeslaEgoVehicle,
} from '../three/realityModels';
import { formatDistanceKm } from '../utils/tripEngine';

const LANE_X = [-3.6, 0, 3.6];
const CHUNK_WRAP_SPAN = 144; // -120 to +24

const ARCHETYPE_ACCENT_HEX: Record<BuildingArchetype, string> = {
  it_tower: '#38bdf8',
  shop_complex: '#f59e0b',
  apartment: '#10b981',
  heritage: '#d97706',
  hospital_civic: '#ef4444',
  mall_plaza: '#818cf8',
};

interface RealityView3DProps {
  drivingState: DrivingState;
  acceleration: AccelerationTelemetry;
  speedKmh: number;
  advisoryMaxKmh: number;
  weather: WeatherCondition;
  objects: DetectedPerceptionObject[];
  visionSource: VisionEngineSource;
  routeSummary: RouteSummary | null;
  liveRoadContext?: LiveRoadContext;
  nearbyBuildings?: NearbyMapBuilding[];
  passByState?: PassByTrackerState;
  signalState?: TrafficSignalState | null;
  pedestrianCrossingActive?: boolean;
  laneChangeAdvisory: LaneChangeAdvisory;
  trafficDensity: TrafficDensityStatus;
  parkingMode: boolean;
  cameraViewMode: 'chase' | 'overhead';
  cameraElevationPct?: number;
  worldMode?: WorldRenderMode;
  sceneContext?: SceneContextSummary;
  compactMini?: boolean;
  blindSpotLeftBlocked: boolean;
  blindSpotRightBlocked: boolean;
  onSelectCameraAngle?: (mode: 'chase' | 'overhead') => void;
  onChangeWorldMode?: (mode: WorldRenderMode) => void;
  onRequestLaneChange?: (direction: LaneChangeDirection) => void;
  onSelectObjectClass?: (slot: CameraSlot) => void;
}

const _camTarget = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();

interface WeatherLightingPreset {
  fogColor: number;
  fogNear: number;
  fogFar: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
  asphaltRoughness: number;
  headlightOpacity: number;
  skylineColor: number;
  exposure: number;
}

// Natural real-world daylight / monsoon / fog / urban night outdoor lighting calibrated to horizon fog
const WEATHER_LIGHTING: Record<WeatherCondition, WeatherLightingPreset> = {
  clear: {
    fogColor: 0xd0dfec,
    fogNear: 58,
    fogFar: 178,
    hemiSky: 0xbad9f7,
    hemiGround: 0x7c746a,
    hemiIntensity: 1.08,
    sunColor: 0xfff3de,
    sunIntensity: 2.35,
    asphaltRoughness: 0.84,
    headlightOpacity: 0.12,
    skylineColor: 0x9aaec2,
    exposure: 1.06,
  },
  monsoon: {
    fogColor: 0x6b7c8e,
    fogNear: 36,
    fogFar: 132,
    hemiSky: 0x9ab0c4,
    hemiGround: 0x454d56,
    hemiIntensity: 0.94,
    sunColor: 0xd8e5f2,
    sunIntensity: 1.35,
    asphaltRoughness: 0.16, // Wet rainwater specular sheen
    headlightOpacity: 0.45,
    skylineColor: 0x5c6d7e,
    exposure: 1.0,
  },
  fog: {
    fogColor: 0xcfd9e2,
    fogNear: 18,
    fogFar: 82,
    hemiSky: 0xdbe5ee,
    hemiGround: 0x78828c,
    hemiIntensity: 1.12,
    sunColor: 0xf1f5f9,
    sunIntensity: 1.15,
    asphaltRoughness: 0.66,
    headlightOpacity: 0.35,
    skylineColor: 0xaab7c4,
    exposure: 1.02,
  },
  night: {
    fogColor: 0x131d2e,
    fogNear: 36,
    fogFar: 136,
    hemiSky: 0x49658a,
    hemiGround: 0x111722,
    hemiIntensity: 0.56,
    sunColor: 0x93c5fd,
    sunIntensity: 0.85,
    asphaltRoughness: 0.52,
    headlightOpacity: 0.72,
    skylineColor: 0x1a263a,
    exposure: 1.04,
  },
};

export const RealityView3D: React.FC<RealityView3DProps> = (props) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [isDraggingOrbit, setIsDraggingOrbit] = useState(false);
  const [isOrbited, setIsOrbited] = useState(false);
  const orbitRef = useRef({ yaw: 0, pitch: 0, zoom: 1 });

  const stateRef = useRef(props);
  stateRef.current = props;

  const resetOrbit = () => {
    orbitRef.current = { yaw: 0, pitch: 0, zoom: 1 };
    setIsOrbited(false);
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2') || probe.getContext('webgl');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const initialPreset = WEATHER_LIGHTING[stateRef.current.weather];
    renderer.toneMappingExposure = initialPreset.exposure;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 720, container.clientHeight || 560);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    const onContextRestored = () => setWebglError(false);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(initialPreset.fogColor, initialPreset.fogNear, initialPreset.fogFar);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      46,
      (container.clientWidth || 720) / (container.clientHeight || 560),
      0.2,
      260
    );
    camera.position.set(0, 3.6, 9.2);
    camera.lookAt(0, 1.7, -26);

    // Dark Automotive Spatial Perception Sky Dome
    const skyTextures: Record<WeatherCondition, THREE.CanvasTexture> = {
      clear: createSkyDomeTexture('clear'),
      monsoon: createSkyDomeTexture('monsoon'),
      fog: createSkyDomeTexture('fog'),
      night: createSkyDomeTexture('night'),
    };
    const skyMat = new THREE.MeshBasicMaterial({
      map: skyTextures[stateRef.current.weather],
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(210, 24, 16), skyMat);
    scene.add(skyDome);

    // Three-Point Automotive Studio & Perception Lighting Rig
    const hemi = new THREE.HemisphereLight(
      initialPreset.hemiSky,
      initialPreset.hemiGround,
      initialPreset.hemiIntensity
    );
    scene.add(hemi);

    const sunLight = new THREE.DirectionalLight(initialPreset.sunColor, initialPreset.sunIntensity);
    sunLight.position.set(20, 32, 16);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.left = -22;
    sunLight.shadow.camera.right = 22;
    sunLight.shadow.camera.top = 24;
    sunLight.shadow.camera.bottom = -24;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 90;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0xc2dcf5, 0.55);
    rimLight.position.set(-22, 18, -28);
    scene.add(rimLight);

    // 1. Realistic Sunlit Urban Concrete & Stone Ground Plane (Zero sci-fi grid)
    const vergeTex = createVergeGroundTexture(maxAniso);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: vergeTex,
      roughness: 0.92,
      metalness: 0.03,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(340, 340), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.03;
    ground.receiveShadow = true;
    scene.add(ground);

    // 2. Weathered Indian Bitumen Multi-Lane Avenue Surface (PBR albedo, roughness & aggregate bump)
    const asphalt = createIndianAsphaltTextures(maxAniso);
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: asphalt.map,
      roughnessMap: asphalt.roughnessMap,
      bumpMap: asphalt.bumpMap,
      bumpScale: 0.028,
      roughness: initialPreset.asphaltRoughness,
      metalness: 0.08,
    });
    const roadSurface = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 160), roadMat);
    roadSurface.rotation.x = -Math.PI / 2;
    roadSurface.position.set(0, 0.0, -52);
    roadSurface.receiveShadow = true;
    scene.add(roadSurface);

    // Authentic Indian Interlocking Footpath Pavers + Weathered Kerbstones
    const kerbTex = createKerbsTexture(maxAniso);
    const sidewalkTex = createSidewalkPaverTexture(maxAniso);
    const kerbMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: kerbTex, roughness: 0.85 });
    const sidewalkMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: sidewalkTex,
      roughness: 0.9,
      metalness: 0.02,
    });

    [-6.05, 6.05].forEach((kx) => {
      const kerb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 160), kerbMat);
      kerb.position.set(kx, 0.06, -52);
      kerb.receiveShadow = true;
      scene.add(kerb);
    });
    [-7.65, 7.65].forEach((sx) => {
      const walk = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.12, 160), sidewalkMat);
      walk.position.set(sx, 0.04, -52);
      walk.receiveShadow = true;
      scene.add(walk);
    });

    // Crisp Painted Indian Road Markings (Double-amber center/edge + crisp white lane dashes)
    const addPaintedLine = (xPos: number, colorHex: number, w: number) => {
      const mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.72,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(w, 160), mat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(xPos, 0.012, -52);
      scene.add(strip);
    };
    addPaintedLine(-5.46, 0xeab308, 0.1);
    addPaintedLine(-5.24, 0xeab308, 0.1);
    addPaintedLine(5.46, 0xf1f5f9, 0.11);

    const dashGeo = new THREE.PlaneGeometry(0.14, 2.5);
    dashGeo.rotateX(-Math.PI / 2);
    const dashMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const dashSegments: THREE.Mesh[] = [];
    for (let z = 20; z >= -116; z -= 6) {
      [-1.8, 1.8].forEach((lx) => {
        const d = new THREE.Mesh(dashGeo, dashMat);
        d.position.set(lx, 0.014, z);
        d.userData.baseZ = z;
        scene.add(d);
        dashSegments.push(d);
      });
    }

    // Junction Zebra Crosswalk Bar Strip
    const crosswalkGroup = new THREE.Group();
    crosswalkGroup.position.set(0, 0.015, -48);
    crosswalkGroup.userData.baseZ = -48;
    for (let bx = -4.6; bx <= 4.6; bx += 0.92) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 2.6), dashMat);
      bar.rotation.x = -Math.PI / 2;
      bar.position.x = bx;
      crosswalkGroup.add(bar);
    }
    scene.add(crosswalkGroup);

    // Distant horizon skyline group (ONLY visible when genuine real map buildings exist in corridor)
    const skylineGroup = new THREE.Group();
    const skylineMat = new THREE.MeshStandardMaterial({
      color: initialPreset.skylineColor,
      roughness: 0.92,
      metalness: 0.05,
    });
    const skylineSpecs: Array<[number, number, number]> = [
      [-62, 30, 16],
      [-44, 42, 14],
      [-28, 25, 13],
      [-12, 34, 11],
      [14, 38, 13],
      [30, 28, 14],
      [46, 44, 15],
      [64, 26, 16],
    ];
    skylineSpecs.forEach(([sx, sh, sw]) => {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, 10), skylineMat);
      tower.position.set(sx, sh / 2, -142);
      skylineGroup.add(tower);
    });
    skylineGroup.visible = false;
    scene.add(skylineGroup);

    const shadowTex = createContactShadowTexture();
    const foliageTex = createTreeFoliageTexture();
    const barkTex = createBarkTexture();

    // Scrolling Galvanized Streetlights + Grounded Multi-Part Botanical Avenue Trees + NHAI Overhead Gantry
    const scrollingProps: Array<{ obj: THREE.Object3D; baseZ: number; kind: 'light' | 'tree' | 'gantry' }> = [];
    const registerScrollProp = (obj: THREE.Object3D, baseZ: number, kind: 'light' | 'tree' | 'gantry') => {
      obj.position.z = baseZ;
      scene.add(obj);
      scrollingProps.push({ obj, baseZ, kind });
    };

    const facadeByArchetype: Record<BuildingArchetype, THREE.CanvasTexture> = {
      apartment: createIndianBuildingFacadeTexture('warm_apartment', maxAniso),
      it_tower: createIndianBuildingFacadeTexture('modern_glass', maxAniso),
      mall_plaza: createIndianBuildingFacadeTexture('commercial_plaza', maxAniso),
      heritage: createIndianBuildingFacadeTexture('heritage_sandstone', maxAniso),
      hospital_civic: createIndianBuildingFacadeTexture('hospital_civic', maxAniso),
      shop_complex: createIndianBuildingFacadeTexture('bazaar_shopfront', maxAniso),
    };
    const facadePool = Object.values(facadeByArchetype);

    for (let idx = 0; idx < 6; idx++) {
      const bz = 14 - idx * 24;

      const slLeft = createIndianStreetlight(-1, stateRef.current.weather === 'night');
      slLeft.position.set(-6.55, 0, bz);
      registerScrollProp(slLeft, bz, 'light');

      const slRight = createIndianStreetlight(1, stateRef.current.weather === 'night');
      slRight.position.set(6.55, 0, bz - 12);
      registerScrollProp(slRight, bz - 12, 'light');

      const treeLeft = createRealisticAvenueTree(idx * 2 + 1, shadowTex, foliageTex, barkTex);
      treeLeft.position.set(-8.25, 0.08, bz - 12);
      registerScrollProp(treeLeft, bz - 12, 'tree');

      const treeRight = createRealisticAvenueTree(idx * 2 + 4, shadowTex, foliageTex, barkTex);
      treeRight.position.set(8.25, 0.08, bz);
      registerScrollProp(treeRight, bz, 'tree');
    }

    // Genuine-Only 3D Buildings Group — NEVER spawns fake fallback buildings when none exist nearby!
    const buildingsGroup = new THREE.Group();
    scene.add(buildingsGroup);
    let scrollingBuildings: Array<{
      obj: THREE.Object3D;
      baseZ: number;
      placeId?: string;
      geoSynced?: boolean;
    }> = [];
    let dynamicSignTextures: THREE.CanvasTexture[] = [];
    let lastBuildingsSig = '';

    const rebuildBuildings = (
      nearby: NearbyMapBuilding[],
      tracked: TrackedMapBuilding[],
      worldMode: WorldRenderMode
    ) => {
      while (buildingsGroup.children.length > 0) {
        buildingsGroup.remove(buildingsGroup.children[0]);
      }
      dynamicSignTextures.forEach((t) => t.dispose());
      dynamicSignTextures = [];
      scrollingBuildings = [];

      // In live_objects_only mode or when no genuine OpenStreetMap buildings exist, render ZERO synthetic buildings!
      if (worldMode === 'live_objects_only') {
        skylineGroup.visible = false;
        return;
      }

      const realCount = tracked.length > 0 ? tracked.length : nearby.length;
      if (realCount === 0) {
        skylineGroup.visible = false;
        return;
      }

      skylineGroup.visible = realCount >= 4;

      // 1:1 Geo-Synced Building Placement when live tracked map coordinates exist
      if (tracked.length > 0) {
        tracked.slice(0, 12).forEach((tb, idx) => {
          const archetype: BuildingArchetype = tb.archetype;
          const sideSign: -1 | 1 = tb.side === 'left' ? -1 : 1;
          const signTexForBuilding = createBuildingSignboardTexture(
            tb.name,
            ARCHETYPE_ACCENT_HEX[archetype],
            maxAniso
          );
          dynamicSignTextures.push(signTexForBuilding);

          const bGroup = createIndianBuildingGroup({
            archetype,
            sideSign,
            seed: idx * 3 + tb.name.length,
            facadeTexture: facadeByArchetype[archetype],
            signTexture: signTexForBuilding,
            shadowTex,
          });
          const lateralDist = Math.max(15.5, Math.min(28, Math.abs(tb.lateralMeters) * 0.32 + 15.5));
          const mappedZ = Math.max(-118, Math.min(24, -tb.alongTrackMeters * 0.55));
          bGroup.position.set(sideSign * lateralDist, 0, mappedZ);
          buildingsGroup.add(bGroup);
          scrollingBuildings.push({
            obj: bGroup,
            baseZ: mappedZ,
            placeId: tb.placeId,
            geoSynced: true,
          });
        });
        return;
      }

      const leftPool = nearby.filter((_, i) => i % 2 === 0);
      const rightPool = nearby.filter((_, i) => i % 2 === 1);

      let leftIdx = 0;
      let rightIdx = 0;

      for (let idx = 0; idx < 6; idx++) {
        const bz = 14 - idx * 24;
        ([-1, 1] as const).forEach((sideSign, sIdx) => {
          const mapPlace =
            sideSign === -1
              ? leftPool[leftIdx++] ?? null
              : rightPool[rightIdx++] ?? null;
          if (!mapPlace) return;

          const archetype: BuildingArchetype = mapPlace.archetype;
          const signTexForBuilding = createBuildingSignboardTexture(
            mapPlace.name,
            ARCHETYPE_ACCENT_HEX[archetype],
            maxAniso
          );
          dynamicSignTextures.push(signTexForBuilding);

          const bGroup = createIndianBuildingGroup({
            archetype,
            sideSign,
            seed: idx * 3 + sIdx + mapPlace.name.length,
            facadeTexture: facadeByArchetype[archetype],
            signTexture: signTexForBuilding,
            shadowTex,
          });
          const baseZ = bz - sIdx * 10;
          const lateralDist =
            archetype === 'mall_plaza' || archetype === 'hospital_civic'
              ? 18.0
              : 16.4 + (idx % 2) * 1.4;
          bGroup.position.set(sideSign * lateralDist, 0, baseZ);
          buildingsGroup.add(bGroup);
          scrollingBuildings.push({ obj: bGroup, baseZ });
        });
      }
    };

    const initialNearby = stateRef.current.nearbyBuildings ?? [];
    const initialTracked = stateRef.current.passByState?.trackedBuildings ?? [];
    const initialWorldMode: WorldRenderMode = stateRef.current.worldMode ?? 'auto_real';
    lastBuildingsSig = `${initialWorldMode}|${(initialTracked.length > 0 ? initialTracked : initialNearby)
      .slice(0, 12)
      .map((b) => `${b.placeId}:${b.archetype}`)
      .join('|')}`;
    rebuildBuildings(initialNearby, initialTracked, initialWorldMode);

    // Authentic Dark-Reflective NHAI Overhead Highway Gantry (synced to real OpenStreetMap road name)
    let signTex = createHighwaySignTexture('TESLA360 · STANDBY', 'LOCAL PERCEPTION STAGE', maxAniso);
    let lastGantryLabel = 'TESLA360 · STANDBY|LOCAL PERCEPTION STAGE';
    const gantry = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x7a8594, metalness: 0.72, roughness: 0.34 });
    [-6.1, 6.1].forEach((px) => {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 9.2, 8), poleMat);
      mast.position.set(px, 4.6, 0);
      gantry.add(mast);
    });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.26, 0.26), poleMat);
    beam.position.set(0, 8.8, 0);
    const boardMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: signTex, roughness: 0.42, metalness: 0.14 });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 2.0), boardMat);
    board.position.set(0, 8.7, 0.16);
    gantry.add(beam, board);
    registerScrollProp(gantry, -64, 'gantry');

    // Dynamic Tesla Blue S-Curve Lane Guidance Path Ribbon
    const buildRibbonGeometry = (shiftX: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 16; i++) {
        const t = i / 15;
        const z = -2.6 - t * 34;
        const ease = t < 0.15 ? 0 : Math.min(1, (t - 0.15) / 0.55);
        const s = ease * ease * (3 - 2 * ease);
        pts.push(new THREE.Vector3(shiftX * s, 0.038, z));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      return new THREE.TubeGeometry(curve, 28, 0.2, 6, false);
    };

    let lastRibbonShiftKey = '0';
    const ribbonMat = new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.78,
    });
    const fsdRibbon = new THREE.Mesh(buildRibbonGeometry(0), ribbonMat);
    scene.add(fsdRibbon);

    // Parking Assist Ultrasonic Bays + Sonar Arcs
    const parkingGroup = new THREE.Group();
    parkingGroup.visible = false;
    scene.add(parkingGroup);

    const bayGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(2.6, 0.06, 5.2));
    const bayLeft = new THREE.LineSegments(
      bayGeo,
      new THREE.LineBasicMaterial({ color: 0x10b981 })
    );
    bayLeft.position.set(-3.6, 0.04, 1.2);
    const bayRight = new THREE.LineSegments(
      bayGeo,
      new THREE.LineBasicMaterial({ color: 0x38bdf8 })
    );
    bayRight.position.set(3.6, 0.04, 1.2);
    const sonarRing = new THREE.Mesh(
      new THREE.RingGeometry(2.8, 2.96, 36),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
      })
    );
    sonarRing.rotation.x = -Math.PI / 2;
    sonarRing.position.y = 0.03;
    parkingGroup.add(bayLeft, bayRight, sonarRing);

    // Ego Vehicle (headlight beam opacity adapts to weather lighting)
    const ego = createTeslaEgoVehicle(shadowTex);
    (ego.headlightBeam.material as THREE.MeshBasicMaterial).opacity = initialPreset.headlightOpacity;
    scene.add(ego.group);

    // Dynamic Perception Objects Pool
    const actorPool = new Map<string, { key: string; mesh: THREE.Group }>();
    const actorsGroup = new THREE.Group();
    scene.add(actorsGroup);

    // Interactive Drag-to-Orbit & Wheel-to-Zoom 360° Camera Movement on Main 3D Screen
    let pointerActive = false;
    let lastPtrX = 0;
    let lastPtrY = 0;
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      pointerActive = true;
      lastPtrX = e.clientX;
      lastPtrY = e.clientY;
      setIsDraggingOrbit(true);
      try {
        renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        // ignore capture errors
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!pointerActive) return;
      const dx = e.clientX - lastPtrX;
      const dy = e.clientY - lastPtrY;
      lastPtrX = e.clientX;
      lastPtrY = e.clientY;
      orbitRef.current.yaw = Math.max(-2.2, Math.min(2.2, orbitRef.current.yaw - dx * 0.0075));
      orbitRef.current.pitch = Math.max(-0.22, Math.min(0.68, orbitRef.current.pitch + dy * 0.0055));
      setIsOrbited(true);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!pointerActive) return;
      pointerActive = false;
      setIsDraggingOrbit(false);
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 1.07 : 0.93;
      orbitRef.current.zoom = Math.max(0.65, Math.min(1.85, orbitRef.current.zoom * factor));
      setIsOrbited(true);
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w < 8 || h < 8) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.render(scene, camera);
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let disposed = false;
    let prevTime = performance.now();
    let totalDistanceM = 0;
    let lastAppliedWeather: WeatherCondition = stateRef.current.weather;

    const afterDraw = (cb: () => void) => {
      if (disposed) return;
      if (!isSoftwareGl) {
        frameId = requestAnimationFrame(cb);
        return;
      }
      const gl = renderer.getContext();
      if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl.flush();
          const poll = () => {
            if (disposed) {
              gl.deleteSync(sync);
              return;
            }
            if (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED) {
              frameId = window.setTimeout(poll, 16);
              return;
            }
            gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          };
          frameId = window.setTimeout(poll, 16);
          return;
        }
      }
      frameId = window.setTimeout(cb, 120);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0.005, (now - prevTime) / 1000));
      prevTime = now;

      const cur = stateRef.current;

      if (cur.weather !== lastAppliedWeather) {
        const p = WEATHER_LIGHTING[cur.weather];
        skyMat.map = skyTextures[cur.weather];
        skyMat.needsUpdate = true;
        scene.fog = new THREE.Fog(p.fogColor, p.fogNear, p.fogFar);
        hemi.color.setHex(p.hemiSky);
        hemi.groundColor.setHex(p.hemiGround);
        hemi.intensity = p.hemiIntensity;
        sunLight.color.setHex(p.sunColor);
        sunLight.intensity = p.sunIntensity;
        roadMat.roughness = p.asphaltRoughness;
        skylineMat.color.setHex(p.skylineColor);
        renderer.toneMappingExposure = p.exposure;
        (ego.headlightBeam.material as THREE.MeshBasicMaterial).opacity = p.headlightOpacity;
        lastAppliedWeather = cur.weather;
      }

      const curNearby = cur.nearbyBuildings ?? [];
      const curTracked = cur.passByState?.trackedBuildings ?? [];
      const activeWorldMode: WorldRenderMode = cur.worldMode ?? 'auto_real';
      const nextBuildingsSig = `${activeWorldMode}|${(curTracked.length > 0 ? curTracked : curNearby)
        .slice(0, 12)
        .map((b) => `${b.placeId}:${b.archetype}`)
        .join('|')}`;
      if (nextBuildingsSig !== lastBuildingsSig) {
        lastBuildingsSig = nextBuildingsSig;
        rebuildBuildings(curNearby, curTracked, activeWorldMode);
      }

      const hideDecor = activeWorldMode === 'live_objects_only';
      const hasRealRoadContext = Boolean(cur.passByState?.currentRoadName || cur.liveRoadContext?.roadName);
      scrollingProps.forEach((item) => {
        if (item.kind === 'tree') {
          item.obj.visible = !hideDecor;
        } else if (item.kind === 'gantry') {
          item.obj.visible = !hideDecor && hasRealRoadContext;
        } else {
          item.obj.visible = !hideDecor;
        }
      });

      const activeRoadLabel =
        cur.passByState?.currentRoadName ??
        cur.liveRoadContext?.roadName ??
        'TESLA360 · STANDBY';
      const liveRoadTitle = activeRoadLabel.toUpperCase().slice(0, 22);
      const liveRoadSub = (
        cur.passByState?.passingNowBuilding
          ? `PASSING: ${cur.passByState.passingNowBuilding.name}`
          : cur.liveRoadContext?.city
          ? `${cur.liveRoadContext.city} · OSM CORRIDOR`
          : 'LOCAL PERCEPTION STAGE'
      )
        .toUpperCase()
        .slice(0, 26);
      const nextGantryKey = `${liveRoadTitle}|${liveRoadSub}`;
      if (nextGantryKey !== lastGantryLabel) {
        lastGantryLabel = nextGantryKey;
        const nextTex = createHighwaySignTexture(liveRoadTitle, liveRoadSub, maxAniso);
        boardMat.map = nextTex;
        boardMat.needsUpdate = true;
        signTex.dispose();
        signTex = nextTex;
      }

      const activeSpeedMps =
        cur.drivingState === 'stop_and_wait' ? 0 : (Math.max(0, cur.speedKmh) * 1000) / 3600;
      totalDistanceM += activeSpeedMps * dt;

      const texLoopOffset = (totalDistanceM / 11.4) % 1;
      asphalt.map.offset.y = -texLoopOffset;
      asphalt.roughnessMap.offset.y = -texLoopOffset;
      asphalt.bumpMap.offset.y = -texLoopOffset;
      sidewalkTex.offset.y = -(totalDistanceM / 6.2) % 1;
      vergeTex.offset.y = -(totalDistanceM / 15.5) % 1;
      kerbTex.offset.x = (totalDistanceM / 4.4) % 1;

      const wrapZ = (baseZ: number) => {
        const shifted = baseZ + totalDistanceM;
        const wrapped = ((shifted - 24) % CHUNK_WRAP_SPAN + CHUNK_WRAP_SPAN) % CHUNK_WRAP_SPAN;
        return 24 - (CHUNK_WRAP_SPAN - wrapped);
      };

      dashSegments.forEach((d) => {
        d.position.z = wrapZ(d.userData.baseZ as number);
      });

      const crossingPed = cur.objects.find((o) => o.className === 'pedestrian' && o.crossingRoad);
      if (crossingPed) {
        const targetCrosswalkZ = -Math.min(72, Math.max(4.5, crossingPed.distanceMeters * 0.9));
        crosswalkGroup.position.z = THREE.MathUtils.damp(crosswalkGroup.position.z, targetCrosswalkZ, 8, dt);
      } else {
        crosswalkGroup.position.z = wrapZ(crosswalkGroup.userData.baseZ as number);
      }

      scrollingProps.forEach((item) => {
        item.obj.position.z = wrapZ(item.baseZ);
      });
      const trackedById = new Map(curTracked.map((tb) => [tb.placeId, tb]));
      scrollingBuildings.forEach((item) => {
        if (item.geoSynced && item.placeId) {
          const live = trackedById.get(item.placeId);
          if (live) {
            const targetZ = Math.max(-118, Math.min(24, -live.alongTrackMeters * 0.55));
            const sideSign = live.side === 'left' ? -1 : 1;
            const targetX = sideSign * Math.max(15.5, Math.min(28, Math.abs(live.lateralMeters) * 0.32 + 15.5));
            item.obj.position.z = THREE.MathUtils.damp(item.obj.position.z, targetZ, 7, dt);
            item.obj.position.x = THREE.MathUtils.damp(item.obj.position.x, targetX, 7, dt);
            item.obj.visible = live.alongTrackMeters > -45 && live.alongTrackMeters < 220;
          }
        } else {
          item.obj.position.z = wrapZ(item.baseZ);
        }
      });

      ego.wheels.forEach((w) => {
        w.rotation.x -= activeSpeedMps * dt * 2.2;
      });
      ego.brakeLights.forEach((bl) => {
        (bl.material as THREE.MeshStandardMaterial).emissiveIntensity =
          cur.drivingState === 'stop_and_wait' ||
          cur.speedKmh < 2 ||
          cur.acceleration.state === 'braking'
            ? 3.4
            : 0.85;
      });

      const blinkOn = Math.sin(now * 0.009) > 0;
      const adv = cur.laneChangeAdvisory;
      (ego.leftSignal.material as THREE.MeshStandardMaterial).emissiveIntensity =
        adv.status === 'advising_left' && blinkOn ? 3.4 : 0;
      (ego.rightSignal.material as THREE.MeshStandardMaterial).emissiveIntensity =
        adv.status === 'advising_right' && blinkOn ? 3.4 : 0;

      let targetShiftX = 0;
      let ribbonHex = 0x3b82f6;
      if (adv.status === 'advising_left') {
        targetShiftX = -3.6;
        ribbonHex = 0x38bdf8;
      } else if (adv.status === 'advising_right') {
        targetShiftX = 3.6;
        ribbonHex = 0x38bdf8;
      } else if (adv.status === 'blocked_left') {
        targetShiftX = -1.15;
        ribbonHex = 0xef4444;
      } else if (adv.status === 'blocked_right') {
        targetShiftX = 1.15;
        ribbonHex = 0xef4444;
      } else if (cur.pedestrianCrossingActive) {
        ribbonHex = 0xf43f5e;
      }

      const nextShiftKey = `${targetShiftX.toFixed(2)}`;
      if (nextShiftKey !== lastRibbonShiftKey) {
        fsdRibbon.geometry.dispose();
        fsdRibbon.geometry = buildRibbonGeometry(targetShiftX);
        lastRibbonShiftKey = nextShiftKey;
      }
      ribbonMat.color.setHex(ribbonHex);

      parkingGroup.visible = cur.parkingMode;
      fsdRibbon.visible = !cur.parkingMode && cur.drivingState !== 'stop_and_wait';

      const leadId =
        cur.objects
          .filter(
            (o) =>
              o.laneIndex === 0 &&
              ['car', 'motorcycle', 'bicycle', 'bus', 'truck'].includes(o.className)
          )
          .sort((a, b) => a.distanceMeters - b.distanceMeters)[0]?.id ?? null;

      const seenIds = new Set<string>();
      cur.objects.forEach((obj) => {
        seenIds.add(obj.id);
        const isLead = obj.id === leadId;
        const sigKey = `${obj.className}:${isLead}:${obj.riskLevel}:${obj.wrongSide}:${obj.aggressiveWeave}:${obj.signalState ?? 'green'}:${Boolean(obj.crossingRoad)}:${obj.appearanceSeed ?? 0}:${obj.rawObjectLabel ?? ''}`;
        const targetX =
          typeof obj.lateralMeters === 'number'
            ? obj.lateralMeters
            : LANE_X[obj.laneIndex + 1] ?? 0;
        const targetZ =
          obj.cameraSlot === 'rear'
            ? Math.min(26, obj.distanceMeters * 0.75)
            : -Math.min(72, Math.max(4.5, obj.distanceMeters * 0.9));

        let entry = actorPool.get(obj.id);
        if (!entry || entry.key !== sigKey) {
          const prevPos = entry ? entry.mesh.position.clone() : null;
          if (entry) actorsGroup.remove(entry.mesh);
          const mesh = createPerceptionActorGroup(
            {
              className: obj.className,
              isLeadInLane: isLead,
              riskLevel: obj.riskLevel,
              wrongSide: obj.wrongSide,
              aggressiveWeave: obj.aggressiveWeave,
              signalState: obj.signalState,
              crossingRoad: obj.crossingRoad,
              appearanceSeed: obj.appearanceSeed,
              label: obj.label,
              rawObjectLabel: obj.rawObjectLabel,
            },
            shadowTex
          );
          if (prevPos) {
            mesh.position.copy(prevPos);
          } else {
            mesh.position.set(targetX, 0, targetZ);
          }
          actorsGroup.add(mesh);
          entry = { key: sigKey, mesh };
          actorPool.set(obj.id, entry);
        } else {
          entry.mesh.position.x = THREE.MathUtils.damp(entry.mesh.position.x, targetX, 8, dt);
          entry.mesh.position.z = THREE.MathUtils.damp(entry.mesh.position.z, targetZ, 8, dt);
        }

        if (obj.className === 'pedestrian' && obj.crossingRoad) {
          entry.mesh.rotation.y = (obj.crossingDirection ?? 1) > 0 ? -Math.PI / 2 : Math.PI / 2;

          const stride = Math.sin(now * 0.0085 + (obj.appearanceSeed ?? 0) * 1.7) * 0.56;
          const leftLeg = entry.mesh.userData.leftLegPivot as THREE.Object3D | undefined;
          const rightLeg = entry.mesh.userData.rightLegPivot as THREE.Object3D | undefined;
          const leftArm = entry.mesh.userData.leftArmPivot as THREE.Object3D | undefined;
          const rightArm = entry.mesh.userData.rightArmPivot as THREE.Object3D | undefined;
          const yieldRing = entry.mesh.userData.yieldRing as THREE.Mesh | undefined;
          if (leftLeg && rightLeg) {
            leftLeg.rotation.x = stride;
            rightLeg.rotation.x = -stride;
          }
          if (leftArm && rightArm) {
            leftArm.rotation.x = -stride * 0.72;
            rightArm.rotation.x = stride * 0.72;
          }
          if (yieldRing) {
            const pulse = 1 + Math.sin(now * 0.0065) * 0.08;
            yieldRing.scale.set(pulse, pulse, 1);
          }
        } else if (obj.wrongSide) {
          entry.mesh.rotation.y = Math.PI;
        } else if (obj.aggressiveWeave) {
          entry.mesh.rotation.y = Math.sin(now * 0.008) * 0.14;
        } else {
          entry.mesh.rotation.y = 0;
        }
      });

      for (const [id, entry] of actorPool.entries()) {
        if (!seenIds.has(id)) {
          actorsGroup.remove(entry.mesh);
          actorPool.delete(id);
        }
      }

      const orb = orbitRef.current;
      if (cur.parkingMode) {
        _camTarget.set(0, 14, 11.5);
        _lookTarget.set(0, 0, -1.5);
      } else if (cur.cameraViewMode === 'overhead') {
        _camTarget.set(0, 21 * orb.zoom, 14 * orb.zoom);
        _lookTarget.set(0, 0, -14);
      } else {
        const elev = Math.max(0, Math.min(100, cur.cameraElevationPct ?? 28)) / 100;
        const baseRadius = (9.4 + elev * 6.4) * orb.zoom;
        const baseY = (3.2 + elev * 7.2 + orb.pitch * 11) * orb.zoom;
        const clampedY = Math.max(1.7, Math.min(28, baseY));
        const sinY = Math.sin(orb.yaw);
        const cosY = Math.cos(orb.yaw);
        _camTarget.set(sinY * baseRadius, clampedY, cosY * baseRadius);
        const lookY = 1.9 - elev * 1.1;
        _lookTarget.set(0, lookY, Math.abs(orb.yaw) > 0.15 ? -6 : -28);
      }

      camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTarget.x, 7, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTarget.y, 7, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTarget.z, 7, dt);
      camera.lookAt(_lookTarget);

      renderer.render(scene, camera);
      afterDraw(tick);
    };

    afterDraw(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      Object.values(skyTextures).forEach((t) => t.dispose());
      asphalt.map.dispose();
      asphalt.roughnessMap.dispose();
      asphalt.bumpMap.dispose();
      sidewalkTex.dispose();
      vergeTex.dispose();
      kerbTex.dispose();
      foliageTex.dispose();
      barkTex.dispose();
      facadePool.forEach((f) => f.dispose());
      dynamicSignTextures.forEach((t) => t.dispose());
      signTex.dispose();
      shadowTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (webglError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#0B0D11] text-slate-300 p-6 text-center">
        <p className="font-display text-base font-semibold text-white">3D Reality View Unavailable</p>
        <p className="text-xs text-slate-400 mt-1 max-w-sm">
          WebGL context is paused. Live India Maps navigation and camera alerts remain active.
        </p>
      </div>
    );
  }

  const adv = props.laneChangeAdvisory;
  const fsdWheelActive = props.drivingState === 'driving_active';
  const td = props.trafficDensity;
  const accel = props.acceleration;

  const hudSpeedClasses =
    props.drivingState === 'stop_and_wait'
      ? {
          wrap: 'border-amber-400/80 bg-[#0B0F18]/92 cockpit-pulse-hold',
          num: 'text-amber-300',
          label: 'text-amber-300',
        }
      : accel.state === 'accelerating'
      ? {
          wrap: 'border-emerald-400/85 bg-[#0B0F18]/92 cockpit-pulse-accel',
          num: 'text-emerald-300',
          label: 'text-emerald-300',
        }
      : accel.state === 'braking'
      ? {
          wrap: 'border-rose-500/90 bg-[#0B0F18]/92 cockpit-pulse-brake',
          num: 'text-rose-300',
          label: 'text-rose-300',
        }
      : accel.state === 'cruising'
      ? {
          wrap: 'border-sky-400/80 bg-[#0B0F18]/92 cockpit-pulse-cruise',
          num: 'text-sky-200',
          label: 'text-sky-300',
        }
      : {
          wrap: 'border-[#232A38] bg-[#0B0F18]/92',
          num: 'text-white',
          label: 'text-slate-400',
        };

  return (
    <div className="relative w-full h-full bg-[#0B0D11] select-none overflow-hidden">
      <div
        ref={mountRef}
        data-testid="reality-view-3d"
        className={`w-full h-full ${isDraggingOrbit ? 'cursor-grabbing' : 'cursor-grab'}`}
        title="Drag to rotate 360° · Scroll to zoom"
        aria-label="Tesla360 interactive 3D real-world perception view — drag to move camera 360 degrees"
      />

      {/* Top-Left Tesla FSD Instrument Stack (Speed HUD + High-Priority Signal/Crossing Alert) */}
      <div className="absolute top-3 left-3 z-20 flex flex-col items-start gap-2 max-w-[70%] sm:max-w-xs pointer-events-none">
        <div
          className={`w-full border rounded-xl px-3.5 py-2.5 transition-colors duration-300 ${hudSpeedClasses.wrap}`}
          data-testid="hud-speed-panel"
          data-accel-state={accel.state}
        >
          <div className="flex items-center gap-3">
            <div className="flex items-baseline gap-1">
              <span
                className={`font-display text-2xl sm:text-3xl font-bold font-mono-tabular leading-none transition-colors duration-300 ${hudSpeedClasses.num}`}
              >
                {props.speedKmh}
              </span>
              <span className="text-[10px] font-medium text-slate-400">km/h</span>
            </div>

            <div
              className={`w-7 h-7 rounded-full border-2 flex items-center justify-center shrink-0 ${
                fsdWheelActive
                  ? 'border-[#3B82F6] bg-[#1E3A8A]/45 text-[#60A5FA]'
                  : props.drivingState === 'stop_and_wait'
                  ? 'border-amber-500 bg-amber-950/60 text-amber-300'
                  : 'border-slate-600 bg-slate-900/60 text-slate-400'
              }`}
              aria-label={fsdWheelActive ? 'FSD Supervised Active' : 'FSD Standby'}
            >
              <CircleDot className="w-4 h-4" aria-hidden="true" />
            </div>

            <div className="w-7 h-7 rounded-full border-2 border-[#EF4444] bg-white text-[#0B0D11] flex items-center justify-center font-mono-tabular text-[10px] font-bold shrink-0">
              {props.advisoryMaxKmh}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 mt-1.5">
            <div className="text-[11px] font-semibold text-white truncate">
              {props.parkingMode
                ? '360° Parking Assist'
                : props.visionSource === 'fastapi_cv'
                ? 'Live OpenCV Backend · FSD'
                : props.visionSource === 'local_ai_hybrid'
                ? 'Live Local Neural AI · FSD'
                : props.visionSource === 'browser_cv'
                ? 'Live Optical CV · FSD'
                : 'FSD (Supervised) · Standby'}
            </div>
            <span className={`text-[10px] font-mono-tabular font-semibold shrink-0 ${hudSpeedClasses.label}`}>
              {accel.label}
            </span>
          </div>

          <div className="flex items-center gap-2 text-[10px] mt-0.5 truncate">
            <span
              className={
                td.level === 'heavy'
                  ? 'text-red-400 font-semibold'
                  : td.level === 'medium'
                  ? 'text-amber-300 font-semibold'
                  : 'text-emerald-400 font-semibold'
              }
            >
              Traffic: {td.level.toUpperCase()}
            </span>
            <span className="text-slate-400 inline-flex items-center gap-1">
              <Users className="w-3 h-3" aria-hidden="true" />
              {td.nearbyVehiclesCount}v · {td.nearbyPedestriansCount}p
            </span>
            {props.routeSummary && (
              <span className="text-slate-400">· {formatDistanceKm(props.routeSummary.distanceMeters)}</span>
            )}
          </div>
        </div>

        {(props.signalState === 'off' || props.pedestrianCrossingActive) && (
          <div
            role="alert"
            data-testid="hud-crossing-signal-alert"
            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 ${
              props.pedestrianCrossingActive
                ? 'bg-rose-950/92 border-rose-500 text-rose-100 cockpit-pulse-brake'
                : 'bg-amber-950/92 border-amber-500 text-amber-100 cockpit-pulse-hold'
            }`}
          >
            {props.pedestrianCrossingActive ? (
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
            )}
            <span className="leading-tight">
              {props.signalState === 'off' && props.pedestrianCrossingActive
                ? 'SIGNAL OFF · PEDESTRIAN CROSSING'
                : props.pedestrianCrossingActive
                ? 'PEDESTRIAN CROSSING · YIELD'
                : 'SIGNAL OFF · UNCONTROLLED JUNCTION'}
            </span>
          </div>
        )}
      </div>

      {/* Blind-Spot Side Warning Bars */}
      {props.blindSpotLeftBlocked && (
        <div
          aria-label="Left blind spot occupied"
          className="absolute left-0 top-1/3 bottom-1/3 w-1.5 bg-amber-500 z-10 pointer-events-none"
        />
      )}
      {props.blindSpotRightBlocked && (
        <div
          aria-label="Right blind spot occupied"
          className="absolute right-0 top-1/3 bottom-1/3 w-1.5 bg-amber-500 z-10 pointer-events-none"
        />
      )}

      {/* Top-Right Compact Perspective, Real-World Mode Toggle & 360° Orbit Reset */}
      {!props.compactMini && (
      <div className="absolute top-3 right-3 z-10 flex flex-col items-end gap-1.5 max-w-[48%] sm:max-w-[260px]">
        <div className="flex flex-wrap items-center justify-end gap-1">
          {props.onSelectCameraAngle && (
            <div className="flex items-center gap-1 bg-[#0D1119]/92 border border-[#232A38] p-1 rounded-lg">
              {(['chase', 'overhead'] as const).map((angle) => (
                <button
                  key={angle}
                  type="button"
                  onClick={() => {
                    props.onSelectCameraAngle?.(angle);
                    resetOrbit();
                  }}
                  aria-pressed={props.cameraViewMode === angle}
                  className={`px-2 py-0.5 text-[10.5px] font-medium capitalize rounded transition-colors cursor-pointer ${
                    props.cameraViewMode === angle
                      ? 'bg-[#3B82F6] text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {angle}
                </button>
              ))}
            </div>
          )}

          {isOrbited && (
            <button
              type="button"
              onClick={resetOrbit}
              data-testid="reset-3d-orbit-btn"
              className="px-2 py-1 text-[10px] font-medium text-[#38BDF8] bg-[#0D1119]/92 border border-[#38BDF8]/50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
              <span>Reset 360°</span>
            </button>
          )}
        </div>

        {/* Real-World 3D Scene Filter: Never force fake buildings */}
        {props.onChangeWorldMode && (
          <div
            className="flex items-center gap-0.5 bg-[#0D1119]/92 border border-[#232A38] p-0.5 rounded-lg"
            data-testid="world-mode-switcher"
          >
            {(
              [
                { id: 'auto_real', label: 'Real Auto' },
                { id: 'live_objects_only', label: 'Objects Only' },
                { id: 'map_corridor', label: 'Map Bldgs' },
              ] as const
            ).map((wm) => {
              const active = (props.worldMode ?? 'auto_real') === wm.id;
              return (
                <button
                  key={wm.id}
                  type="button"
                  data-testid={`world-mode-${wm.id}`}
                  aria-pressed={active}
                  onClick={() => props.onChangeWorldMode?.(wm.id)}
                  className={`px-1.5 py-0.5 text-[10px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    active ? 'bg-[#1D4ED8] text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {wm.label}
                </button>
              );
            })}
          </div>
        )}

        {props.sceneContext && (
          <div
            className="bg-[#0B0F18]/90 border border-[#223046] rounded-lg px-2 py-1 text-right pointer-events-none"
            data-testid="scene-context-badge"
          >
            <div className="flex items-center justify-end gap-1 text-[10px] font-semibold text-emerald-300">
              <Move3d className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{props.sceneContext.label}</span>
            </div>
            <div className="text-[9px] text-slate-400 truncate">
              Drag view to rotate 360° · Zero fake bldgs
            </div>
          </div>
        )}

        {(props.passByState?.currentRoadName ||
          props.passByState?.passingNowBuilding ||
          props.passByState?.justPassedBuilding) && (
          <div
            className="w-full bg-[#0B0F18]/92 border border-[#233046] rounded-lg px-2.5 py-1.5 text-right pointer-events-none space-y-1"
            data-testid="reality-passby-hud"
          >
            {props.passByState?.currentRoadName && (
              <div className="min-w-0">
                <div className="flex items-center justify-end gap-1 text-[10px] font-semibold text-[#38BDF8]">
                  <Navigation className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{props.passByState.currentRoadName}</span>
                </div>
                {props.passByState.justPassedRoad && (
                  <div className="text-[9.5px] text-slate-400 truncate">
                    Passed: {props.passByState.justPassedRoad.roadName}
                  </div>
                )}
              </div>
            )}

            {props.passByState?.passingNowBuilding ? (
              <div className="pt-1 border-t border-[#1C2638] min-w-0">
                <div className="flex items-center justify-end gap-1 text-[10px] font-semibold text-emerald-300">
                  <Building2 className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    Passing: {props.passByState.passingNowBuilding.name}
                  </span>
                </div>
                <div className="text-[9.5px] font-mono-tabular text-slate-300">
                  {props.passByState.passingNowBuilding.side.toUpperCase()} ·{' '}
                  {props.passByState.passingNowBuilding.distanceMeters}m ·{' '}
                  {props.passByState.passingNowBuilding.categoryLabel}
                </div>
              </div>
            ) : props.passByState?.justPassedBuilding ? (
              <div className="pt-1 border-t border-[#1C2638] min-w-0">
                <div className="flex items-center justify-end gap-1 text-[10px] font-medium text-amber-200">
                  <Building2 className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    Passed: {props.passByState.justPassedBuilding.name}
                  </span>
                </div>
                <div className="text-[9.5px] font-mono-tabular text-slate-400">
                  {props.passByState.justPassedBuilding.side.toUpperCase()} ·{' '}
                  {props.passByState.justPassedBuilding.categoryLabel}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
      )}

      {/* Bottom-Left 360° Blind-Spot & Supervised Lane-Change Assist Bar */}
      {!props.compactMini && props.onRequestLaneChange && !props.parkingMode && (
        <div
          className="absolute bottom-3 left-3 z-10 max-w-[calc(100%-24px)] md:max-w-[calc(100%-178px)] bg-[#0D1119]/94 border border-[#232A38] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2"
          data-testid="lane-change-assist-dock"
        >
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-testid="lane-check-left"
                onClick={() => props.onRequestLaneChange?.('left')}
                aria-pressed={adv.requestedDirection === 'left'}
                className={`px-2 py-1 text-[11px] font-medium rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  adv.status === 'advising_left'
                    ? 'bg-[#2563EB] text-white'
                    : adv.status === 'blocked_left'
                    ? 'bg-red-950/90 border border-red-600 text-red-200'
                    : 'bg-[#171E2C] hover:bg-[#1F293D] text-slate-200'
                }`}
              >
                <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                <span>Left</span>
              </button>

              <button
                type="button"
                data-testid="lane-check-keep"
                onClick={() => props.onRequestLaneChange?.(null)}
                aria-pressed={adv.requestedDirection === null}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                  adv.requestedDirection === null
                    ? 'bg-[#1E293B] text-white border border-[#3B82F6]/60'
                    : 'bg-[#171E2C] hover:bg-[#1F293D] text-slate-300'
                }`}
              >
                Auto
              </button>

              <button
                type="button"
                data-testid="lane-check-right"
                onClick={() => props.onRequestLaneChange?.('right')}
                aria-pressed={adv.requestedDirection === 'right'}
                className={`px-2 py-1 text-[11px] font-medium rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  adv.status === 'advising_right'
                    ? 'bg-[#2563EB] text-white'
                    : adv.status === 'blocked_right'
                    ? 'bg-red-950/90 border border-red-600 text-red-200'
                    : 'bg-[#171E2C] hover:bg-[#1F293D] text-slate-200'
                }`}
              >
                <span>Right</span>
                <ArrowRight className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>

            <div className="min-w-0 flex items-center gap-1.5 text-[11px]">
              {(adv.status === 'blocked_left' || adv.status === 'blocked_right') && (
                <ShieldAlert className="w-3.5 h-3.5 text-red-400 shrink-0" aria-hidden="true" />
              )}
              <span
                className={`truncate font-medium ${
                  adv.status === 'blocked_left' || adv.status === 'blocked_right'
                    ? 'text-red-300'
                    : adv.status === 'advising_left' || adv.status === 'advising_right'
                    ? 'text-[#38BDF8]'
                    : 'text-slate-200'
                }`}
                data-testid="lane-change-headline"
              >
                {adv.headline}
              </span>
            </div>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-3 text-[10px] font-mono-tabular text-slate-400">
            <span className={adv.leftLaneClear ? 'text-emerald-400' : 'text-amber-300'}>
              L 360°: {adv.leftLaneClear ? 'Clear' : 'Blocked'}
            </span>
            <span className={adv.rightLaneClear ? 'text-emerald-400' : 'text-amber-300'}>
              R 360°: {adv.rightLaneClear ? 'Clear' : 'Blocked'}
            </span>
            <span className="text-slate-500">Supervised Advisory Only · Driver Steers</span>
          </div>
        </div>
      )}
    </div>
  );
};
