import * as THREE from 'three';

function seededNoise(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface ProceduralTextureSet {
  walnutMap: THREE.CanvasTexture;
  walnutBump: THREE.CanvasTexture;
  walnutRoughness: THREE.CanvasTexture;
  marbleMap: THREE.CanvasTexture;
  marbleRoughness: THREE.CanvasTexture;
  marbleBump: THREE.CanvasTexture;
  tableMarbleMap: THREE.CanvasTexture;
  leatherMap: THREE.CanvasTexture;
  leatherBump: THREE.CanvasTexture;
  brassRoughness: THREE.CanvasTexture;
  booksMap: THREE.CanvasTexture;
  bannerMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createCourtroomTextures(): ProceduralTextureSet {
  // 1. Rich Satin Dark Walnut Wood (Albedo + Bump + Roughness)
  const woodSize = 512;
  const wColor = document.createElement('canvas');
  const wBump = document.createElement('canvas');
  const wRough = document.createElement('canvas');
  wColor.width = wBump.width = wRough.width = woodSize;
  wColor.height = wBump.height = wRough.height = woodSize;

  const wc = wColor.getContext('2d')!;
  const wb = wBump.getContext('2d')!;
  const wr = wRough.getContext('2d')!;
  const rw = seededNoise(42);

  wc.fillStyle = '#331e12';
  wc.fillRect(0, 0, woodSize, woodSize);
  wb.fillStyle = '#808080';
  wb.fillRect(0, 0, woodSize, woodSize);
  wr.fillStyle = '#686868';
  wr.fillRect(0, 0, woodSize, woodSize);

  // Subtle plank color variation
  for (let p = 0; p < 4; p++) {
    const px = p * (woodSize / 4);
    const shade = (rw() - 0.5) * 18;
    wc.fillStyle = `rgba(${Math.max(0, 56 + shade)}, ${Math.max(0, 32 + shade * 0.6)}, ${Math.max(0, 18 + shade * 0.4)}, 0.42)`;
    wc.fillRect(px, 0, woodSize / 4, woodSize);
  }

  // Cathedral grain fibers
  for (let y = 0; y < woodSize; y++) {
    const cathedral =
      Math.sin(y * 0.028) * 20 +
      Math.sin(y * 0.073) * 8 +
      Math.cos(y * 0.011) * 34;
    const tone = Math.sin((y + cathedral) * 0.24) * 14 + (rw() - 0.5) * 10;

    const r = Math.min(120, Math.max(18, Math.round(58 + tone * 1.15)));
    const g = Math.min(82, Math.max(10, Math.round(33 + tone * 0.72)));
    const b = Math.min(54, Math.max(6, Math.round(19 + tone * 0.45)));
    wc.strokeStyle = `rgba(${r},${g},${b},0.62)`;
    wc.lineWidth = 1.4;

    const bumpVal = Math.min(240, Math.max(25, Math.round(128 + tone * 2.4)));
    wb.strokeStyle = `rgb(${bumpVal},${bumpVal},${bumpVal})`;
    wb.lineWidth = 1.2;

    const roughVal = Math.min(190, Math.max(58, Math.round(108 - tone * 1.8)));
    wr.strokeStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
    wr.lineWidth = 1.4;

    wc.beginPath();
    wb.beginPath();
    wr.beginPath();
    for (let x = 0; x <= woodSize; x += 24) {
      const wave =
        Math.sin((x + cathedral) * 0.022) * 5.2 +
        Math.sin((x * 0.07 + y * 0.012)) * 2.2;
      if (x === 0) {
        wc.moveTo(x, y + wave);
        wb.moveTo(x, y + wave);
        wr.moveTo(x, y + wave);
      } else {
        wc.lineTo(x, y + wave);
        wb.lineTo(x, y + wave);
        wr.lineTo(x, y + wave);
      }
    }
    wc.stroke();
    wb.stroke();
    wr.stroke();
  }

  // Plank seams
  for (let i = 0; i < 4; i++) {
    const sx = i * (woodSize / 4);
    wc.fillStyle = 'rgba(10,5,2,0.55)';
    wc.fillRect(sx, 0, 2, woodSize);
    wb.fillStyle = 'rgb(20,20,20)';
    wb.fillRect(sx, 0, 2, woodSize);
  }

  const walnutMap = new THREE.CanvasTexture(wColor);
  walnutMap.wrapS = walnutMap.wrapT = THREE.RepeatWrapping;
  walnutMap.colorSpace = THREE.SRGBColorSpace;
  walnutMap.anisotropy = 4;

  const walnutBump = new THREE.CanvasTexture(wBump);
  walnutBump.wrapS = walnutBump.wrapT = THREE.RepeatWrapping;

  const walnutRoughness = new THREE.CanvasTexture(wRough);
  walnutRoughness.wrapS = walnutRoughness.wrapT = THREE.RepeatWrapping;

  // 2. Polished Obsidian Marble Floor Tiles (with Gold & Pearl Veins)
  const mSize = 512;
  const mColor = document.createElement('canvas');
  const mRough = document.createElement('canvas');
  const mBump = document.createElement('canvas');
  mColor.width = mRough.width = mBump.width = mSize;
  mColor.height = mRough.height = mBump.height = mSize;

  const mc = mColor.getContext('2d')!;
  const mr = mRough.getContext('2d')!;
  const mb = mBump.getContext('2d')!;
  const rm = seededNoise(108);

  const bgGrad = mc.createLinearGradient(0, 0, mSize, mSize);
  bgGrad.addColorStop(0, '#12100f');
  bgGrad.addColorStop(0.5, '#1d1917');
  bgGrad.addColorStop(1, '#0e0c0b');
  mc.fillStyle = bgGrad;
  mc.fillRect(0, 0, mSize, mSize);

  mr.fillStyle = '#323232';
  mr.fillRect(0, 0, mSize, mSize);
  mb.fillStyle = '#909090';
  mb.fillRect(0, 0, mSize, mSize);

  // Mineral clouds
  for (let i = 0; i < 60; i++) {
    const cx = rm() * mSize;
    const cy = rm() * mSize;
    const rad = 24 + rm() * 96;
    const cg = mc.createRadialGradient(cx, cy, 4, cx, cy, rad);
    cg.addColorStop(0, i % 3 === 0 ? 'rgba(84, 72, 60, 0.16)' : 'rgba(42, 38, 36, 0.2)');
    cg.addColorStop(1, 'rgba(14,12,11,0)');
    mc.fillStyle = cg;
    mc.beginPath();
    mc.arc(cx, cy, rad, 0, Math.PI * 2);
    mc.fill();

    const rg = mr.createRadialGradient(cx, cy, 4, cx, cy, rad);
    rg.addColorStop(0, 'rgba(85,85,85,0.28)');
    rg.addColorStop(1, 'rgba(40,40,40,0)');
    mr.fillStyle = rg;
    mr.beginPath();
    mr.arc(cx, cy, rad, 0, Math.PI * 2);
    mr.fill();
  }

  // Organic multi-branch veins
  const drawVeins = (ctx: CanvasRenderingContext2D, rCtx: CanvasRenderingContext2D, bCtx: CanvasRenderingContext2D, count: number) => {
    for (let v = 0; v < count; v++) {
      const isGold = v % 3 === 0;
      ctx.strokeStyle = isGold
        ? `rgba(224, 184, 68, ${0.18 + rm() * 0.24})`
        : `rgba(198, 190, 178, ${0.12 + rm() * 0.16})`;
      ctx.lineWidth = isGold ? 0.9 + rm() * 1.4 : 0.6 + rm() * 1.7;

      rCtx.strokeStyle = isGold ? 'rgba(26,26,26,0.55)' : 'rgba(70,70,70,0.4)';
      rCtx.lineWidth = ctx.lineWidth + 0.6;

      bCtx.strokeStyle = 'rgba(115,115,115,0.5)';
      bCtx.lineWidth = ctx.lineWidth;

      let x = rm() * mSize;
      let y = rm() * mSize;
      ctx.beginPath();
      rCtx.beginPath();
      bCtx.beginPath();
      ctx.moveTo(x, y);
      rCtx.moveTo(x, y);
      bCtx.moveTo(x, y);
      for (let s = 0; s < 18; s++) {
        x += (rm() - 0.32) * 58;
        y += (rm() - 0.44) * 52;
        ctx.lineTo(x, y);
        rCtx.lineTo(x, y);
        bCtx.lineTo(x, y);
      }
      ctx.stroke();
      rCtx.stroke();
      bCtx.stroke();
    }
  };
  drawVeins(mc, mr, mb, 28);

  // Save seamless table marble before drawing floor tile seams
  const tCanvas = document.createElement('canvas');
  tCanvas.width = tCanvas.height = mSize;
  tCanvas.getContext('2d')!.drawImage(mColor, 0, 0);
  const tableMarbleMap = new THREE.CanvasTexture(tCanvas);
  tableMarbleMap.wrapS = tableMarbleMap.wrapT = THREE.RepeatWrapping;
  tableMarbleMap.colorSpace = THREE.SRGBColorSpace;
  tableMarbleMap.anisotropy = 4;

  // Floor tile grout lines (2x2 polished marble slabs)
  mc.strokeStyle = 'rgba(8, 6, 5, 0.72)';
  mc.lineWidth = 3;
  mc.strokeRect(1.5, 1.5, mSize - 3, mSize - 3);
  mc.beginPath();
  mc.moveTo(mSize / 2, 0);
  mc.lineTo(mSize / 2, mSize);
  mc.moveTo(0, mSize / 2);
  mc.lineTo(mSize, mSize / 2);
  mc.stroke();

  mb.strokeStyle = 'rgb(28,28,28)';
  mb.lineWidth = 4;
  mb.strokeRect(2, 2, mSize - 4, mSize - 4);
  mb.beginPath();
  mb.moveTo(mSize / 2, 0);
  mb.lineTo(mSize / 2, mSize);
  mb.moveTo(0, mSize / 2);
  mb.lineTo(mSize, mSize / 2);
  mb.stroke();

  mr.strokeStyle = 'rgb(190,190,190)';
  mr.lineWidth = 4;
  mr.strokeRect(2, 2, mSize - 4, mSize - 4);

  const marbleMap = new THREE.CanvasTexture(mColor);
  marbleMap.wrapS = marbleMap.wrapT = THREE.RepeatWrapping;
  marbleMap.colorSpace = THREE.SRGBColorSpace;
  marbleMap.repeat.set(4, 5);
  marbleMap.anisotropy = 4;

  const marbleRoughness = new THREE.CanvasTexture(mRough);
  marbleRoughness.wrapS = marbleRoughness.wrapT = THREE.RepeatWrapping;
  marbleRoughness.repeat.set(4, 5);

  const marbleBump = new THREE.CanvasTexture(mBump);
  marbleBump.wrapS = marbleBump.wrapT = THREE.RepeatWrapping;
  marbleBump.repeat.set(4, 5);

  // 3. Diamond-Tufted Espresso Leather (Judge's Chair)
  const lSize = 256;
  const lColor = document.createElement('canvas');
  const lBump = document.createElement('canvas');
  lColor.width = lBump.width = lSize;
  lColor.height = lBump.height = lSize;
  const lc = lColor.getContext('2d')!;
  const lb = lBump.getContext('2d')!;
  lc.fillStyle = '#24140f';
  lc.fillRect(0, 0, lSize, lSize);
  lb.fillStyle = '#b0b0b0';
  lb.fillRect(0, 0, lSize, lSize);

  const step = 64;
  for (let y = 0; y <= lSize; y += step) {
    for (let x = 0; x <= lSize; x += step) {
      const ox = (y / step) % 2 === 0 ? x : x + step / 2;
      const gCol = lc.createRadialGradient(ox, y, 2, ox, y, step * 0.65);
      gCol.addColorStop(0, '#0e0705');
      gCol.addColorStop(0.28, '#2d1912');
      gCol.addColorStop(1, '#1e100b');
      lc.fillStyle = gCol;
      lc.beginPath();
      lc.arc(ox, y, step * 0.6, 0, Math.PI * 2);
      lc.fill();

      const gBmp = lb.createRadialGradient(ox, y, 2, ox, y, step * 0.6);
      gBmp.addColorStop(0, '#101010');
      gBmp.addColorStop(0.3, '#c8c8c8');
      gBmp.addColorStop(1, '#e8e8e8');
      lb.fillStyle = gBmp;
      lb.beginPath();
      lb.arc(ox, y, step * 0.55, 0, Math.PI * 2);
      lb.fill();
    }
  }
  const leatherMap = new THREE.CanvasTexture(lColor);
  leatherMap.wrapS = leatherMap.wrapT = THREE.RepeatWrapping;
  leatherMap.colorSpace = THREE.SRGBColorSpace;
  const leatherBump = new THREE.CanvasTexture(lBump);
  leatherBump.wrapS = leatherBump.wrapT = THREE.RepeatWrapping;

  // 4. Brushed Gold Roughness Map
  const brCanvas = document.createElement('canvas');
  brCanvas.width = brCanvas.height = 256;
  const brc = brCanvas.getContext('2d')!;
  const rbr = seededNoise(99);
  brc.fillStyle = '#404040';
  brc.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 600; i++) {
    const v = 35 + Math.floor(rbr() * 55);
    brc.strokeStyle = `rgba(${v},${v},${v},0.4)`;
    brc.lineWidth = 0.8;
    const y = rbr() * 256;
    brc.beginPath();
    brc.moveTo(0, y);
    brc.lineTo(256, y + (rbr() - 0.5) * 3);
    brc.stroke();
  }
  const brassRoughness = new THREE.CanvasTexture(brCanvas);
  brassRoughness.wrapS = brassRoughness.wrapT = THREE.RepeatWrapping;

  // 5. Leather-Bound Courtroom Law Books Texture
  const bkCanvas = document.createElement('canvas');
  bkCanvas.width = 512;
  bkCanvas.height = 256;
  const bkc = bkCanvas.getContext('2d')!;
  const rbk = seededNoise(77);
  bkc.fillStyle = '#120a07';
  bkc.fillRect(0, 0, 512, 256);
  const spineColors = ['#3c1618', '#1e2c22', '#1c2233', '#3b2416', '#2a1813', '#471d1d', '#2d2618'];
  for (let shelf = 0; shelf < 3; shelf++) {
    const sy = shelf * 84;
    // Shelf plank
    bkc.fillStyle = '#2d1a10';
    bkc.fillRect(0, sy + 72, 512, 12);
    bkc.fillStyle = '#4f301f';
    bkc.fillRect(0, sy + 72, 512, 2);

    let bx = 6;
    while (bx < 498) {
      const bw = 12 + Math.floor(rbk() * 14);
      const bh = 48 + Math.floor(rbk() * 20);
      const col = spineColors[Math.floor(rbk() * spineColors.length)]!;
      bkc.fillStyle = col;
      bkc.fillRect(bx, sy + 72 - bh, bw - 2, bh);
      // Highlight spine edge
      bkc.fillStyle = 'rgba(255,235,200,0.08)';
      bkc.fillRect(bx, sy + 72 - bh, 2, bh);
      // Gold foil bands
      bkc.fillStyle = 'rgba(218,178,68,0.68)';
      bkc.fillRect(bx + 1, sy + 72 - bh + 9, bw - 4, 2);
      bkc.fillRect(bx + 1, sy + 72 - 12, bw - 4, 2);
      if (rbk() > 0.45) {
        bkc.fillRect(bx + 2, sy + 72 - bh + 22, bw - 6, 4);
      }
      bx += bw;
    }
  }
  const booksMap = new THREE.CanvasTexture(bkCanvas);
  booksMap.wrapS = booksMap.wrapT = THREE.RepeatWrapping;
  booksMap.colorSpace = THREE.SRGBColorSpace;

  // 6. Embroidered Burgundy Courtroom Banner Texture
  const bnCanvas = document.createElement('canvas');
  bnCanvas.width = 256;
  bnCanvas.height = 512;
  const bnc = bnCanvas.getContext('2d')!;
  const bnGrad = bnc.createLinearGradient(0, 0, 256, 512);
  bnGrad.addColorStop(0, '#4f151b');
  bnGrad.addColorStop(0.5, '#3b0e13');
  bnGrad.addColorStop(1, '#26080b');
  bnc.fillStyle = bnGrad;
  bnc.fillRect(0, 0, 256, 512);
  // Subtle vertical velvet sheen folds
  for (let i = 0; i < 6; i++) {
    const fx = i * 44 + 20;
    const fg = bnc.createLinearGradient(fx - 18, 0, fx + 18, 0);
    fg.addColorStop(0, 'rgba(0,0,0,0)');
    fg.addColorStop(0.5, 'rgba(255,190,170,0.08)');
    fg.addColorStop(1, 'rgba(0,0,0,0)');
    bnc.fillStyle = fg;
    bnc.fillRect(fx - 18, 0, 36, 512);
  }
  // Gold ornamental border
  bnc.strokeStyle = '#d9b54a';
  bnc.lineWidth = 8;
  bnc.strokeRect(18, 18, 220, 446);
  bnc.strokeStyle = '#f3dc93';
  bnc.lineWidth = 2;
  bnc.strokeRect(30, 30, 196, 422);
  // Golden scales motif
  bnc.strokeStyle = '#e6c565';
  bnc.fillStyle = '#e6c565';
  bnc.lineWidth = 6;
  bnc.beginPath();
  bnc.moveTo(128, 150);
  bnc.lineTo(128, 290);
  bnc.moveTo(86, 290);
  bnc.lineTo(170, 290);
  bnc.moveTo(64, 184);
  bnc.lineTo(192, 184);
  bnc.stroke();
  bnc.beginPath();
  bnc.moveTo(74, 184);
  bnc.lineTo(54, 236);
  bnc.lineTo(94, 236);
  bnc.closePath();
  bnc.moveTo(182, 184);
  bnc.lineTo(162, 236);
  bnc.lineTo(202, 236);
  bnc.closePath();
  bnc.fill();

  const bannerMap = new THREE.CanvasTexture(bnCanvas);
  bannerMap.colorSpace = THREE.SRGBColorSpace;
  bannerMap.anisotropy = 4;

  return {
    walnutMap,
    walnutBump,
    walnutRoughness,
    marbleMap,
    marbleRoughness,
    marbleBump,
    tableMarbleMap,
    leatherMap,
    leatherBump,
    brassRoughness,
    booksMap,
    bannerMap,
    dispose: () => {
      walnutMap.dispose();
      walnutBump.dispose();
      walnutRoughness.dispose();
      marbleMap.dispose();
      marbleRoughness.dispose();
      marbleBump.dispose();
      tableMarbleMap.dispose();
      leatherMap.dispose();
      leatherBump.dispose();
      brassRoughness.dispose();
      booksMap.dispose();
      bannerMap.dispose();
    },
  };
}
