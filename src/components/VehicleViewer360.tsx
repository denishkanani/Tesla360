import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  Box,
  Car,
  ChevronDown,
  ChevronUp,
  DoorOpen,
  Eye,
  Lightbulb,
  RotateCcw,
  Upload,
} from 'lucide-react';
import type { VehicleSpec } from '../types/platform';

type ViewPreset = 'front34' | 'side' | 'rear34' | 'top' | 'interior';

interface VehicleViewer360Props {
  vehicle: VehicleSpec;
  heightClass?: string;
}

const SHOWROOM_PAINTS = [
  { name: 'Pearl White', hex: '#e2e8f0' },
  { name: 'Ultra Red', hex: '#b91c1c' },
  { name: 'Deep Blue', hex: '#1d4ed8' },
  { name: 'Stealth Grey', hex: '#475569' },
  { name: 'Quicksilver', hex: '#94a3b8' },
  { name: 'Solid Black', hex: '#18181b' },
];

function createScreenCanvasTexture(vehicleName: string, rangeKm: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, 512, 320);

  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, 512, 42);
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('TESLA360 OS · LIVE CABIN', 18, 27);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(16, 56, 210, 246);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 56, 210, 246);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(vehicleName.slice(0, 18), 28, 92);

  ctx.fillStyle = '#10b981';
  ctx.font = 'bold 34px monospace';
  ctx.fillText(`${rangeKm} km`, 28, 148);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '14px sans-serif';
  ctx.fillText('Real-World Range · 82% SoC', 28, 174);

  ctx.fillStyle = '#101b2e';
  ctx.fillRect(242, 56, 254, 246);
  ctx.strokeStyle = '#1d4ed8';
  ctx.strokeRect(242, 56, 254, 246);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(270, 270);
  ctx.bezierCurveTo(310, 210, 355, 195, 435, 95);
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(435, 95, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText('Autopilot Navigation Ready', 258, 286);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowDisc(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 16, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getCameraPresetVectors(preset: ViewPreset): { pos: THREE.Vector3; target: THREE.Vector3 } {
  switch (preset) {
    case 'front34':
      return { pos: new THREE.Vector3(4.3, 1.85, 4.4), target: new THREE.Vector3(0, 0.72, 0) };
    case 'side':
      return { pos: new THREE.Vector3(5.6, 1.45, 0.05), target: new THREE.Vector3(0, 0.72, 0) };
    case 'rear34':
      return { pos: new THREE.Vector3(-4.2, 1.9, -4.4), target: new THREE.Vector3(0, 0.75, 0) };
    case 'top':
      return { pos: new THREE.Vector3(0.01, 6.8, 1.6), target: new THREE.Vector3(0, 0.4, 0) };
    case 'interior':
      return { pos: new THREE.Vector3(0.0, 1.24, -0.58), target: new THREE.Vector3(0.0, 1.0, 0.92) };
  }
}

export const VehicleViewer360: React.FC<VehicleViewer360Props> = ({
  vehicle,
  heightClass = 'h-[360px] sm:h-[420px]',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedPaint, setSelectedPaint] = useState<string>(vehicle.defaultColorHex || '#e2e8f0');
  const [preset, setPreset] = useState<ViewPreset>('front34');
  const [doorsOpen, setDoorsOpen] = useState(false);
  const [lightsOn, setLightsOn] = useState(true);
  const [dockExpanded, setDockExpanded] = useState(true);
  const [webglError, setWebglError] = useState(false);
  const [modelSource, setModelSource] = useState<'procedural' | 'glb'>('procedural');
  const [importedModelName, setImportedModelName] = useState<string | null>(null);
  const [glbStatusMsg, setGlbStatusMsg] = useState<string | null>(null);
  const loadGlbFnRef = useRef<((url: string, label: string, revokeAfterLoad: boolean) => void) | null>(
    null
  );
  const resetProceduralFnRef = useRef<(() => void) | null>(null);

  const paintSwatches = React.useMemo(() => {
    const hasDefault = SHOWROOM_PAINTS.some(
      (p) => p.hex.toLowerCase() === (vehicle.defaultColorHex || '').toLowerCase()
    );
    if (vehicle.defaultColorHex && !hasDefault) {
      return [{ name: 'Signature Finish', hex: vehicle.defaultColorHex }, ...SHOWROOM_PAINTS.slice(0, 5)];
    }
    return SHOWROOM_PAINTS;
  }, [vehicle.defaultColorHex]);

  useEffect(() => {
    setSelectedPaint(vehicle.defaultColorHex || '#e2e8f0');
    setDoorsOpen(false);
    setGlbStatusMsg(null);
    if (vehicle.glbModelUrl && loadGlbFnRef.current) {
      loadGlbFnRef.current(vehicle.glbModelUrl, `${vehicle.make} ${vehicle.model} GLB`, false);
    } else if (resetProceduralFnRef.current) {
      resetProceduralFnRef.current();
    }
  }, [vehicle.id, vehicle.defaultColorHex, vehicle.glbModelUrl, vehicle.make, vehicle.model]);

  const controlsStateRef = useRef({
    paintHex: selectedPaint,
    preset,
    doorsOpen,
    lightsOn,
    bodyStyle: vehicle.bodyStyle,
    vehicleName: `${vehicle.make} ${vehicle.model}`,
    rangeKm: vehicle.realWorldRangeKm,
  });
  controlsStateRef.current = {
    paintHex: selectedPaint,
    preset,
    doorsOpen,
    lightsOn,
    bodyStyle: vehicle.bodyStyle,
    vehicleName: `${vehicle.make} ${vehicle.model}`,
    rangeKm: vehicle.realWorldRangeKm,
  };

  const triggerUpdateRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    triggerUpdateRef.current?.();
  }, [selectedPaint, preset, doorsOpen, lightsOn, vehicle.id]);

  const handleGlbFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/\.(glb|gltf)$/i.test(file.name)) {
      setGlbStatusMsg('Please choose a valid .glb or .gltf 3D vehicle file.');
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    loadGlbFnRef.current?.(objectUrl, file.name, true);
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

    const w = container.clientWidth || 640;
    const h = container.clientHeight || 400;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(w, h);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0c111a);
    scene.fog = new THREE.Fog(0x0c111a, 14, 34);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, w / h, 0.08, 80);
    const initVecs = getCameraPresetVectors(controlsStateRef.current.preset);
    camera.position.copy(initVecs.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(initVecs.target);
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.35;
    controls.maxDistance = 10.5;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.update();

    const hemi = new THREE.HemisphereLight(0xcbe2ff, 0x1b2230, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 2.3);
    keyLight.position.set(6, 9, 6);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 25;
    keyLight.shadow.bias = -0.0004;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 1.05);
    rimLight.position.set(-7, 5, -6);
    scene.add(rimLight);

    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x111722,
      roughness: 0.72,
      metalness: 0.14,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.06;
    floor.receiveShadow = true;
    scene.add(floor);

    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x171f2e,
      roughness: 0.45,
      metalness: 0.35,
    });
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.25, 3.4, 0.06, 48), plinthMat);
    plinth.position.y = -0.03;
    plinth.receiveShadow = true;
    scene.add(plinth);

    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.45,
      roughness: 0.3,
      metalness: 0.7,
    });
    const plinthRing = new THREE.Mesh(new THREE.TorusGeometry(3.26, 0.015, 8, 64), ringMat);
    plinthRing.rotation.x = Math.PI / 2;
    plinthRing.position.y = 0.002;
    scene.add(plinthRing);

    const shadowTex = createContactShadowDisc();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.3, 5.4),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.006;
    scene.add(shadowPlane);

    const paintMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(controlsStateRef.current.paintHex),
      metalness: 0.42,
      roughness: 0.2,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x181c24,
      roughness: 0.48,
      metalness: 0.35,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      roughness: 0.08,
      metalness: 0.1,
      transparent: true,
      opacity: 0.56,
      side: THREE.DoubleSide,
    });
    const interiorLeatherMat = new THREE.MeshStandardMaterial({
      color: 0x1e2430,
      roughness: 0.72,
      metalness: 0.05,
    });
    const interiorTrimMat = new THREE.MeshStandardMaterial({
      color: 0x3b2f27,
      roughness: 0.6,
      metalness: 0.08,
    });
    const headlightMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xe0f2fe,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    const taillightMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 1.9,
      roughness: 0.2,
    });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.85, metalness: 0.05 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.26, metalness: 0.86 });

    let screenTex = createScreenCanvasTexture(
      controlsStateRef.current.vehicleName,
      controlsStateRef.current.rangeKm
    );
    const screenMat = new THREE.MeshBasicMaterial({ map: screenTex });

    const carRoot = new THREE.Group();
    scene.add(carRoot);

    const glbRoot = new THREE.Group();
    glbRoot.visible = false;
    scene.add(glbRoot);

    const gltfLoader = new GLTFLoader();
    let activeGlbModel: THREE.Object3D | null = null;

    const disposeObjectTree = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => {
            if (m && typeof m.dispose === 'function') m.dispose();
          });
        }
      });
    };

    const clearGlbModel = () => {
      if (activeGlbModel) {
        glbRoot.remove(activeGlbModel);
        disposeObjectTree(activeGlbModel);
        activeGlbModel = null;
      }
      glbRoot.visible = false;
      carRoot.visible = true;
    };

    let leftDoorPivot: THREE.Group | null = null;
    let rightDoorPivot: THREE.Group | null = null;
    let roofMesh: THREE.Mesh | null = null;
    let lastBuiltSignature = '';

    const buildVehicleModel = () => {
      while (carRoot.children.length > 0) {
        carRoot.remove(carRoot.children[0]);
      }

      const style = controlsStateRef.current.bodyStyle;
      const isTruck = style === 'truck';
      const isSuv = style === 'suv';
      const isCoupe = style === 'coupe';

      const bodyLength = isTruck ? 5.15 : isCoupe ? 4.45 : isSuv ? 4.65 : 4.72;
      const bodyWidth = isTruck ? 2.02 : isCoupe ? 1.88 : 1.9;
      const deckHeight = isTruck ? 0.82 : isSuv ? 0.68 : isCoupe ? 0.52 : 0.56;
      const cabinHeight = isTruck ? 0.72 : isSuv ? 0.66 : isCoupe ? 0.46 : 0.52;
      const groundClearance = isTruck ? 0.38 : isSuv ? 0.28 : 0.21;

      const floorPan = new THREE.Mesh(
        new THREE.BoxGeometry(bodyWidth - 0.14, 0.16, bodyLength - 0.24),
        trimMat
      );
      floorPan.position.set(0, groundClearance + 0.08, 0);
      carRoot.add(floorPan);

      const frontDeckLen = bodyLength * 0.31;
      const rearDeckLen = isTruck ? bodyLength * 0.35 : bodyLength * 0.24;

      const frontBody = new THREE.Mesh(
        new THREE.BoxGeometry(bodyWidth, deckHeight, frontDeckLen),
        paintMat
      );
      frontBody.position.set(0, groundClearance + deckHeight / 2 + 0.06, bodyLength / 2 - frontDeckLen / 2);
      frontBody.castShadow = true;
      carRoot.add(frontBody);

      const noseSlope = new THREE.Mesh(
        new THREE.BoxGeometry(bodyWidth * 0.96, deckHeight * 0.55, 0.36),
        paintMat
      );
      noseSlope.position.set(0, groundClearance + deckHeight * 0.34, bodyLength / 2 + 0.08);
      noseSlope.rotation.x = 0.24;
      carRoot.add(noseSlope);

      const rearBody = new THREE.Mesh(
        new THREE.BoxGeometry(bodyWidth, deckHeight * (isTruck ? 1.08 : 1.02), rearDeckLen),
        paintMat
      );
      rearBody.position.set(0, groundClearance + deckHeight / 2 + 0.08, -bodyLength / 2 + rearDeckLen / 2);
      rearBody.castShadow = true;
      carRoot.add(rearBody);

      [-bodyWidth / 2 + 0.06, bodyWidth / 2 - 0.06].forEach((sx) => {
        const sill = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, bodyLength * 0.52), trimMat);
        sill.position.set(sx, groundClearance + 0.14, 0);
        carRoot.add(sill);
      });

      const doorLen = bodyLength * 0.46;
      const createDoor = (sideSign: -1 | 1) => {
        const pivot = new THREE.Group();
        pivot.position.set(
          sideSign * (bodyWidth / 2 - 0.04),
          groundClearance + 0.12,
          bodyLength * 0.22
        );
        const panel = new THREE.Mesh(
          new THREE.BoxGeometry(0.09, deckHeight * 0.92, doorLen),
          paintMat
        );
        panel.position.set(0, deckHeight * 0.46, -doorLen / 2);
        panel.castShadow = true;
        pivot.add(panel);

        const win = new THREE.Mesh(
          new THREE.BoxGeometry(0.03, cabinHeight * 0.82, doorLen * 0.86),
          glassMat
        );
        win.position.set(-sideSign * 0.05, deckHeight + cabinHeight * 0.36, -doorLen / 2 - 0.04);
        win.rotation.z = sideSign * 0.16;
        pivot.add(win);

        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.16), trimMat);
        handle.position.set(sideSign * 0.055, deckHeight * 0.72, -doorLen * 0.65);
        pivot.add(handle);

        const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.12), paintMat);
        mirror.position.set(sideSign * 0.12, deckHeight * 0.92, -0.22);
        pivot.add(mirror);

        carRoot.add(pivot);
        return pivot;
      };
      leftDoorPivot = createDoor(1);
      rightDoorPivot = createDoor(-1);

      const roofY = groundClearance + deckHeight + cabinHeight;
      const roofLen = bodyLength * (isSuv ? 0.48 : 0.42);
      const roofW = bodyWidth * 0.78;

      roofMesh = new THREE.Mesh(new THREE.BoxGeometry(roofW, 0.06, roofLen), glassMat);
      roofMesh.position.set(0, roofY, -0.14);
      carRoot.add(roofMesh);

      [-1, 1].forEach((s) => {
        const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.98), paintMat);
        aPillar.position.set(s * (roofW / 2 + 0.04), roofY - cabinHeight * 0.46, roofLen / 2 + 0.24);
        aPillar.rotation.x = 0.66;
        carRoot.add(aPillar);

        const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 1.02), paintMat);
        cPillar.position.set(s * (roofW / 2 + 0.04), roofY - cabinHeight * 0.45, -roofLen / 2 - 0.38);
        cPillar.rotation.x = -0.62;
        carRoot.add(cPillar);
      });

      const windshield = new THREE.Mesh(new THREE.PlaneGeometry(roofW + 0.06, 1.02), glassMat);
      windshield.position.set(0, roofY - cabinHeight * 0.44, roofLen / 2 + 0.26);
      windshield.rotation.x = -Math.PI / 2 + 0.66;
      carRoot.add(windshield);

      const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(roofW + 0.04, 1.04), glassMat);
      rearGlass.position.set(0, roofY - cabinHeight * 0.44, -roofLen / 2 - 0.38);
      rearGlass.rotation.x = Math.PI / 2 - 0.62;
      carRoot.add(rearGlass);

      // Detailed EV Interior Cabin
      const interiorGroup = new THREE.Group();
      const dashY = groundClearance + deckHeight * 0.88;
      const dashZ = bodyLength * 0.16;

      const dashBase = new THREE.Mesh(new THREE.BoxGeometry(bodyWidth - 0.26, 0.26, 0.44), trimMat);
      dashBase.position.set(0, dashY, dashZ);
      interiorGroup.add(dashBase);

      const dashAccent = new THREE.Mesh(
        new THREE.BoxGeometry(bodyWidth - 0.3, 0.055, 0.06),
        interiorTrimMat
      );
      dashAccent.position.set(0, dashY + 0.07, dashZ - 0.21);
      interiorGroup.add(dashAccent);

      const ambientStrip = new THREE.Mesh(
        new THREE.BoxGeometry(bodyWidth - 0.32, 0.015, 0.02),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      );
      ambientStrip.position.set(0, dashY + 0.03, dashZ - 0.22);
      interiorGroup.add(ambientStrip);

      const screenFrame = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.29, 0.025), trimMat);
      screenFrame.position.set(0, dashY + 0.12, dashZ - 0.25);
      screenFrame.rotation.x = -0.14;
      interiorGroup.add(screenFrame);

      const screenPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.26), screenMat);
      screenPlane.position.set(0, dashY + 0.12, dashZ - 0.265);
      screenPlane.rotation.y = Math.PI;
      screenPlane.rotation.x = 0.14;
      interiorGroup.add(screenPlane);

      const wheelGroup = new THREE.Group();
      wheelGroup.position.set(-0.36, dashY + 0.08, dashZ - 0.32);
      wheelGroup.rotation.x = 0.32;
      const steeringRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 10, 28), trimMat);
      const steeringHub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 16), trimMat);
      steeringHub.rotation.x = Math.PI / 2;
      wheelGroup.add(steeringRing, steeringHub);
      interiorGroup.add(wheelGroup);

      const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 1.15), trimMat);
      consoleBox.position.set(0, groundClearance + 0.28, -0.12);
      interiorGroup.add(consoleBox);

      const seatPositions: Array<[number, number]> = [
        [-0.4, -0.15],
        [0.4, -0.15],
        [-0.38, -0.92],
        [0.38, -0.92],
      ];
      seatPositions.forEach(([sx, sz]) => {
        const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.12, 0.48), interiorLeatherMat);
        cushion.position.set(sx, groundClearance + 0.25, sz);
        const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.12), interiorLeatherMat);
        backrest.position.set(sx, groundClearance + 0.54, sz - 0.21);
        backrest.rotation.x = -0.18;
        const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.1), interiorLeatherMat);
        headrest.position.set(sx, groundClearance + 0.88, sz - 0.27);
        interiorGroup.add(cushion, backrest, headrest);
      });
      carRoot.add(interiorGroup);

      [-bodyWidth * 0.34, bodyWidth * 0.34].forEach((hx) => {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.085, 0.06), headlightMat);
        hl.position.set(hx, groundClearance + deckHeight * 0.66, bodyLength / 2 + 0.04);
        carRoot.add(hl);
      });
      const tailBar = new THREE.Mesh(
        new THREE.BoxGeometry(bodyWidth * 0.86, 0.065, 0.05),
        taillightMat
      );
      tailBar.position.set(0, groundClearance + deckHeight * 0.72, -bodyLength / 2 - 0.01);
      carRoot.add(tailBar);

      const wheelRadius = isTruck ? 0.42 : isSuv ? 0.37 : 0.34;
      const wheelZ = bodyLength * 0.31;
      const wheelX = bodyWidth / 2 - 0.06;
      const wheelCoords: Array<[number, number]> = [
        [-wheelX, wheelZ],
        [wheelX, wheelZ],
        [-wheelX, -wheelZ],
        [wheelX, -wheelZ],
      ];
      wheelCoords.forEach(([wx, wz]) => {
        const wg = new THREE.Group();
        wg.position.set(wx, wheelRadius, wz);
        const tire = new THREE.Mesh(
          new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.25, 24),
          tireMat
        );
        tire.rotation.z = Math.PI / 2;
        tire.castShadow = true;
        const rim = new THREE.Mesh(
          new THREE.CylinderGeometry(wheelRadius * 0.66, wheelRadius * 0.66, 0.265, 16),
          rimMat
        );
        rim.rotation.z = Math.PI / 2;
        wg.add(tire, rim);
        carRoot.add(wg);
      });
    };

    buildVehicleModel();
    lastBuiltSignature = `${controlsStateRef.current.bodyStyle}|${controlsStateRef.current.vehicleName}`;

    let disposed = false;
    let rafId = 0;
    let dirty = true;
    let currentDoorAngle = 0;
    let lastAppliedPreset: ViewPreset = controlsStateRef.current.preset;

    const scheduleRender = () => {
      if (disposed || rafId) return;
      rafId = requestAnimationFrame(renderFrame);
    };

    const renderFrame = () => {
      rafId = 0;
      if (disposed) return;

      const st = controlsStateRef.current;

      paintMat.color.set(st.paintHex);
      headlightMat.emissiveIntensity = st.lightsOn ? 2.4 : 0.08;
      taillightMat.emissiveIntensity = st.lightsOn ? 2.0 : 0.1;

      const sig = `${st.bodyStyle}|${st.vehicleName}`;
      if (sig !== lastBuiltSignature) {
        lastBuiltSignature = sig;
        const nextScreenTex = createScreenCanvasTexture(st.vehicleName, st.rangeKm);
        screenMat.map = nextScreenTex;
        screenMat.needsUpdate = true;
        screenTex.dispose();
        screenTex = nextScreenTex;
        buildVehicleModel();
      }

      if (st.preset !== lastAppliedPreset) {
        lastAppliedPreset = st.preset;
        const vecs = getCameraPresetVectors(st.preset);
        camera.position.copy(vecs.pos);
        controls.target.copy(vecs.target);
        controls.minDistance = st.preset === 'interior' ? 0.15 : 2.3;
        controls.maxDistance = st.preset === 'interior' ? 1.8 : 10.5;
        controls.update();
      }

      if (roofMesh) {
        glassMat.opacity = st.preset === 'interior' ? 0.22 : 0.56;
      }

      const targetDoorAngle = st.doorsOpen ? 0.92 : 0;
      const diff = targetDoorAngle - currentDoorAngle;
      if (Math.abs(diff) > 0.008) {
        currentDoorAngle += isSoftwareGl ? diff : diff * 0.16;
        dirty = true;
      } else {
        currentDoorAngle = targetDoorAngle;
      }
      if (leftDoorPivot) leftDoorPivot.rotation.y = currentDoorAngle;
      if (rightDoorPivot) rightDoorPivot.rotation.y = -currentDoorAngle;

      if (controls.enableDamping) {
        controls.update();
      }

      renderer.render(scene, camera);
      if (dirty) {
        dirty = false;
        if (Math.abs(targetDoorAngle - currentDoorAngle) > 0.008) {
          scheduleRender();
        }
      }
    };

    controls.addEventListener('change', () => {
      dirty = true;
      scheduleRender();
    });

    triggerUpdateRef.current = () => {
      dirty = true;
      scheduleRender();
    };

    resetProceduralFnRef.current = () => {
      clearGlbModel();
      setModelSource('procedural');
      setImportedModelName(null);
      setGlbStatusMsg(null);
      dirty = true;
      scheduleRender();
    };

    loadGlbFnRef.current = (url: string, label: string, revokeAfterLoad: boolean) => {
      setGlbStatusMsg(`Loading ${label}…`);
      gltfLoader.load(
        url,
        (gltf) => {
          if (revokeAfterLoad) URL.revokeObjectURL(url);
          if (disposed) {
            disposeObjectTree(gltf.scene);
            return;
          }
          clearGlbModel();
          const model = gltf.scene;
          // Auto-normalize scale (~4.65m vehicle length) and ground cleanly onto turntable plinth
          const box = new THREE.Box3().setFromObject(model);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);
          const maxHoriz = Math.max(size.x, size.z, 0.001);
          const scaleFactor = 4.65 / maxHoriz;
          model.scale.setScalar(scaleFactor);
          model.position.set(
            -center.x * scaleFactor,
            -box.min.y * scaleFactor + 0.01,
            -center.z * scaleFactor
          );
          model.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              child.castShadow = !isSoftwareGl;
              child.receiveShadow = true;
            }
          });
          activeGlbModel = model;
          glbRoot.add(model);
          glbRoot.visible = true;
          carRoot.visible = false;
          setModelSource('glb');
          setImportedModelName(label);
          setGlbStatusMsg(null);
          dirty = true;
          scheduleRender();
        },
        undefined,
        () => {
          if (revokeAfterLoad) URL.revokeObjectURL(url);
          if (!disposed) {
            setGlbStatusMsg('Could not parse GLB/GLTF file. Showing procedural representation.');
          }
        }
      );
    };

    if (vehicle.glbModelUrl) {
      loadGlbFnRef.current(vehicle.glbModelUrl, `${vehicle.make} ${vehicle.model} GLB`, false);
    }

    const handleResize = () => {
      if (!container || disposed) return;
      const nw = container.clientWidth;
      const nh = container.clientHeight;
      if (nw < 8 || nh < 8) return;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      dirty = true;
      scheduleRender();
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    scheduleRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      triggerUpdateRef.current = null;
      loadGlbFnRef.current = null;
      resetProceduralFnRef.current = null;
      clearGlbModel();
      envTex.dispose();
      shadowTex.dispose();
      screenTex.dispose();
      paintMat.dispose();
      trimMat.dispose();
      glassMat.dispose();
      interiorLeatherMat.dispose();
      interiorTrimMat.dispose();
      headlightMat.dispose();
      taillightMat.dispose();
      tireMat.dispose();
      rimMat.dispose();
      floorMat.dispose();
      plinthMat.dispose();
      ringMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      className={`relative w-full ${heightClass} rounded-2xl overflow-hidden border border-[#232C3D] bg-[#0C111A] select-none`}
      data-testid="vehicle-viewer-360"
    >
      {webglError ? (
        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-slate-300">
          <Car className="w-8 h-8 text-[#38BDF8] mb-2" aria-hidden="true" />
          <p className="text-sm font-semibold text-white">
            {vehicle.make} {vehicle.model} 360° Preview
          </p>
          <p className="text-xs text-slate-400 mt-1">
            Interactive WebGL showroom is unavailable in this browser context.
          </p>
        </div>
      ) : (
        <div
          ref={mountRef}
          className="w-full h-full cursor-grab active:cursor-grabbing"
          aria-label={`Interactive 360 degree 3D viewer for ${vehicle.make} ${vehicle.model}`}
        />
      )}

      {/* Top-Left Vehicle Title & Honest 3D Model Provenance Readout */}
      <div
        className="absolute top-3 left-3 pointer-events-none bg-[#0B0F18]/92 border border-[#232C3D] rounded-xl px-3 py-2 max-w-[260px]"
        data-testid="viewer-model-provenance"
      >
        <div className="text-xs font-semibold text-white truncate">
          {vehicle.make} {vehicle.model} · {vehicle.trim}
        </div>
        <div className="text-[10px] font-mono-tabular mt-0.5 flex items-center gap-1.5">
          <Box
            className={`w-3 h-3 shrink-0 ${
              modelSource === 'glb' ? 'text-emerald-400' : 'text-amber-300'
            }`}
            aria-hidden="true"
          />
          <span className={modelSource === 'glb' ? 'text-emerald-300 truncate' : 'text-amber-200/90'}>
            {modelSource === 'glb'
              ? `Imported GLB: ${importedModelName ?? 'Licensed 3D Model'}`
              : 'Procedural 3D Representation (Not OEM CAD)'}
          </span>
        </div>
        {glbStatusMsg && (
          <div className="text-[10px] text-sky-300 mt-1">{glbStatusMsg}</div>
        )}
      </div>

      {/* Hidden GLB/GLTF File Picker for Licensed Manufacturer 3D Assets */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".glb,.gltf"
        onChange={handleGlbFileSelect}
        className="hidden"
        aria-label="Import licensed GLB or GLTF 3D vehicle model"
      />

      {/* Top-Right Quick Exterior / Interior Toggle */}
      <div className="absolute top-3 right-3 flex items-center gap-1 bg-[#0B0F18]/90 border border-[#232C3D] p-1 rounded-lg">
        <button
          type="button"
          onClick={() => setPreset('front34')}
          aria-pressed={preset !== 'interior'}
          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
            preset !== 'interior'
              ? 'bg-[#2563EB] text-white'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Car className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Exterior</span>
        </button>
        <button
          type="button"
          onClick={() => setPreset('interior')}
          aria-pressed={preset === 'interior'}
          data-testid="viewer-interior-btn"
          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
            preset === 'interior'
              ? 'bg-[#2563EB] text-white'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Interior Cabin</span>
        </button>
      </div>

      {/* Single Collapsible Bottom Studio Control Dock */}
      <div className="absolute bottom-3 left-3 right-3 flex justify-center pointer-events-none">
        <div className="pointer-events-auto bg-[#0B0F18]/94 border border-[#253045] rounded-xl px-3 py-2 max-w-full shadow-lg">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <div className="flex items-center gap-1.5" role="group" aria-label="Exterior paint finish">
              {paintSwatches.map((p: { name: string; hex: string }) => (
                <button
                  key={p.hex}
                  type="button"
                  onClick={() => setSelectedPaint(p.hex)}
                  title={p.name}
                  aria-label={`Paint finish ${p.name}`}
                  aria-pressed={selectedPaint === p.hex}
                  className={`w-5 h-5 rounded-full border-2 transition-transform cursor-pointer ${
                    selectedPaint === p.hex
                      ? 'border-[#38BDF8] scale-110'
                      : 'border-slate-600 hover:scale-105'
                  }`}
                  style={{ backgroundColor: p.hex }}
                />
              ))}
            </div>

            <span className="h-4 w-px bg-[#253045] hidden sm:inline-block" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setDoorsOpen((d) => !d)}
              aria-pressed={doorsOpen}
              data-testid="viewer-doors-btn"
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                doorsOpen
                  ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                  : 'bg-[#131926] border-[#253045] text-slate-300 hover:text-white'
              }`}
            >
              <DoorOpen className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{doorsOpen ? 'Close Doors' : 'Open Doors'}</span>
            </button>

            <button
              type="button"
              onClick={() => setLightsOn((l) => !l)}
              aria-pressed={lightsOn}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                lightsOn
                  ? 'bg-[#132638] border-[#38BDF8]/60 text-[#38BDF8]'
                  : 'bg-[#131926] border-[#253045] text-slate-400 hover:text-white'
              }`}
            >
              <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Lights</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              data-testid="viewer-import-glb-btn"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border bg-[#131926] border-[#253045] text-sky-300 hover:text-white hover:border-[#38BDF8] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Import .GLB</span>
            </button>

            {modelSource === 'glb' && (
              <button
                type="button"
                onClick={() => resetProceduralFnRef.current?.()}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border bg-[#131926] border-amber-500/50 text-amber-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Procedural</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setDockExpanded((e) => !e)}
              aria-label={dockExpanded ? 'Hide camera angle presets' : 'Show camera angle presets'}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-300 hover:text-white bg-[#131926] border border-[#253045] rounded-lg cursor-pointer"
            >
              <span>Angles</span>
              {dockExpanded ? (
                <ChevronDown className="w-3 h-3" aria-hidden="true" />
              ) : (
                <ChevronUp className="w-3 h-3" aria-hidden="true" />
              )}
            </button>
          </div>

          {dockExpanded && (
            <div className="mt-2 pt-2 border-t border-[#1C2434] flex flex-wrap items-center justify-center gap-1.5">
              {(
                [
                  { id: 'front34', label: 'Front 3/4' },
                  { id: 'side', label: 'Side Profile' },
                  { id: 'rear34', label: 'Rear 3/4' },
                  { id: 'top', label: 'Top View' },
                  { id: 'interior', label: 'Cabin 360°' },
                ] as Array<{ id: ViewPreset; label: string }>
              ).map((ang) => (
                <button
                  key={ang.id}
                  type="button"
                  onClick={() => setPreset(ang.id)}
                  className={`px-2.5 py-1 text-[10px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    preset === ang.id
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#141A26] text-slate-300 hover:text-white'
                  }`}
                >
                  {ang.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setPreset('front34');
                  setDoorsOpen(false);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 text-[10px] text-slate-400 hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
