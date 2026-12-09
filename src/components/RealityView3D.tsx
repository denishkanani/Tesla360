import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  ArrowRight,
  CircleDot,
  ShieldAlert,
  Users,
} from 'lucide-react';
import {
  CameraSlot,
  DetectedPerceptionObject,
  DrivingState,
  LaneChangeAdvisory,
  LaneChangeDirection,
  RouteSummary,
  TrafficDensityStatus,
  VisionEngineSource,
  WeatherCondition,
} from '../types/trip';
import {
  createHighwaySignTexture,
  createIndianAsphaltTextures,
  createIndianBuildingFacadeTexture,
  createKerbsTexture,
  createSkyDomeTexture,
  createVergeGroundTexture,
} from '../three/proceduralTextures';
import {
  createContactShadowTexture,
  createIndianRoadsideTree,
  createIndianStreetlight,
  createPerceptionActorGroup,
  createRoadsideFlowerCluster,
  createTeslaEgoVehicle,
} from '../three/realityModels';
import { formatDistanceKm } from '../utils/tripEngine';

const LANE_X = [-3.6, 0, 3.6];
const CHUNK_WRAP_SPAN = 144; // -120 to +24

interface RealityView3DProps {
  drivingState: DrivingState;
  speedKmh: number;
  advisoryMaxKmh: number;
  weather: WeatherCondition;
  objects: DetectedPerceptionObject[];
  visionSource: VisionEngineSource;
  routeSummary: RouteSummary | null;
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

const WEATHER_LIGHTING: Record<WeatherCondition, WeatherLightingPreset> = {
  clear: {
    fogColor: 0xb8cfe0,
    fogNear: 52,
    fogFar: 165,
    hemiSky: 0xcbe4fa,
    hemiGround: 0x4c583c,
    hemiIntensity: 1.05,
    sunColor: 0xfff3db,
    sunIntensity: 2.1,
    asphaltRoughness: 0.86,
  },
  monsoon: {
    fogColor: 0x7b8a9b,
    fogNear: 38,
    fogFar: 135,
    hemiSky: 0x94a3b8,
    hemiGround: 0x334139,
    hemiIntensity: 0.9,
    sunColor: 0xdbeafe,
    sunIntensity: 1.1,
    asphaltRoughness: 0.24, // Wet reflective rainwater sheen
  },
  fog: {
    fogColor: 0xd3dde6,
    fogNear: 18,
    fogFar: 82,
    hemiSky: 0xe2e8f0,
    hemiGround: 0x525d52,
    hemiIntensity: 1.15,
    sunColor: 0xf1f5f9,
    sunIntensity: 0.8,
    asphaltRoughness: 0.72,
  },
  night: {
    fogColor: 0x0d1526,
    fogNear: 40,
    fogFar: 140,
    hemiSky: 0x334155,
    hemiGround: 0x0f172a,
    hemiIntensity: 0.55,
    sunColor: 0x93c5fd,
    sunIntensity: 0.75,
    asphaltRoughness: 0.62,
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
    renderer.toneMappingExposure = 1.08;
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

    // Photorealistic Weather Sky Dome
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

    // Outdoor Daylight / Atmospheric Lighting Rig
    const hemi = new THREE.HemisphereLight(
      initialPreset.hemiSky,
      initialPreset.hemiGround,
      initialPreset.hemiIntensity
    );
    scene.add(hemi);

    const sunLight = new THREE.DirectionalLight(initialPreset.sunColor, initialPreset.sunIntensity);
    sunLight.position.set(22, 34, 18);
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

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.48);
    rimLight.position.set(-16, 12, -26);
    scene.add(rimLight);

    // 1. Natural Indian Grass & Soil Verge Ground extending seamlessly to Horizon Fog
    const vergeTex = createVergeGroundTexture(maxAniso);
    const groundMat = new THREE.MeshStandardMaterial({
      map: vergeTex,
      roughness: 0.92,
      metalness: 0.02,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(340, 340), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.03;
    ground.receiveShadow = true;
    scene.add(ground);

    // 2. Weathered Indian Bitumen Multi-Lane Highway Road Surface (PBR color, roughness & aggregate bump)
    const asphalt = createIndianAsphaltTextures(maxAniso);
    const roadMat = new THREE.MeshStandardMaterial({
      map: asphalt.map,
      roughnessMap: asphalt.roughnessMap,
      bumpMap: asphalt.bumpMap,
      bumpScale: 0.035,
      roughness: initialPreset.asphaltRoughness,
      metalness: 0.08,
    });
    const roadSurface = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 160), roadMat);
    roadSurface.rotation.x = -Math.PI / 2;
    roadSurface.position.set(0, 0.0, -52);
    roadSurface.receiveShadow = true;
    scene.add(roadSurface);

    // Concrete Sidewalk Aprons + Black-and-White Indian Kerbstones
    const kerbTex = createKerbsTexture(maxAniso);
    const kerbMat = new THREE.MeshStandardMaterial({ map: kerbTex, roughness: 0.82 });
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x71757c, roughness: 0.9 });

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

    // Galvanized Steel Highway Crash-Barrier W-Beam Guardrail
    const guardrailMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.78,
      roughness: 0.34,
    });
    [-6.38, 6.38].forEach((gx) => {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 160), guardrailMat);
      beam.position.set(gx, 0.62, -52);
      scene.add(beam);
    });

    // Crisp Painted Indian Highway Lane Markings (Polygon offset eliminates Z-fighting)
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
    addPaintedLine(-5.46, 0xfacc15, 0.11);
    addPaintedLine(-5.24, 0xfacc15, 0.11);
    addPaintedLine(5.46, 0xf1f5f9, 0.12);

    // Scrolling White Dashed Lane Dividers + Junction Zebra Crossings
    const dashGeo = new THREE.PlaneGeometry(0.14, 2.4);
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

    // Junction Zebra Crosswalk Bar Strip (scrolls every 144m road cycle)
    const crosswalkGroup = new THREE.Group();
    crosswalkGroup.position.set(0, 0.015, -48);
    crosswalkGroup.userData.baseZ = -48;
    for (let bx = -4.6; bx <= 4.6; bx += 0.92) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 2.6), dashMat);
      bar.rotation.x = -Math.PI / 2;
      bar.position.x = bx;
      crosswalkGroup.add(bar);
    }
    scene.add(crosswalkGroup);

    // Scrolling Realistic Indian Roadside Props (Trees, Bougainvillea Flowers, Buildings, Streetlights, NHAI Gantry)
    const scrollingProps: Array<{ obj: THREE.Object3D; baseZ: number }> = [];
    const registerScrollProp = (obj: THREE.Object3D, baseZ: number) => {
      obj.position.z = baseZ;
      scene.add(obj);
      scrollingProps.push({ obj, baseZ });
    };

    const facadeTexWarm = createIndianBuildingFacadeTexture('warm_apartment', maxAniso);
    const facadeTexGlass = createIndianBuildingFacadeTexture('modern_glass', maxAniso);
    const facadeTexPlaza = createIndianBuildingFacadeTexture('commercial_plaza', maxAniso);
    const facadePool = [facadeTexWarm, facadeTexGlass, facadeTexPlaza];

    for (let idx = 0; idx < 6; idx++) {
      const bz = 14 - idx * 24;

      // Trees & Natural Bougainvillea / Marigold Shrubs flanking sidewalks
      const leftTree = createIndianRoadsideTree(idx);
      leftTree.position.set(-8.6 - (idx % 2) * 0.8, 0, bz);
      leftTree.scale.setScalar(0.92 + (idx % 3) * 0.11);
      registerScrollProp(leftTree, bz);

      const rightTree = createIndianRoadsideTree(idx + 2);
      rightTree.position.set(8.8 + (idx % 2) * 0.7, 0, bz - 10);
      rightTree.scale.setScalar(0.95 + ((idx + 1) % 3) * 0.1);
      registerScrollProp(rightTree, bz - 10);

      const leftFlowers = createRoadsideFlowerCluster();
      leftFlowers.position.set(-7.15, 0.05, bz + 4.5);
      registerScrollProp(leftFlowers, bz + 4.5);

      const rightFlowers = createRoadsideFlowerCluster();
      rightFlowers.position.set(7.15, 0.05, bz - 4.5);
      registerScrollProp(rightFlowers, bz - 4.5);

      // Streetlights alternating cleanly every 24m
      const slLeft = createIndianStreetlight(-1, stateRef.current.weather === 'night');
      slLeft.position.set(-6.5, 0, bz);
      registerScrollProp(slLeft, bz);

      const slRight = createIndianStreetlight(1, stateRef.current.weather === 'night');
      slRight.position.set(6.5, 0, bz - 12);
      registerScrollProp(slRight, bz - 12);

      // Realistic Indian urban apartments & IT commercial towers set behind trees
      [-1, 1].forEach((side, sIdx) => {
        const w = 9.5 + ((idx + sIdx) % 3) * 2.2;
        const h = 11 + ((idx * 2 + sIdx) % 4) * 4.5;
        const d = 10 + ((idx + sIdx) % 2) * 3;
        const bMat = new THREE.MeshStandardMaterial({
          map: facadePool[(idx + sIdx) % facadePool.length],
          roughness: (idx + sIdx) % 3 === 1 ? 0.35 : 0.82,
          metalness: (idx + sIdx) % 3 === 1 ? 0.45 : 0.06,
        });
        const building = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bMat);
        building.position.set(side * (16.5 + (idx % 2) * 2.5), h / 2 - 0.05, bz - sIdx * 8);
        building.receiveShadow = true;
        registerScrollProp(building, bz - sIdx * 8);
      });
    }

    // Authentic NHAI Indian National Highway Overhead Gantry Sign (high clearance above chase cam)
    const signTex = createHighwaySignTexture('NH 44 · EXPRESSWAY', 'LIVE SUPERVISED CORRIDOR', maxAniso);
    const gantry = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.72, roughness: 0.35 });
    [-6.1, 6.1].forEach((px) => {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 9.2, 8), poleMat);
      mast.position.set(px, 4.6, 0);
      gantry.add(mast);
    });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.25, 0.25), poleMat);
    beam.position.set(0, 8.8, 0);
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(6.8, 2.0),
      new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45 })
    );
    board.position.set(0, 8.7, 0.16);
    gantry.add(beam, board);
    registerScrollProp(gantry, -58);

    // Dynamic Tesla Blue S-Curve Lane Guidance Ribbon
    const buildRibbonGeometry = (shiftX: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 16; i++) {
        const t = i / 15;
        const z = -2.6 - t * 34;
        const ease = t < 0.15 ? 0 : Math.min(1, (t - 0.15) / 0.55);
        const s = ease * ease * (3 - 2 * ease);
        pts.push(new THREE.Vector3(shiftX * s, 0.04, z));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      return new THREE.TubeGeometry(curve, 28, 0.24, 6, false);
    };

    let lastRibbonShiftKey = '0';
    const ribbonMat = new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.8,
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
      new THREE.RingGeometry(2.8, 2.98, 36),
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

    const scheduleNextFrame = (cb: () => void) => {
      if (disposed) return;
      if (isSoftwareGl) {
        frameId = window.setTimeout(cb, 120);
      } else {
        frameId = requestAnimationFrame(cb);
      }
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0.005, (now - prevTime) / 1000));
      prevTime = now;

      const cur = stateRef.current;

      // Sync atmospheric weather lighting, sky dome & wet road sheen smoothly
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

      const activeSpeedMps =
        cur.drivingState === 'stop_and_wait' ? 0 : (Math.max(0, cur.speedKmh) * 1000) / 3600;
      totalDistanceM += activeSpeedMps * dt;

      // Seamless scrolling of bitumen texture, lane dashes, crosswalks, trees, flowers, buildings & signs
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
      crosswalkGroup.position.z = wrapZ(crosswalkGroup.userData.baseZ as number);
      scrollingProps.forEach((item) => {
        item.obj.position.z = wrapZ(item.baseZ);
      });

      ego.wheels.forEach((w) => {
        w.rotation.x -= activeSpeedMps * dt * 2.2;
      });
      ego.brakeLights.forEach((bl) => {
        (bl.material as THREE.MeshStandardMaterial).emissiveIntensity =
          cur.drivingState === 'stop_and_wait' || cur.speedKmh < 2 ? 3.2 : 0.7;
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

      // Sync real/detected 3D Indian road actors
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
        const sigKey = `${obj.className}:${isLead}:${obj.riskLevel}:${obj.wrongSide}:${obj.aggressiveWeave}`;
        const targetX = LANE_X[obj.laneIndex + 1] ?? 0;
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

        if (obj.wrongSide) {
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
      scheduleNextFrame(tick);
    };

    scheduleNextFrame(tick);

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

  return (
    <div className="relative w-full h-full bg-[#0B0D11] select-none overflow-hidden">
      <div
        ref={mountRef}
        data-testid="reality-view-3d"
        className="w-full h-full"
        aria-label="Photorealistic Indian Road Reality View showing traffic, trees, buildings, and detected obstacles"
      />

      {/* Top-Left Tesla FSD Instrument Overlay */}
      <div className="absolute top-3 left-3 z-10 max-w-[66%] sm:max-w-xs bg-[#0D1119]/92 border border-[#232A38] rounded-xl px-3.5 py-2.5 pointer-events-none">
        <div className="flex items-center gap-3">
          <div className="flex items-baseline gap-1">
            <span className="font-display text-2xl sm:text-3xl font-bold text-white font-mono-tabular leading-none">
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

        <div className="text-[11px] font-semibold text-white truncate mt-1.5">
          {props.parkingMode
            ? '360° Parking Assist'
            : props.visionSource === 'fastapi_yolo'
            ? 'Live FastAPI YOLOv8 · FSD Supervised'
            : props.visionSource === 'browser_tfjs'
            ? 'Live Camera AI · FSD Supervised'
            : props.visionSource === 'prototype_test'
            ? 'PROTOTYPE TEST FEED'
            : 'FSD (Supervised) · Standby'}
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

      {/* Top-Right Compact Perspective Toggle */}
      {props.onSelectCameraAngle && (
        <div className="absolute top-3 right-3 z-10 flex items-center gap-1 bg-[#0D1119]/92 border border-[#232A38] p-1 rounded-lg">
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
