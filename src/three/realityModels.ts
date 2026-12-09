import * as THREE from 'three';
import { DetectedObjectClass } from '../types/trip';

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.28)');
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
  shape.lineTo(hl * 0.99, beltHeight * 0.72); // sculpted rear bumper
  shape.lineTo(hl * 0.86, beltHeight); // trunk deck spoiler lip
  shape.lineTo(hl * 0.42, beltHeight * 1.02); // rear belt shoulder
  shape.lineTo(-hl * 0.48, beltHeight * 0.94); // cowl shoulder
  shape.lineTo(-hl * 0.94, beltHeight * 0.74); // aerodynamic hood nose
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
  shape.lineTo(hl * 0.64, baseY); // fastback rear glass base
  shape.lineTo(hl * 0.28, baseY + roofHeight); // rear C-pillar slope
  shape.lineTo(-hl * 0.16, baseY + roofHeight * 1.02); // roof crown
  shape.lineTo(-hl * 0.52, baseY); // windshield slope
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
    color: 0x171a21,
    roughness: 0.88,
    metalness: 0.06,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.88,
    roughness: 0.22,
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

export function createTeslaEgoVehicle(shadowTex: THREE.CanvasTexture): EgoVehicleParts {
  const group = new THREE.Group();

  const shadowDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(2.75, 5.4),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.68,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.015;
  group.add(shadowDisc);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: 0xe2e8f0,
    metalness: 0.62,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1322,
    metalness: 0.2,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x161b24,
    metalness: 0.25,
    roughness: 0.72,
  });

  // 1. Sculpted Wide-Shoulder Lower Chassis
  const bodyMesh = new THREE.Mesh(createLowerChassisGeometry(1.86, 4.55, 0.88), paintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  // 2. Narrower Tapered Panoramic Tinted Glasshouse + Roof Trim
  const cabinGlass = new THREE.Mesh(createTaperedCabinGeometry(1.42, 4.45, 0.85, 0.52), glassMat);
  cabinGlass.castShadow = true;
  group.add(cabinGlass);

  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.05, 1.35), paintMat);
  roofCap.position.set(0, 1.4, -0.05);
  group.add(roofCap);

  // 3. Lower Trim Side Skirts & Rear Diffuser
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.14, 4.46), trimMat);
  skirt.position.set(0, 0.22, 0);
  group.add(skirt);

  // 4. Sculpted Wing Mirrors
  [-0.99, 0.99].forEach((mx) => {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.24), paintMat);
    mirror.position.set(mx, 0.88, -0.62);
    group.add(mirror);
  });

  // 5. Rear License Plate Recess & Chrome Trim Bar
  const rearPlate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.52, 0.14),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 })
  );
  rearPlate.position.set(0, 0.54, 2.34);
  group.add(rearPlate);

  // 6. Alloy Spoked Wheels (4)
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

  // 7. LED Headlights & Tail Lamp Bars
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: 0xbae6fd,
    emissiveIntensity: 2.2,
  });
  [-0.66, 0.66].forEach((hx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.09, 0.08), headMat);
    hl.position.set(hx, 0.56, -2.29);
    group.add(hl);
  });

  const brakeLights: THREE.Mesh[] = [];
  [-0.64, 0.64].forEach((bx) => {
    const blMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 1.0,
    });
    const bl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.08), blMat);
    bl.position.set(bx, 0.72, 2.28);
    group.add(bl);
    brakeLights.push(bl);
  });

  const leftSignal = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.08, 0.08),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0 })
  );
  leftSignal.position.set(-0.91, 0.72, 2.28);
  const rightSignal = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.08, 0.08),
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
  if (isLeadInLane) return 0x22c55e;
  if (cls === 'truck' || cls === 'bus') return 0xf59e0b;
  if (cls === 'motorcycle' || cls === 'bicycle') return 0x38bdf8;
  if (cls === 'pedestrian' || cls === 'animal') return 0xf97316;
  if (cls === 'pothole' || cls === 'debris') return 0xf43f5e;
  if (cls === 'waterlogging') return 0x06b6d4;
  if (cls === 'speed_breaker') return 0xfacc15;
  if (cls === 'traffic_light') return 0x22c55e;
  return 0x3b82f6;
}

function addPerceptionGroundBracket(
  group: THREE.Group,
  w: number,
  l: number,
  colorHex: number
) {
  const frameGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.24, 0.08, l + 0.24));
  const frame = new THREE.LineSegments(
    frameGeo,
    new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.92 })
  );
  frame.position.y = 0.05;
  group.add(frame);
}

/**
 * Builds photorealistic composite 3D Indian road actors (sculpted sedans, two-wheelers + riders,
 * Indian trucks/buses, articulated pedestrians, realistic road hazards) grounded with contact shadows
 * and clean subtle Tesla perception base brackets so real vehicles stay clearly recognizable.
 */
export function createPerceptionActorGroup(
  params: {
    className: DetectedObjectClass;
    isLeadInLane: boolean;
    riskLevel: 'nominal' | 'caution' | 'critical';
    wrongSide: boolean;
    aggressiveWeave: boolean;
  },
  shadowTex?: THREE.CanvasTexture
): THREE.Group {
  const { className, isLeadInLane, riskLevel, wrongSide, aggressiveWeave } = params;
  const group = new THREE.Group();
  const colorHex = getBoxColorHex(className, isLeadInLane, riskLevel, wrongSide, aggressiveWeave);

  if (className === 'pothole') {
    const rim = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.96, 18),
      new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.98, side: THREE.DoubleSide })
    );
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = 0.022;
    const hole = new THREE.Mesh(
      new THREE.CircleGeometry(0.62, 18),
      new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.99 })
    );
    hole.rotation.x = -Math.PI / 2;
    hole.position.y = 0.025;
    const highlight = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.05, 18),
      new THREE.MeshBasicMaterial({ color: 0xf43f5e, side: THREE.DoubleSide })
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
        color: 0x1e3a4c,
        roughness: 0.06,
        metalness: 0.45,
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
    const humpGeo = new THREE.CylinderGeometry(0.24, 0.24, 3.2, 14, 1, false, 0, Math.PI);
    humpGeo.rotateZ(Math.PI / 2);
    const hump = new THREE.Mesh(
      humpGeo,
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.78, metalness: 0.08 })
    );
    hump.scale.set(1, 0.45, 1.3);
    hump.position.y = 0.015;
    group.add(hump);
    return group;
  }

  if (className === 'traffic_light') {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.35 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.2, 10), poleMat);
    pole.position.set(1.9, 2.6, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 0.12), poleMat);
    arm.position.set(0.95, 5.0, 0);
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 1.05, 0.28),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6 })
    );
    housing.position.set(0, 4.65, 0);
    const greenBulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x22c55e })
    );
    greenBulb.position.set(0, 4.35, 0.15);
    const redDim = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0x3f1515 })
    );
    redDim.position.set(0, 4.92, 0.15);
    group.add(pole, arm, housing, greenBulb, redDim);
    return group;
  }

  if (shadowTex) {
    const sw = className === 'motorcycle' || className === 'pedestrian' ? 1.3 : 2.7;
    const sl = className === 'truck' || className === 'bus' ? 7.6 : className === 'motorcycle' ? 2.4 : 4.8;
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(sw, sl),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.6 })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.015;
    group.add(shadow);
  }

  if (className === 'car') {
    const carPaintColor = wrongSide ? 0xdc2626 : isLeadInLane ? 0x94a3b8 : 0x334155;
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: carPaintColor,
      metalness: 0.58,
      roughness: 0.24,
      clearcoat: 0.95,
      clearcoatRoughness: 0.1,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      metalness: 0.25,
      roughness: 0.08,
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

    const lampColor = wrongSide ? 0xfef08a : 0xef4444;
    const lampMat = new THREE.MeshStandardMaterial({
      color: lampColor,
      emissive: lampColor,
      emissiveIntensity: 1.8,
    });
    [-0.62, 0.62].forEach((lx) => {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.08), lampMat);
      lamp.position.set(lx, 0.68, 2.18);
      group.add(lamp);
    });

    addPerceptionGroundBracket(group, 1.92, 4.5, colorHex);
    return group;
  }

  if (className === 'motorcycle' || className === 'bicycle') {
    const frameMat = new THREE.MeshStandardMaterial({
      color: className === 'bicycle' ? 0x0ea5e9 : 0x1e293b,
      metalness: 0.65,
      roughness: 0.3,
    });
    const tankMat = new THREE.MeshPhysicalMaterial({
      color: 0xb91c1c,
      metalness: 0.5,
      roughness: 0.22,
      clearcoat: 0.9,
    });
    const jacketMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });
    const helmetMat = new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, roughness: 0.15, clearcoat: 0.9 });

    const fw = createWheelMesh(0.3, 0.1);
    fw.position.set(0, 0.3, -0.68);
    const rw = createWheelMesh(0.3, 0.12);
    rw.position.set(0, 0.3, 0.66);
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 1.15), frameMat);
    chassis.position.set(0, 0.55, 0);
    const tank = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.52), tankMat);
    tank.position.set(0, 0.78, -0.22);
    const handlebar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.08), frameMat);
    handlebar.position.set(0, 0.96, -0.48);

    // Rider seated silhouette
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.42, 4, 8), jacketMat);
    torso.position.set(0, 1.12, 0.14);
    torso.rotation.x = 0.22;
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 12), helmetMat);
    helmet.position.set(0, 1.54, 0.04);

    const tail = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.08, 0.06),
      new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.5 })
    );
    tail.position.set(0, 0.68, 0.78);

    group.add(fw, rw, chassis, tank, handlebar, torso, helmet, tail);
    addPerceptionGroundBracket(group, 0.88, 2.0, colorHex);
    return group;
  }

  if (className === 'truck' || className === 'bus') {
    const isBus = className === 'bus';
    const cabMat = new THREE.MeshStandardMaterial({
      color: isBus ? 0x0284c7 : 0xd97706,
      roughness: 0.45,
      metalness: 0.25,
    });
    const cargoMat = new THREE.MeshStandardMaterial({
      color: isBus ? 0xe2e8f0 : 0x9ca3af,
      roughness: 0.62,
      metalness: 0.22,
    });
    const windshieldMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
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

    addPerceptionGroundBracket(group, 2.55, 7.4, colorHex);
    return group;
  }

  if (className === 'pedestrian') {
    const shirtColors = [0x3b82f6, 0x0f766e, 0xd97706, 0x475569];
    const shirtMat = new THREE.MeshStandardMaterial({
      color: shirtColors[wrongSide ? 2 : 0],
      roughness: 0.85,
    });
    const pantMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.95 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0x9c6b49, roughness: 0.76 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.92 });

    const leftLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.56, 4, 8), pantMat);
    leftLeg.position.set(-0.1, 0.42, 0.08);
    leftLeg.rotation.x = 0.2;
    const rightLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.56, 4, 8), pantMat);
    rightLeg.position.set(0.1, 0.42, -0.08);
    rightLeg.rotation.x = -0.2;

    [-0.1, 0.1].forEach((sx, idx) => {
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.22), shoeMat);
      shoe.position.set(sx, 0.05, idx === 0 ? 0.12 : -0.1);
      group.add(shoe);
    });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.52, 0.2), shirtMat);
    torso.position.set(0, 1.08, 0);
    torso.castShadow = true;

    const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.36, 4, 6), shirtMat);
    leftArm.position.set(-0.24, 1.02, -0.04);
    leftArm.rotation.x = -0.18;
    const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.36, 4, 6), shirtMat);
    rightArm.position.set(0.24, 1.02, 0.04);
    rightArm.rotation.x = 0.18;

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 12), skinMat);
    head.position.set(0, 1.5, 0);
    head.castShadow = true;
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.122, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairMat
    );
    hair.position.set(0, 1.52, 0);

    group.add(leftLeg, rightLeg, torso, leftArm, rightArm, head, hair);
    addPerceptionGroundBracket(group, 0.78, 0.78, colorHex);
    return group;
  }

  // Stray cow / roadside animal natural silhouette
  const coatMat = new THREE.MeshStandardMaterial({ color: 0xd6cfc2, roughness: 0.88 });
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
  addPerceptionGroundBracket(group, 0.9, 1.85, colorHex);
  return group;
}

/**
 * Creates a natural multi-branched Indian neem/banyan roadside tree with organic layered canopy tufts.
 */
export function createIndianRoadsideTree(seedOffset = 0): THREE.Group {
  const tree = new THREE.Group();
  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x463628,
    roughness: 0.95,
    metalness: 0.02,
  });

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.38, 3.0, 9), barkMat);
  trunk.position.y = 1.5;
  trunk.castShadow = true;
  tree.add(trunk);

  // Subtle forked canopy limbs
  [-0.45, 0.4, 0.12].forEach((ang, idx) => {
    const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.13, 1.8, 7), barkMat);
    limb.position.set(ang * 0.95, 2.85, idx === 0 ? 0.2 : idx === 1 ? -0.22 : 0.05);
    limb.rotation.z = -ang;
    limb.rotation.x = idx === 2 ? 0.25 : -0.12;
    tree.add(limb);
  });

  const greens = [0x264b21, 0x33602b, 0x1f3f1b, 0x3f6f32, 0x2c5725];
  const crownTufts: Array<[number, number, number, number]> = [
    [0, 4.3, 0, 1.15],
    [-0.95, 3.7, 0.55, 0.92],
    [0.95, 3.8, -0.4, 0.95],
    [-0.55, 4.5, -0.7, 0.88],
    [0.6, 4.45, 0.65, 0.85],
    [0.15, 5.1, 0.15, 0.86],
    [-1.2, 3.4, -0.25, 0.72],
    [1.15, 3.45, 0.35, 0.74],
    [0.0, 3.55, 0.95, 0.76],
    [-0.2, 3.65, -1.0, 0.76],
  ];

  crownTufts.forEach(([cx, cy, cz, rad], idx) => {
    const foliageMat = new THREE.MeshStandardMaterial({
      color: greens[(idx + seedOffset) % greens.length],
      roughness: 0.9,
      metalness: 0.01,
      flatShading: true,
    });
    const cluster = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 1), foliageMat);
    cluster.position.set(cx, cy, cz);
    cluster.rotation.set(idx * 0.6, (idx + seedOffset) * 0.9, idx * 0.4);
    cluster.scale.set(1.18, 0.76, 1.12);
    cluster.castShadow = true;
    cluster.receiveShadow = true;
    tree.add(cluster);
  });

  return tree;
}

/**
 * Creates natural roadside bougainvillea / marigold flowering shrub clusters along Indian verges.
 */
export function createRoadsideFlowerCluster(): THREE.Group {
  const bush = new THREE.Group();
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f5e29, roughness: 0.88 });
  const mound = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 1), leafMat);
  mound.scale.set(1.35, 0.68, 1.25);
  mound.position.y = 0.25;
  bush.add(mound);

  const blossomPalette = [0xc026d3, 0xdb2777, 0xea580c, 0xeab308];
  const offsets: Array<[number, number, number]> = [
    [-0.32, 0.45, 0.15],
    [0.28, 0.48, -0.18],
    [0.05, 0.54, 0.22],
    [-0.18, 0.42, -0.28],
    [0.36, 0.36, 0.18],
  ];
  offsets.forEach(([bx, by, bz], idx) => {
    const petal = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.14, 0),
      new THREE.MeshStandardMaterial({
        color: blossomPalette[idx % blossomPalette.length],
        roughness: 0.72,
      })
    );
    petal.position.set(bx, by, bz);
    bush.add(petal);
  });

  return bush;
}

/**
 * Creates a galvanized curved swan-neck Indian highway streetlight pole.
 */
export function createIndianStreetlight(sideSign: -1 | 1, nightLit: boolean): THREE.Group {
  const lightGroup = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    metalness: 0.72,
    roughness: 0.35,
  });

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 6.2, 8), poleMat);
  mast.position.y = 3.1;
  mast.castShadow = true;
  lightGroup.add(mast);

  // Arm extending inward over road shoulder
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 0.08), poleMat);
  arm.position.set(-sideSign * 0.8, 6.1, 0);
  arm.rotation.z = sideSign * 0.12;
  lightGroup.add(arm);

  const housing = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.1, 0.22),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.5, roughness: 0.4 })
  );
  housing.position.set(-sideSign * 1.55, 6.18, 0);
  lightGroup.add(housing);

  const lampGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.38, 0.18),
    new THREE.MeshBasicMaterial({
      color: nightLit ? 0xfef08a : 0xdbeafe,
    })
  );
  lampGlow.rotation.x = Math.PI / 2;
  lampGlow.position.set(-sideSign * 1.55, 6.12, 0);
  lightGroup.add(lampGlow);

  return lightGroup;
}
