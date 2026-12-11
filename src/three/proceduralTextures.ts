import * as THREE from 'three';
import { WeatherCondition } from '../types/trip';

/**
 * Generates high-detail seamless weathered Indian bitumen asphalt PBR textures
 * (natural sunlit charcoal-grey aggregate albedo, tire-track roughness map, and stone grain bump map).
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

  // Realistic sunlit weathered asphalt grey-charcoal base
  cCtx.fillStyle = '#363c44';
  cCtx.fillRect(0, 0, w, h);

  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, w, h);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);

  // Subtle longitudinal rubber-polished wheel tracks across 3 lanes
  const trackXs = [72, 128, 224, 288, 384, 440];
  trackXs.forEach((tx) => {
    const gradC = cCtx.createLinearGradient(tx - 26, 0, tx + 26, 0);
    gradC.addColorStop(0, 'rgba(38,42,48,0)');
    gradC.addColorStop(0.5, 'rgba(26,30,36,0.52)');
    gradC.addColorStop(1, 'rgba(38,42,48,0)');
    cCtx.fillStyle = gradC;
    cCtx.fillRect(tx - 26, 0, 52, h);

    const gradR = rCtx.createLinearGradient(tx - 26, 0, tx + 26, 0);
    gradR.addColorStop(0, 'rgba(150,150,150,0)');
    gradR.addColorStop(0.5, 'rgba(92,92,92,0.65)');
    gradR.addColorStop(1, 'rgba(150,150,150,0)');
    rCtx.fillStyle = gradR;
    rCtx.fillRect(tx - 26, 0, 52, h);
  });

  // Subtle dusty edge shoulder tinting on extreme left/right of bitumen
  const leftDust = cCtx.createLinearGradient(0, 0, 34, 0);
  leftDust.addColorStop(0, 'rgba(136,130,118,0.28)');
  leftDust.addColorStop(1, 'rgba(136,130,118,0)');
  cCtx.fillStyle = leftDust;
  cCtx.fillRect(0, 0, 34, h);

  const rightDust = cCtx.createLinearGradient(w - 34, 0, w, 0);
  rightDust.addColorStop(0, 'rgba(136,130,118,0)');
  rightDust.addColorStop(1, 'rgba(136,130,118,0.28)');
  cCtx.fillStyle = rightDust;
  cCtx.fillRect(w - 34, 0, 34, h);

  // Fine mineral aggregate stone grain (deterministic PRNG)
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 18000; i++) {
    const x = Math.floor(rand() * w);
    const y = Math.floor(rand() * h);
    const sz = rand() > 0.87 ? 2 : 1;
    const tone = Math.floor(42 + rand() * 38);
    cCtx.fillStyle = `rgb(${tone}, ${tone + 2}, ${tone + 5})`;
    cCtx.fillRect(x, y, sz, sz);

    const bTone = Math.floor(92 + rand() * 72);
    bCtx.fillStyle = `rgb(${bTone},${bTone},${bTone})`;
    bCtx.fillRect(x, y, sz, sz);
  }

  // Subtle bitumen tar-sealant seams
  cCtx.strokeStyle = 'rgba(20, 23, 28, 0.58)';
  cCtx.lineWidth = 1.2;
  for (let s = 0; s < 4; s++) {
    let sy = Math.floor(rand() * h);
    cCtx.beginPath();
    cCtx.moveTo(rand() * (w * 0.4), sy);
    for (let seg = 0; seg < 6; seg++) {
      sy += (rand() - 0.5) * 10;
      cCtx.lineTo(w * 0.18 + seg * 56, sy);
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
 * Generates realistic sunlit urban paved ground & compacted concrete city plots
 * surrounding buildings (natural architectural stone slabs, subtle expansion joints — ZERO sci-fi grid).
 */
export function createVergeGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Realistic weathered urban concrete & stone courtyard tone
  ctx.fillStyle = '#73767a';
  ctx.fillRect(0, 0, size, size);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Large concrete plaza slab tonal variation
  const slab = 128;
  for (let gx = 0; gx < size; gx += slab) {
    for (let gy = 0; gy < size; gy += slab) {
      const shade = Math.floor(108 + (rand() - 0.5) * 16);
      ctx.fillStyle = `rgb(${shade + 2}, ${shade + 1}, ${shade - 2})`;
      ctx.fillRect(gx + 2, gy + 2, slab - 4, slab - 4);
    }
  }

  // Fine stone & weathered concrete grain
  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = Math.floor(90 + rand() * 44);
    ctx.fillStyle = `rgba(${v + 2}, ${v + 1}, ${v - 2}, 0.55)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle recessed architectural expansion joints
  ctx.strokeStyle = 'rgba(58, 60, 64, 0.45)';
  ctx.lineWidth = 1.5;
  for (let g = 0; g <= size; g += slab) {
    ctx.beginPath();
    ctx.moveTo(g, 0);
    ctx.lineTo(g, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, g);
    ctx.lineTo(size, g);
    ctx.stroke();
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
 * Generates authentic Indian city interlocking footpath paver tiles (weathered grey & muted terracotta).
 */
export function createSidewalkPaverTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#9aa0a6';
  ctx.fillRect(0, 0, 256, 512);

  let seed = 8081;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const tileW = 32;
  const tileH = 32;
  for (let row = 0; row < 16; row++) {
    const offset = (row % 2) * (tileW / 2);
    for (let col = -1; col < 9; col++) {
      const x = col * tileW + offset;
      const y = row * tileH;
      const isAccentBand = col === 1 || col === 6;
      const jitter = Math.floor((rand() - 0.5) * 14);
      if (isAccentBand && row % 2 === 0) {
        ctx.fillStyle = `rgb(${156 + jitter}, ${118 + jitter}, ${106 + jitter})`;
      } else {
        const g = 148 + jitter;
        ctx.fillStyle = `rgb(${g}, ${g + 1}, ${g + 3})`;
      }
      ctx.fillRect(x + 1, y + 1, tileW - 2, tileH - 2);
    }
  }

  // Subtle grime & weathering speckles
  for (let i = 0; i < 2200; i++) {
    const x = rand() * 256;
    const y = rand() * 512;
    const v = Math.floor(85 + rand() * 65);
    ctx.fillStyle = `rgba(${v},${v},${v},0.22)`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 26);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates authentic weathered Indian concrete roadside kerbstones (sun-bleached off-white & charcoal).
 */
export function createKerbsTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const blocks = 4;
  const bw = canvas.width / blocks;
  for (let i = 0; i < blocks; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#cfd4da' : '#353c46';
    ctx.fillRect(i * bw, 0, bw, canvas.height);

    // Mortar expansion joint
    ctx.fillStyle = 'rgba(20, 24, 30, 0.58)';
    ctx.fillRect(i * bw, 0, 4, canvas.height);
  }

  // Lower gutter dust & tyre scuff gradient
  const grime = ctx.createLinearGradient(0, canvas.height * 0.45, 0, canvas.height);
  grime.addColorStop(0, 'rgba(30, 32, 36, 0)');
  grime.addColorStop(1, 'rgba(28, 30, 34, 0.55)');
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
 * Generates photorealistic 512x512 daylight architectural elevation textures for Indian cities:
 * reflective blue-silver IT glass curtain walls, warm sandstone heritage arches, clean limestone
 * civic/hospital ribbons, sunlit cream-plaster residential apartments, travertine plazas,
 * and Indian high-street commercial shopfronts.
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
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  let seed = variant.length * 997 + 131;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  if (variant === 'modern_glass') {
    // Sunlit architectural aluminum & sky-reflective blue-steel curtain wall
    ctx.fillStyle = '#3c4d60';
    ctx.fillRect(0, 0, w, h);

    const rows = 10;
    const rowH = h / rows;
    for (let row = 0; row < rows; row++) {
      const y = row * rowH;

      // Brushed aluminum floor spandrel panel
      const spGrad = ctx.createLinearGradient(0, y, 0, y + 14);
      spGrad.addColorStop(0, '#6a7c90');
      spGrad.addColorStop(1, '#435365');
      ctx.fillStyle = spGrad;
      ctx.fillRect(0, y, w, 13);

      // Sky-reflective double-glazed glass band
      const glassGrad = ctx.createLinearGradient(0, y + 13, 0, y + rowH - 2);
      glassGrad.addColorStop(0, '#78a5cc');
      glassGrad.addColorStop(0.45, '#4c79a4');
      glassGrad.addColorStop(0.55, '#34587b');
      glassGrad.addColorStop(1, '#263e57');
      ctx.fillStyle = glassGrad;
      ctx.fillRect(0, y + 13, w, rowH - 14);

      // Subtle interior Venetian blinds & warm office depth per bay
      const cols = 8;
      const colW = w / cols;
      for (let col = 0; col < cols; col++) {
        const cx = col * colW;
        if (rand() > 0.62) {
          ctx.fillStyle = 'rgba(226, 238, 250, 0.22)';
          ctx.fillRect(cx + 4, y + 15, colW - 8, (rowH - 18) * (0.3 + rand() * 0.4));
        } else if (rand() > 0.72) {
          ctx.fillStyle = 'rgba(255, 240, 210, 0.16)';
          ctx.fillRect(cx + 4, y + 16, colW - 8, rowH - 20);
        }
        // Dark anodized vertical structural mullion
        ctx.fillStyle = '#24303e';
        ctx.fillRect(cx, y, 4, rowH);
        ctx.fillStyle = 'rgba(205, 225, 244, 0.25)';
        ctx.fillRect(cx + 4, y + 13, 1.5, rowH - 14);
      }
    }
  } else if (variant === 'heritage_sandstone') {
    // Authentic warm Indian sandstone & colonial limestone facade with shaded arched verandas
    ctx.fillStyle = '#c5a17e';
    ctx.fillRect(0, 0, w, h);

    // Subtle ashlar stone masonry blocks
    for (let r = 0; r < h; r += 24) {
      const tone = Math.floor((rand() - 0.5) * 14);
      ctx.fillStyle = `rgba(${170 + tone}, ${134 + tone}, ${98 + tone}, 0.28)`;
      ctx.fillRect(0, r, w, 22);
      ctx.fillStyle = 'rgba(105, 76, 52, 0.24)';
      ctx.fillRect(0, r, w, 1.5);
    }

    // 4 tall colonial arched gallery floors
    for (let row = 0; row < 4; row++) {
      const y = row * 122 + 24;
      // Carved cream stone cornice band
      ctx.fillStyle = '#dfd0bc';
      ctx.fillRect(0, y - 14, w, 9);
      ctx.fillStyle = 'rgba(72, 52, 36, 0.35)';
      ctx.fillRect(0, y - 5, w, 4);

      for (let col = 0; col < 4; col++) {
        const cx = 64 + col * 128;
        // Deep shaded arch recess
        ctx.fillStyle = '#2b241f';
        ctx.beginPath();
        ctx.arc(cx, y + 32, 34, Math.PI, 0);
        ctx.lineTo(cx + 34, y + 92);
        ctx.lineTo(cx - 34, y + 92);
        ctx.closePath();
        ctx.fill();

        // Warm interior timber window mullions
        ctx.fillStyle = '#5e4330';
        ctx.fillRect(cx - 2, y + 10, 4, 80);
        ctx.fillRect(cx - 32, y + 48, 64, 4);

        // Cream stone arch trim
        ctx.strokeStyle = '#e5d8c6';
        ctx.lineWidth = 4;
        ctx.stroke();
      }
    }
  } else if (variant === 'hospital_civic') {
    // Clean sunlit architectural limestone/white precast civic & medical center
    ctx.fillStyle = '#dadfe6';
    ctx.fillRect(0, 0, w, h);

    // Subtle concrete panel joints
    ctx.strokeStyle = 'rgba(130, 140, 154, 0.32)';
    ctx.lineWidth = 1.5;
    for (let x = 0; x <= w; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    // Institutional deep teal-slate accent band at top
    ctx.fillStyle = '#284a63';
    ctx.fillRect(0, 0, w, 18);

    for (let row = 0; row < 7; row++) {
      const y = row * 70 + 28;
      // Protruding concrete sun-hood shadow
      ctx.fillStyle = '#b9c3cf';
      ctx.fillRect(0, y - 6, w, 6);
      ctx.fillStyle = 'rgba(42, 52, 66, 0.28)';
      ctx.fillRect(14, y, w - 28, 6);

      // Continuous sky-reflective hospital ribbon glazing
      const winGrad = ctx.createLinearGradient(0, y, 0, y + 36);
      winGrad.addColorStop(0, '#5a82a4');
      winGrad.addColorStop(0.6, '#2f4b66');
      winGrad.addColorStop(1, '#1e3247');
      ctx.fillStyle = winGrad;
      ctx.fillRect(14, y, w - 28, 36);

      // Crisp aluminum mullions
      ctx.fillStyle = '#c8d2de';
      for (let c = 1; c < 8; c++) {
        ctx.fillRect(c * 64 - 2, y, 4, 36);
      }
    }
  } else if (variant === 'bazaar_shopfront') {
    // Authentic Indian high-street commercial facade (warm stone/cream upper + active glass retail ground floor)
    ctx.fillStyle = '#cfc5b5';
    ctx.fillRect(0, 0, w, h);

    // Subtle stucco weathering
    for (let i = 0; i < 3200; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const v = Math.floor(175 + rand() * 38);
      ctx.fillStyle = `rgba(${v}, ${v - 7}, ${v - 16}, 0.25)`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Upper 4 commercial office/retail floors with concrete chajjas (sunshades)
    for (let row = 0; row < 4; row++) {
      const y = row * 86 + 24;
      // Floor band
      ctx.fillStyle = '#b4a896';
      ctx.fillRect(0, y - 10, w, 5);

      for (let col = 0; col < 4; col++) {
        const x = 18 + col * 124;
        // Concrete chajja sunshade & drop shadow
        ctx.fillStyle = '#e2d9cb';
        ctx.fillRect(x - 6, y - 6, 102, 7);
        ctx.fillStyle = 'rgba(40, 36, 32, 0.35)';
        ctx.fillRect(x - 4, y + 1, 98, 6);

        // Recessed glazed window
        const wg = ctx.createLinearGradient(0, y + 2, 0, y + 52);
        wg.addColorStop(0, '#445d75');
        wg.addColorStop(1, '#1e2c3b');
        ctx.fillStyle = wg;
        ctx.fillRect(x, y + 2, 90, 50);

        // Window frame & center divider
        ctx.strokeStyle = '#6c737c';
        ctx.lineWidth = 3;
        ctx.strokeRect(x, y + 2, 90, 50);
        ctx.fillStyle = '#6c737c';
        ctx.fillRect(x + 44, y + 2, 3, 50);
      }
    }

    // Ground-floor dark granite cladding & full-height retail storefront glazing
    ctx.fillStyle = '#343a44';
    ctx.fillRect(0, h - 140, w, 140);
    ctx.fillStyle = '#202630';
    ctx.fillRect(0, h - 140, w, 24);

    // 3 warm-lit glass showroom bays
    for (let bay = 0; bay < 3; bay++) {
      const bx = 18 + bay * 162;
      const sg = ctx.createLinearGradient(0, h - 106, 0, h - 8);
      sg.addColorStop(0, '#4a647c');
      sg.addColorStop(0.45, '#2b3948');
      sg.addColorStop(1, '#584b3a');
      ctx.fillStyle = sg;
      ctx.fillRect(bx, h - 106, 144, 98);

      // Subtle diagonal glass glare
      ctx.fillStyle = 'rgba(218, 236, 255, 0.14)';
      ctx.beginPath();
      ctx.moveTo(bx + 12, h - 106);
      ctx.lineTo(bx + 46, h - 106);
      ctx.lineTo(bx + 16, h - 8);
      ctx.lineTo(bx, h - 8);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#9aa3ae';
      ctx.lineWidth = 3;
      ctx.strokeRect(bx, h - 106, 144, 98);
    }
  } else if (variant === 'commercial_plaza') {
    // Contemporary warm travertine & dark-bronze framed mall/hotel facade
    ctx.fillStyle = '#d2c7b6';
    ctx.fillRect(0, 0, w, h);

    // Travertine horizontal stone cladding lines
    for (let y = 0; y < h; y += 22) {
      ctx.fillStyle = 'rgba(130, 118, 102, 0.22)';
      ctx.fillRect(0, y, w, 1.5);
    }

    for (let row = 0; row < 5; row++) {
      const y = row * 96 + 22;
      ctx.fillStyle = '#b9ad9b';
      ctx.fillRect(0, y - 10, w, 8);
      for (let col = 0; col < 3; col++) {
        const x = 18 + col * 164;
        const g = ctx.createLinearGradient(0, y, 0, y + 66);
        g.addColorStop(0, '#6a8ead');
        g.addColorStop(0.55, '#3b5875');
        g.addColorStop(1, '#2a394b');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, 146, 66);
        if (rand() > 0.5) {
          ctx.fillStyle = 'rgba(255, 232, 188, 0.18)';
          ctx.fillRect(x + 6, y + 24, 134, 38);
        }
        ctx.strokeStyle = '#3a3530';
        ctx.lineWidth = 4;
        ctx.strokeRect(x, y, 146, 66);
        ctx.fillStyle = '#3a3530';
        ctx.fillRect(x + 72, y, 3, 66);
      }
    }
  } else {
    // 'warm_apartment' — Realistic sunlit Indian modern residential tower (cream plaster + warm grey slabs)
    ctx.fillStyle = '#dad1c4';
    ctx.fillRect(0, 0, w, h);

    // Subtle exterior plaster texture
    for (let i = 0; i < 3000; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const v = Math.floor(194 + rand() * 30);
      ctx.fillStyle = `rgba(${v}, ${v - 6}, ${v - 14}, 0.25)`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Accent warm terracotta-grey vertical spine
    ctx.fillStyle = '#9e8573';
    ctx.fillRect(w * 0.44, 0, w * 0.12, h);

    for (let row = 0; row < 7; row++) {
      const y = row * 68 + 18;
      // Floor slab horizontal band + subtle underside shadow
      ctx.fillStyle = '#bfb6a8';
      ctx.fillRect(0, y - 6, w, 5);
      ctx.fillStyle = 'rgba(55, 50, 44, 0.22)';
      ctx.fillRect(0, y - 1, w, 3);

      for (let col = 0; col < 4; col++) {
        const x = 20 + col * 122;
        // Shaded recessed balcony / sliding glass door
        const g = ctx.createLinearGradient(0, y + 4, 0, y + 48);
        g.addColorStop(0, '#3a4e63');
        g.addColorStop(1, '#1e2834');
        ctx.fillStyle = g;
        ctx.fillRect(x, y + 4, 88, 44);

        // White UPVC window sash
        ctx.strokeStyle = '#e5e7eb';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(x + 1, y + 5, 86, 42);
        ctx.fillStyle = '#e5e7eb';
        ctx.fillRect(x + 43, y + 5, 2.5, 42);

        // Glass balcony balustrade
        ctx.fillStyle = 'rgba(186, 214, 238, 0.34)';
        ctx.fillRect(x - 4, y + 32, 96, 16);
        ctx.fillStyle = '#525b66';
        ctx.fillRect(x - 4, y + 31, 96, 2.5);
      }
    }

    // Ground-floor stone lobby
    ctx.fillStyle = '#474c54';
    ctx.fillRect(0, h - 42, w, 42);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates crisp architectural brushed-metal building fascia signboard synced to real OpenStreetMap places.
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

  ctx.fillStyle = '#18202c';
  ctx.fillRect(0, 0, 512, 104);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 508, 100);

  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 12, 104);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 31px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(title.toUpperCase().slice(0, 23), 28, 54);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates authentic Indian NHAI National Highway / Municipal Avenue overhead gantry sign texture.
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

  ctx.fillStyle = '#0d5b34';
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = '#f1f5f9';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 172);

  // Authentic IRC speed limit circle
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(432, 96, 40, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 32px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('60', 432, 98);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.font = '700 31px system-ui, sans-serif';
  ctx.fillText(topLabel, 30, 74);
  ctx.fillStyle = '#dcfce7';
  ctx.font = '600 21px system-ui, sans-serif';
  ctx.fillText(subLabel, 30, 126);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates natural real-world atmospheric sky domes for each weather preset:
 * bright Indian afternoon sky with wispy clouds (clear), stormy rain clouds (monsoon),
 * misty pale haze (fog), and realistic urban night sky with subtle stars (night).
 */
export function createSkyDomeTexture(weather: WeatherCondition): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  if (weather === 'clear') {
    // Rich sunlit Indian afternoon blue sky descending cleanly into warm atmospheric horizon haze
    grad.addColorStop(0.0, '#1c4f94');
    grad.addColorStop(0.28, '#3d7ec2');
    grad.addColorStop(0.42, '#7db3e0');
    grad.addColorStop(0.49, '#cce1f2');
    grad.addColorStop(0.53, '#dce7f0');
    grad.addColorStop(1.0, '#788088');
  } else if (weather === 'monsoon') {
    grad.addColorStop(0.0, '#263445');
    grad.addColorStop(0.28, '#46586d');
    grad.addColorStop(0.49, '#738598');
    grad.addColorStop(0.55, '#596877');
    grad.addColorStop(1.0, '#36414d');
  } else if (weather === 'fog') {
    grad.addColorStop(0.0, '#8ba0b4');
    grad.addColorStop(0.32, '#b9c8d6');
    grad.addColorStop(0.51, '#dae3eb');
    grad.addColorStop(0.6, '#c2ccd6');
    grad.addColorStop(1.0, '#8d99a4');
  } else {
    // Deep urban night sky with subtle warm city glow near horizon
    grad.addColorStop(0.0, '#040812');
    grad.addColorStop(0.32, '#0b1528');
    grad.addColorStop(0.49, '#1c2b45');
    grad.addColorStop(0.55, '#131d2e');
    grad.addColorStop(1.0, '#080c14');
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle realistic atmospheric clouds or stars
  let seed = weather.length * 409 + 77;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  if (weather === 'clear') {
    // Soft afternoon sun glow in upper sky
    const sunGlow = ctx.createRadialGradient(360, 195, 6, 360, 195, 110);
    sunGlow.addColorStop(0, 'rgba(255, 250, 232, 0.78)');
    sunGlow.addColorStop(0.35, 'rgba(255, 244, 214, 0.25)');
    sunGlow.addColorStop(1, 'rgba(255, 244, 214, 0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(220, 80, 260, 230);

    // Layered sunlit cumulus clouds right in the visible horizon-to-mid-sky band (y=165..245)
    for (let i = 0; i < 32; i++) {
      const cx = rand() * w;
      const cy = 165 + rand() * 82;
      const rx = 24 + rand() * 58;
      const ry = 5 + rand() * 12;
      const cg = ctx.createRadialGradient(cx, cy - ry * 0.2, 2, cx, cy, rx);
      cg.addColorStop(0, 'rgba(255, 255, 255, 0.56)');
      cg.addColorStop(0.55, 'rgba(240, 247, 255, 0.24)');
      cg.addColorStop(1, 'rgba(240, 247, 255, 0)');
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (weather === 'monsoon') {
    for (let i = 0; i < 28; i++) {
      const cx = rand() * w;
      const cy = 135 + rand() * 110;
      const rx = 40 + rand() * 90;
      const ry = 10 + rand() * 20;
      ctx.fillStyle = 'rgba(30, 41, 56, 0.34)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (weather === 'night') {
    for (let i = 0; i < 90; i++) {
      const sx = rand() * w;
      const sy = rand() * 230;
      const alpha = 0.25 + rand() * 0.6;
      ctx.fillStyle = `rgba(226, 238, 255, ${alpha.toFixed(2)})`;
      ctx.fillRect(sx, sy, rand() > 0.85 ? 2 : 1, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates an alpha-cutout botanical leaf-cluster texture for realistic multi-plane Indian avenue trees
 * (hundreds of individual sunlit & shadowed neem/rain-tree leaves with organic air gaps — ZERO clay spheres).
 */
export function createTreeFoliageTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  let seed = 91827;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Fine dark interior twigs radiating from center-bottom
  ctx.strokeStyle = 'rgba(58, 45, 34, 0.85)';
  ctx.lineWidth = 2.4;
  for (let b = 0; b < 9; b++) {
    const ang = -Math.PI * 0.85 + (b / 8) * Math.PI * 0.7;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.72);
    ctx.lineTo(
      size * 0.5 + Math.cos(ang) * (55 + rand() * 45),
      size * 0.55 + Math.sin(ang) * (55 + rand() * 45)
    );
    ctx.stroke();
  }

  // 420 layered individual organic leaves (deep shadow base -> mid olive -> sunlit leaf tips)
  const palettes = [
    ['#1f331c', '#2b4525', '#36552d'],
    ['#2b4626', '#3d5e33', '#4c703e'],
    ['#486939', '#5a7e46', '#6b8f51'],
  ];

  for (let layer = 0; layer < 3; layer++) {
    const count = layer === 0 ? 150 : layer === 1 ? 170 : 120;
    const cols = palettes[layer];
    for (let i = 0; i < count; i++) {
      // Organic clustered radial distribution
      const angle = rand() * Math.PI * 2;
      const rad = Math.pow(rand(), 0.62) * (size * 0.42);
      const lx = size * 0.5 + Math.cos(angle) * rad * (0.9 + rand() * 0.25);
      const ly = size * 0.48 + Math.sin(angle) * rad * (0.78 + rand() * 0.25) - layer * 5;
      const lw = 6 + rand() * 9;
      const lh = 3.2 + rand() * 4.5;
      const rot = rand() * Math.PI;

      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(rot);
      ctx.fillStyle = cols[Math.floor(rand() * cols.length)];
      ctx.beginPath();
      ctx.ellipse(0, 0, lw, lh, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates weathered fissured tropical tree-bark texture.
 */
export function createBarkTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#4e4136';
  ctx.fillRect(0, 0, 128, 256);

  let seed = 5511;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 160; i++) {
    const x = rand() * 128;
    const y = rand() * 256;
    const h = 16 + rand() * 44;
    const shade = Math.floor(46 + rand() * 42);
    ctx.fillStyle = `rgb(${shade + 12}, ${shade + 4}, ${shade - 4})`;
    ctx.fillRect(x, y, 2 + rand() * 3, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
