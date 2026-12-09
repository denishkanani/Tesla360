import * as THREE from 'three';
import { WeatherCondition } from '../types/trip';

/**
 * Generates high-detail seamless dark weathered bitumen asphalt PBR textures
 * (albedo color, roughness map for tire tracks & wet sheen, and fine aggregate bump map)
 * calibrated for real-life Tesla FSD / Waymo spatial perception displays.
 */
export function createIndianAsphaltTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cCtx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Deep matte slate-charcoal automotive asphalt
  cCtx.fillStyle = '#1b2029';
  cCtx.fillRect(0, 0, w, h);

  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, w, h);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);

  // Subtle longitudinal polished tire-wear tracks across 3 lanes
  const trackXs = [72, 128, 224, 288, 384, 440];
  trackXs.forEach((tx) => {
    const gradC = cCtx.createLinearGradient(tx - 24, 0, tx + 24, 0);
    gradC.addColorStop(0, 'rgba(18,22,30,0)');
    gradC.addColorStop(0.5, 'rgba(12,15,21,0.52)');
    gradC.addColorStop(1, 'rgba(18,22,30,0)');
    cCtx.fillStyle = gradC;
    cCtx.fillRect(tx - 24, 0, 48, h);

    const gradR = rCtx.createLinearGradient(tx - 24, 0, tx + 24, 0);
    gradR.addColorStop(0, 'rgba(130,130,130,0)');
    gradR.addColorStop(0.5, 'rgba(84,84,84,0.68)');
    gradR.addColorStop(1, 'rgba(130,130,130,0)');
    rCtx.fillStyle = gradR;
    rCtx.fillRect(tx - 24, 0, 48, h);
  });

  // Fine mineral aggregate stone grain (deterministic PRNG)
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 16000; i++) {
    const x = Math.floor(rand() * w);
    const y = Math.floor(rand() * h);
    const sz = rand() > 0.88 ? 2 : 1;
    const tone = Math.floor(20 + rand() * 26);
    cCtx.fillStyle = `rgb(${tone}, ${tone + 3}, ${tone + 8})`;
    cCtx.fillRect(x, y, sz, sz);

    const bTone = Math.floor(96 + rand() * 68);
    bCtx.fillStyle = `rgb(${bTone},${bTone},${bTone})`;
    bCtx.fillRect(x, y, sz, sz);
  }

  // Subtle dark tar sealing seams
  cCtx.strokeStyle = 'rgba(8, 10, 14, 0.72)';
  cCtx.lineWidth = 1.25;
  for (let s = 0; s < 4; s++) {
    let sy = Math.floor(rand() * h);
    cCtx.beginPath();
    cCtx.moveTo(rand() * (w * 0.4), sy);
    for (let seg = 0; seg < 6; seg++) {
      sy += (rand() - 0.5) * 12;
      cCtx.lineTo(w * 0.2 + seg * 55, sy);
    }
    cCtx.stroke();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 14);
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 14);
  roughnessMap.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1, 14);
  bumpMap.anisotropy = maxAnisotropy;

  return { map, roughnessMap, bumpMap };
}

/**
 * Generates an automotive spatial-perception architectural ground plane texture
 * (matte obsidian-slate concrete with subtle calibrated metric grid lines — zero cartoon turf).
 */
export function createVergeGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0c1119';
  ctx.fillRect(0, 0, size, size);

  // Subtle dark concrete mineral variation
  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = Math.floor(11 + rand() * 14);
    ctx.fillStyle = `rgb(${v}, ${v + 4}, ${v + 10})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Faint calibrated spatial occupancy metric grid (Tesla FSD / Waymo style)
  ctx.strokeStyle = 'rgba(56, 78, 108, 0.22)';
  ctx.lineWidth = 1;
  const step = 64;
  for (let g = 0; g <= size; g += step) {
    ctx.beginPath();
    ctx.moveTo(g, 0);
    ctx.lineTo(g, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, g);
    ctx.lineTo(size, g);
    ctx.stroke();
  }

  // Stronger primary 256px spatial axis rule
  ctx.strokeStyle = 'rgba(71, 98, 134, 0.34)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0.75, 0.75, size - 1.5, size - 1.5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(24, 24);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates realistic weathered dark architectural concrete kerbstone texture.
 */
export function createKerbsTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const blocks = 4;
  const bw = canvas.width / blocks;
  for (let i = 0; i < blocks; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#3e4756' : '#1e242e';
    ctx.fillRect(i * bw, 0, bw, canvas.height);

    // Expansion joint seam
    ctx.fillStyle = 'rgba(6, 8, 12, 0.65)';
    ctx.fillRect(i * bw, 0, 3, canvas.height);
  }

  // Subtle lower road-grime shading
  const grime = ctx.createLinearGradient(0, canvas.height * 0.5, 0, canvas.height);
  grime.addColorStop(0, 'rgba(10, 14, 20, 0)');
  grime.addColorStop(1, 'rgba(8, 11, 16, 0.68)');
  ctx.fillStyle = grime;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(36, 1);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates sleek monochrome architectural elevation textures (smoked glass, matte dark concrete,
 * subtle structural mullions & realistic faint interior illumination) inspired by Tesla FSD /
 * Apple Maps 3D / Waymo real-world city occupancy — zero bright cartoon colors.
 */
export function createIndianBuildingFacadeTexture(
  variant:
    | 'warm_apartment'
    | 'modern_glass'
    | 'commercial_plaza'
    | 'heritage_sandstone'
    | 'hospital_civic'
    | 'bazaar_shopfront',
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Deterministic window-light PRNG per variant
  let seed = variant.length * 997 + 131;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  if (variant === 'modern_glass') {
    ctx.fillStyle = '#121925';
    ctx.fillRect(0, 0, w, h);
    for (let row = 0; row < 14; row++) {
      const y = row * 36 + 8;
      const grad = ctx.createLinearGradient(0, y, w, y + 24);
      grad.addColorStop(0, '#1c2a3d');
      grad.addColorStop(0.5, '#2b405a');
      grad.addColorStop(1, '#162130');
      ctx.fillStyle = grad;
      ctx.fillRect(6, y, w - 12, 24);

      // Fine vertical curtain-wall mullions
      ctx.fillStyle = '#0c121b';
      for (let col = 1; col < 6; col++) {
        ctx.fillRect(col * 42, y, 3, 24);
        if (rand() > 0.72) {
          ctx.fillStyle = 'rgba(148, 197, 255, 0.14)';
          ctx.fillRect(col * 42 + 4, y + 2, 34, 20);
          ctx.fillStyle = '#0c121b';
        }
      }
      ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.fillRect(6, y, w - 12, 1.5);
    }
  } else if (variant === 'heritage_sandstone') {
    // Refined dark architectural stone with arched colonial/Indian recesses
    ctx.fillStyle = '#20242c';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
    for (let r = 0; r < h; r += 26) {
      ctx.fillRect(0, r, w, 1.5);
    }
    for (let row = 0; row < 6; row++) {
      const y = row * 78 + 28;
      ctx.fillStyle = '#2e3542';
      ctx.fillRect(0, y - 12, w, 5);
      for (let col = 0; col < 3; col++) {
        const cx = 44 + col * 84;
        ctx.fillStyle = '#0d1118';
        ctx.beginPath();
        ctx.arc(cx, y + 14, 18, Math.PI, 0);
        ctx.lineTo(cx + 18, y + 48);
        ctx.lineTo(cx - 18, y + 48);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#3b4658';
        ctx.lineWidth = 2;
        ctx.stroke();
        if (rand() > 0.68) {
          ctx.fillStyle = 'rgba(226, 196, 148, 0.14)';
          ctx.fillRect(cx - 12, y + 16, 24, 28);
        }
      }
    }
  } else if (variant === 'hospital_civic') {
    // Clean architectural steel-slate institutional ribbon glazing
    ctx.fillStyle = '#222b38';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 0, w, 16);
    for (let row = 0; row < 9; row++) {
      const y = row * 52 + 26;
      ctx.fillStyle = '#364356';
      ctx.fillRect(0, y - 5, w, 4);
      ctx.fillStyle = '#0f1724';
      ctx.fillRect(10, y, w - 20, 26);
      ctx.fillStyle = 'rgba(186, 230, 253, 0.16)';
      ctx.fillRect(14, y + 3, 52, 20);
      ctx.fillRect(138, y + 3, 52, 20);
      ctx.fillStyle = '#273244';
      for (let c = 1; c < 4; c++) {
        ctx.fillRect(c * 64, y, 4, 26);
      }
    }
  } else if (variant === 'bazaar_shopfront') {
    // Architectural charcoal commercial block with ground-floor retail glazing
    ctx.fillStyle = '#1b222d';
    ctx.fillRect(0, 0, w, h);
    for (let row = 0; row < 6; row++) {
      const y = row * 64 + 20;
      for (let col = 0; col < 3; col++) {
        const x = 14 + col * 78;
        ctx.fillStyle = '#2d3748';
        ctx.fillRect(x - 3, y - 4, 64, 4);
        ctx.fillStyle = '#0e141e';
        ctx.fillRect(x, y, 58, 36);
        if (rand() > 0.58) {
          ctx.fillStyle = 'rgba(253, 224, 150, 0.14)';
          ctx.fillRect(x + 4, y + 4, 50, 28);
        }
      }
    }
    ctx.fillStyle = '#263244';
    ctx.fillRect(6, h - 94, w - 12, 16);
    ctx.fillStyle = '#111824';
    ctx.fillRect(12, h - 74, w - 24, 68);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.18)';
    for (let cx = 24; cx < w - 24; cx += 52) {
      ctx.fillRect(cx, h - 72, 2, 64);
    }
  } else {
    // 'warm_apartment' & 'commercial_plaza' — monochrome architectural concrete & recessed glazing
    const baseColor = variant === 'warm_apartment' ? '#1c232f' : '#18202c';
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, w, h);

    for (let row = 0; row < 9; row++) {
      const y = row * 52 + 18;
      // Floor slab line
      ctx.fillStyle = '#2d384a';
      ctx.fillRect(0, y - 5, w, 3);

      for (let col = 0; col < 3; col++) {
        const x = 16 + col * 78;
        ctx.fillStyle = '#0d131d';
        ctx.fillRect(x, y, 58, 30);
        if (rand() > 0.62) {
          ctx.fillStyle = 'rgba(226, 212, 182, 0.15)';
          ctx.fillRect(x + 4, y + 4, 24, 22);
        } else {
          ctx.fillStyle = 'rgba(148, 179, 212, 0.1)';
          ctx.fillRect(x + 4, y + 4, 18, 22);
        }
        ctx.fillStyle = '#334155';
        ctx.fillRect(x, y + 22, 58, 2);
      }
    }

    // Ground lobby dark glazing
    ctx.fillStyle = '#0e141f';
    ctx.fillRect(10, h - 48, w - 20, 44);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.fillRect(10, h - 48, w - 20, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates sleek dark architectural fascia plaque synced to real Google Maps places.
 */
export function createBuildingSignboardTexture(
  title: string,
  accentHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 104;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0a0f18';
  ctx.fillRect(0, 0, 512, 104);
  ctx.strokeStyle = '#2b394f';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, 508, 100);

  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 8, 104);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 30px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(title.toUpperCase().slice(0, 24), 26, 53);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates realistic dark reflective NHAI Indian National Highway overhead gantry sign texture.
 */
export function createHighwaySignTexture(
  topLabel: string,
  subLabel: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0b3a24';
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 172);

  // Authentic reflective speed limit badge
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.arc(432, 96, 40, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#b91c1c';
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 32px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('60', 432, 98);

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'left';
  ctx.font = '700 31px system-ui, sans-serif';
  ctx.fillText(topLabel, 32, 74);
  ctx.fillStyle = '#bbf7d0';
  ctx.font = '500 22px system-ui, sans-serif';
  ctx.fillText(subLabel, 32, 126);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates authentic dark automotive perception sky atmosphere (Tesla FSD / Waymo aesthetic)
 * with subtle weather mood variations so the 3D world unifies seamlessly with the dark cockpit.
 */
export function createSkyDomeTexture(weather: WeatherCondition): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  if (weather === 'clear') {
    grad.addColorStop(0.0, '#070b13');
    grad.addColorStop(0.32, '#0e1524');
    grad.addColorStop(0.5, '#172235');
    grad.addColorStop(0.56, '#141d2c');
    grad.addColorStop(1.0, '#090d14');
  } else if (weather === 'monsoon') {
    grad.addColorStop(0.0, '#060a11');
    grad.addColorStop(0.35, '#111a28');
    grad.addColorStop(0.52, '#1d2a3d');
    grad.addColorStop(1.0, '#080c13');
  } else if (weather === 'fog') {
    grad.addColorStop(0.0, '#101723');
    grad.addColorStop(0.38, '#1c2738');
    grad.addColorStop(0.53, '#2b384c');
    grad.addColorStop(1.0, '#111722');
  } else {
    // Night
    grad.addColorStop(0.0, '#03050a');
    grad.addColorStop(0.36, '#070d18');
    grad.addColorStop(0.52, '#0f1829');
    grad.addColorStop(1.0, '#04070c');
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
