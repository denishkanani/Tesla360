import * as THREE from 'three';
import { WeatherCondition } from '../types/trip';

/**
 * Generates high-detail seamless weathered Indian bitumen asphalt PBR textures
 * (albedo color, roughness map for tire tracks & wet sheen, and fine aggregate bump map).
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

  // Base aged Indian asphalt slate-charcoal
  cCtx.fillStyle = '#2d3138';
  cCtx.fillRect(0, 0, w, h);

  rCtx.fillStyle = '#cfcfcf'; // default ~0.81 roughness
  rCtx.fillRect(0, 0, w, h);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);

  // Subtle longitudinal polished tire-wear tracks in 3 lanes
  const trackXs = [72, 128, 224, 288, 384, 440];
  trackXs.forEach((tx) => {
    const gradC = cCtx.createLinearGradient(tx - 24, 0, tx + 24, 0);
    gradC.addColorStop(0, 'rgba(30,33,38,0)');
    gradC.addColorStop(0.5, 'rgba(22,25,30,0.45)');
    gradC.addColorStop(1, 'rgba(30,33,38,0)');
    cCtx.fillStyle = gradC;
    cCtx.fillRect(tx - 24, 0, 48, h);

    const gradR = rCtx.createLinearGradient(tx - 24, 0, tx + 24, 0);
    gradR.addColorStop(0, 'rgba(130,130,130,0)');
    gradR.addColorStop(0.5, 'rgba(95,95,95,0.65)'); // smoother rubber-worn tracks
    gradR.addColorStop(1, 'rgba(130,130,130,0)');
    rCtx.fillStyle = gradR;
    rCtx.fillRect(tx - 24, 0, 48, h);
  });

  // Fine mineral aggregate stone grain & subtle bitumen repairs (deterministic PRNG)
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 14000; i++) {
    const x = Math.floor(rand() * w);
    const y = Math.floor(rand() * h);
    const sz = rand() > 0.85 ? 2 : 1;
    const tone = Math.floor(32 + rand() * 38);
    cCtx.fillStyle = `rgb(${tone}, ${tone + 2}, ${tone + 5})`;
    cCtx.fillRect(x, y, sz, sz);

    const bTone = Math.floor(95 + rand() * 75);
    bCtx.fillStyle = `rgb(${bTone},${bTone},${bTone})`;
    bCtx.fillRect(x, y, sz, sz);
  }

  // Subtle dusty edge shoulder near left/right curbs
  [
    [0, 34, 1],
    [w - 34, w, -1],
  ].forEach(([startX, endX, dir]) => {
    const dust = cCtx.createLinearGradient(
      dir > 0 ? startX : endX,
      0,
      dir > 0 ? endX : startX,
      0
    );
    dust.addColorStop(0, 'rgba(128, 108, 86, 0.45)');
    dust.addColorStop(1, 'rgba(128, 108, 86, 0)');
    cCtx.fillStyle = dust;
    cCtx.fillRect(startX, 0, 34, h);
  });

  // Bitumen tar seam cracks
  cCtx.strokeStyle = 'rgba(15, 17, 20, 0.65)';
  cCtx.lineWidth = 1.5;
  for (let s = 0; s < 4; s++) {
    let sy = Math.floor(rand() * h);
    cCtx.beginPath();
    cCtx.moveTo(rand() * (w * 0.4), sy);
    for (let seg = 0; seg < 6; seg++) {
      sy += (rand() - 0.5) * 14;
      cCtx.lineTo((w * 0.2) + seg * 55, sy);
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
 * Generates seamless tropical Indian verge turf, soil variation & grass blades texture.
 */
export function createVergeGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#36542b';
  ctx.fillRect(0, 0, size, size);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Natural soil patches & sun-baked grass tones
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 6 + rand() * 24;
    ctx.fillStyle =
      rand() > 0.4
        ? `rgba(74, 108, 52, ${0.15 + rand() * 0.22})`
        : `rgba(116, 94, 66, ${0.14 + rand() * 0.18})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine blade flecks
  for (let i = 0; i < 9000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const g = Math.floor(72 + rand() * 68);
    ctx.fillStyle = `rgb(${Math.floor(g * 0.62)}, ${g}, ${Math.floor(g * 0.42)})`;
    ctx.fillRect(x, y, 1.5, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates authentic alternating black-and-white weathered Indian roadside kerbstone texture.
 */
export function createKerbsTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const blocks = 4;
  const bw = canvas.width / blocks;
  for (let i = 0; i < blocks; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#d8dce2' : '#262930';
    ctx.fillRect(i * bw, 0, bw, canvas.height);

    // Subtle mortar seam
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(i * bw, 0, 3, canvas.height);
  }

  // Lower road-dust grime gradient
  const grime = ctx.createLinearGradient(0, canvas.height * 0.55, 0, canvas.height);
  grime.addColorStop(0, 'rgba(95, 82, 68, 0)');
  grime.addColorStop(1, 'rgba(82, 70, 56, 0.58)');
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
 * Generates realistic Indian multi-story residential or commercial building facade texture.
 */
export function createIndianBuildingFacadeTexture(
  variant: 'warm_apartment' | 'modern_glass' | 'commercial_plaza',
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  if (variant === 'modern_glass') {
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 0, w, h);
    for (let row = 0; row < 12; row++) {
      const y = row * 40 + 16;
      const grad = ctx.createLinearGradient(0, y, w, y + 28);
      grad.addColorStop(0, '#476582');
      grad.addColorStop(0.5, '#6488a8');
      grad.addColorStop(1, '#364d63');
      ctx.fillStyle = grad;
      ctx.fillRect(10, y, w - 20, 26);

      // Mullions
      ctx.fillStyle = '#1e293b';
      for (let col = 1; col < 5; col++) {
        ctx.fillRect(col * 50, y, 4, 26);
      }
    }
  } else {
    const baseColor = variant === 'warm_apartment' ? '#d8ccb8' : '#c9d0d6';
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, w, h);

    // Subtle plaster weathering streaks
    ctx.fillStyle = 'rgba(70, 62, 54, 0.08)';
    for (let i = 0; i < 40; i++) {
      ctx.fillRect((i * 29) % w, 0, 12, h);
    }

    // Floors with recessed balconies & glazed windows + chajja sunshades
    for (let row = 0; row < 8; row++) {
      const y = row * 56 + 24;
      for (let col = 0; col < 3; col++) {
        const x = 18 + col * 76;
        // Concrete overhang sunshade
        ctx.fillStyle = '#8b8378';
        ctx.fillRect(x - 4, y - 5, 64, 5);
        // Window glass
        ctx.fillStyle = row === 7 ? '#242c38' : '#2f3d4c';
        ctx.fillRect(x, y, 56, 32);
        // Reflection highlight
        ctx.fillStyle = 'rgba(186, 215, 240, 0.26)';
        ctx.fillRect(x + 4, y + 3, 20, 26);
        // Balcony grille rail
        ctx.fillStyle = '#475569';
        ctx.fillRect(x, y + 24, 56, 3);
      }
    }

    // Ground floor Indian shopfront shutters / awning accent
    ctx.fillStyle = variant === 'warm_apartment' ? '#0f5c4d' : '#1d4ed8';
    ctx.fillRect(8, h - 54, w - 16, 14);
    ctx.fillStyle = '#475569';
    ctx.fillRect(14, h - 40, w - 28, 36);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates authentic green NHAI Indian National Highway gantry sign texture.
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

  ctx.fillStyle = '#0d6b38';
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 492, 172);

  // Speed limit circle badge on right
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(432, 96, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 8;
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('60', 432, 98);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText(topLabel, 34, 72);
  ctx.fillStyle = '#dcfce7';
  ctx.font = '600 24px system-ui, sans-serif';
  ctx.fillText(subLabel, 34, 126);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates natural sky atmosphere canvas texture tailored to Indian daylight, monsoon, fog, or night.
 */
export function createSkyDomeTexture(weather: WeatherCondition): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  if (weather === 'clear') {
    grad.addColorStop(0.0, '#2a629a'); // crisp azure zenith
    grad.addColorStop(0.32, '#5a8ec2');
    grad.addColorStop(0.5, '#b8cfe0'); // sunlit Indian horizon haze
    grad.addColorStop(0.56, '#c7d3db');
    grad.addColorStop(1.0, '#4a5548');
  } else if (weather === 'monsoon') {
    grad.addColorStop(0.0, '#2c3847');
    grad.addColorStop(0.35, '#475569');
    grad.addColorStop(0.52, '#7b8a9b');
    grad.addColorStop(1.0, '#2b333a');
  } else if (weather === 'fog') {
    grad.addColorStop(0.0, '#94a3b8');
    grad.addColorStop(0.4, '#cbd5e1');
    grad.addColorStop(0.54, '#dbe2ea');
    grad.addColorStop(1.0, '#64748b');
  } else {
    // Night
    grad.addColorStop(0.0, '#050811');
    grad.addColorStop(0.36, '#0d1526');
    grad.addColorStop(0.52, '#1d2b44');
    grad.addColorStop(1.0, '#090c12');
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
