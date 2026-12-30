// Procedural canvas textures: facades, ground surfaces, POI icons and text labels.
import * as THREE from 'three';

const cache = new Map();

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function tex(c, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  return t;
}

function noise(ctx, w, h, amt, alpha = 0.06) {
  for (let i = 0; i < amt; i++) {
    const v = Math.random() < 0.5 ? 0 : 255;
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * Math.random()})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}

// One texture tile = 2 bays (8 m) wide x 2 floors (7 m) tall.
// Wall colour is supplied by vertex colours, so walls are drawn near-white.
export function facadeTexture(kind) {
  const key = 'facade-' + kind;
  if (cache.has(key)) return cache.get(key);
  const W = 256, H = 224;
  const [c, x] = canvas(W, H);
  x.fillStyle = '#f4f1ea';
  x.fillRect(0, 0, W, H);
  noise(x, W, H, 2500, 0.07);
  if (kind === 'uni' || kind === 'civic') { // faint brick courses; the wall colour comes from vertex colours
    x.fillStyle = 'rgba(0,0,0,0.07)';
    for (let y = 0, r = 0; y < H; y += 6, r++) { x.fillRect(0, y, W, 1); for (let b = (r % 2) * 7; b < W; b += 14) x.fillRect(b, y, 1, 6); }
  }
  const glass = (gx, gy, gw, gh, tint = '#5d7a99') => {
    const g = x.createLinearGradient(gx, gy, gx + gw, gy + gh);
    g.addColorStop(0, '#9cc3e6');
    g.addColorStop(0.5, tint);
    g.addColorStop(1, '#bcd9f2');
    x.fillStyle = g;
    x.fillRect(gx, gy, gw, gh);
  };
  const floor = H / 2, bay = W / 2;
  for (let fy = 0; fy < 2; fy++) {
    for (let bx = 0; bx < 2; bx++) {
      const ox = bx * bay, oy = fy * floor;
      if (kind === 'com') {
        // curtain wall
        glass(ox + 3, oy + 3, bay - 6, floor - 6, '#6f93b8');
        x.fillStyle = 'rgba(255,255,255,0.85)';
        x.fillRect(ox, oy + floor - 8, bay, 8);
        x.fillRect(ox + bay / 2 - 2, oy, 4, floor);
        x.fillStyle = 'rgba(255,255,255,0.18)';
        x.beginPath(); x.moveTo(ox + 10, oy + floor - 12); x.lineTo(ox + 40, oy + 8); x.lineTo(ox + 52, oy + 8); x.lineTo(ox + 22, oy + floor - 12); x.fill();
      } else if (kind === 'uni') {
        // sandstone / brick with tall framed windows and a string course
        x.fillStyle = 'rgba(0,0,0,0.10)';
        x.fillRect(ox, oy + floor - 10, bay, 5);
        const wx = ox + 30, wy = oy + 20, ww = bay - 60, wh = floor - 44;
        x.fillStyle = '#e9e3d6'; x.fillRect(wx - 6, wy - 6, ww + 12, wh + 14);
        glass(wx, wy, ww, wh, '#5d86b0');
        x.fillStyle = '#e9e3d6';
        x.fillRect(wx + ww / 2 - 2, wy, 4, wh);
        x.fillRect(wx, wy + wh * 0.4, ww, 4);
        x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(wx - 8, wy + wh + 6, ww + 16, 4);
      } else if (kind === 'res') {
        const wx = ox + 18, wy = oy + 18, ww = bay - 36, wh = floor - 46;
        glass(wx, wy, ww, wh, '#6a87a3');
        x.fillStyle = 'rgba(255,255,255,0.9)'; x.fillRect(wx + ww / 2 - 2, wy, 4, wh);
        // balcony slab + rail
        x.fillStyle = 'rgba(60,60,60,0.35)'; x.fillRect(ox + 8, oy + floor - 26, bay - 16, 6);
        x.fillStyle = 'rgba(40,40,40,0.55)';
        for (let r = ox + 10; r < ox + bay - 10; r += 7) x.fillRect(r, oy + floor - 40, 2, 14);
        x.fillRect(ox + 8, oy + floor - 41, bay - 16, 3);
      } else if (kind === 'civic') {
        const wx = ox + 36, wy = oy + 14, ww = bay - 72, wh = floor - 34;
        x.fillStyle = '#e5ddd0';
        x.beginPath(); x.arc(wx + ww / 2, wy + 12, ww / 2 + 6, Math.PI, 0); x.fill();
        x.fillRect(wx - 6, wy + 12, ww + 12, wh);
        x.save(); x.beginPath(); x.arc(wx + ww / 2, wy + 12, ww / 2, Math.PI, 0); x.lineTo(wx + ww, wy + wh); x.lineTo(wx, wy + wh); x.closePath(); x.clip();
        glass(wx, wy - 20, ww, wh + 30, '#566f8a'); x.restore();
      } else if (kind === 'util') {
        x.fillStyle = 'rgba(0,0,0,0.08)';
        for (let r = ox; r < ox + bay; r += 16) x.fillRect(r, oy, 2, floor);
        if (fy === 0 && bx === 1) glass(ox + 30, oy + 40, 60, 30, '#61798f');
      } else {
        const wx = ox + 24, wy = oy + 22, ww = bay - 48, wh = floor - 50;
        x.fillStyle = '#ddd6c8'; x.fillRect(wx - 4, wy - 4, ww + 8, wh + 10);
        glass(wx, wy, ww, wh, '#5e7b98');
        x.fillStyle = '#ddd6c8'; x.fillRect(wx + ww / 2 - 2, wy, 4, wh);
      }
    }
  }
  const t = tex(c);
  cache.set(key, t);
  return t;
}

// ---------- landmark facades (same 8 m x 7 m tile, drawn in their own colours) ----------
function brick(x, ox, oy, w, h, base = '#9a4b34') {
  x.fillStyle = base; x.fillRect(ox, oy, w, h);
  for (let r = 0, y = oy; y < oy + h; y += 5, r++) {
    for (let bx = ox - (r % 2) * 6; bx < ox + w; bx += 12) {
      const k = 0.85 + Math.random() * 0.3;
      const c = new THREE.Color(base).multiplyScalar(k);
      x.fillStyle = '#' + c.getHexString(); x.fillRect(bx + 0.5, y + 0.5, 11, 4);
    }
  }
}

export function landmarkTexture(style) {
  const key = 'lm-' + style;
  if (cache.has(key)) return cache.get(key);
  const W = 256, H = 224;
  const [c, x] = canvas(W, H);
  const glass = (gx, gy, gw, gh, tint = '#5d7a99') => {
    const g = x.createLinearGradient(gx, gy, gx + gw, gy + gh);
    g.addColorStop(0, '#9cc3e6'); g.addColorStop(0.5, tint); g.addColorStop(1, '#bcd9f2');
    x.fillStyle = g; x.fillRect(gx, gy, gw, gh);
  };
  if (style === 'collegiate') {
    // Collegiate Gothic, the campus style from 1906 on: red brick, cast-stone window surrounds
    brick(x, 0, 0, W, H, '#a3553c');
    for (let fy = 0; fy < 2; fy++) for (let bx = 0; bx < 2; bx++) {
      const ox = bx * 128, oy = fy * 112, wx = ox + 30, ww = 68, wy = oy + 26, wh = 62;
      x.fillStyle = '#ded3bd'; x.fillRect(wx - 6, wy - 8, ww + 12, wh + 16);
      for (let q = 0; q < 6; q++) if (q % 2 === 0) { x.fillRect(wx - 11, wy - 8 + q * 13, 6, 9); x.fillRect(wx + ww + 5, wy - 8 + q * 13, 6, 9); } // quoins
      glass(wx, wy, ww, wh, '#4a6580');
      x.fillStyle = '#ded3bd';
      for (const k of [1, 2]) x.fillRect(wx + (ww / 3) * k - 2, wy, 4, wh);
      x.fillRect(wx, wy + 20, ww, 4);
      x.fillStyle = 'rgba(40,20,10,0.35)'; x.fillRect(wx - 8, wy + wh + 8, ww + 16, 4);
    }
    x.fillStyle = '#ded3bd'; x.fillRect(0, 214, W, 6);
  } else if (style === 'midbrick') {
    // 1950s-70s campus: red brick between pale concrete floor bands, ribbon windows
    brick(x, 0, 0, W, H, '#a65a42');
    for (let fy = 0; fy < 2; fy++) {
      const oy = fy * 112;
      x.fillStyle = '#d9d2c4'; x.fillRect(0, oy + 100, W, 12);
      for (let i = 0; i < 4; i++) {
        const ox = i * 64;
        x.fillStyle = '#cfc8ba'; x.fillRect(ox + 8, oy + 24, 48, 60);
        glass(ox + 11, oy + 27, 42, 54, '#4b6582');
        x.fillStyle = '#39404a'; x.fillRect(ox + 31, oy + 27, 2, 54); x.fillRect(ox + 11, oy + 62, 42, 2);
        x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(ox + 11, oy + 27, 42, 4);
      }
    }
  } else if (style === 'concrete') {
    // concrete frames of the 1960s-80s: deep fins and recessed windows
    x.fillStyle = '#d3cfc6'; x.fillRect(0, 0, W, H); noise(x, W, H, 3500, 0.08);
    for (let fy = 0; fy < 2; fy++) for (let i = 0; i < 4; i++) {
      const ox = i * 64, oy = fy * 112;
      x.fillStyle = '#9a968e'; x.fillRect(ox + 10, oy + 14, 44, 76);
      glass(ox + 14, oy + 18, 36, 68, '#4b6582');
      x.fillStyle = 'rgba(0,0,0,0.28)'; x.fillRect(ox + 14, oy + 18, 36, 6);
      x.fillStyle = '#e1ddd5'; x.fillRect(ox, oy, 8, 112);
      x.fillStyle = 'rgba(0,0,0,0.15)'; x.fillRect(ox + 8, oy, 3, 112);
    }
    x.fillStyle = '#e1ddd5'; x.fillRect(0, 98, W, 14); x.fillRect(0, 210, W, 14);
  } else if (style === 'brickglass') {
    // recent buildings: brick piers with tall glazed bays
    brick(x, 0, 0, W, H, '#a9583f');
    for (let bx = 0; bx < 2; bx++) {
      const ox = bx * 128;
      glass(ox + 26, 0, 92, H, '#5b7fa3');
      x.fillStyle = '#5a626c';
      for (let k = 0; k <= 4; k++) x.fillRect(ox + 26 + k * 23 - 1, 0, 3, H);
      for (const y of [0, 74, 112, 186]) x.fillRect(ox + 26, y, 92, 3);
      x.fillStyle = '#e4dccb'; x.fillRect(ox + 26, 100, 92, 12); x.fillRect(ox + 26, 212, 92, 12);
    }
  } else if (style === 'ribbon') {
    // Marston, Computer Sciences: warm brick, long dark windows set in bronze
    brick(x, 0, 0, W, H, '#b06a4e');
    for (let fy = 0; fy < 2; fy++) {
      const oy = fy * 112;
      x.fillStyle = '#4a342b'; x.fillRect(0, oy + 16, W, 48);
      for (let i = 0; i < 6; i++) { x.fillStyle = i % 3 ? '#27333f' : '#33424f'; x.fillRect(i * 42.7 + 2, oy + 25, 38.7, 32); x.fillStyle = 'rgba(150,180,205,0.25)'; x.fillRect(i * 42.7 + 2, oy + 45, 38.7, 12); }
      x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(0, oy + 25, W, 5);
      x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect(0, oy + 64, W, 3);
    }
  } else if (style === 'brickplain') {
    brick(x, 0, 0, W, H, '#a55e47');
  } else if (style === 'arcade') {
    // deep shade behind brick piers
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#1d1a19'); g.addColorStop(1, '#4b4541');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = '#6f4638'; x.fillRect(0, 150, W, 56);
    x.fillStyle = '#d5cdbd'; x.fillRect(0, 0, W, 20);
    brick(x, 0, 0, 74, H, '#a55e47'); x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(74, 20, 10, H);
  } else if (style === 'seam') {
    // black standing-seam metal
    x.fillStyle = '#33373b'; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 16; i++) { x.fillStyle = `rgba(150,160,172,${0.05 + (i * 7 % 5) * 0.03})`; x.fillRect(i * 16, 0, 16, H); x.fillStyle = '#17191b'; x.fillRect(i * 16, 0, 2, H); x.fillStyle = 'rgba(255,255,255,0.14)'; x.fillRect(i * 16 + 2, 0, 1, H); }
    x.fillStyle = '#17191b'; x.fillRect(0, 160, W, 4);
  } else if (style === 'reitz') {
    // from the top: concrete, tall glass, concrete band with offices, open colonnade
    x.fillStyle = '#c6c2b9'; x.fillRect(0, 0, W, H); noise(x, W, H, 1500, 0.05);
    glass(0, 16, W, 88, '#6f93b0');
    x.fillStyle = '#4c5157'; for (let i = 0; i <= 8; i++) x.fillRect(i * 32 - 1, 16, 2, 88); for (const y of [16, 44, 74, 102]) x.fillRect(0, y, W, 2);
    x.fillStyle = '#23303a'; x.fillRect(0, 122, W, 24); x.fillStyle = '#7b7f83'; for (let i = 0; i < 8; i++) x.fillRect(i * 32, 122, 2, 24);
    const g = x.createLinearGradient(0, 168, 0, H); g.addColorStop(0, '#2b2622'); g.addColorStop(1, '#6b625a');
    x.fillStyle = g; x.fillRect(0, 168, W, 56);
    x.fillStyle = '#8a5443'; x.fillRect(100, 172, 24, 48); x.fillRect(186, 172, 18, 44);
  } else if (style === 'gothic') {
    // Library West's 2006 front: dark red brick, tall windows in stone frames
    brick(x, 0, 0, W, H, '#8e4337');
    for (let i = 0; i < 2; i++) {
      const ox = i * 128 + 34;
      x.fillStyle = '#ddd3c0'; x.fillRect(ox - 7, 20, 74, 126); x.fillRect(ox - 7, 160, 74, 54);
      glass(ox, 27, 60, 54, '#2f4152'); glass(ox, 94, 60, 46, '#2f4152'); glass(ox, 166, 60, 42, '#2f4152');
      x.fillStyle = '#ddd3c0'; x.fillRect(ox + 27, 20, 6, 194);
    }
    x.fillStyle = '#ddd3c0'; x.fillRect(0, 150, W, 5);
  } else if (style === 'slits') {
    // the 1967 stacks: brick with narrow full-height windows between pale fins
    brick(x, 0, 0, W, H, '#a0523f');
    for (let i = 0; i < 4; i++) { x.fillStyle = '#d9d2c4'; x.fillRect(i * 64 + 18, 12, 28, H - 24); glass(i * 64 + 25, 16, 14, H - 32, '#2f4152'); }
  } else if (style === 'glass') {
    glass(0, 0, W, H, '#3f6079'); x.fillStyle = 'rgba(15,30,45,0.35)'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#c9ced2'; for (let i = 0; i < 6; i++) x.fillRect(i * 42.7, 0, i ? 2 : 4, H); for (const y of [0, 74, 112, 186]) x.fillRect(0, y, W, 3);
  } else if (style === 'facet') {
    // Malachowsky Hall: folded metal panels, about one in three with a slanted dark window
    const n = 6, m = 6, pw = W / n, ph = H / m;
    for (let r = 0; r < m; r++) for (let q = 0; q < n; q++) {
      const ox = q * pw, oy = r * ph, s = (q * 7 + r * 11 + q * r * 3) % 6;
      x.fillStyle = ['#a9aeb2', '#b9bdc0', '#9fa5aa', '#c3c7c9', '#b0b5b9', '#b5babd'][s]; x.fillRect(ox, oy, pw, ph);
      x.fillStyle = 'rgba(255,255,255,0.22)'; x.beginPath(); x.moveTo(ox, oy); x.lineTo(ox + pw, oy); x.lineTo(ox + (s % 2 ? 0 : pw), oy + ph); x.fill();
      if (s === 1 || s === 4) { x.fillStyle = '#22384f'; x.beginPath(); if (s === 1) { x.moveTo(ox + 3, oy + 3); x.lineTo(ox + pw * 0.3, oy + 3); x.lineTo(ox + pw * 0.75, oy + ph - 3); x.lineTo(ox + 3, oy + ph - 3); } else { x.moveTo(ox + pw - 3, oy + 3); x.lineTo(ox + pw * 0.7, oy + 3); x.lineTo(ox + pw * 0.25, oy + ph - 3); x.lineTo(ox + pw - 3, oy + ph - 3); } x.fill(); }
      x.fillStyle = 'rgba(40,50,60,0.45)'; x.fillRect(ox, oy, 1, ph); x.fillRect(ox, oy, pw, 1.5);
    }
  } else if (style === 'bridge') {
    x.fillStyle = '#1f1a18'; x.fillRect(0, 0, W, H); x.fillStyle = '#5a4034'; x.fillRect(0, 0, W, 70); x.fillStyle = '#9a7b52'; x.fillRect(0, 70, W, 6);
  } else if (style === 'beaty') {
    // Beaty Towers: brick panels in a grid of cream concrete
    brick(x, 0, 0, W, H, '#a5604c');
    x.fillStyle = '#d9d4c4';
    for (let i = 0; i < 2; i++) { x.fillRect(i * 128, 0, 13, H); x.fillRect(0, i * 112, W, 15); }
    x.fillStyle = 'rgba(0,0,0,0.3)'; for (let i = 0; i < 2; i++) x.fillRect(0, i * 112 + 15, W, 4);
  } else if (style === 'beatystrip') {
    x.fillStyle = '#d9d4c4'; x.fillRect(0, 0, W, H); noise(x, W, H, 1500, 0.04);
    for (let i = 0; i < 2; i++) { x.fillStyle = '#2b3640'; x.fillRect(14, i * 112 + 30, 60, 34); x.fillRect(W - 74, i * 112 + 30, 60, 34); x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect(0, i * 112, W, 2); }
  } else if (style === 'stadium') {
    // brick piers with open concourses between them
    x.fillStyle = '#2b3037'; x.fillRect(0, 0, W, H);
    for (let fy = 0; fy < 2; fy++) {
      x.fillStyle = '#b9bcc0'; x.fillRect(0, fy * 112 + 92, W, 20);
      x.fillStyle = '#8f969d'; x.fillRect(0, fy * 112 + 72, W, 3); x.fillRect(0, fy * 112 + 80, W, 3);
    }
    brick(x, 0, 0, 44, H, '#a3553c'); brick(x, 128, 0, 44, H, '#a3553c');
    x.fillStyle = '#d9d0c0'; x.fillRect(44, 0, 4, H); x.fillRect(172, 0, 4, H);
  } else if (style === 'garage') {
    // open parking decks
    x.fillStyle = '#cfcabd'; x.fillRect(0, 0, W, H); noise(x, W, H, 2500, 0.07);
    for (let fy = 0; fy < 2; fy++) { x.fillStyle = '#30353b'; x.fillRect(0, fy * 112 + 8, W, 52); for (let i = 0; i < 2; i++) { x.fillStyle = '#bdb8ab'; x.fillRect(i * 128, fy * 112 + 8, 14, 52); } }
  }
  const t = tex(c);
  cache.set(key, t);
  return t;
}

// Ground floor band: one tile = 8 m wide x 4.2 m tall.
export function groundFloorTexture(kind) {
  const key = 'gf-' + kind;
  if (cache.has(key)) return cache.get(key);
  const W = 256, H = 136;
  const [c, x] = canvas(W, H);
  const glass = (gx, gy, gw, gh, tint = '#6283a6') => {
    const g = x.createLinearGradient(gx, gy, gx + gw * 0.6, gy + gh);
    g.addColorStop(0, '#a9cbe8'); g.addColorStop(0.55, tint); g.addColorStop(1, '#8fb2d2');
    x.fillStyle = g; x.fillRect(gx, gy, gw, gh);
  };
  x.fillStyle = '#f1ede6'; x.fillRect(0, 0, W, H); noise(x, W, H, 1500, 0.06);
  if (kind === 'shop') {
    for (let b = 0; b < 2; b++) {
      const ox = b * 128;
      x.fillStyle = '#454b54'; x.fillRect(ox + 8, 34, 112, 102);
      glass(ox + 12, 40, 104, 92);
      x.fillStyle = '#454b54'; x.fillRect(ox + 74, 40, 4, 92); x.fillRect(ox + 12, 112, 62, 3);
      // door
      x.fillStyle = 'rgba(20,24,30,0.35)'; x.fillRect(ox + 82, 50, 30, 82);
      // awning / signage band (white so the wall tint colours it)
      x.fillStyle = '#ffffff'; x.fillRect(ox + 4, 14, 120, 16);
      x.fillStyle = 'rgba(0,0,0,0.22)'; x.fillRect(ox + 4, 30, 120, 4);
      x.fillStyle = 'rgba(0,0,0,0.5)'; for (let k = 0; k < 6; k++) x.fillRect(ox + 20 + k * 9, 19, 6, 6);
    }
  } else if (kind === 'uni') {
    x.fillStyle = '#cfc8ba'; x.fillRect(0, 118, W, 18);
    for (let b = 0; b < 2; b++) {
      const ox = b * 128;
      x.fillStyle = '#d8d1c3'; x.fillRect(ox + 14, 18, 100, 102);
      glass(ox + 20, 24, 88, 96);
      x.fillStyle = '#e9e3d6'; x.fillRect(ox + 62, 24, 4, 96); x.fillRect(ox + 20, 60, 88, 3);
    }
    x.fillStyle = 'rgba(0,0,0,0.15)'; x.fillRect(0, 0, W, 6);
  } else if (kind === 'res') {
    for (let b = 0; b < 2; b++) {
      const ox = b * 128;
      if (b === 0) {
        x.fillStyle = '#30343a'; x.fillRect(ox + 20, 30, 88, 106);
        glass(ox + 24, 34, 80, 102, '#56708c');
        x.fillStyle = '#30343a'; x.fillRect(ox + 62, 34, 4, 102);
        x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(ox + 10, 20, 108, 8);
      } else {
        glass(ox + 30, 36, 68, 56, '#5a7590');
        x.fillStyle = 'rgba(0,0,0,0.2)'; x.fillRect(ox + 26, 92, 76, 4);
      }
    }
  } else if (kind === 'brick') {
    brick(x, 0, 0, W, H, '#8e4a33');
    for (let b = 0; b < 4; b++) {
      const ox = b * 64;
      x.fillStyle = '#5b2f22'; x.fillRect(ox + 8, 24, 48, 112);
      glass(ox + 11, 27, 42, 109, '#4a6584');
      x.fillStyle = '#2d2f33'; x.fillRect(ox + 31, 27, 3, 109);
    }
    x.fillStyle = '#d7cfc0'; x.fillRect(0, 0, W, 8);
  }
  const t = tex(c);
  cache.set(key, t);
  return t;
}

export function groundTexture(kind) {
  const key = 'ground-' + kind;
  if (cache.has(key)) return cache.get(key);
  const S = 256;
  const [c, x] = canvas(S, S);
  if (kind === 'grass') {
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 6000; i++) {
      const g = 200 + Math.random() * 55;
      x.fillStyle = `rgba(${g - 40},${g},${g - 60},0.35)`;
      x.fillRect(Math.random() * S, Math.random() * S, 1.5, 3);
    }
    // soft mowing stripes
    x.fillStyle = 'rgba(255,255,255,0.10)';
    x.fillRect(0, 0, S, S / 2);
  } else if (kind === 'asphalt') {
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, S, S);
    noise(x, S, S, 9000, 0.25);
  } else if (kind === 'pavers') {
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, S, S);
    x.strokeStyle = 'rgba(0,0,0,0.13)'; x.lineWidth = 2;
    for (let r = 0; r < 8; r++) {
      for (let q = 0; q < 4; q++) {
        const off = (r % 2) * 32;
        x.strokeRect(q * 64 + off - 64, r * 32, 64, 32);
        x.strokeRect(q * 64 + off, r * 32, 64, 32);
      }
    }
    noise(x, S, S, 3000, 0.12);
  } else if (kind === 'concrete') {
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, S, S);
    noise(x, S, S, 6000, 0.08);
    x.strokeStyle = 'rgba(0,0,0,0.07)'; x.lineWidth = 2;
    x.strokeRect(0, 0, S, S);
  } else if (kind === 'water') {
    const g = x.createLinearGradient(0, 0, S, S);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#dfefff');
    x.fillStyle = g; x.fillRect(0, 0, S, S);
    x.strokeStyle = 'rgba(255,255,255,0.6)'; x.lineWidth = 2;
    for (let i = 0; i < 40; i++) {
      const px = Math.random() * S, py = Math.random() * S;
      x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + 8, py - 4, px + 16, py); x.stroke();
    }
  }
  const t = tex(c);
  cache.set(key, t);
  return t;
}

// Road ribbon texture: u across the road (0..1), v along the road (1 unit = 10 m)
export function roadTexture() {
  if (cache.has('road')) return cache.get('road');
  const W = 128, H = 256;
  const [c, x] = canvas(W, H);
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
  noise(x, W, H, 5000, 0.22);
  // markings are drawn as separate geometry (markings.js) so they can stop at junctions
  const t = tex(c);
  cache.set('road', t);
  return t;
}

// ---------- POI icons ----------
export const POI_CATS = {
  dining: { label: 'Dining hall', short: 'Dining halls', color: '#c2410c' },
  food: { label: 'Restaurant', short: 'Restaurants', color: '#ea580c' },
  fastfood: { label: 'Fast food', short: 'Fast food', color: '#dc2626' },
  cafe: { label: 'Cafe', short: 'Coffee', color: '#92400e' },
  convenience: { label: 'Convenience store', short: 'Convenience', color: '#16a34a' },
  supermarket: { label: 'Grocery store', short: 'Groceries', color: '#0f9f8f' },
  library: { label: 'Library', short: 'Libraries', color: '#7c3aed' },
  print: { label: 'Printing', short: 'Printing', color: '#4f46e5' },
  toilets: { label: 'Unisex or family restroom', short: 'Restrooms', color: '#475569' },
  gym: { label: 'Gym or recreation', short: 'Gyms & rec', color: '#0369a1' },
  service: { label: 'Student service', short: 'Student services', color: '#0e7490' },
  health: { label: 'Health care', short: 'Health', color: '#e11d48' },
  pharmacy: { label: 'Pharmacy', short: 'Pharmacy', color: '#db2777' },
  atm: { label: 'Bank or ATM', short: 'Banks & ATMs', color: '#2563eb' },
  bike: { label: 'Bike repair station', short: 'Bike repair', color: '#4d7c0f' },
  books: { label: 'Bookstore', short: 'Books', color: '#6d28d9' },
  post: { label: 'Post office', short: 'Post office', color: '#b91c1c' },
  park: { label: 'Park or garden', short: 'Parks', color: '#2f855a' },
  stop: { label: 'Bus stop', short: 'Bus stops', color: '#0f6fb5' },
  bar: { label: 'Bar', short: 'Bars', color: '#a21caf' },
  police: { label: 'Police', short: 'Police', color: '#1e3a8a' },
};

export function drawGlyph(x, cat, cx, cy, s) {
  // s = half-size of the glyph box; white strokes on coloured disc
  x.save();
  x.translate(cx, cy);
  x.strokeStyle = '#fff'; x.fillStyle = '#fff';
  x.lineWidth = s * 0.16; x.lineCap = 'round'; x.lineJoin = 'round';
  const L = (a, b, c, d) => { x.beginPath(); x.moveTo(a * s, b * s); x.lineTo(c * s, d * s); x.stroke(); };
  switch (cat) {
    case 'dining': case 'food': // fork + knife
      L(-0.35, -0.7, -0.35, 0.7); L(-0.55, -0.7, -0.55, -0.25); L(-0.15, -0.7, -0.15, -0.25);
      x.beginPath(); x.arc(-0.35 * s, -0.25 * s, 0.2 * s, 0, Math.PI); x.stroke();
      x.beginPath(); x.moveTo(0.4 * s, 0.7 * s); x.lineTo(0.4 * s, -0.7 * s); x.quadraticCurveTo(0.75 * s, -0.3 * s, 0.4 * s, 0.05 * s); x.stroke();
      break;
    case 'fastfood': // burger
      x.beginPath(); x.arc(0, -0.05 * s, 0.6 * s, Math.PI, 0); x.closePath(); x.fill();
      x.fillRect(-0.62 * s, 0.1 * s, 1.24 * s, 0.14 * s);
      x.beginPath(); x.roundRect(-0.6 * s, 0.32 * s, 1.2 * s, 0.28 * s, 0.1 * s); x.fill();
      break;
    case 'cafe': // cup
      x.beginPath(); x.moveTo(-0.55 * s, -0.25 * s); x.lineTo(0.35 * s, -0.25 * s); x.lineTo(0.25 * s, 0.55 * s); x.lineTo(-0.45 * s, 0.55 * s); x.closePath(); x.fill();
      x.beginPath(); x.arc(0.42 * s, 0.08 * s, 0.2 * s, -Math.PI / 2, Math.PI / 2); x.stroke();
      L(-0.25, -0.75, -0.2, -0.45); L(0.05, -0.75, 0.1, -0.45);
      break;
    case 'convenience': // shopping bag
      x.beginPath(); x.roundRect(-0.55 * s, -0.25 * s, 1.1 * s, 0.95 * s, 0.1 * s); x.fill();
      x.beginPath(); x.arc(0, -0.25 * s, 0.3 * s, Math.PI, 0); x.stroke();
      break;
    case 'supermarket': // trolley
      x.beginPath(); x.moveTo(-0.75 * s, -0.55 * s); x.lineTo(-0.5 * s, -0.55 * s); x.lineTo(-0.3 * s, 0.25 * s); x.lineTo(0.5 * s, 0.25 * s); x.lineTo(0.65 * s, -0.35 * s); x.lineTo(-0.42 * s, -0.35 * s); x.stroke();
      x.beginPath(); x.arc(-0.22 * s, 0.55 * s, 0.13 * s, 0, 7); x.fill();
      x.beginPath(); x.arc(0.42 * s, 0.55 * s, 0.13 * s, 0, 7); x.fill();
      break;
    case 'pharmacy': case 'health': // cross
      x.fillRect(-0.18 * s, -0.62 * s, 0.36 * s, 1.24 * s);
      x.fillRect(-0.62 * s, -0.18 * s, 1.24 * s, 0.36 * s);
      break;
    case 'atm': // dollar
      x.font = `900 ${1.5 * s}px Archivo, Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText('$', 0, 0.06 * s);
      break;
    case 'post': // envelope
      x.strokeRect(-0.65 * s, -0.42 * s, 1.3 * s, 0.9 * s);
      x.beginPath(); x.moveTo(-0.65 * s, -0.42 * s); x.lineTo(0, 0.1 * s); x.lineTo(0.65 * s, -0.42 * s); x.stroke();
      break;
    case 'library': case 'books': // open book
      x.beginPath(); x.moveTo(0, -0.35 * s); x.quadraticCurveTo(-0.35 * s, -0.6 * s, -0.75 * s, -0.45 * s); x.lineTo(-0.75 * s, 0.5 * s); x.quadraticCurveTo(-0.35 * s, 0.35 * s, 0, 0.6 * s); x.quadraticCurveTo(0.35 * s, 0.35 * s, 0.75 * s, 0.5 * s); x.lineTo(0.75 * s, -0.45 * s); x.quadraticCurveTo(0.35 * s, -0.6 * s, 0, -0.35 * s); x.closePath(); x.stroke();
      L(0, -0.35, 0, 0.6);
      break;
    case 'gym': // dumbbell
      L(-0.4, 0, 0.4, 0);
      x.fillRect(-0.72 * s, -0.38 * s, 0.25 * s, 0.76 * s); x.fillRect(0.47 * s, -0.38 * s, 0.25 * s, 0.76 * s);
      break;
    case 'bar': // glass
      x.beginPath(); x.moveTo(-0.55 * s, -0.6 * s); x.lineTo(0.55 * s, -0.6 * s); x.lineTo(0, 0.05 * s); x.closePath(); x.fill();
      L(0, 0.05, 0, 0.6); L(-0.35, 0.62, 0.35, 0.62);
      break;
    case 'police': // shield
      x.beginPath(); x.moveTo(0, -0.7 * s); x.lineTo(0.6 * s, -0.45 * s); x.quadraticCurveTo(0.55 * s, 0.4 * s, 0, 0.72 * s); x.quadraticCurveTo(-0.55 * s, 0.4 * s, -0.6 * s, -0.45 * s); x.closePath(); x.fill();
      break;
    case 'toilets':
      x.font = `800 ${0.95 * s}px Archivo, Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText('WC', 0, 0.05 * s);
      break;
    case 'print': // printer
      x.fillRect(-0.62 * s, -0.2 * s, 1.24 * s, 0.6 * s); x.strokeRect(-0.36 * s, -0.68 * s, 0.72 * s, 0.45 * s);
      x.strokeRect(-0.36 * s, 0.24 * s, 0.72 * s, 0.46 * s);
      break;
    case 'bike':
      x.beginPath(); x.arc(-0.42 * s, 0.25 * s, 0.32 * s, 0, 7); x.stroke();
      x.beginPath(); x.arc(0.42 * s, 0.25 * s, 0.32 * s, 0, 7); x.stroke();
      x.beginPath(); x.moveTo(-0.42 * s, 0.25 * s); x.lineTo(-0.18 * s, -0.3 * s); x.lineTo(0.28 * s, -0.3 * s); x.lineTo(0, 0.25 * s); x.lineTo(-0.18 * s, -0.3 * s); x.moveTo(0.42 * s, 0.25 * s); x.lineTo(0.22 * s, -0.58 * s); x.lineTo(0.42 * s, -0.58 * s); x.stroke();
      break;
    case 'service': // information
      x.beginPath(); x.arc(0, -0.52 * s, 0.16 * s, 0, 7); x.fill();
      x.fillRect(-0.13 * s, -0.2 * s, 0.26 * s, 0.9 * s);
      break;
    case 'parking':
      x.font = `900 ${1.5 * s}px Archivo, Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText('P', 0, 0.08 * s);
      break;
    case 'stop': // bus front
      x.beginPath(); x.roundRect(-0.58 * s, -0.68 * s, 1.16 * s, 1.2 * s, 0.18 * s); x.fill();
      x.fillStyle = '#12305c';
      x.fillRect(-0.42 * s, -0.48 * s, 0.84 * s, 0.5 * s);
      x.beginPath(); x.arc(-0.32 * s, 0.28 * s, 0.1 * s, 0, 7); x.arc(0.32 * s, 0.28 * s, 0.1 * s, 0, 7); x.fill();
      x.fillStyle = '#fff';
      x.fillRect(-0.45 * s, 0.5 * s, 0.24 * s, 0.24 * s); x.fillRect(0.21 * s, 0.5 * s, 0.24 * s, 0.24 * s);
      break;
    case 'park': // tree
      x.beginPath(); x.arc(0, -0.25 * s, 0.5 * s, 0, 7); x.fill();
      x.beginPath(); x.arc(-0.35 * s, 0.05 * s, 0.3 * s, 0, 7); x.arc(0.35 * s, 0.05 * s, 0.3 * s, 0, 7); x.fill();
      x.fillRect(-0.09 * s, 0.1 * s, 0.18 * s, 0.6 * s);
      break;
    case 'residence': // house
      x.beginPath(); x.moveTo(-0.7 * s, -0.05 * s); x.lineTo(0, -0.7 * s); x.lineTo(0.7 * s, -0.05 * s); x.closePath(); x.fill();
      x.fillRect(-0.5 * s, -0.1 * s, 1 * s, 0.75 * s);
      break;
    default: // building / pin
      x.fillRect(-0.5 * s, -0.6 * s, 1 * s, 1.25 * s);
  }
  x.restore();
}

export function poiIconTexture(cat) {
  const key = 'poi-' + cat;
  if (cache.has(key)) return cache.get(key);
  const S = 128;
  const [c, x] = canvas(S, S);
  const col = (POI_CATS[cat] || { color: '#0b2a5c' }).color;
  x.fillStyle = 'rgba(0,0,0,0.25)';
  x.beginPath(); x.arc(S / 2, S / 2 + 3, S / 2 - 6, 0, 7); x.fill();
  x.fillStyle = col;
  x.beginPath(); x.arc(S / 2, S / 2, S / 2 - 8, 0, 7); x.fill();
  x.strokeStyle = '#fff'; x.lineWidth = 7;
  x.beginPath(); x.arc(S / 2, S / 2, S / 2 - 10, 0, 7); x.stroke();
  drawGlyph(x, cat, S / 2, S / 2, S * 0.26);
  const t = tex(c, false);
  cache.set(key, t);
  return t;
}

// Text label sprite texture (white pill, dark text)
export function labelTexture(text, sub, color = '#12305c') {
  const key = 'lbl-' + text + '|' + (sub || '') + color;
  if (cache.has(key)) return cache.get(key);
  const font = '700 40px Archivo, "Helvetica Neue", Arial, sans-serif';
  const subFont = '500 28px Archivo, "Helvetica Neue", Arial, sans-serif';
  const [m, mx] = canvas(8, 8);
  mx.font = font;
  let w = mx.measureText(text).width;
  if (sub) { mx.font = subFont; w = Math.max(w, mx.measureText(sub).width); }
  const W = Math.min(1024, Math.ceil(w + 56)), H = sub ? 112 : 72;
  const [c, x] = canvas(W, H + 14);
  x.fillStyle = 'rgba(8,20,50,0.25)';
  x.beginPath(); x.roundRect(4, 6, W - 8, H, 22); x.fill();
  x.fillStyle = 'rgba(255,255,255,0.96)';
  x.beginPath(); x.roundRect(2, 2, W - 4, H, 22); x.fill();
  x.fillStyle = color;
  x.fillRect(2, 14, 8, H - 24);
  x.fillStyle = '#0b1530';
  x.font = font; x.textBaseline = 'middle';
  x.fillText(text, 26, sub ? 38 : H / 2 + 2, W - 40);
  if (sub) {
    x.fillStyle = '#4a5878'; x.font = subFont;
    x.fillText(sub, 26, 82, W - 40);
  }
  // pointer
  x.fillStyle = 'rgba(255,255,255,0.96)';
  x.beginPath(); x.moveTo(W / 2 - 12, H); x.lineTo(W / 2 + 12, H); x.lineTo(W / 2, H + 12); x.fill();
  const t = tex(c, false);
  t.userData = { w: W, h: H + 14 };
  cache.set(key, t);
  return t;
}

// Building name sign: navy plaque with white lettering and the building's abbreviation.
export function signTexture(name, num) {
  const W = 512, H = 112;
  const [c, x] = canvas(W, H);
  x.fillStyle = '#0b1f4d'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#ffffff'; x.fillRect(0, H - 6, W, 6);
  let left = 22;
  if (num) {
    x.fillStyle = '#ffffff'; x.beginPath(); x.roundRect(16, 18, 92, 76, 10); x.fill();
    x.fillStyle = '#0b1f4d'; x.font = '800 44px Archivo, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(num, 62, 58, 80);
    left = 128;
  }
  x.textAlign = 'left'; x.textBaseline = 'middle'; x.fillStyle = '#ffffff';
  let size = 60;
  x.font = `700 ${size}px Archivo, Arial, sans-serif`;
  while (x.measureText(name).width > W - left - 20 && size > 22) { size -= 2; x.font = `700 ${size}px Archivo, Arial, sans-serif`; }
  x.fillText(name, left, 56, W - left - 16);
  const t = tex(c, false);
  t.anisotropy = 4;
  return t;
}

// A few generic campus noticeboard posters (made up, no real events or logos).
const POSTERS = [
  ['#ff5a3c', '#fff7ed', 'CLUB', 'FAIR', 'Find your people'],
  ['#2563eb', '#eff6ff', 'FREE', 'PIZZA', 'Thursday at noon'],
  ['#16a34a', '#f0fdf4', 'STUDY', 'LATE', 'Find a quiet floor'],
  ['#7c3aed', '#f5f3ff', 'WELCOME', 'WEEK', 'Glad you are here'],
  ['#0891b2', '#ecfeff', 'TALK TO', 'SOMEONE', 'Student counseling'],
  ['#f59e0b', '#fffbeb', 'OPEN', 'MIC', 'Live music, Friday'],
];
export function posterTexture(i) {
  const key = 'poster-' + i;
  if (cache.has(key)) return cache.get(key);
  const [bg, fg, a, b, sub] = POSTERS[i % POSTERS.length];
  const W = 128, H = 180;
  const [c, x] = canvas(W, H);
  x.fillStyle = fg; x.fillRect(0, 0, W, H);
  x.fillStyle = bg; x.fillRect(6, 6, W - 12, 112);
  x.fillStyle = 'rgba(255,255,255,.25)';
  x.beginPath(); x.arc(W - 20, 30, 34, 0, 7); x.fill();
  x.fillStyle = '#ffffff'; x.font = '900 26px Archivo, Arial, sans-serif'; x.textAlign = 'center';
  x.fillText(a, W / 2, 56, W - 20); x.fillText(b, W / 2, 90, W - 20);
  x.fillStyle = '#1f2937'; x.font = '600 11px Archivo, Arial, sans-serif';
  x.fillText(sub, W / 2, 140, W - 14);
  x.fillStyle = bg; x.fillRect(30, 156, W - 60, 8);
  const t = tex(c, false);
  cache.set(key, t);
  return t;
}

// "Southwest 13th Street" -> "SW 13th St", as it reads on the signs and on local maps
const SHORT = { Northwest: 'NW', Northeast: 'NE', Southwest: 'SW', Southeast: 'SE', West: 'W', East: 'E', Street: 'St', Avenue: 'Ave', Road: 'Rd', Drive: 'Dr', Boulevard: 'Blvd', Terrace: 'Ter', Place: 'Pl', Lane: 'Ln', Court: 'Ct', Circle: 'Cir' };
export function shortStreet(n) {
  const w = n.split(' ');
  return w.map((t, i) => (i === 0 ? /^(North|South)(west|east)$|^(West|East)$/.test(t) : i === w.length - 1) && SHORT[t] ? SHORT[t] : t).join(' ');
}

// Green street-name blade (white text, thin white border)
export function streetBladeTexture(name) {
  const key = 'blade-' + name;
  if (cache.has(key)) return cache.get(key);
  const W = 512, H = 96;
  const [c, x] = canvas(W, H);
  x.fillStyle = '#0f6b45'; x.fillRect(0, 0, W, H);
  x.strokeStyle = '#ffffff'; x.lineWidth = 5; x.strokeRect(7, 7, W - 14, H - 14);
  x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  let size = 54;
  const label = shortStreet(name);
  x.font = `700 ${size}px Archivo, Arial, sans-serif`;
  while (x.measureText(label).width > W - 40 && size > 20) { size -= 2; x.font = `700 ${size}px Archivo, Arial, sans-serif`; }
  x.fillText(label, W / 2, H / 2 + 2, W - 36);
  const t = tex(c, false);
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}

// Shopfront fascia: the shop's name in plain lettering on its category colour (no logos)
export function fasciaTexture(name, color) {
  const key = 'fascia-' + name + color;
  if (cache.has(key)) return cache.get(key);
  const W = 512, H = 96;
  const [c, x] = canvas(W, H);
  x.fillStyle = color; x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(255,255,255,0.18)'; x.fillRect(0, 0, W, 8);
  x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  let size = 56;
  x.font = `800 ${size}px Archivo, Arial, sans-serif`;
  while (x.measureText(name).width > W - 36 && size > 18) { size -= 2; x.font = `800 ${size}px Archivo, Arial, sans-serif`; }
  x.fillText(name, W / 2, H / 2 + 3, W - 30);
  const t = tex(c, false);
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}

// Road sign faces: 'S' stop (red octagon), 'G' yield (red-rimmed inverted triangle)
export function roadSignTexture(kind) {
  const key = 'roadsign-' + kind;
  if (cache.has(key)) return cache.get(key);
  const S = 256;
  const [c, x] = canvas(S, S);
  x.clearRect(0, 0, S, S);
  if (kind === 'S') {
    const poly = (r, col) => {
      x.beginPath();
      for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; x.lineTo(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r); }
      x.closePath(); x.fillStyle = col; x.fill();
    };
    poly(124, '#ffffff'); poly(114, '#c8102e');
    x.fillStyle = '#ffffff'; x.font = '900 76px Archivo, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('STOP', S / 2, S / 2 + 4);
  } else {
    const tri = (inset, col) => { x.beginPath(); x.moveTo(8 + inset, 20 + inset * 0.6); x.lineTo(S - 8 - inset, 20 + inset * 0.6); x.lineTo(S / 2, S - 14 - inset * 1.2); x.closePath(); x.fillStyle = col; x.fill(); };
    tri(0, '#c8102e'); tri(26, '#ffffff');
    x.fillStyle = '#c8102e'; x.font = '800 38px Archivo, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('YIELD', S / 2, 84);
  }
  const t = tex(c, false);
  cache.set(key, t);
  return t;
}
