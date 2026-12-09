import * as THREE from 'three';
import {
  BuildingArchetype,
  DetectedObjectClass,
  TrafficSignalState,
} from '../types/trip';

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
  grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.34)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface EgoVehicleParts {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  brakeLights: THREE.Mesh[];
  leftSignal: THREE.Mesh;
  rightSignal: THREE.Mesh;
}

/**
 * Creates a sculpted lower fastback chassis (hood, shoulder haunches, trunk deck, rear bumper),
 * aligned facing -Z forward.
 */
function createLowerChassisGeometry(width: number, length: number, beltHeight: number): THREE.ExtrudeGeometry {
  const hl = length / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hl, 0.24);
  shape.lineTo(hl, 0.24);
  shape.lineTo(hl * 0.99, beltHeight * 0.72);
  shape.lineTo(hl * 0.86, beltHeight);
  shape.lineTo(hl * 0.42, beltHeight * 1.02);
  shape.lineTo(-hl * 0.48, beltHeight * 0.94);
  shape.lineTo(-hl * 0.94, beltHeight * 0.74);
  shape.lineTo(-hl, 0.28);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a narrower tapered fastback glasshouse & roof cap sitting on top of the chassis beltline.
 */
function createTaperedCabinGeometry(
  cabinWidth: number,
  length: number,
  baseY: number,
  roofHeight: number
): THREE.ExtrudeGeometry {
  const hl = length / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hl * 0.52, baseY);
  shape.lineTo(hl * 0.64, baseY);
  shape.lineTo(hl * 0.28, baseY + roofHeight);
  shape.lineTo(-hl * 0.16, baseY + roofHeight * 1.02);
  shape.lineTo(-hl * 0.52, baseY);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: cabinWidth,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -cabinWidth / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createWheelMesh(radius: number, width: number): THREE.Mesh {
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x11141b,
    roughness: 0.9,
    metalness: 0.05,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    metalness: 0.88,
    roughness: 0.24,
  });

  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 20);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width + 0.02, 12);
  rimGeo.rotateZ(Math.PI / 2);

  const tire = new THREE.Mesh(tireGeo, tireMat);
  const rim = new THREE.Mesh(rimGeo, alloyMat);
  tire.add(rim);
  tire.castShadow = true;
  return tire;
}

function createHeadlightBeamTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(64, 256, 64, 0);
  grad.addColorStop(0, 'rgba(219, 234, 254, 0.26)');
  grad.addColorStop(0.55, 'rgba(186, 230, 253, 0.09)');
  grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(40, 256);
  ctx.lineTo(88, 256);
  ctx.lineTo(126, 0);
  ctx.lineTo(2, 0);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTeslaEgoVehicle(shadowTex: THREE.CanvasTexture): EgoVehicleParts {
  const group = new THREE.Group();

  const shadowDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 5.5),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.78,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.015;
  group.add(shadowDisc);

  // Subtle realistic low-beam headlight projection onto dark asphalt
  const beamMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 13.5),
    new THREE.MeshBasicMaterial({
      map: createHeadlightBeamTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.65,
    })
  );
  beamMesh.rotation.x = -Math.PI / 2;
  beamMesh.position.set(0, 0.018, -9.0);
  group.add(beamMesh);

  // Sleek Pearl-Titanium Metallic Paint (Authentic Tesla FSD ego render with sculpted shading)
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: 0xb6c2d2,
    metalness: 0.74,
    roughness: 0.28,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x070c16,
    metalness: 0.25,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x111620,
    metalness: 0.3,
    roughness: 0.7,
  });

  const bodyMesh = new THREE.Mesh(createLowerChassisGeometry(1.86, 4.55, 0.88), paintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  const cabinGlass = new THREE.Mesh(createTaperedCabinGeometry(1.42, 4.45, 0.85, 0.52), glassMat);
  cabinGlass.castShadow = true;
  group.add(cabinGlass);

  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.04, 1.35), paintMat);
  roofCap.position.set(0, 1.4, -0.05);
  group.add(roofCap);

  const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.14, 4.46), trimMat);
  skirt.position.set(0, 0.22, 0);
  group.add(skirt);

  [-0.99, 0.99].forEach((mx) => {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.22), paintMat);
    mirror.position.set(mx, 0.88, -0.62);
    group.add(mirror);
  });

  const rearPlate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.5, 0.12),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45 })
  );
  rearPlate.position.set(0, 0.54, 2.34);
  group.add(rearPlate);

  const wheels: THREE.Mesh[] = [];
  const wheelCoords: Array<[number, number]> = [
    [-0.92, -1.36],
    [0.92, -1.36],
    [-0.92, 1.36],
    [0.92, 1.36],
  ];
  wheelCoords.forEach(([wx, wz]) => {
    const wMesh = createWheelMesh(0.34, 0.24);
    wMesh.position.set(wx, 0.34, wz);
    group.add(wMesh);
    wheels.push(wMesh);
  });

  const headMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: 0xbae6fd,
    emissiveIntensity: 2.5,
  });
  [-0.66, 0.66].forEach((hx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.08, 0.08), headMat);
    hl.position.set(hx, 0.56, -2.29);
    group.add(hl);
  });

  const brakeLights: THREE.Mesh[] = [];
  [-0.64, 0.64].forEach((bx) => {
    const blMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 1.2,
    });
    const bl = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.08, 0.08), blMat);
    bl.position.set(bx, 0.72, 2.28);
    group.add(bl);
    brakeLights.push(bl);
  });

  const leftSignal = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.07, 0.08),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0 })
  );
  leftSignal.position.set(-0.91, 0.72, 2.28);
  const rightSignal = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.07, 0.08),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0 })
  );
  rightSignal.position.set(0.91, 0.72, 2.28);
  group.add(leftSignal, rightSignal);

  return { group, wheels, brakeLights, leftSignal, rightSignal };
}

function getBoxColorHex(
  cls: DetectedObjectClass,
  isLeadInLane: boolean,
  riskLevel: 'nominal' | 'caution' | 'critical',
  wrongSide: boolean,
  aggressiveWeave: boolean
): number {
  if (wrongSide || aggressiveWeave || riskLevel === 'critical') return 0xef4444;
  if (isLeadInLane) return 0x38bdf8;
  if (cls === 'pedestrian' || cls === 'animal') return 0xf59e0b;
  if (cls === 'pothole' || cls === 'debris') return 0xf43f5e;
  if (cls === 'waterlogging') return 0x06b6d4;
  if (cls === 'speed_breaker') return 0xeab308;
  return 0x475569;
}

function addPerceptionGroundBracket(
  group: THREE.Group,
  w: number,
  l: number,
  colorHex: number,
  opacity = 0.65
) {
  const frameGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.18, 0.04, l + 0.18));
  const frame = new THREE.LineSegments(
    frameGeo,
    new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity })
  );
  frame.position.y = 0.03;
  group.add(frame);
}

/**
 * Builds authentic real-life Tesla FSD / Waymo spatial perception 3D road actors
 * (muted titanium/graphite vehicles, natural charcoal human silhouettes with asphalt-projected
 * yield corridors, realistic dark steel signal gantries, and crisp road hazards — zero cartoon toys).
 */
export function createPerceptionActorGroup(
  params: {
    className: DetectedObjectClass;
    isLeadInLane: boolean;
    riskLevel: 'nominal' | 'caution' | 'critical';
    wrongSide: boolean;
    aggressiveWeave: boolean;
    signalState?: TrafficSignalState;
    crossingRoad?: boolean;
    appearanceSeed?: number;
  },
  shadowTex?: THREE.CanvasTexture
): THREE.Group {
  const {
    className,
    isLeadInLane,
    riskLevel,
    wrongSide,
    aggressiveWeave,
    signalState = 'green',
    crossingRoad = false,
    appearanceSeed = 0,
  } = params;
  const group = new THREE.Group();
  const colorHex = getBoxColorHex(className, isLeadInLane, riskLevel, wrongSide, aggressiveWeave);
  const isHazardous = wrongSide || aggressiveWeave || riskLevel === 'critical' || isLeadInLane;

  if (className === 'pothole') {
    const rim = new THREE.Mesh(
      new THREE.RingGeometry(0.58, 0.9, 20),
      new THREE.MeshStandardMaterial({ color: 0x161b22, roughness: 0.98, side: THREE.DoubleSide })
    );
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = 0.022;
    const hole = new THREE.Mesh(
      new THREE.CircleGeometry(0.58, 20),
      new THREE.MeshStandardMaterial({ color: 0x07090d, roughness: 0.99 })
    );
    hole.rotation.x = -Math.PI / 2;
    hole.position.y = 0.025;
    const highlight = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 0.98, 24),
      new THREE.MeshBasicMaterial({ color: 0xf43f5e, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    highlight.rotation.x = -Math.PI / 2;
    highlight.position.y = 0.028;
    group.add(rim, hole, highlight);
    return group;
  }

  if (className === 'waterlogging') {
    const puddle = new THREE.Mesh(
      new THREE.CircleGeometry(1.5, 24),
      new THREE.MeshStandardMaterial({
        color: 0x172a3a,
        roughness: 0.05,
        metalness: 0.55,
        transparent: true,
        opacity: 0.72,
      })
    );
    puddle.rotation.x = -Math.PI / 2;
    puddle.scale.set(1.25, 0.78, 1);
    puddle.position.y = 0.024;
    group.add(puddle);
    return group;
  }

  if (className === 'speed_breaker') {
    const humpGeo = new THREE.CylinderGeometry(0.22, 0.22, 3.2, 14, 1, false, 0, Math.PI);
    humpGeo.rotateZ(Math.PI / 2);
    const hump = new THREE.Mesh(
      humpGeo,
      new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.82, metalness: 0.08 })
    );
    hump.scale.set(1, 0.42, 1.3);
    hump.position.y = 0.015;
    group.add(hump);
    return group;
  }

  if (className === 'traffic_light') {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x263142, metalness: 0.78, roughness: 0.34 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 5.4, 12), poleMat);
    pole.position.set(2.35, 2.7, 0);

    const controlBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.54, 0.22),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.4 })
    );
    controlBox.position.set(2.55, 1.55, 0);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.12, 0.12), poleMat);
    arm.position.set(1.12, 5.15, 0);

    const housingMat = new THREE.MeshStandardMaterial({ color: 0x0b1018, roughness: 0.5, metalness: 0.35 });
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.48, 1.34, 0.32), housingMat);
    housing.position.set(0, 4.68, 0);

    // Subtle precision wireframe rim around signal head (amber caution outline when signal is OFF)
    const rimEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(0.56, 1.42, 0.38)),
      new THREE.LineBasicMaterial({
        color: signalState === 'off' ? 0xf59e0b : 0x334155,
        transparent: true,
        opacity: signalState === 'off' ? 0.95 : 0.45,
      })
    );
    rimEdges.position.set(0, 4.68, 0);

    const isRed = signalState === 'red';
    const isAmber = signalState === 'amber';
    const isGreen = signalState === 'green';

    const makeLens = (y: number, litColor: number, offColor: number, isLit: boolean) => {
      const lens = new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 14, 14),
        new THREE.MeshStandardMaterial({
          color: isLit ? litColor : offColor,
          emissive: isLit ? litColor : 0x000000,
          emissiveIntensity: isLit ? 3.2 : 0,
          roughness: 0.18,
          metalness: 0.2,
        })
      );
      lens.position.set(0, y, 0.15);
      const visor = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.14, 0.18, 10, 1, true, 0, Math.PI),
        housingMat
      );
      visor.rotation.z = Math.PI / 2;
      visor.rotation.y = Math.PI / 2;
      visor.position.set(0, y + 0.04, 0.22);
      group.add(lens, visor);
      return lens;
    };

    makeLens(5.08, 0xef4444, 0x1a1214, isRed);
    makeLens(4.68, 0xf59e0b, 0x1a1711, isAmber);
    makeLens(4.28, 0x22c55e, 0x111a14, isGreen);

    group.add(pole, controlBox, arm, housing, rimEdges);
    return group;
  }

  if (shadowTex) {
    const sw = className === 'motorcycle' || className === 'pedestrian' ? 1.3 : 2.7;
    const sl = className === 'truck' || className === 'bus' ? 7.6 : className === 'motorcycle' ? 2.4 : 4.8;
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(sw, sl),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.68 })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.015;
    group.add(shadow);
  }

  if (className === 'car') {
    // Authentic muted metallic automotive paint palette (gunmetal, titanium silver, dark crimson for wrong-side)
    const carPaintColor = wrongSide ? 0x991b1b : isLeadInLane ? 0x8a99ad : 0x475569;
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: carPaintColor,
      metalness: 0.68,
      roughness: 0.24,
      clearcoat: 0.95,
      clearcoatRoughness: 0.1,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x090e17,
      metalness: 0.28,
      roughness: 0.06,
      clearcoat: 1.0,
    });

    const body = new THREE.Mesh(createLowerChassisGeometry(1.8, 4.35, 0.85), paintMat);
    body.castShadow = true;
    body.receiveShadow = true;
    const glass = new THREE.Mesh(createTaperedCabinGeometry(1.36, 4.25, 0.82, 0.49), glassMat);
    glass.castShadow = true;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.04, 1.25), paintMat);
    roof.position.set(0, 1.34, -0.05);
    group.add(body, glass, roof);

    [
      [-0.88, -1.3],
      [0.88, -1.3],
      [-0.88, 1.3],
      [0.88, 1.3],
    ].forEach(([wx, wz]) => {
      const w = createWheelMesh(0.32, 0.22);
      w.position.set(wx, 0.32, wz);
      group.add(w);
    });

    const lampColor = wrongSide ? 0xe0f2fe : 0xef4444;
    const lampMat = new THREE.MeshStandardMaterial({
      color: lampColor,
      emissive: lampColor,
      emissiveIntensity: wrongSide ? 2.4 : 1.7,
    });
    [-0.62, 0.62].forEach((lx) => {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, 0.08), lampMat);
      lamp.position.set(lx, 0.68, 2.18);
      group.add(lamp);
    });

    if (isHazardous) {
      addPerceptionGroundBracket(group, 1.92, 4.5, colorHex, 0.88);
    }
    return group;
  }

  if (className === 'motorcycle' || className === 'bicycle') {
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x263142,
      metalness: 0.72,
      roughness: 0.28,
    });
    const tankMat = new THREE.MeshPhysicalMaterial({
      color: 0x475569,
      metalness: 0.65,
      roughness: 0.22,
      clearcoat: 0.9,
    });
    const jacketMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });
    const helmetMat = new THREE.MeshPhysicalMaterial({ color: 0x94a3b8, roughness: 0.2, clearcoat: 0.85 });

    const fw = createWheelMesh(0.3, 0.1);
    fw.position.set(0, 0.3, -0.68);
    const rw = createWheelMesh(0.3, 0.12);
    rw.position.set(0, 0.3, 0.66);
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 1.15), frameMat);
    chassis.position.set(0, 0.55, 0);
    const tank = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.52), tankMat);
    tank.position.set(0, 0.78, -0.22);
    const handlebar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.05, 0.07), frameMat);
    handlebar.position.set(0, 0.96, -0.48);

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.42, 4, 8), jacketMat);
    torso.position.set(0, 1.12, 0.14);
    torso.rotation.x = 0.22;
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 12), helmetMat);
    helmet.position.set(0, 1.54, 0.04);

    const tail = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.07, 0.06),
      new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.8 })
    );
    tail.position.set(0, 0.68, 0.78);

    group.add(fw, rw, chassis, tank, handlebar, torso, helmet, tail);
    if (isHazardous) {
      addPerceptionGroundBracket(group, 0.88, 2.0, colorHex, 0.8);
    }
    return group;
  }

  if (className === 'truck' || className === 'bus') {
    const isBus = className === 'bus';
    const cabMat = new THREE.MeshStandardMaterial({
      color: isBus ? 0x475569 : 0x525e70,
      roughness: 0.42,
      metalness: 0.38,
    });
    const cargoMat = new THREE.MeshStandardMaterial({
      color: isBus ? 0x64748b : 0x707d90,
      roughness: 0.55,
      metalness: 0.32,
    });
    const windshieldMat = new THREE.MeshPhysicalMaterial({
      color: 0x0a0f18,
      roughness: 0.08,
      metalness: 0.3,
      clearcoat: 1.0,
    });

    if (isBus) {
      const hull = new THREE.Mesh(new THREE.BoxGeometry(2.35, 2.65, 7.2), cabMat);
      hull.position.set(0, 1.65, 0);
      hull.castShadow = true;
      const winStrip = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.85, 6.4), windshieldMat);
      winStrip.position.set(0, 2.05, 0);
      group.add(hull, winStrip);
    } else {
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.22, 2.15, 1.95), cabMat);
      cab.position.set(0, 1.38, -2.55);
      cab.castShadow = true;
      const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.78, 0.1), windshieldMat);
      cabGlass.position.set(0, 1.78, -3.52);
      const container = new THREE.Mesh(new THREE.BoxGeometry(2.38, 2.48, 5.15), cargoMat);
      container.position.set(0, 1.72, 1.05);
      container.castShadow = true;
      group.add(cab, cabGlass, container);
    }

    // Rear red tail lamps
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 1.6,
    });
    [-0.95, 0.95].forEach((tx) => {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.08), tailMat);
      tl.position.set(tx, 0.85, 3.63);
      group.add(tl);
    });

    [
      [-1.08, -2.4],
      [1.08, -2.4],
      [-1.08, 0.65],
      [1.08, 0.65],
      [-1.08, 2.25],
      [1.08, 2.25],
    ].forEach(([wx, wz]) => {
      const w = createWheelMesh(0.46, 0.28);
      w.position.set(wx, 0.46, wz);
      group.add(w);
    });

    if (isHazardous) {
      addPerceptionGroundBracket(group, 2.55, 7.4, colorHex, 0.8);
    }
    return group;
  }

  if (className === 'pedestrian') {
    // Realistic natural muted commuter silhouettes (charcoal, slate, navy, warm stone — zero cartoon neon)
    const outfitPalettes = [
      { top: 0x64748b, bottom: 0x1e293b, hasPack: true },
      { top: 0x475569, bottom: 0x0f172a, hasPack: false },
      { top: 0x94a3b8, bottom: 0x273244, hasPack: true },
      { top: 0x52525b, bottom: 0x18181b, hasPack: false },
      { top: 0x78716c, bottom: 0x1c1917, hasPack: true },
    ];
    const variantIdx = Math.abs(appearanceSeed) % outfitPalettes.length;
    const palette = outfitPalettes[variantIdx];

    const shirtMat = new THREE.MeshStandardMaterial({
      color: palette.top,
      roughness: 0.78,
      metalness: 0.08,
    });
    const pantMat = new THREE.MeshStandardMaterial({ color: palette.bottom, roughness: 0.88 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.92 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0x8b6b56, roughness: 0.74 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.9 });

    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.1, 0.84, 0);
    const leftLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.56, 4, 8), pantMat);
    leftLeg.position.set(0, -0.4, 0);
    leftLeg.castShadow = true;
    const leftShoe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.22), shoeMat);
    leftShoe.position.set(0, -0.78, -0.04);
    leftLegPivot.add(leftLeg, leftShoe);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.1, 0.84, 0);
    const rightLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.56, 4, 8), pantMat);
    rightLeg.position.set(0, -0.4, 0);
    rightLeg.castShadow = true;
    const rightShoe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.22), shoeMat);
    rightShoe.position.set(0, -0.78, -0.04);
    rightLegPivot.add(rightLeg, rightShoe);

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.36, 4, 10), shirtMat);
    torso.scale.set(1.05, 1.0, 0.68);
    torso.position.set(0, 1.14, 0);
    torso.castShadow = true;

    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.24, 1.34, 0);
    const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.38, 4, 6), shirtMat);
    leftArm.position.set(0, -0.22, 0);
    leftArmPivot.add(leftArm);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.24, 1.34, 0);
    const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.38, 4, 6), shirtMat);
    rightArm.position.set(0, -0.22, 0);
    rightArmPivot.add(rightArm);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 14), skinMat);
    head.position.set(0, 1.59, 0);
    head.castShadow = true;
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.125, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hairMat
    );
    hair.position.set(0, 1.61, 0);

    group.add(leftLegPivot, rightLegPivot, torso, leftArmPivot, rightArmPivot, head, hair);

    if (palette.hasPack) {
      const pack = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.36, 0.14),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 })
      );
      pack.position.set(0, 1.16, 0.16);
      group.add(pack);
    }

    // Authentic Tesla FSD / Waymo asphalt-projected crossing yield corridor & subtle contour ring (zero game diamonds!)
    if (crossingRoad) {
      const ringColor = riskLevel === 'critical' ? 0xef4444 : 0xf59e0b;
      const crossRing = new THREE.Mesh(
        new THREE.RingGeometry(0.54, 0.62, 28),
        new THREE.MeshBasicMaterial({
          color: ringColor,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
        })
      );
      crossRing.rotation.x = -Math.PI / 2;
      crossRing.position.y = 0.036;

      const yieldDisc = new THREE.Mesh(
        new THREE.CircleGeometry(0.54, 24),
        new THREE.MeshBasicMaterial({
          color: ringColor,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
        })
      );
      yieldDisc.rotation.x = -Math.PI / 2;
      yieldDisc.position.y = 0.032;

      const trajBar = new THREE.Mesh(
        new THREE.PlaneGeometry(0.32, 2.4),
        new THREE.MeshBasicMaterial({
          color: ringColor,
          transparent: true,
          opacity: 0.34,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      trajBar.rotation.x = -Math.PI / 2;
      trajBar.position.set(0, 0.034, -1.45);

      group.add(crossRing, yieldDisc, trajBar);
      group.userData.yieldRing = crossRing;
    }

    group.scale.setScalar(0.96 + (variantIdx % 3) * 0.05);
    group.userData.isPedestrian = true;
    group.userData.leftLegPivot = leftLegPivot;
    group.userData.rightLegPivot = rightLegPivot;
    group.userData.leftArmPivot = leftArmPivot;
    group.userData.rightArmPivot = rightArmPivot;

    addPerceptionGroundBracket(group, 0.8, 0.8, colorHex, crossingRoad ? 0.9 : 0.45);
    return group;
  }

  // Roadside animal natural muted silhouette
  const coatMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.88 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.9, 4, 10), coatMat);
  body.rotation.x = Math.PI / 2;
  body.position.set(0, 0.88, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.3, 0.42), coatMat);
  head.position.set(0, 1.08, -0.78);
  [
    [-0.18, -0.4],
    [0.18, -0.4],
    [-0.18, 0.4],
    [0.18, 0.4],
  ].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.72, 6), coatMat);
    leg.position.set(lx, 0.36, lz);
    group.add(leg);
  });
  group.add(body, head);
  addPerceptionGroundBracket(group, 0.9, 1.85, colorHex, 0.75);
  return group;
}

/**
 * Creates a sleek architectural matte dark-steel highway streetlight mast.
 */
export function createIndianStreetlight(sideSign: -1 | 1, nightLit: boolean): THREE.Group {
  const lightGroup = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x2d3848,
    metalness: 0.82,
    roughness: 0.3,
  });

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 6.4, 10), poleMat);
  mast.position.y = 3.2;
  mast.castShadow = true;
  lightGroup.add(mast);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.07, 0.07), poleMat);
  arm.position.set(-sideSign * 0.82, 6.3, 0);
  arm.rotation.z = sideSign * 0.1;
  lightGroup.add(arm);

  const housing = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.08, 0.2),
    new THREE.MeshStandardMaterial({ color: 0x141b26, metalness: 0.6, roughness: 0.35 })
  );
  housing.position.set(-sideSign * 1.58, 6.36, 0);
  lightGroup.add(housing);

  const lampGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.15),
    new THREE.MeshBasicMaterial({
      color: nightLit ? 0xfef3c7 : 0xbae6fd,
    })
  );
  lampGlow.rotation.x = Math.PI / 2;
  lampGlow.position.set(-sideSign * 1.58, 6.31, 0);
  lightGroup.add(lampGlow);

  return lightGroup;
}

function addArchitecturalEdges(parent: THREE.Object3D, mesh: THREE.Mesh, opacity = 0.34) {
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(mesh.geometry),
    new THREE.LineBasicMaterial({ color: 0x3b4d68, transparent: true, opacity })
  );
  edges.position.copy(mesh.position);
  edges.rotation.copy(mesh.rotation);
  parent.add(edges);
}

/**
 * Builds 6 distinct, composite multi-part monochrome architectural 3D buildings
 * (Tesla FSD / Apple Maps 3D / Waymo real-world city massing — smoked glass, dark matte concrete,
 * crisp structural edge wireframes, and Google Maps landmark plaques; zero cartoon toy colors).
 */
export function createIndianBuildingGroup(params: {
  archetype: BuildingArchetype;
  sideSign: -1 | 1;
  seed: number;
  facadeTexture: THREE.CanvasTexture;
  signTexture?: THREE.CanvasTexture | null;
}): THREE.Group {
  const { archetype, sideSign, seed, facadeTexture, signTexture } = params;
  const group = new THREE.Group();
  const faceDir = -sideSign;

  const trimDark = new THREE.MeshStandardMaterial({ color: 0x111722, roughness: 0.6, metalness: 0.35 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x263142, roughness: 0.8, metalness: 0.14 });
  const glassAccentMat = new THREE.MeshPhysicalMaterial({
    color: 0x172538,
    roughness: 0.16,
    metalness: 0.55,
    clearcoat: 0.85,
  });

  let mainW = 9.5;
  let mainH = 14;
  let mainD = 10;

  if (archetype === 'it_tower') {
    mainW = 10.2 + (seed % 2) * 1.6;
    mainH = 22 + (seed % 3) * 4.5;
    mainD = 10.5;

    const podium = new THREE.Mesh(
      new THREE.BoxGeometry(mainW + 2.2, 4.2, mainD + 2.0),
      new THREE.MeshStandardMaterial({ color: 0x1b2433, roughness: 0.65, metalness: 0.25 })
    );
    podium.position.y = 2.1;
    podium.receiveShadow = true;
    group.add(podium);
    addArchitecturalEdges(group, podium, 0.32);

    const shaftMat = new THREE.MeshPhysicalMaterial({
      map: facadeTexture,
      roughness: 0.22,
      metalness: 0.58,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
    });
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH - 4.0, mainD), shaftMat);
    shaft.position.y = 4.0 + (mainH - 4.0) / 2;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    group.add(shaft);
    addArchitecturalEdges(group, shaft, 0.36);

    const fin = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, mainH + 1.4, 0.75),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35, metalness: 0.65 })
    );
    fin.position.set(faceDir * (mainW / 2 + 0.1), (mainH + 1.4) / 2, -mainD * 0.25);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.2, 5.4), trimDark);
    canopy.position.set(faceDir * (mainW / 2 + 1.8), 3.7, 0);

    const crown = new THREE.Mesh(new THREE.BoxGeometry(mainW * 0.62, 2.2, mainD * 0.58), trimDark);
    crown.position.y = mainH + 1.1;
    const spire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.1, 4.4, 8),
      new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.25 })
    );
    spire.position.set(0, mainH + 4.1, 0);
    group.add(fin, canopy, crown, spire);
  } else if (archetype === 'shop_complex') {
    mainW = 8.8;
    mainH = 9.5 + (seed % 3) * 2.4;
    mainD = 12.2;

    const bodyMat = new THREE.MeshStandardMaterial({ map: facadeTexture, roughness: 0.78, metalness: 0.14 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH, mainD), bodyMat);
    body.position.y = mainH / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);
    addArchitecturalEdges(group, body, 0.32);

    // Sleek dark architectural ground arcade overhang + colonnade pillars
    const overhang = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.2, mainD - 0.5), trimDark);
    overhang.position.set(faceDir * (mainW / 2 + 0.95), 3.35, 0);
    group.add(overhang);

    [-mainD * 0.42, 0, mainD * 0.42].forEach((pz) => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 3.25, 10), concreteMat);
      col.position.set(faceDir * (mainW / 2 + 1.78), 1.62, pz);
      group.add(col);
    });

    const parapet = new THREE.Mesh(new THREE.BoxGeometry(mainW + 0.25, 0.75, mainD + 0.25), concreteMat);
    parapet.position.y = mainH + 0.38;
    group.add(parapet);
  } else if (archetype === 'heritage') {
    mainW = 10.6;
    mainH = 12.2 + (seed % 2) * 3.0;
    mainD = 12.6;

    const stoneMat = new THREE.MeshStandardMaterial({ map: facadeTexture, roughness: 0.82, metalness: 0.12 });
    const stoneTrim = new THREE.MeshStandardMaterial({ color: 0x2a3342, roughness: 0.76, metalness: 0.16 });
    const domeMat = new THREE.MeshStandardMaterial({ color: 0x394558, roughness: 0.62, metalness: 0.22 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH, mainD), stoneMat);
    body.position.y = mainH / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    addArchitecturalEdges(group, body, 0.3);

    const cornice = new THREE.Mesh(new THREE.BoxGeometry(mainW + 0.8, 0.65, mainD + 0.8), stoneTrim);
    cornice.position.y = mainH + 0.25;
    const porch = new THREE.Mesh(new THREE.BoxGeometry(2.0, 4.2, mainD * 0.72), stoneTrim);
    porch.position.set(faceDir * (mainW / 2 + 0.95), 2.1, 0);

    const domeBase = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.5, 1.0, 16), stoneTrim);
    domeBase.position.y = mainH + 1.05;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(2.1, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      domeMat
    );
    dome.position.y = mainH + 1.5;
    const finial = new THREE.Mesh(
      new THREE.ConeGeometry(0.18, 0.95, 8),
      new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.7, roughness: 0.3 })
    );
    finial.position.y = mainH + 3.9;
    group.add(body, cornice, porch, domeBase, dome, finial);
  } else if (archetype === 'hospital_civic') {
    mainW = 11.4;
    mainH = 15.5 + (seed % 2) * 3.5;
    mainD = 13.0;

    const civicMat = new THREE.MeshStandardMaterial({ map: facadeTexture, roughness: 0.68, metalness: 0.18 });
    const wing = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH, mainD), civicMat);
    wing.position.y = mainH / 2;
    wing.castShadow = true;
    wing.receiveShadow = true;
    addArchitecturalEdges(group, wing, 0.34);

    const dropCanopy = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.3, 6.2), trimDark);
    dropCanopy.position.set(faceDir * (mainW / 2 + 1.5), 4.1, 0);

    const badgeBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 1.8, 1.8),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 })
    );
    badgeBack.position.set(faceDir * (mainW / 2 + 0.08), mainH - 2.3, 0);
    const crossMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x991b1b,
      emissiveIntensity: 0.8,
    });
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.36, 1.15), crossMat);
    crossH.position.set(faceDir * (mainW / 2 + 0.1), mainH - 2.3, 0);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.15, 0.36), crossMat);
    crossV.position.set(faceDir * (mainW / 2 + 0.1), mainH - 2.3, 0);

    const hvac = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.4, 4.4), concreteMat);
    hvac.position.set(-faceDir * 1.2, mainH + 0.7, -1.5);
    group.add(wing, dropCanopy, badgeBack, crossH, crossV, hvac);
  } else if (archetype === 'mall_plaza') {
    mainW = 12.2;
    mainH = 14.0 + (seed % 2) * 2.5;
    mainD = 14.2;

    const mallMat = new THREE.MeshStandardMaterial({ map: facadeTexture, roughness: 0.48, metalness: 0.32 });
    const baseBlock = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH * 0.62, mainD), mallMat);
    baseBlock.position.y = (mainH * 0.62) / 2;
    baseBlock.castShadow = true;
    baseBlock.receiveShadow = true;
    addArchitecturalEdges(group, baseBlock, 0.34);

    const upperTier = new THREE.Mesh(
      new THREE.BoxGeometry(mainW * 0.78, mainH * 0.42, mainD * 0.84),
      glassAccentMat
    );
    upperTier.position.set(-faceDir * 0.9, mainH * 0.62 + (mainH * 0.42) / 2, 0);
    addArchitecturalEdges(group, upperTier, 0.38);

    const atrium = new THREE.Mesh(new THREE.BoxGeometry(2.5, 6.0, 5.6), glassAccentMat);
    atrium.position.set(faceDir * (mainW / 2 + 0.95), 3.0, 0);
    const marquee = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.28, 6.4), trimDark);
    marquee.position.set(faceDir * (mainW / 2 + 1.15), 6.15, 0);
    group.add(baseBlock, upperTier, atrium, marquee);
  } else {
    // 'apartment' — Sleek monochrome residential tower with structural balcony slabs
    mainW = 9.6 + (seed % 2) * 1.4;
    mainH = 15.0 + (seed % 3) * 3.8;
    mainD = 10.4;

    const aptMat = new THREE.MeshStandardMaterial({ map: facadeTexture, roughness: 0.76, metalness: 0.14 });
    const mainBlock = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH, mainD), aptMat);
    mainBlock.position.y = mainH / 2;
    mainBlock.castShadow = true;
    mainBlock.receiveShadow = true;
    group.add(mainBlock);
    addArchitecturalEdges(group, mainBlock, 0.32);

    const balconyMat = new THREE.MeshStandardMaterial({ color: 0x263142, roughness: 0.75 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x3b495e, metalness: 0.6, roughness: 0.35 });
    const floors = Math.floor((mainH - 3.5) / 3.4);
    for (let f = 0; f < Math.min(4, floors); f++) {
      const by = 4.4 + f * 3.4;
      const zOff = f % 2 === 0 ? -2.2 : 2.2;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.18, 3.6), balconyMat);
      slab.position.set(faceDir * (mainW / 2 + 0.52), by, zOff);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.82, 3.6), railMat);
      rail.position.set(faceDir * (mainW / 2 + 1.04), by + 0.45, zOff);
      group.add(slab, rail);
    }

    const mumty = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, 3.4), concreteMat);
    mumty.position.set(-faceDir * 1.2, mainH + 1.1, -1.6);
    group.add(mumty);
  }

  // Sleek dark architectural Google Maps Landmark / Building Name Fascia Plaque
  if (signTexture) {
    const signBoard = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.min(mainD * 0.78, 7.2), 1.38),
      new THREE.MeshStandardMaterial({ map: signTexture, roughness: 0.38, metalness: 0.2 })
    );
    signBoard.rotation.y = faceDir > 0 ? Math.PI / 2 : -Math.PI / 2;
    const signY = archetype === 'it_tower' ? 4.8 : archetype === 'shop_complex' ? 4.4 : 5.4;
    signBoard.position.set(faceDir * (mainW / 2 + 0.35), signY, 0);
    group.add(signBoard);
  }

  return group;
}
