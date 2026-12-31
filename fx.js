/* Visual effects only. Nothing here reads or writes team data. */
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;


  /* ---------- draggable 3D surface: MATLAB's "peaks" function ---------- */
  const N = 30;
  const STOPS = [[35, 24, 120], [36, 76, 255], [0, 190, 200], [160, 220, 70], [255, 196, 30], [255, 84, 31]];
  function colour(v, light) {
    const p = Math.max(0, Math.min(.999, v)) * (STOPS.length - 1), i = p | 0, f = p - i;
    return `rgb(${STOPS[i].map((c, k) => Math.round((c + (STOPS[i + 1][k] - c) * f) * light)).join(',')})`;
  }
  const peaks = (x, y) =>
    3 * (1 - x) ** 2 * Math.exp(-x * x - (y + 1) ** 2)
    - 10 * (x / 5 - x ** 3 - y ** 5) * Math.exp(-x * x - y * y)
    - Math.exp(-((x + 1) ** 2) - y * y) / 3;

  let frame = 0, angle = .7, tilt = .62, spin = .0035;
  function surface(canvas) {
    cancelAnimationFrame(frame);
    const ctx = canvas.getContext('2d');
    let visible = true;
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(canvas);
    let drag = null, dragStart = null, dragMoved = false, t = 0;
    canvas.onpointerdown = e => { drag = [e.clientX, e.clientY]; dragStart = [...drag]; dragMoved = false; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointerup = () => { if (drag && !dragMoved) canvas.dispatchEvent(new Event('surfaceactivate')); drag = null; dragStart = null; };
    canvas.onpointercancel = () => { drag = null; dragStart = null; };
    canvas.onpointermove = e => {
      if (!drag) return;
      if (Math.hypot(e.clientX - dragStart[0], e.clientY - dragStart[1]) > 7) dragMoved = true;
      spin = (e.clientX - drag[0]) * .008;
      angle += spin;
      tilt = Math.max(.2, Math.min(1.25, tilt + (e.clientY - drag[1]) * .005));
      drag = [e.clientX, e.clientY];
      if (reduce) draw();
    };
    function draw() {
      const dpr = Math.min(devicePixelRatio || 1, matchMedia('(max-width: 560px)').matches ? 1.5 : 2);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const size = Math.min(w, h * 1.35) * .36, breathe = 1 + Math.sin(t) * .12;
      const ca = Math.cos(angle), sa = Math.sin(angle), ct = Math.cos(tilt), st = Math.sin(tilt);
      const grid = [];
      for (let r = 0; r <= N; r++) {
        grid.push([]);
        for (let c = 0; c <= N; c++) {
          const x = c / N * 2 - 1, y = r / N * 2 - 1;
          const z = peaks(x * 3, y * 3) / 8.5 * breathe;
          const X = x * ca - y * sa, Y = x * sa + y * ca;
          grid[r].push([w / 2 + X * size, h / 2 + (Y * st - z * ct * .95) * size, Y * ct + z * st, z]);
        }
      }
      const faces = [];
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        const q = [grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]];
        faces.push([q, (q[0][2] + q[2][2]) / 2, (q[0][3] + q[2][3]) / 2, q[0][3] - q[2][3]]);
      }
      faces.sort((a, b) => a[1] - b[1]);
      ctx.lineWidth = .7;
      ctx.strokeStyle = '#141210';
      for (const [q, , z, slope] of faces) {
        ctx.beginPath();
        q.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
        ctx.closePath();
        ctx.fillStyle = colour((z + .75) / 1.7, Math.max(.72, Math.min(1.12, 1 + slope * .9)));
        ctx.fill();
        ctx.stroke();
      }
    }
    (function loop() {
      if (!canvas.isConnected) return;
      if (!drag) { angle += spin; spin += (.0035 - spin) * .03; }
      t += .016;
      if (visible) draw();
      if (!reduce) frame = requestAnimationFrame(loop);
    })();
    if (reduce) requestAnimationFrame(draw);
  }

  /* ---------- paper confetti ---------- */
  function burst(x, y, count = 40) {
    if (reduce) return;
    const inks = ['#244cff', '#ff541f', '#c6f432', '#141210', '#ff9ecf'];
    for (let i = 0; i < count; i++) {
      const bit = document.createElement('i');
      bit.className = 'bit';
      Object.assign(bit.style, { left: `${x}px`, top: `${y}px`, background: inks[i % inks.length], borderRadius: i % 3 ? '0' : '50%' });
      document.body.appendChild(bit);
      const a = Math.random() * Math.PI * 2, v = 70 + Math.random() * 230;
      bit.animate([
        { transform: 'translate(0,0)' },
        { transform: `translate(${Math.cos(a) * v}px,${Math.sin(a) * v - 90}px) rotate(${Math.random() * 500}deg)`, offset: .55 },
        { transform: `translate(${Math.cos(a) * v * 1.2}px,${Math.sin(a) * v + 180}px) rotate(${Math.random() * 900}deg)`, opacity: 0 }
      ], { duration: 1000 + Math.random() * 700, easing: 'cubic-bezier(.2,.6,.4,1)' }).onfinish = () => bit.remove();
    }
  }

  /* ---------- light / dark switch ---------- */
  const root = document.documentElement, toggle = document.getElementById('themeToggle');
  function paint() {
    const dark = root.dataset.theme === 'dark';
    toggle.textContent = dark ? '☀ Light' : '☾ Dark';
    toggle.setAttribute('aria-label', `Switch to ${dark ? 'light' : 'dark'} mode`);
    document.querySelector('meta[name=theme-color]').content = dark ? '#121110' : '#f2ecdf';
  }
  toggle.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('bytestorm.theme', root.dataset.theme); } catch {}
    paint();
  });
  paint();

  window.fx = {
    burst,
    view(name) {
      const changed = document.body.dataset.view !== name;
      document.body.dataset.view = name;
      document.getElementById('app').classList.toggle('enter', changed);
      const canvas = document.getElementById('surface');
      if (canvas) surface(canvas); else cancelAnimationFrame(frame);
    }
  };
})();

// Paper plane orbiting the header logo: passes in front along the bottom, behind along the top
(() => {
  const brand = document.querySelector('.topbar .brand');
  if (!brand || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  brand.insertAdjacentHTML('beforeend', '<svg class="paper-plane" viewBox="0 0 48 32" aria-hidden="true"><path d="M46 16 2 2l11 14L2 30z"/><path d="M46 16H13" fill="none"/></svg>');
  const plane = brand.lastElementChild;
  const first = brand.querySelector('.byte'), last = brand.querySelector('sup');
  const frame = now => {
    const left = first.offsetLeft, right = last.offsetLeft + last.offsetWidth;
    const cx = (left + right) / 2, cy = first.offsetTop + first.offsetHeight / 2;
    const rx = Math.min((right - left) / 2 + 24, brand.clientWidth / 2 - 18), ry = first.offsetHeight * .52;
    const t = now / 6000 * Math.PI * 2;
    const x = cx + Math.cos(t) * rx, y = cy + Math.sin(t) * ry;
    const dx = -Math.sin(t) * rx, dy = Math.cos(t) * ry;
    const depth = Math.sin(t);
    plane.style.zIndex = depth > 0 ? 2 : -1;
    plane.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) rotate(${Math.atan2(dy, dx)}rad) scale(${1 + depth * .2}) scaleY(${dx < 0 ? -1 : 1})`;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
})();
