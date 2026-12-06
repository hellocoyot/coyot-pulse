// Coyot Pulse · shared UI helpers
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const param = k => new URLSearchParams(location.search).get(k) || '';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export const AVATARS = ['🦊', '🐼', '🐯', '🦁', '🐸', '🐙', '🦄', '🐧', '🐨', '🐵', '🦉', '🐳', '🦖', '🐝', '🦋', '🐢'];
// Answer tiles: colour + shape so they're distinguishable on the big screen and on phones.
export const TILES = [
  { c: '#ef4466', s: '▲' }, { c: '#3b82f6', s: '◆' }, { c: '#f5b014', s: '●' },
  { c: '#22b07d', s: '■' }, { c: '#a855f7', s: '★' }, { c: '#14b8c4', s: '⬢' }
];

export function applyBrand(color) {
  if (/^#[0-9a-f]{6}$/i.test(color || '')) document.documentElement.style.setProperty('--brand', color);
}

// White pill with client logo × Coyot logo (or a wordmark when no logo is uploaded).
export function renderBrands(el, b) {
  b = b || { showCoyot: true };
  const coyot = b.coyotLogo ? `<img src="${b.coyotLogo}" alt="Coyot AI">` : `<span class="wordmark">coyot<b>.</b>ai</span>`;
  const client = b.logo ? `<img src="${b.logo}" alt="${esc(b.clientName || 'Client')}">`
    : (b.clientName ? `<span class="clientname">${esc(b.clientName)}</span>` : '');
  if (client && b.showCoyot !== false) el.innerHTML = client + '<span class="x">×</span>' + coyot;
  else if (client) el.innerHTML = client;
  else if (b.showCoyot !== false) el.innerHTML = coyot;
  else el.style.display = 'none';
}

let toastT;
export function toast(msg) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 3000);
}

export async function copy(text, silent) {
  try { await navigator.clipboard.writeText(text); }
  catch (e) {
    const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (_) { } t.remove();
  }
  if (!silent) toast('Copied ✓');
}

export function fmtDate(s) {
  if (!s) return '';
  const d = typeof s === 'number' ? new Date(s) : new Date(s + 'T00:00:00');
  return isNaN(d) ? String(s) : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// Fire-and-forget copy of results to the Google Sheet (Apps Script web app, see sheet-sync/).
export function postSheet(url, payload) {
  if (!url) return;
  try {
    fetch(url, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) }).catch(() => { });
  } catch (e) { }
}

export function qr(el, text, size = 240) {
  el.innerHTML = '';
  if (typeof QRCode === 'undefined') { el.textContent = text; return; }
  new QRCode(el, { text, width: size * 2, height: size * 2, colorDark: '#141225', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
}

// Shrinks big logos (max 400px) so they load fast on phones; SVGs are kept as-is.
export function readImage(file, max = 400) {
  return new Promise((res, rej) => {
    if (!/^image\//.test(file.type)) return rej(new Error('Please choose an image file.'));
    if (file.size > 5 * 1024 * 1024) return rej(new Error('Image is over 5 MB.'));
    const fr = new FileReader();
    fr.onerror = () => rej(new Error('Could not read file'));
    fr.onload = () => {
      if (file.type === 'image/svg+xml') {
        if (fr.result.length > 300000) return rej(new Error('SVG is too large — please export a PNG.'));
        return res(fr.result);
      }
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/png'));
      };
      img.onerror = () => rej(new Error('That image could not be opened'));
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

// Most common saturated colour in a logo → used as the accent colour.
export function dominantColor(src) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      const n = 64, c = document.createElement('canvas'); c.width = n; c.height = n;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0, n, n);
      let d; try { d = x.getImageData(0, 0, n, n).data; } catch (e) { return res(null); }
      const buckets = {};
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        if (d[i + 3] < 128) continue;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b), dl = mx - mn;
        if (dl < 45 || mx < 45) continue;
        let h = mx === r ? ((g - b) / dl) % 6 : mx === g ? (b - r) / dl + 2 : (r - g) / dl + 4;
        h = (h * 60 + 360) % 360;
        const k = Math.round(h / 24), o = buckets[k] || (buckets[k] = { n: 0, r: 0, g: 0, b: 0 });
        o.n++; o.r += r; o.g += g; o.b += b;
      }
      const best = Object.values(buckets).sort((a, b) => b.n - a.n)[0];
      if (!best || best.n < 12) return res(null);
      res('#' + [best.r, best.g, best.b].map(v => Math.round(v / best.n).toString(16).padStart(2, '0')).join(''));
    };
    img.onerror = () => res(null);
    img.src = src;
  });
}

export function confetti(ms = 3200) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let c = $('#confetti');
  if (!c) { c = document.createElement('canvas'); c.id = 'confetti'; c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:90'; document.body.appendChild(c); }
  const x = c.getContext('2d'), dpr = Math.min(2, devicePixelRatio || 1);
  const W = c.width = innerWidth * dpr, H = c.height = innerHeight * dpr;
  const brand = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#7c5cff';
  const cols = [brand, '#ff5fa2', '#ffcc4d', '#3ddc97', '#22d3ee', '#ffffff'];
  const ps = Array.from({ length: 180 }, () => ({
    x: W / 2 + (Math.random() - .5) * W * .4, y: H * .45, vx: (Math.random() - .5) * 24 * dpr, vy: (-Math.random() * 20 - 8) * dpr,
    w: (6 + Math.random() * 7) * dpr, h: (3 + Math.random() * 5) * dpr, r: Math.random() * 6, vr: (Math.random() - .5) * .35,
    c: cols[Math.random() * cols.length | 0]
  }));
  const t0 = performance.now();
  (function tick(t) {
    x.clearRect(0, 0, W, H);
    const life = (t - t0) / ms;
    ps.forEach(p => {
      p.vy += .55 * dpr; p.vx *= .985; p.vy *= .985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      x.save(); x.globalAlpha = Math.max(0, 1 - life); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c;
      x.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2))); x.restore();
    });
    if (life < 1) requestAnimationFrame(tick); else x.clearRect(0, 0, W, H);
  })(t0);
}

export function demoBadge(mode) {
  if (mode !== 'demo') return;
  const b = document.createElement('div');
  b.className = 'demo-badge';
  b.innerHTML = 'Demo mode · data stays in this browser';
  document.body.appendChild(b);
}
