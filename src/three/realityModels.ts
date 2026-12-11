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
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.82)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.34)');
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
  headlightBeam: THREE.Mesh;
}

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
    color: 0x1a1e24,
    roughness: 0.88,
    metalness: 0.06,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0xb8c2ce,
    metalness: 0.88,
    roughness: 0.22,
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: 0x2a313c,
    metalness: 0.7,
    roughness: 0.35,
  });

  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 20);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(radius * 0.64, radius * 0.64, width + 0.015, 14);
  rimGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, width + 0.03, 10);
  hubGeo.rotateZ(Math.PI / 2);

  const tire = new THREE.Mesh(tireGeo, tireMat);
  const rim = new THREE.Mesh(rimGeo, alloyMat);
  const hub = new THREE.Mesh(hubGeo, hubMat);
  tire.add(rim, hub);
  tire.castShadow = true;
  return tire;
}

function createHeadlightBeamTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(64, 256, 64, 0);
  grad.addColorStop(0, 'rgba(235, 244, 255, 0.36)');
  grad.addColorStop(0.55, 'rgba(205, 232, 255, 0.12)');
  grad.addColorStop(1, 'rgba(205, 232, 255, 0)');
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
    new THREE.PlaneGeometry(2.85, 5.55),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.015;
  group.add(shadowDisc);

  // Adaptive low-beam headlight projection (subtle in daylight, strong in night/monsoon)
  const headlightBeam = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 14.0),
    new THREE.MeshBasicMaterial({
      map: createHeadlightBeamTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.16,
    })
  );
  headlightBeam.rotation.x = -Math.PI / 2;
  headlightBeam.position.set(0, 0.018, -9.2);
  group.add(headlightBeam);

  // Glossy Pearl-White / Silver Metallic Automotive Clearcoat Paint
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6ecf2,
    metalness: 0.42,
    roughness: 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x101826,
    metalness: 0.3,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1b2029,
    metalness: 0.35,
    roughness: 0.65,
  });

  const bodyMesh = new THREE.Mesh(createLowerChassisGeometry(1.88, 4.56, 0.88), paintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  const cabinGlass = new THREE.Mesh(createTaperedCabinGeometry(1.42, 4.46, 0.85, 0.52), glassMat);
  cabinGlass.castShadow = true;
  group.add(cabinGlass);

  // Panoramic dark glass roof insert framed by body rails
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.04, 1.38), glassMat);
  roofCap.position.set(0, 1.4, -0.05);
  group.add(roofCap);

  // Lower rocker skirt & rear aerodynamic diffuser
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.14, 4.48), trimMat);
  skirt.position.set(0, 0.22, 0);
  group.add(skirt);

  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.18, 0.14), trimMat);
  diffuser.position.set(0, 0.3, 2.29);
  group.add(diffuser);

  // Sculpted side mirrors
  [-0.99, 0.99].forEach((mx) => {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.22), paintMat);
    mirror.position.set(mx, 0.88, -0.62);
    group.add(mirror);
  });

  // Authentic white Indian HSRP registration plate with blue IND strip
  const rearPlate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.52, 0.12),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.38 })
  );
  rearPlate.position.set(0, 0.53, 2.345);
  group.add(rearPlate);

  const indStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(0.06, 0.12),
    new THREE.MeshBasicMaterial({ color: 0x1d4ed8 })
  );
  indStrip.position.set(-0.23, 0.53, 2.348);
  group.add(indStrip);

  const wheels: THREE.Mesh[] = [];
  const wheelCoords: Array<[number, number]> = [
    [-0.93, -1.36],
    [0.93, -1.36],
    [-0.93, 1.36],
    [0.93, 1.36],
  ];
  wheelCoords.forEach(([wx, wz]) => {
    const wMesh = createWheelMesh(0.34, 0.24);
    wMesh.position.set(wx, 0.34, wz);
    group.add(wMesh);
    wheels.push(wMesh);
  });

  // Crisp LED DRL headlights
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xf0f9ff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 2.2,
  });
  [-0.66, 0.66].forEach((hx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.08), headMat);
    hl.position.set(hx, 0.56, -2.29);
    group.add(hl);
  });

  // Full-width sculpted LED taillights + subtle center bar
  const brakeLights: THREE.Mesh[] = [];
  [-0.64, 0.64].forEach((bx) => {
    const blMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 1.2,
    });
    const bl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.08), blMat);
    bl.position.set(bx, 0.72, 2.28);
    group.add(bl);
    brakeLights.push(bl);
  });
  const centerTail = new THREE.Mesh(
    new THREE.BoxGeometry(0.84, 0.04, 0.06),
    new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0x991b1b,
      emissiveIntensity: 0.7,
    })
  );
  centerTail.position.set(0, 0.72, 2.29);
  group.add(centerTail);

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

  return { group, wheels, brakeLights, leftSignal, rightSignal, headlightBeam };
}

function getBoxColorHex(
  cls: DetectedObjectClass,
  isLeadInLane: boolean,
  riskLevel: 'nominal' | 'caution' | 'critical',
  wrongSide: boolean,
  aggressiveWeave: boolean
): number {
  if (wrongSide || aggressiveWeave || riskLevel === 'critical') return 0xef4444;
  if (isLeadInLane) return 0x2563eb;
  if (cls === 'pedestrian' || cls === 'animal') return 0xd97706;
  if (cls === 'stop_sign') return 0xef4444;
  if (cls === 'real_object') return 0x0ea5e9;
  if (cls === 'pothole' || cls === 'debris') return 0xe11d48;
  if (cls === 'waterlogging') return 0x0284c7;
  if (cls === 'speed_breaker') return 0xca8a04;
  return 0x475569;
}

function createFloatingLabelSprite(text: string, accentHex = '#38bdf8'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(11, 15, 24, 0.92)';
  ctx.fillRect(4, 8, 248, 48);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 8, 248, 48);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.toUpperCase().slice(0, 14), 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.2, 0.56, 1);
  return sprite;
}

function addPerceptionGroundBracket(
  group: THREE.Group,
  w: number,
  l: number,
  colorHex: number,
  opacity = 0.72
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
 * Builds realistic road actors (metallic daylight vehicles, natural pedestrians with yield corridor,
 * realistic Indian signal gantry, and surface hazards).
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
    label?: string;
    rawObjectLabel?: string;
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
    label,
    rawObjectLabel,
  } = params;
  const group = new THREE.Group();
  const colorHex = getBoxColorHex(className, isLeadInLane, riskLevel, wrongSide, aggressiveWeave);
  const isHazardous = wrongSide || aggressiveWeave || riskLevel === 'critical' || isLeadInLane;

  if (className === 'stop_sign') {
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.055, 2.6, 8),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.72, roughness: 0.34 })
    );
    post.position.y = 1.3;
    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.05, 8),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42, metalness: 0.12 })
    );
    plate.rotation.x = Math.PI / 2;
    plate.rotation.z = Math.PI / 8;
    plate.position.set(0, 2.55, 0);
    const border = new THREE.Mesh(
      new THREE.RingGeometry(0.35, 0.4, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
    );
    border.rotation.z = Math.PI / 8;
    border.position.set(0, 2.55, 0.032);
    const tag = createFloatingLabelSprite('STOP SIGN', '#ef4444');
    tag.position.set(0, 3.25, 0);
    group.add(post, plate, border, tag);
    addPerceptionGroundBracket(group, 0.85, 0.85, 0xef4444, 0.85);
    return group;
  }

  if (className === 'real_object') {
    const objTitle = rawObjectLabel || label || 'REAL OBJECT';
    const baseMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      metalness: 0.18,
      roughness: 0.25,
      transparent: true,
      opacity: 0.48,
      clearcoat: 0.6,
    });
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.05, 0.95), baseMat);
    core.position.y = 0.56;
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(0.98, 1.08, 0.98)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92 })
    );
    edges.position.y = 0.56;
    const tag = createFloatingLabelSprite(objTitle, '#38bdf8');
    tag.position.set(0, 1.55, 0);
    group.add(core, edges, tag);
    addPerceptionGroundBracket(group, 1.05, 1.05, 0x38bdf8, 0.82);
    return group;
  }

  if (className === 'pothole') {
    const rim = new THREE.Mesh(
      new THREE.RingGeometry(0.58, 0.9, 20),
      new THREE.MeshStandardMaterial({ color: 0x252a32, roughness: 0.98, side: THREE.DoubleSide })
    );
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = 0.022;
    const hole = new THREE.Mesh(
      new THREE.CircleGeometry(0.58, 20),
      new THREE.MeshStandardMaterial({ color: 0x101318, roughness: 0.99 })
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
        color: 0x38536a,
        roughness: 0.06,
        metalness: 0.52,
        transparent: true,
        opacity: 0.74,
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
      new THREE.MeshStandardMaterial({ color: 0xc29327, roughness: 0.82, metalness: 0.08 })
    );
    hump.scale.set(1, 0.42, 1.3);
    hump.position.y = 0.015;
    group.add(hump);
    return group;
  }

  if (className === 'traffic_light') {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c6673, metalness: 0.72, roughness: 0.35 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 5.4, 12), poleMat);
    pole.position.set(2.35, 2.7, 0);

    const controlBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.54, 0.22),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.55, metalness: 0.4 })
    );
    controlBox.position.set(2.55, 1.55, 0);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.12, 0.12), poleMat);
    arm.position.set(1.12, 5.15, 0);

    const housingMat = new THREE.MeshStandardMaterial({ color: 0x161b22, roughness: 0.5, metalness: 0.3 });
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.48, 1.34, 0.32), housingMat);
    housing.position.set(0, 4.68, 0);

    const rimEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(0.56, 1.42, 0.38)),
      new THREE.LineBasicMaterial({
        color: signalState === 'off' ? 0xf59e0b : 0x334155,
        transparent: true,
        opacity: signalState === 'off' ? 0.95 : 0.35,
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

    makeLens(5.08, 0xef4444, 0x261a1c, isRed);
    makeLens(4.68, 0xf59e0b, 0x262118, isAmber);
    makeLens(4.28, 0x22c55e, 0x18261d, isGreen);

    group.add(pole, controlBox, arm, housing, rimEdges);
    return group;
  }

  if (shadowTex) {
    const sw = className === 'motorcycle' || className === 'pedestrian' ? 1.3 : 2.7;
    const sl = className === 'truck' || className === 'bus' ? 7.6 : className === 'motorcycle' ? 2.4 : 4.8;
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(sw, sl),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.65 })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.015;
    group.add(shadow);
  }

  if (className === 'car') {
    const trafficPalette = [0xcbd5e1, 0x475569, 0x273549, 0x7c8796, 0x3f4c5c];
    const carPaintColor = wrongSide
      ? 0xb91c1c
      : isLeadInLane
      ? 0xbcc7d4
      : trafficPalette[Math.abs(appearanceSeed) % trafficPalette.length];

    const paintMat = new THREE.MeshPhysicalMaterial({
      color: carPaintColor,
      metalness: 0.52,
      roughness: 0.24,
      clearcoat: 0.95,
      clearcoatRoughness: 0.1,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0e1522,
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
      color: 0x334155,
      metalness: 0.65,
      roughness: 0.22,
      clearcoat: 0.9,
    });
    const jacketMat = new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.85 });
    const helmetMat = new THREE.MeshPhysicalMaterial({ color: 0xd1d5db, roughness: 0.2, clearcoat: 0.85 });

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
      color: isBus ? 0x2c5282 : 0x9c6644,
      roughness: 0.42,
      metalness: 0.3,
    });
    const cargoMat = new THREE.MeshStandardMaterial({
      color: isBus ? 0xdbe4ee : 0xb8bec6,
      roughness: 0.52,
      metalness: 0.24,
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
    const outfitPalettes = [
      { top: 0x3b536b, bottom: 0x1e293b, hasPack: true },
      { top: 0x6b7280, bottom: 0x18181b, hasPack: false },
      { top: 0x8f6b58, bottom: 0x273244, hasPack: true },
      { top: 0x4b5563, bottom: 0x111827, hasPack: false },
      { top: 0x6c5b4b, bottom: 0x1c1917, hasPack: true },
    ];
    const variantIdx = Math.abs(appearanceSeed) % outfitPalettes.length;
    const palette = outfitPalettes[variantIdx];

    const shirtMat = new THREE.MeshStandardMaterial({
      color: palette.top,
      roughness: 0.82,
      metalness: 0.04,
    });
    const pantMat = new THREE.MeshStandardMaterial({ color: palette.bottom, roughness: 0.88 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.92 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0x9c765c, roughness: 0.74 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 });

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
        new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.85 })
      );
      pack.position.set(0, 1.16, 0.16);
      group.add(pack);
    }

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
          opacity: 0.2,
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
          opacity: 0.38,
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

  const coatMat = new THREE.MeshStandardMaterial({ color: 0x7c6f64, roughness: 0.88 });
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
 * Creates a realistic galvanized-steel Indian avenue cobra-head LED streetlight mast with concrete plinth.
 */
export function createIndianStreetlight(sideSign: -1 | 1, nightLit: boolean): THREE.Group {
  const lightGroup = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x6b7685,
    metalness: 0.72,
    roughness: 0.34,
  });
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x8f969e,
    roughness: 0.88,
    metalness: 0.05,
  });

  const basePlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.45, 8), plinthMat);
  basePlinth.position.y = 0.22;
  lightGroup.add(basePlinth);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.095, 6.6, 10), poleMat);
  mast.position.y = 3.5;
  mast.castShadow = true;
  lightGroup.add(mast);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.065, 0.065), poleMat);
  arm.position.set(-sideSign * 0.86, 6.68, 0);
  arm.rotation.z = sideSign * 0.1;
  lightGroup.add(arm);

  const housing = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.09, 0.22),
    new THREE.MeshStandardMaterial({ color: 0x374151, metalness: 0.55, roughness: 0.38 })
  );
  housing.position.set(-sideSign * 1.66, 6.75, 0);
  lightGroup.add(housing);

  const lampGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.38, 0.16),
    new THREE.MeshBasicMaterial({
      color: nightLit ? 0xffe4a0 : 0xe2e8f0,
    })
  );
  lampGlow.rotation.x = Math.PI / 2;
  lampGlow.position.set(-sideSign * 1.66, 6.69, 0);
  lightGroup.add(lampGlow);

  return lightGroup;
}

/**
 * Builds a realistic multi-part Indian urban avenue rain-tree / neem tree using textured fissured
 * bark trunk, forked boughs, and layered alpha-cutout botanical leaf-cluster canopy planes
 * (real sky peeking through individual leaves — ZERO smooth clay spheres or toy blobs).
 */
export function createRealisticAvenueTree(
  seed: number,
  shadowTex?: THREE.CanvasTexture,
  foliageTex?: THREE.CanvasTexture,
  barkTex?: THREE.CanvasTexture
): THREE.Group {
  const tree = new THREE.Group();

  const pitMat = new THREE.MeshStandardMaterial({ color: 0x8a9098, roughness: 0.9 });
  const soilMat = new THREE.MeshStandardMaterial({ color: 0x4b4238, roughness: 0.96 });
  const barkMat = new THREE.MeshStandardMaterial({
    color: barkTex ? 0xffffff : 0x4a3d33,
    map: barkTex ?? null,
    roughness: 0.94,
    metalness: 0.02,
  });

  // Grounded stone tree-pit border + dark soil bed
  const pitRing = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.14, 1.18), pitMat);
  pitRing.position.y = 0.07;
  const soilBed = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.15, 0.94), soilMat);
  soilBed.position.y = 0.08;
  tree.add(pitRing, soilBed);

  if (shadowTex) {
    const shade = new THREE.Mesh(
      new THREE.PlaneGeometry(4.8, 4.8),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.36 })
    );
    shade.rotation.x = -Math.PI / 2;
    shade.position.y = 0.03;
    tree.add(shade);
  }

  const trunkH = 2.75 + (seed % 3) * 0.32;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, trunkH, 8), barkMat);
  trunk.position.y = trunkH / 2 + 0.1;
  trunk.rotation.z = ((seed % 3) - 1) * 0.035;
  trunk.castShadow = true;
  tree.add(trunk);

  // 3 forked primary boughs reaching out into the leafy crown
  const boughSpecs: Array<[number, number, number, number, number]> = [
    [0.42, trunkH + 0.48, 0.22, -0.58, 0.24],
    [-0.45, trunkH + 0.44, -0.24, 0.56, -0.26],
    [0.08, trunkH + 0.55, -0.38, -0.14, -0.55],
  ];
  boughSpecs.forEach(([bx, by, bz, rz, rx]) => {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.105, 1.55, 6), barkMat);
    b.position.set(bx, by, bz);
    b.rotation.z = rz;
    b.rotation.x = rx;
    tree.add(b);
  });

  // Layered multi-angle alpha-cutout leaf canopy cards (natural irregular botanical silhouette)
  const tintPalette = [0xffffff, 0xeef5e6, 0xddebd2, 0xf2f7eb];
  const leafMat = new THREE.MeshStandardMaterial({
    color: tintPalette[seed % tintPalette.length],
    map: foliageTex ?? null,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 0.9,
    metalness: 0.02,
  });

  const crownY = trunkH + 1.45;
  const cardGeo = new THREE.PlaneGeometry(3.4, 2.8);
  const clusterOffsets: Array<[number, number, number, number, number, number]> = [
    [0, crownY + 0.45, 0, 0, 0.2, 1.15],
    [0, crownY + 0.45, 0, Math.PI / 3, -0.15, 1.12],
    [0, crownY + 0.45, 0, (2 * Math.PI) / 3, 0.18, 1.1],
    [1.1, crownY + 0.05, 0.55, 0.4, 0.3, 0.86],
    [-1.15, crownY + 0.1, -0.45, 1.8, -0.25, 0.88],
    [0.25, crownY - 0.05, -1.05, 0.95, 0.25, 0.84],
    [-0.35, crownY + 0.18, 1.0, 2.4, -0.22, 0.85],
    [0, crownY + 1.15, 0, 0.6, Math.PI * 0.42, 0.96],
  ];

  clusterOffsets.forEach(([cx, cy, cz, ry, rx, sc], idx) => {
    const card = new THREE.Mesh(cardGeo, leafMat);
    card.position.set(cx, cy, cz);
    card.rotation.set(rx, ry + (seed % 5) * 0.4, ((idx % 3) - 1) * 0.12);
    card.scale.setScalar(sc);
    card.castShadow = true;
    card.receiveShadow = true;
    tree.add(card);
  });

  const scaleVar = 0.88 + (seed % 4) * 0.07;
  tree.scale.setScalar(scaleVar);
  return tree;
}

/**
 * Builds 6 photorealistic multi-part Indian architectural building archetypes
 * synced to real OpenStreetMap places (zero CAD wireframe boxes; real stone plinths, glass facades,
 * canopies, balconies, rooftop mechanical units, grounded shadows, and crisp architectural signboards).
 */
export function createIndianBuildingGroup(params: {
  archetype: BuildingArchetype;
  sideSign: -1 | 1;
  seed: number;
  facadeTexture: THREE.CanvasTexture;
  signTexture?: THREE.CanvasTexture | null;
  shadowTex?: THREE.CanvasTexture;
}): THREE.Group {
  const { archetype, sideSign, seed, facadeTexture, signTexture, shadowTex } = params;
  const group = new THREE.Group();
  const faceDir = -sideSign;

  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x2c3440, roughness: 0.46, metalness: 0.55 });
  const graniteBaseMat = new THREE.MeshStandardMaterial({ color: 0x52575e, roughness: 0.72, metalness: 0.14 });
  const warmConcreteMat = new THREE.MeshStandardMaterial({ color: 0xc2bbae, roughness: 0.86, metalness: 0.04 });
  const lightConcreteMat = new THREE.MeshStandardMaterial({ color: 0xd0d5dc, roughness: 0.82, metalness: 0.06 });
  const glassAtriumMat = new THREE.MeshPhysicalMaterial({
    color: 0x3b6388,
    roughness: 0.12,
    metalness: 0.52,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
  });

  let mainW = 9.5;
  let mainH = 14;
  let mainD = 10;

  if (archetype === 'it_tower') {
    mainW = 10.2 + (seed % 2) * 1.6;
    mainH = 22 + (seed % 3) * 4.5;
    mainD = 10.6;

    // Granite & glass double-height corporate podium
    const podium = new THREE.Mesh(
      new THREE.BoxGeometry(mainW + 2.0, 4.4, mainD + 1.8),
      graniteBaseMat
    );
    podium.position.y = 2.2;
    podium.receiveShadow = true;
    podium.castShadow = true;
    group.add(podium);

    const lobbyGlass = new THREE.Mesh(
      new THREE.BoxGeometry(mainW + 2.1, 3.3, mainD * 0.66),
      glassAtriumMat
    );
    lobbyGlass.position.set(faceDir * 0.08, 1.75, 0);
    group.add(lobbyGlass);

    // Reflective glass curtain-wall office tower shaft
    const shaftMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: facadeTexture,
      roughness: 0.18,
      metalness: 0.48,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
    });
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH - 4.2, mainD), shaftMat);
    shaft.position.y = 4.2 + (mainH - 4.2) / 2;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    group.add(shaft);

    // Architectural brushed-aluminum vertical sun-fin & glass entrance porte-cochere
    const finMat = new THREE.MeshStandardMaterial({ color: 0x9aa9b8, roughness: 0.34, metalness: 0.65 });
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.42, mainH + 1.2, 0.8), finMat);
    fin.position.set(faceDir * (mainW / 2 + 0.18), (mainH + 1.2) / 2, -mainD * 0.28);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.22, 5.8), darkMetalMat);
    canopy.position.set(faceDir * (mainW / 2 + 2.0), 3.85, 0);

    // Rooftop architectural mechanical screen & telecom mast
    const crown = new THREE.Mesh(new THREE.BoxGeometry(mainW * 0.74, 2.2, mainD * 0.68), darkMetalMat);
    crown.position.y = mainH + 1.1;
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.1, 4.4, 8), finMat);
    spire.position.set(0, mainH + 4.0, 0);
    group.add(fin, canopy, crown, spire);
  } else if (archetype === 'shop_complex') {
    mainW = 8.8;
    mainH = 9.8 + (seed % 3) * 2.4;
    mainD = 12.2;

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: facadeTexture,
      roughness: 0.84,
      metalness: 0.06,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH, mainD), bodyMat);
    body.position.y = mainH / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Ground-floor shaded shopping arcade overhang + colonnade pillars
    const overhang = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.26, mainD - 0.3), darkMetalMat);
    overhang.position.set(faceDir * (mainW / 2 + 1.05), 3.55, 0);
    group.add(overhang);

    [-mainD * 0.42, 0, mainD * 0.42].forEach((pz) => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 3.45, 10), warmConcreteMat);
      col.position.set(faceDir * (mainW / 2 + 1.9), 1.72, pz);
      group.add(col);
    });

    // Parapet wall + authentic rooftop overhead water tank
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(mainW + 0.35, 0.85, mainD + 0.35), warmConcreteMat);
    parapet.position.y = mainH + 0.42;
    const tank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.75, 1.35, 12),
      new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.6 })
    );
    tank.position.set(-faceDir * 1.4, mainH + 1.4, -2.2);
    group.add(parapet, tank);
  } else if (archetype === 'heritage') {
    mainW = 10.6;
    mainH = 12.4 + (seed % 2) * 2.8;
    mainD = 12.6;

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: facadeTexture,
      roughness: 0.88,
      metalness: 0.04,
    });
    const sandstoneTrim = new THREE.MeshStandardMaterial({ color: 0xd9cab6, roughness: 0.82, metalness: 0.05 });
    const domeMat = new THREE.MeshStandardMaterial({ color: 0xbd946e, roughness: 0.68, metalness: 0.1 });

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(mainW + 1.2, 0.9, mainD + 1.2), graniteBaseMat);
    plinth.position.y = 0.45;
    const body = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH, mainD), stoneMat);
    body.position.y = mainH / 2 + 0.6;
    body.castShadow = true;
    body.receiveShadow = true;

    const cornice = new THREE.Mesh(new THREE.BoxGeometry(mainW + 0.9, 0.72, mainD + 0.9), sandstoneTrim);
    cornice.position.y = mainH + 0.85;
    const porch = new THREE.Mesh(new THREE.BoxGeometry(2.1, 4.4, mainD * 0.72), sandstoneTrim);
    porch.position.set(faceDir * (mainW / 2 + 1.0), 2.2, 0);

    const domeBase = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.55, 1.1, 16), sandstoneTrim);
    domeBase.position.y = mainH + 1.7;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(2.15, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      domeMat
    );
    dome.position.y = mainH + 2.2;
    const finial = new THREE.Mesh(
      new THREE.ConeGeometry(0.18, 0.95, 8),
      new THREE.MeshStandardMaterial({ color: 0xb59252, metalness: 0.72, roughness: 0.28 })
    );
    finial.position.y = mainH + 4.65;
    group.add(plinth, body, cornice, porch, domeBase, dome, finial);
  } else if (archetype === 'hospital_civic') {
    mainW = 11.4;
    mainH = 15.8 + (seed % 2) * 3.4;
    mainD = 13.0;

    const civicMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: facadeTexture,
      roughness: 0.72,
      metalness: 0.1,
    });
    const wing = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH, mainD), civicMat);
    wing.position.y = mainH / 2;
    wing.castShadow = true;
    wing.receiveShadow = true;

    const dropCanopy = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.34, 6.4), lightConcreteMat);
    dropCanopy.position.set(faceDir * (mainW / 2 + 1.65), 4.2, 0);
    [-2.5, 2.5].forEach((cz) => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 4.1, 10), lightConcreteMat);
      col.position.set(faceDir * (mainW / 2 + 3.0), 2.05, cz);
      group.add(col);
    });

    const badgeBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 1.85, 1.85),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.38 })
    );
    badgeBack.position.set(faceDir * (mainW / 2 + 0.08), mainH - 2.3, 0);
    const crossMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x991b1b,
      emissiveIntensity: 0.45,
    });
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.36, 1.15), crossMat);
    crossH.position.set(faceDir * (mainW / 2 + 0.1), mainH - 2.3, 0);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.15, 0.36), crossMat);
    crossV.position.set(faceDir * (mainW / 2 + 0.1), mainH - 2.3, 0);

    const hvac = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.5, 4.6), lightConcreteMat);
    hvac.position.set(-faceDir * 1.2, mainH + 0.75, -1.5);
    group.add(wing, dropCanopy, badgeBack, crossH, crossV, hvac);
  } else if (archetype === 'mall_plaza') {
    mainW = 12.2;
    mainH = 14.2 + (seed % 2) * 2.5;
    mainD = 14.2;

    const mallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: facadeTexture,
      roughness: 0.62,
      metalness: 0.16,
    });
    const baseBlock = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH * 0.62, mainD), mallMat);
    baseBlock.position.y = (mainH * 0.62) / 2;
    baseBlock.castShadow = true;
    baseBlock.receiveShadow = true;

    const upperTier = new THREE.Mesh(
      new THREE.BoxGeometry(mainW * 0.78, mainH * 0.42, mainD * 0.84),
      glassAtriumMat
    );
    upperTier.position.set(-faceDir * 0.9, mainH * 0.62 + (mainH * 0.42) / 2, 0);

    const atrium = new THREE.Mesh(new THREE.BoxGeometry(2.6, 6.2, 5.8), glassAtriumMat);
    atrium.position.set(faceDir * (mainW / 2 + 1.0), 3.1, 0);
    const marquee = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.32, 6.6), darkMetalMat);
    marquee.position.set(faceDir * (mainW / 2 + 1.25), 6.3, 0);
    group.add(baseBlock, upperTier, atrium, marquee);
  } else {
    // 'apartment' — Realistic sunlit Indian urban residential tower with cantilevered balconies & solar roof
    mainW = 9.6 + (seed % 2) * 1.4;
    mainH = 15.4 + (seed % 3) * 3.8;
    mainD = 10.4;

    const aptMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: facadeTexture,
      roughness: 0.84,
      metalness: 0.05,
    });
    const mainBlock = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH, mainD), aptMat);
    mainBlock.position.y = mainH / 2;
    mainBlock.castShadow = true;
    mainBlock.receiveShadow = true;
    group.add(mainBlock);

    const railMat = new THREE.MeshStandardMaterial({ color: 0x3b495e, metalness: 0.55, roughness: 0.35 });
    const floors = Math.floor((mainH - 3.5) / 3.4);
    for (let f = 0; f < Math.min(4, floors); f++) {
      const by = 4.4 + f * 3.4;
      const zOff = f % 2 === 0 ? -2.2 : 2.2;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.2, 3.6), warmConcreteMat);
      slab.position.set(faceDir * (mainW / 2 + 0.55), by, zOff);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.85, 3.6), railMat);
      rail.position.set(faceDir * (mainW / 2 + 1.08), by + 0.46, zOff);
      group.add(slab, rail);
    }

    const parapet = new THREE.Mesh(new THREE.BoxGeometry(mainW + 0.3, 0.75, mainD + 0.3), warmConcreteMat);
    parapet.position.y = mainH + 0.37;
    const mumty = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, 3.4), warmConcreteMat);
    mumty.position.set(-faceDir * 1.2, mainH + 1.1, -1.6);
    group.add(parapet, mumty);
  }

  // Grounded building contact shadow footprint so every building sits firmly on the urban ground
  if (shadowTex) {
    const bShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(mainW + 4.4, mainD + 4.4),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.36 })
    );
    bShadow.rotation.x = -Math.PI / 2;
    bShadow.position.y = 0.02;
    group.add(bShadow);
  }

  // Crisp architectural OpenStreetMap Building Name Fascia Signboard
  if (signTexture) {
    const signBoard = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.min(mainD * 0.78, 7.2), 1.42),
      new THREE.MeshStandardMaterial({ color: 0xffffff, map: signTexture, roughness: 0.38, metalness: 0.18 })
    );
    signBoard.rotation.y = faceDir > 0 ? Math.PI / 2 : -Math.PI / 2;
    const signY = archetype === 'it_tower' ? 4.8 : archetype === 'shop_complex' ? 4.5 : 5.4;
    signBoard.position.set(faceDir * (mainW / 2 + 0.35), signY, 0);
    group.add(signBoard);
  }

  return group;
}
