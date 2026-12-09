import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CircleDot,
  Navigation,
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
  TrackedMapBuilding,
  TrafficDensityStatus,
  TrafficSignalState,
  VisionEngineSource,
  WeatherCondition,
} from '../types/trip';
import {
  createBuildingSignboardTexture,
  createHighwaySignTexture,
  createIndianAsphaltTextures,
  createIndianBuildingFacadeTexture,
  createKerbsTexture,
  createSkyDomeTexture,
  createVergeGroundTexture,
} from '../three/proceduralTextures';
import {
  createContactShadowTexture,
  createIndianBuildingGroup,
  createIndianStreetlight,
  createPerceptionActorGroup,
  createTeslaEgoVehicle,
} from '../three/realityModels';
import { formatDistanceKm } from '../utils/tripEngine';

const LANE_X = [-3.6, 0, 3.6];
const CHUNK_WRAP_SPAN = 144; // -120 to +24

const ARCHETYPE_FALLBACK_ORDER: BuildingArchetype[] = [
  'it_tower',
  'shop_complex',
  'apartment',
  'heritage',
  'hospital_civic',
  'mall_plaza',
];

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
  blindSpotLeftBlocked: boolean;
  blindSpotRightBlocked: boolean;
  onSelectCameraAngle?: (mode: 'chase' | 'overhead') => void;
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
}

// Authentic dark Tesla FSD / Waymo automotive perception lighting calibrated to horizon fog
const WEATHER_LIGHTING: Record<WeatherCondition, WeatherLightingPreset> = {
  clear: {
    fogColor: 0x172235,
    fogNear: 46,
    fogFar: 155,
    hemiSky: 0x94b8e0,
    hemiGround: 0x161d29,
    hemiIntensity: 0.95,
    sunColor: 0xe6f0ff,
    sunIntensity: 1.95,
    asphaltRoughness: 0.78,
  },
  monsoon: {
    fogColor: 0x1d2a3d,
    fogNear: 34,
    fogFar: 128,
    hemiSky: 0x7a96b8,
    hemiGround: 0x121822,
    hemiIntensity: 0.85,
    sunColor: 0xcbe0f8,
    sunIntensity: 1.25,
    asphaltRoughness: 0.18, // Wet rainwater specular sheen
  },
  fog: {
    fogColor: 0x2b384c,
    fogNear: 20,
    fogFar: 86,
    hemiSky: 0xaabbd0,
    hemiGround: 0x1e2736,
    hemiIntensity: 1.05,
    sunColor: 0xdbe6f2,
    sunIntensity: 0.95,
    asphaltRoughness: 0.65,
  },
  night: {
    fogColor: 0x0f1829,
    fogNear: 38,
    fogFar: 138,
    hemiSky: 0x476184,
    hemiGround: 0x090d14,
    hemiIntensity: 0.68,
    sunColor: 0x93c5fd,
    sunIntensity: 1.05,
    asphaltRoughness: 0.56,
  },
};

export const RealityView3D: React.FC<RealityView3DProps> = (props) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);

  const stateRef = useRef(props);
  stateRef.current = props;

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
    renderer.toneMappingExposure = 1.12;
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
    const initialPreset = WEATHER_LIGHTING[stateRef.current.weather];
    scene.fog = new THREE.Fog(initialPreset.fogColor, initialPreset.fogNear, initialPreset.fogFar);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      52,
      (container.clientWidth || 720) / (container.clientHeight || 560),
      0.2,
      260
    );
    camera.position.set(0, 5.4, 11.8);
    camera.lookAt(0, 1.1, -22);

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

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.72);
    rimLight.position.set(-18, 14, -28);
    scene.add(rimLight);

    // 1. Calibrated Obsidian-Slate Architectural Spatial Ground Plane (Zero cartoon green grass)
    const vergeTex = createVergeGroundTexture(maxAniso);
    const groundMat = new THREE.MeshStandardMaterial({
      map: vergeTex,
      roughness: 0.9,
      metalness: 0.08,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(340, 340), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.03;
    ground.receiveShadow = true;
    scene.add(ground);

    // 2. Dark Weathered Bitumen Multi-Lane Road Surface (PBR albedo, roughness & aggregate bump)
    const asphalt = createIndianAsphaltTextures(maxAniso);
    const roadMat = new THREE.MeshStandardMaterial({
      map: asphalt.map,
      roughnessMap: asphalt.roughnessMap,
      bumpMap: asphalt.bumpMap,
      bumpScale: 0.03,
      roughness: initialPreset.asphaltRoughness,
      metalness: 0.12,
    });
    const roadSurface = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 160), roadMat);
    roadSurface.rotation.x = -Math.PI / 2;
    roadSurface.position.set(0, 0.0, -52);
    roadSurface.receiveShadow = true;
    scene.add(roadSurface);

    // Calibrated LiDAR / FSD Metric Distance Range Arcs on the Road Surface (10m, 20m, 35m)
    [10, 20, 35].forEach((dist) => {
      const arc = new THREE.Mesh(
        new THREE.RingGeometry(dist - 0.05, dist + 0.05, 48, 1, Math.PI * 0.25, Math.PI * 0.5),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: dist === 10 ? 0.24 : dist === 20 ? 0.16 : 0.1,
          depthWrite: false,
        })
      );
      arc.rotation.x = -Math.PI / 2;
      arc.position.set(0, 0.017, 0);
      scene.add(arc);
    });

    // Dark Architectural Concrete Sidewalks + Weathered Kerbstones
    const kerbTex = createKerbsTexture(maxAniso);
    const kerbMat = new THREE.MeshStandardMaterial({ map: kerbTex, roughness: 0.8 });
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x1c2330, roughness: 0.88, metalness: 0.06 });

    [-6.05, 6.05].forEach((kx) => {
      const kerb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 160), kerbMat);
      kerb.position.set(kx, 0.06, -52);
      kerb.receiveShadow = true;
      scene.add(kerb);
    });
    [-7.3, 7.3].forEach((sx) => {
      const walk = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 160), sidewalkMat);
      walk.position.set(sx, 0.04, -52);
      walk.receiveShadow = true;
      scene.add(walk);
    });

    // Galvanized Dark-Steel Highway Crash-Barrier W-Beam Guardrail
    const guardrailMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.82,
      roughness: 0.32,
    });
    [-6.38, 6.38].forEach((gx) => {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 160), guardrailMat);
      beam.position.set(gx, 0.62, -52);
      scene.add(beam);
    });

    // Crisp Painted Highway Lane Markings
    const addPaintedLine = (xPos: number, colorHex: number, w: number) => {
      const mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.65,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(w, 160), mat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(xPos, 0.012, -52);
      scene.add(strip);
    };
    addPaintedLine(-5.46, 0xd97706, 0.1);
    addPaintedLine(-5.24, 0xd97706, 0.1);
    addPaintedLine(5.46, 0xcbd5e1, 0.11);

    // Scrolling White Dashed Lane Dividers + Junction Zebra Crossings
    const dashGeo = new THREE.PlaneGeometry(0.13, 2.4);
    dashGeo.rotateX(-Math.PI / 2);
    const dashMat = new THREE.MeshStandardMaterial({
      color: 0xdbe4f0,
      roughness: 0.68,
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

    // Distant Monochrome Urban Skyline Silhouette along Horizon
    const skylineMat = new THREE.MeshStandardMaterial({
      color: 0x0e1522,
      roughness: 0.9,
      metalness: 0.1,
    });
    const skylineSpecs: Array<[number, number, number]> = [
      [-58, 28, 16],
      [-42, 36, 14],
      [-26, 22, 12],
      [-12, 30, 10],
      [14, 34, 12],
      [28, 26, 13],
      [44, 40, 15],
      [62, 24, 16],
    ];
    skylineSpecs.forEach(([sx, sh, sw]) => {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, 10), skylineMat);
      tower.position.set(sx, sh / 2, -132);
      scene.add(tower);
    });

    // Scrolling Sleek Architectural Streetlights + NHAI Highway Gantry (ZERO cartoon trees or flower balls!)
    const scrollingProps: Array<{ obj: THREE.Object3D; baseZ: number }> = [];
    const registerScrollProp = (obj: THREE.Object3D, baseZ: number) => {
      obj.position.z = baseZ;
      scene.add(obj);
      scrollingProps.push({ obj, baseZ });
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
      slLeft.position.set(-6.5, 0, bz);
      registerScrollProp(slLeft, bz);

      const slRight = createIndianStreetlight(1, stateRef.current.weather === 'night');
      slRight.position.set(6.5, 0, bz - 12);
      registerScrollProp(slRight, bz - 12);
    }

    // Dynamic Multi-Part Monochrome Architectural 3D Buildings synced with real Google Maps nearby places
    const buildingsGroup = new THREE.Group();
    scene.add(buildingsGroup);
    let scrollingBuildings: Array<{ obj: THREE.Object3D; baseZ: number }> = [];
    let dynamicSignTextures: THREE.CanvasTexture[] = [];
    let lastBuildingsSig = '';

    const rebuildBuildings = (
      nearby: NearbyMapBuilding[],
      tracked: TrackedMapBuilding[]
    ) => {
      while (buildingsGroup.children.length > 0) {
        buildingsGroup.remove(buildingsGroup.children[0]);
      }
      dynamicSignTextures.forEach((t) => t.dispose());
      dynamicSignTextures = [];
      scrollingBuildings = [];

      const leftPool = tracked.length > 0
        ? tracked.filter((b) => b.side === 'left')
        : nearby.filter((_, i) => i % 2 === 0);
      const rightPool = tracked.length > 0
        ? tracked.filter((b) => b.side === 'right')
        : nearby.filter((_, i) => i % 2 === 1);

      let leftIdx = 0;
      let rightIdx = 0;

      for (let idx = 0; idx < 6; idx++) {
        const bz = 14 - idx * 24;
        ([-1, 1] as const).forEach((sideSign, sIdx) => {
          const mapPlace =
            sideSign === -1
              ? leftPool[leftIdx++] ?? null
              : rightPool[rightIdx++] ?? null;
          const archetype: BuildingArchetype = mapPlace
            ? mapPlace.archetype
            : ARCHETYPE_FALLBACK_ORDER[(idx * 2 + sIdx) % ARCHETYPE_FALLBACK_ORDER.length];

          let signTexForBuilding: THREE.CanvasTexture | null = null;
          if (mapPlace) {
            signTexForBuilding = createBuildingSignboardTexture(
              mapPlace.name,
              ARCHETYPE_ACCENT_HEX[archetype],
              maxAniso
            );
            dynamicSignTextures.push(signTexForBuilding);
          }

          const bGroup = createIndianBuildingGroup({
            archetype,
            sideSign,
            seed: idx * 3 + sIdx + (mapPlace ? mapPlace.name.length : 0),
            facadeTexture: facadeByArchetype[archetype],
            signTexture: signTexForBuilding,
          });
          const baseZ = bz - sIdx * 10;
          const lateralDist =
            archetype === 'mall_plaza' || archetype === 'hospital_civic'
              ? 17.8
              : 16.0 + (idx % 2) * 1.6;
          bGroup.position.set(sideSign * lateralDist, 0, baseZ);
          buildingsGroup.add(bGroup);
          scrollingBuildings.push({ obj: bGroup, baseZ });
        });
      }
    };

    const initialNearby = stateRef.current.nearbyBuildings ?? [];
    const initialTracked = stateRef.current.passByState?.trackedBuildings ?? [];
    lastBuildingsSig = (initialTracked.length > 0 ? initialTracked : initialNearby)
      .slice(0, 12)
      .map((b) => `${b.placeId}:${b.archetype}`)
      .join('|');
    rebuildBuildings(initialNearby, initialTracked);

    // Authentic Dark-Reflective NHAI Overhead Highway Gantry (synced to real Google Maps road name)
    let signTex = createHighwaySignTexture('NH 48 · EXPRESSWAY', 'LIVE SUPERVISED CORRIDOR', maxAniso);
    let lastGantryLabel = 'NH 48 · EXPRESSWAY|LIVE SUPERVISED CORRIDOR';
    const gantry = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.78, roughness: 0.34 });
    [-6.1, 6.1].forEach((px) => {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 9.2, 8), poleMat);
      mast.position.set(px, 4.6, 0);
      gantry.add(mast);
    });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.24, 0.24), poleMat);
    beam.position.set(0, 8.8, 0);
    const boardMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.42, metalness: 0.18 });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 2.0), boardMat);
    board.position.set(0, 8.7, 0.16);
    gantry.add(beam, board);
    registerScrollProp(gantry, -64);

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

    // Ego Tesla Vehicle
    const shadowTex = createContactShadowTexture();
    const ego = createTeslaEgoVehicle(shadowTex);
    scene.add(ego.group);

    // Dynamic Perception Objects Pool
    const actorPool = new Map<string, { key: string; mesh: THREE.Group }>();
    const actorsGroup = new THREE.Group();
    scene.add(actorsGroup);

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
        lastAppliedWeather = cur.weather;
      }

      const curNearby = cur.nearbyBuildings ?? [];
      const curTracked = cur.passByState?.trackedBuildings ?? [];
      const nextBuildingsSig = (curTracked.length > 0 ? curTracked : curNearby)
        .slice(0, 12)
        .map((b) => `${b.placeId}:${b.archetype}`)
        .join('|');
      if (nextBuildingsSig !== lastBuildingsSig) {
        lastBuildingsSig = nextBuildingsSig;
        rebuildBuildings(curNearby, curTracked);
      }

      const activeRoadLabel =
        cur.passByState?.currentRoadName ??
        cur.liveRoadContext?.roadName ??
        'NH 48 · EXPRESSWAY';
      const liveRoadTitle = activeRoadLabel.toUpperCase().slice(0, 22);
      const liveRoadSub = (
        cur.passByState?.passingNowBuilding
          ? `PASSING: ${cur.passByState.passingNowBuilding.name}`
          : cur.liveRoadContext?.city
          ? `${cur.liveRoadContext.city} · LIVE CORRIDOR`
          : 'LIVE SUPERVISED CORRIDOR'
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
      scrollingBuildings.forEach((item) => {
        item.obj.position.z = wrapZ(item.baseZ);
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
        const sigKey = `${obj.className}:${isLead}:${obj.riskLevel}:${obj.wrongSide}:${obj.aggressiveWeave}:${obj.signalState ?? 'green'}:${Boolean(obj.crossingRoad)}:${obj.appearanceSeed ?? 0}`;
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

      if (cur.parkingMode) {
        _camTarget.set(0, 14, 11.5);
        _lookTarget.set(0, 0, -1.5);
      } else if (cur.cameraViewMode === 'overhead') {
        _camTarget.set(0, 21, 14);
        _lookTarget.set(0, 0, -14);
      } else {
        _camTarget.set(0, 5.4, 11.8);
        _lookTarget.set(0, 1.1, -22);
      }

      camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTarget.x, 6, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTarget.y, 6, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTarget.z, 6, dt);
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
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      Object.values(skyTextures).forEach((t) => t.dispose());
      asphalt.map.dispose();
      asphalt.roughnessMap.dispose();
      asphalt.bumpMap.dispose();
      vergeTex.dispose();
      kerbTex.dispose();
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
        className="w-full h-full"
        aria-label="Real-life automotive spatial perception 3D view showing architectural buildings, traffic, crossing pedestrians, and road hazards"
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
                : props.visionSource === 'fastapi_yolo'
                ? 'Live FastAPI YOLOv8 · FSD'
                : props.visionSource === 'browser_tfjs'
                ? 'Live Camera AI · FSD'
                : props.visionSource === 'prototype_test'
                ? 'OPTICAL TEST · FSD OCCUPANCY'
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

      {/* Top-Right Compact Perspective Toggle + Live Passed Road & Building Overlay */}
      <div className="absolute top-3 right-3 z-10 flex flex-col items-end gap-1.5 max-w-[46%] sm:max-w-[240px]">
        {props.onSelectCameraAngle && (
          <div className="flex items-center gap-1 bg-[#0D1119]/92 border border-[#232A38] p-1 rounded-lg">
            {(['chase', 'overhead'] as const).map((angle) => (
              <button
                key={angle}
                type="button"
                onClick={() => props.onSelectCameraAngle?.(angle)}
                aria-pressed={props.cameraViewMode === angle}
                className={`px-2.5 py-1 text-[11px] font-medium capitalize rounded transition-colors cursor-pointer ${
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

      {/* Bottom-Left 360° Blind-Spot & Supervised Lane-Change Assist Bar */}
      {props.onRequestLaneChange && !props.parkingMode && (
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
