import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  Cpu,
  Eye,
  Flame,
  Layers,
  RotateCcw,
} from 'lucide-react';
import type { VehicleSpec } from '../../types/platform';
import type {
  DigitalTwinTelemetry,
  TwinSubsystemId,
} from '../../utils/vehicleIntelligenceEngine';

type TwinViewMode = 'xray' | 'thermal' | 'exterior';
type TwinCamPreset = 'iso34' | 'top' | 'pack' | 'rear_drive';

interface DigitalTwinViewer3DProps {
  vehicle: VehicleSpec | null;
  telemetry: DigitalTwinTelemetry;
  selectedSubsystem: TwinSubsystemId;
  onSelectSubsystem: (sub: TwinSubsystemId) => void;
  heightClass?: string;
}

function thermalColorForTemp(tempC: number, coolC: number, warnC: number, hotC: number, out: THREE.Color): THREE.Color {
  if (tempC <= coolC) return out.setHex(0x06b6d4); // calibrated cyan
  if (tempC <= warnC) {
    const t = (tempC - coolC) / Math.max(1, warnC - coolC);
    return out.setHex(0x10b981).lerp(new THREE.Color(0xf59e0b), t);
  }
  const t = Math.min(1, (tempC - warnC) / Math.max(1, hotC - warnC));
  return out.setHex(0xf59e0b).lerp(new THREE.Color(0xef4444), t);
}

function getTwinCameraPreset(preset: TwinCamPreset): { pos: THREE.Vector3; target: THREE.Vector3 } {
  switch (preset) {
    case 'iso34':
      return { pos: new THREE.Vector3(4.5, 2.25, 4.3), target: new THREE.Vector3(0, 0.58, 0) };
    case 'top':
      return { pos: new THREE.Vector3(0.01, 6.7, 0.85), target: new THREE.Vector3(0, 0.35, 0) };
    case 'pack':
      return { pos: new THREE.Vector3(3.4, 1.35, 2.2), target: new THREE.Vector3(0, 0.32, 0) };
    case 'rear_drive':
      return { pos: new THREE.Vector3(-3.6, 1.55, -3.4), target: new THREE.Vector3(0, 0.52, -0.85) };
  }
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 122);
  grad.addColorStop(0, 'rgba(0,0,0,0.65)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLabGridTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0B101A';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 510, 510);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  return tex;
}

const _tmpColor = new THREE.Color();
const _rayMouse = new THREE.Vector2();

export const DigitalTwinViewer3D: React.FC<DigitalTwinViewer3DProps> = ({
  vehicle,
  telemetry,
  selectedSubsystem,
  onSelectSubsystem,
  heightClass = 'h-[400px] sm:h-[460px]',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [viewMode, setViewMode] = useState<TwinViewMode>('xray');
  const [camPreset, setCamPreset] = useState<TwinCamPreset>('iso34');
  const [dockOpen, setDockOpen] = useState(true);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const stateRef = useRef({
    telemetry,
    viewMode,
    camPreset,
    selectedSubsystem,
    bodyStyle: vehicle?.bodyStyle ?? 'suv',
    paintHex: vehicle?.defaultColorHex ?? '#CBD5E1',
  });
  stateRef.current = {
    telemetry,
    viewMode,
    camPreset,
    selectedSubsystem,
    bodyStyle: vehicle?.bodyStyle ?? 'suv',
    paintHex: vehicle?.defaultColorHex ?? '#CBD5E1',
  };

  const onSelectRef = useRef(onSelectSubsystem);
  onSelectRef.current = onSelectSubsystem;

  const requestRenderRef = useRef<(() => void) | null>(null);
  const applyPresetRef = useRef<((preset: TwinCamPreset) => void) | null>(null);

  useEffect(() => {
    requestRenderRef.current?.();
  }, [telemetry, viewMode, selectedSubsystem, vehicle?.id]);

  useEffect(() => {
    applyPresetRef.current?.(camPreset);
  }, [camPreset]);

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
      setWebglUnavailable(true);
      return;
    }

    const w = container.clientWidth || 720;
    const h = container.clientHeight || 440;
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
    scene.background = new THREE.Color(0x090d15);
    scene.fog = new THREE.Fog(0x090d15, 13, 32);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 60);
    const initCam = getTwinCameraPreset('iso34');
    camera.position.copy(initCam.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(initCam.target);
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 2.2;
    controls.maxDistance = 10.5;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.update();

    // Warm key + cool hemisphere + rim light
    const hemi = new THREE.HemisphereLight(0xbcd8ff, 0x151c29, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 2.2);
    keyLight.position.set(5.5, 8.5, 5.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -4;
    keyLight.shadow.camera.right = 4;
    keyLight.shadow.camera.top = 4;
    keyLight.shadow.camera.bottom = -4;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.15);
    rimLight.position.set(-6.5, 4.5, -5.5);
    scene.add(rimLight);

    // Lab floor grid + calibrated diagnostic pad
    const gridTex = createLabGridTexture();
    gridTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const floorMat = new THREE.MeshStandardMaterial({
      map: gridTex,
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.15,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.04;
    floor.receiveShadow = true;
    scene.add(floor);

    const padMat = new THREE.MeshStandardMaterial({
      color: 0x131b2b,
      roughness: 0.5,
      metalness: 0.35,
    });
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(3.35, 3.5, 0.04, 64), padMat);
    pad.position.y = -0.02;
    pad.receiveShadow = true;
    scene.add(pad);

    const padRingMat = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x0891b2,
      emissiveIntensity: 0.65,
      roughness: 0.25,
      metalness: 0.8,
    });
    const padRing = new THREE.Mesh(new THREE.TorusGeometry(3.36, 0.016, 8, 64), padRingMat);
    padRing.rotation.x = Math.PI / 2;
    padRing.position.y = 0.004;
    scene.add(padRing);

    const shadowTex = createContactShadowTexture();
    const shadowDisc = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 5.3),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.55 })
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.01;
    scene.add(shadowDisc);

    // =========================================================================
    // COMPOSITE DIGITAL TWIN VEHICLE GROUP (Chassis + Internal Subsystems)
    // =========================================================================
    const twinGroup = new THREE.Group();
    scene.add(twinGroup);

    const interactables: THREE.Object3D[] = [];
    const registerClickable = (obj: THREE.Object3D, subsystem: TwinSubsystemId) => {
      obj.userData.subsystem = subsystem;
      interactables.push(obj);
    };

    // 1. Structural Aluminum Skateboard Chassis Frame
    const chassisMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.42,
      metalness: 0.78,
    });
    const chassisFrame = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.07, 4.18), chassisMat);
    chassisFrame.position.set(0, 0.24, 0);
    twinGroup.add(chassisFrame);

    // 2. High-Voltage Skateboard Battery Pack (12 Individual Cell Modules)
    const batteryCaseMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.72,
    });
    const batteryTray = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 2.26), batteryCaseMat);
    batteryTray.position.set(0, 0.32, -0.04);
    registerClickable(batteryTray, 'battery_pack');
    twinGroup.add(batteryTray);

    const cellMaterials: THREE.MeshStandardMaterial[] = [];
    const cellGeo = new THREE.BoxGeometry(0.58, 0.11, 0.3);
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 2; col++) {
        const mat = new THREE.MeshStandardMaterial({
          color: 0x06b6d4,
          emissive: 0x06b6d4,
          emissiveIntensity: 0.55,
          roughness: 0.28,
          metalness: 0.35,
        });
        cellMaterials.push(mat);
        const cellMesh = new THREE.Mesh(cellGeo, mat);
        const cx = col === 0 ? -0.34 : 0.34;
        const cz = -0.92 + row * 0.355;
        cellMesh.position.set(cx, 0.36, cz);
        registerClickable(cellMesh, 'battery_pack');
        twinGroup.add(cellMesh);
      }
    }

    // 3. Front & Rear Electric Drive Units (Motors + Inverters)
    const frontMotorMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.55,
      roughness: 0.3,
      metalness: 0.75,
    });
    const rearMotorMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.65,
      roughness: 0.3,
      metalness: 0.75,
    });
    const motorCylGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.72, 24);
    const inverterGeo = new THREE.BoxGeometry(0.46, 0.14, 0.32);

    const frontMotorMesh = new THREE.Mesh(motorCylGeo, frontMotorMat);
    frontMotorMesh.rotation.z = Math.PI / 2;
    frontMotorMesh.position.set(0, 0.38, 1.46);
    registerClickable(frontMotorMesh, 'front_motor');
    twinGroup.add(frontMotorMesh);

    const frontInverter = new THREE.Mesh(inverterGeo, frontMotorMat);
    frontInverter.position.set(0, 0.58, 1.44);
    registerClickable(frontInverter, 'front_motor');
    twinGroup.add(frontInverter);

    const rearMotorMesh = new THREE.Mesh(motorCylGeo, rearMotorMat);
    rearMotorMesh.rotation.z = Math.PI / 2;
    rearMotorMesh.position.set(0, 0.4, -1.46);
    registerClickable(rearMotorMesh, 'rear_motor');
    twinGroup.add(rearMotorMesh);

    const rearInverter = new THREE.Mesh(inverterGeo, rearMotorMat);
    rearInverter.position.set(0, 0.6, -1.42);
    registerClickable(rearInverter, 'rear_motor');
    twinGroup.add(rearInverter);

    // High-Voltage Orange Power Busbars linking Pack <-> Motors
    const hvCableMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 0.35,
      roughness: 0.4,
      metalness: 0.25,
    });
    [-0.14, 0.14].forEach((bx) => {
      const busbar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 3.0, 10), hvCableMat);
      busbar.rotation.x = Math.PI / 2;
      busbar.position.set(bx, 0.45, 0);
      twinGroup.add(busbar);
    });

    // 4. Thermal Management Radiator & Coolant Manifold (Front Nose)
    const thermalMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0284c7,
      emissiveIntensity: 0.45,
      roughness: 0.32,
      metalness: 0.65,
    });
    const radiatorMesh = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.34, 0.09), thermalMat);
    radiatorMesh.position.set(0, 0.48, 2.02);
    registerClickable(radiatorMesh, 'thermal_hvac');
    twinGroup.add(radiatorMesh);

    // 5. Four Wheels + Brake Rotors + 3D TPMS Pressure Halo Rings
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.86, metalness: 0.06 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.24, metalness: 0.88 });
    const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 28);
    const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.255, 20);
    const rotorGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.05, 20);
    const tpmsRingGeo = new THREE.TorusGeometry(0.41, 0.018, 10, 36);

    const wheelSpecs: Array<{ id: 'FL' | 'FR' | 'RL' | 'RR'; x: number; z: number }> = [
      { id: 'FL', x: 0.9, z: 1.46 },
      { id: 'FR', x: -0.9, z: 1.46 },
      { id: 'RL', x: 0.9, z: -1.46 },
      { id: 'RR', x: -0.9, z: -1.46 },
    ];

    const tpmsRingMats: Record<'FL' | 'FR' | 'RL' | 'RR', THREE.MeshStandardMaterial> = {} as Record<
      'FL' | 'FR' | 'RL' | 'RR',
      THREE.MeshStandardMaterial
    >;
    const brakeRotorMats: Record<'FL' | 'FR' | 'RL' | 'RR', THREE.MeshStandardMaterial> = {} as Record<
      'FL' | 'FR' | 'RL' | 'RR',
      THREE.MeshStandardMaterial
    >;

    wheelSpecs.forEach((ws) => {
      const wg = new THREE.Group();
      wg.position.set(ws.x, 0.36, ws.z);

      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.rotation.z = Math.PI / 2;
      tire.castShadow = !isSoftwareGl;
      registerClickable(tire, 'tyres_tpms');

      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.rotation.z = Math.PI / 2;

      const rotorMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        emissive: 0x000000,
        emissiveIntensity: 0.4,
        roughness: 0.32,
        metalness: 0.85,
      });
      brakeRotorMats[ws.id] = rotorMat;
      const rotor = new THREE.Mesh(rotorGeo, rotorMat);
      rotor.rotation.z = Math.PI / 2;
      rotor.position.x = ws.x > 0 ? -0.11 : 0.11;
      registerClickable(rotor, 'brakes_regen');

      const tpmsMat = new THREE.MeshStandardMaterial({
        color: 0x06b6d4,
        emissive: 0x06b6d4,
        emissiveIntensity: 0.75,
        roughness: 0.25,
        metalness: 0.4,
      });
      tpmsRingMats[ws.id] = tpmsMat;
      const tpmsRing = new THREE.Mesh(tpmsRingGeo, tpmsMat);
      tpmsRing.rotation.y = Math.PI / 2;
      tpmsRing.position.x = ws.x > 0 ? 0.14 : -0.14;
      registerClickable(tpmsRing, 'tyres_tpms');

      wg.add(tire, rim, rotor, tpmsRing);
      twinGroup.add(wg);
    });

    // 6. Sculpted Aerodynamic Outer Body Shell (ExtrudeGeometry side silhouette -> X-Ray ghost or Solid Paint)
    const bodyShape = new THREE.Shape();
    bodyShape.moveTo(-2.22, 0.32);
    bodyShape.lineTo(-2.12, 0.88);
    bodyShape.quadraticCurveTo(-1.82, 1.05, -1.32, 1.38);
    bodyShape.quadraticCurveTo(-0.55, 1.56, 0.35, 1.48);
    bodyShape.quadraticCurveTo(0.88, 1.32, 1.24, 0.96);
    bodyShape.lineTo(2.08, 0.8);
    bodyShape.quadraticCurveTo(2.28, 0.66, 2.24, 0.36);
    bodyShape.lineTo(1.88, 0.28);
    bodyShape.lineTo(-1.92, 0.28);
    bodyShape.closePath();

    const bodyExtrudeGeo = new THREE.ExtrudeGeometry(bodyShape, {
      depth: 1.66,
      bevelEnabled: true,
      bevelThickness: 0.11,
      bevelSize: 0.09,
      bevelSegments: 3,
    });
    bodyExtrudeGeo.center();
    // Rotate so length runs along Z (+Z front, -Z rear) and width along X
    bodyExtrudeGeo.rotateY(Math.PI / 2);

    const shellMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(stateRef.current.paintHex),
      metalness: 0.42,
      roughness: 0.22,
      clearcoat: 0.85,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const bodyShellMesh = new THREE.Mesh(bodyExtrudeGeo, shellMat);
    bodyShellMesh.position.set(0, 0.92, 0);
    bodyShellMesh.renderOrder = 3;
    twinGroup.add(bodyShellMesh);

    const shellWireGeo = new THREE.EdgesGeometry(bodyExtrudeGeo, 24);
    const shellWireMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.38,
    });
    const shellWire = new THREE.LineSegments(shellWireGeo, shellWireMat);
    shellWire.position.copy(bodyShellMesh.position);
    twinGroup.add(shellWire);

    // Subtle LED light bars
    const frontLed = new THREE.Mesh(
      new THREE.BoxGeometry(1.42, 0.045, 0.04),
      new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
    );
    frontLed.position.set(0, 0.72, 2.28);
    const rearLed = new THREE.Mesh(
      new THREE.BoxGeometry(1.48, 0.045, 0.04),
      new THREE.MeshBasicMaterial({ color: 0xef4444 })
    );
    rearLed.position.set(0, 0.82, -2.26);
    twinGroup.add(frontLed, rearLed);

    // =========================================================================
    // RENDER-ON-DEMAND + SOFTWARE-WEBGL FENCE SYNC + RAYCASTING
    // =========================================================================
    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 65);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const syncMaterialsFromTelemetry = () => {
      const { telemetry: tel, viewMode: mode, selectedSubsystem: sub, paintHex } = stateRef.current;

      // Shell opacity & mode styling
      if (mode === 'exterior') {
        shellMat.color.set(paintHex);
        shellMat.transparent = false;
        shellMat.opacity = 1.0;
        shellMat.depthWrite = true;
        shellWireMat.opacity = 0.08;
      } else if (mode === 'thermal') {
        shellMat.color.setHex(0x162033);
        shellMat.transparent = true;
        shellMat.opacity = 0.16;
        shellMat.depthWrite = false;
        shellWireMat.opacity = 0.5;
      } else {
        shellMat.color.set(paintHex);
        shellMat.transparent = true;
        shellMat.opacity = 0.25;
        shellMat.depthWrite = false;
        shellWireMat.opacity = 0.36;
      }
      shellMat.needsUpdate = true;

      // Battery cell modules: thermal color + SoC illuminated cell count
      const activeCells = Math.max(1, Math.round((tel.batteryPct / 100) * cellMaterials.length));
      const battCol = thermalColorForTemp(tel.batteryTempC, 28, 39, 49, _tmpColor).clone();
      const battSelectedBoost = sub === 'battery_pack' ? 0.55 : 0;
      const isCharging = tel.powerKw < -5;

      cellMaterials.forEach((mat, idx) => {
        const isChargedCell = idx < activeCells;
        if (mode === 'thermal') {
          mat.color.copy(battCol);
          mat.emissive.copy(battCol);
          mat.emissiveIntensity = (isChargedCell ? 0.85 : 0.35) + battSelectedBoost;
        } else if (isChargedCell) {
          const baseCol = isCharging ? new THREE.Color(0x10b981) : battCol;
          mat.color.copy(baseCol);
          mat.emissive.copy(baseCol);
          mat.emissiveIntensity = 0.6 + battSelectedBoost;
        } else {
          mat.color.setHex(0x1e293b);
          mat.emissive.setHex(0x0f172a);
          mat.emissiveIntensity = 0.15;
        }
      });

      // Front & Rear drive units thermal tint
      const frontCol = thermalColorForTemp(tel.motorFrontTempC, 42, 72, 100, _tmpColor).clone();
      frontMotorMat.color.copy(frontCol);
      frontMotorMat.emissive.copy(frontCol);
      frontMotorMat.emissiveIntensity = 0.55 + (sub === 'front_motor' ? 0.55 : 0);

      const rearCol = thermalColorForTemp(tel.motorRearTempC, 45, 75, 102, _tmpColor).clone();
      rearMotorMat.color.copy(rearCol);
      rearMotorMat.emissive.copy(rearCol);
      rearMotorMat.emissiveIntensity = 0.65 + (sub === 'rear_motor' ? 0.55 : 0);

      // HV cable glow scales with |powerKw|
      hvCableMat.emissiveIntensity = Math.min(1.4, 0.2 + Math.abs(tel.powerKw) / 95);

      // Thermal radiator
      const radCol = thermalColorForTemp(tel.batteryTempC, 26, 38, 48, _tmpColor).clone();
      thermalMat.color.copy(radCol);
      thermalMat.emissive.copy(radCol);
      thermalMat.emissiveIntensity = 0.45 + (sub === 'thermal_hvac' ? 0.6 : 0);

      // Wheels TPMS halos & brake rotor thermal color
      tel.wheels.forEach((wheel) => {
        const ringMat = tpmsRingMats[wheel.id];
        if (ringMat) {
          if (wheel.status === 'critical') {
            ringMat.color.setHex(0xef4444);
            ringMat.emissive.setHex(0xef4444);
            ringMat.emissiveIntensity = 1.45;
          } else if (wheel.status === 'low_pressure') {
            ringMat.color.setHex(0xf59e0b);
            ringMat.emissive.setHex(0xf59e0b);
            ringMat.emissiveIntensity = 1.15;
          } else {
            ringMat.color.setHex(0x06b6d4);
            ringMat.emissive.setHex(0x06b6d4);
            ringMat.emissiveIntensity = 0.55 + (sub === 'tyres_tpms' ? 0.45 : 0);
          }
        }
        const rotorMat = brakeRotorMats[wheel.id];
        if (rotorMat) {
          const bCol = thermalColorForTemp(wheel.brakeTempC, 50, 88, 130, _tmpColor).clone();
          rotorMat.emissive.copy(bCol);
          rotorMat.emissiveIntensity =
            wheel.brakeTempC > 65 ? 0.65 : sub === 'brakes_regen' ? 0.7 : 0.15;
        }
      });
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        syncMaterialsFromTelemetry();
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    requestRenderRef.current = requestRender;
    applyPresetRef.current = (preset: TwinCamPreset) => {
      const vecs = getTwinCameraPreset(preset);
      camera.position.copy(vecs.pos);
      controls.target.copy(vecs.target);
      controls.update();
      requestRender();
    };

    controls.addEventListener('change', requestRender);

    // Raycasting on click to inspect 3D vehicle subsystems
    const raycaster = new THREE.Raycaster();
    let pointerDownPos = { x: 0, y: 0 };
    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      _rayMouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _rayMouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_rayMouse, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      if (hits.length > 0) {
        const sub = hits[0].object.userData.subsystem as TwinSubsystemId | undefined;
        if (sub) {
          onSelectRef.current(sub);
          requestRender();
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (disposed || !container) return;
      const nw = container.clientWidth;
      const nh = container.clientHeight;
      if (nw < 8 || nh < 8) return;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      requestRender();
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      requestRenderRef.current = null;
      applyPresetRef.current = null;
      envTex.dispose();
      gridTex.dispose();
      shadowTex.dispose();
      bodyExtrudeGeo.dispose();
      shellWireGeo.dispose();
      cellGeo.dispose();
      motorCylGeo.dispose();
      inverterGeo.dispose();
      tireGeo.dispose();
      rimGeo.dispose();
      rotorGeo.dispose();
      tpmsRingGeo.dispose();
      floorMat.dispose();
      padMat.dispose();
      padRingMat.dispose();
      chassisMat.dispose();
      batteryCaseMat.dispose();
      cellMaterials.forEach((m) => m.dispose());
      frontMotorMat.dispose();
      rearMotorMat.dispose();
      hvCableMat.dispose();
      thermalMat.dispose();
      tireMat.dispose();
      rimMat.dispose();
      Object.values(tpmsRingMats).forEach((m) => m.dispose());
      Object.values(brakeRotorMats).forEach((m) => m.dispose());
      shellMat.dispose();
      shellWireMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const vehicleTitle = vehicle ? `${vehicle.make} ${vehicle.model}` : 'Tesla360 Reference EV';

  return (
    <div
      className={`relative w-full ${heightClass} rounded-xl overflow-hidden border border-[#1E293B] bg-[#090D15] select-none`}
      data-testid="digital-twin-3d-stage"
      data-view-mode={viewMode}
      data-selected-subsystem={selectedSubsystem}
    >
      {webglUnavailable ? (
        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-slate-300">
          <Cpu className="w-8 h-8 text-cyan-400 mb-2" aria-hidden="true" />
          <p className="text-sm font-semibold text-white">{vehicleTitle} · Digital Twin</p>
          <p className="text-xs text-slate-400 mt-1">
            WebGL 3D rendering is unavailable in this browser; telemetry readouts remain active.
          </p>
        </div>
      ) : (
        <div
          ref={mountRef}
          className="w-full h-full cursor-grab active:cursor-grabbing"
          aria-label={`Interactive 3D Digital Twin of ${vehicleTitle}. Click any subsystem or drag to orbit.`}
        />
      )}

      {/* Minimal Top-Left Provenance & Thermal Legend (No backdrop-blur over WebGL) */}
      <div className="absolute top-3 left-3 pointer-events-none bg-[#0B0F18]/92 border border-[#1E293B] rounded-lg px-3 py-2 max-w-[300px]">
        <div className="text-xs font-semibold text-white truncate">
          {vehicleTitle} · 3D Digital Twin
        </div>
        <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
          {telemetry.sourceMode === 'live_bridge'
            ? 'Live Telemetry Bridge · JSON Input'
            : telemetry.sourceMode === 'manual_override'
            ? 'Manual Telemetry Override · Procedural 3D'
            : 'Simulated Telemetry · Procedural 3D'}
        </div>
        <div className="mt-1.5 flex items-center gap-2 text-[10px] font-mono tabular-nums text-slate-400">
          <span className="text-cyan-400">Cool</span>
          <span className="h-1.5 flex-1 rounded-full bg-gradient-to-r from-cyan-500 via-amber-400 to-rose-500" />
          <span className="text-rose-400">Hot / Fault</span>
        </div>
      </div>

      {/* Top-Right Compact Power & Thermal Readout */}
      <div className="hidden sm:block absolute top-3 right-3 pointer-events-none bg-[#0B0F18]/92 border border-[#1E293B] rounded-lg px-3 py-2 text-right">
        <div className="text-[10px] text-slate-400">Click 3D Pack / Motors / Tyres</div>
        <div className="text-sm font-mono tabular-nums font-semibold text-white mt-0.5">
          {telemetry.powerKw < 0
            ? `Charging ${Math.abs(telemetry.powerKw).toFixed(1)} kW`
            : `${telemetry.powerKw.toFixed(1)} kW Draw`}
          <span className="text-slate-500 mx-1.5">·</span>
          <span className="text-cyan-400">{telemetry.speedKmh.toFixed(0)} km/h</span>
        </div>
      </div>

      {/* Unified Collapsible Bottom Control Dock (Zero Viewport Occlusion) */}
      <div className="absolute bottom-3 left-3 right-3 flex flex-col items-center pointer-events-none">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          aria-expanded={dockOpen}
          className="pointer-events-auto mb-1 inline-flex items-center gap-1 px-2.5 py-0.5 text-[10px] font-medium text-slate-300 hover:text-white bg-[#0B0F18]/95 border border-[#243045] rounded-md cursor-pointer"
        >
          {dockOpen ? <ChevronDown className="w-3 h-3" aria-hidden="true" /> : <ChevronUp className="w-3 h-3" aria-hidden="true" />}
          <span>{dockOpen ? 'Hide 3D Controls' : 'Show 3D Controls'}</span>
        </button>

        {dockOpen && (
          <div className="pointer-events-auto bg-[#0B0F18]/95 border border-[#243045] rounded-xl px-3 py-2 max-w-full flex flex-wrap items-center justify-center gap-2">
            <div className="flex items-center gap-1 bg-[#111827] p-0.5 rounded-lg" role="group" aria-label="Digital twin rendering mode">
              {(
                [
                  { id: 'xray', label: 'X-Ray Chassis', icon: <Layers className="w-3 h-3" aria-hidden="true" /> },
                  { id: 'thermal', label: 'Thermal Map', icon: <Flame className="w-3 h-3" aria-hidden="true" /> },
                  { id: 'exterior', label: 'Exterior', icon: <Eye className="w-3 h-3" aria-hidden="true" /> },
                ] as Array<{ id: TwinViewMode; label: string; icon: React.ReactNode }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setViewMode(m.id)}
                  aria-pressed={viewMode === m.id}
                  data-testid={`twin-mode-${m.id}`}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    viewMode === m.id
                      ? 'bg-[#0891B2] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {m.icon}
                  <span>{m.label}</span>
                </button>
              ))}
            </div>

            <span className="h-4 w-px bg-[#243045] hidden sm:inline-block" aria-hidden="true" />

            <div className="flex items-center gap-1" role="group" aria-label="Camera presets">
              {(
                [
                  { id: 'iso34', label: '3/4 View' },
                  { id: 'pack', label: 'Battery Pack' },
                  { id: 'rear_drive', label: 'Drive Unit' },
                  { id: 'top', label: 'Top X-Ray' },
                ] as Array<{ id: TwinCamPreset; label: string }>
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCamPreset(c.id)}
                  aria-pressed={camPreset === c.id}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    camPreset === c.id
                      ? 'bg-[#1D4ED8] text-white'
                      : 'bg-[#111827] text-slate-300 hover:text-white'
                  }`}
                >
                  {c.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setViewMode('xray');
                  setCamPreset('iso34');
                  onSelectSubsystem('battery_pack');
                }}
                aria-label="Reset digital twin view"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-400 hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
