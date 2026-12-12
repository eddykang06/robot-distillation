// Episode viewer: a replayed LIBERO episode, the model's reasoning and action for the current round, and the gripper's
// path. Each episode is static/episodes/<id>.mp4 (60 fps at real time, 3 frames per 0.05 s simulator step) and <id>.json
// (rounds in simulator steps, end-effector position in cm at every frame).
(function () {
  const root = document.getElementById('episode-viewer');
  if (!root) return;
  const $ = (s) => root.querySelector(s);
  const stage = $('.ev-stage'), scrub = $('.ev-scrub'), time = $('.ev-time'), speed = $('.ev-speed');
  const play = $('.ev-play'), head = $('.ev-round'), reasoning = $('.ev-reasoning'), toggle = $('.ev-toggle');
  const action = $('.ev-action'), caption = $('.ev-caption'), canvas = $('.ev-plot');
  const ICON_PLAY = '<svg viewBox="0 0 10 10" width="10" height="10"><path d="M2 1l7 4-7 4z" fill="currentColor"/></svg>';
  const ICON_PAUSE = '<svg viewBox="0 0 10 10" width="10" height="10"><path d="M2 1h2v8H2zM6 1h2v8H6z" fill="currentColor"/></svg>';
  const CAP = 'I have thought about this long enough. I will act now and check the next observation.';
  const EXCERPT = 420;  // characters of a round's reasoning shown from its start and its end
  const cache = {};     // id -> {data, video}
  const HOLD = 1800;    // ms playback holds when the thinking cap fires
  let cur = null, round = -1, full = false, azimuth = -0.9, dragging = null, seeking = false, fired = null, hold = 0;
  const badge = document.createElement('div');  // thinking-cap status over the video: armed, then fired
  badge.className = 'ev-badge';
  stage.appendChild(badge);

  const esc = (s) => s.replace(/[&<>]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[c]));
  const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const stepDt = (ep) => ep.frames_per_step / ep.fps;  // seconds per simulator step (0.05)
  const roundAt = (ep, s) => {
    for (let i = ep.rounds.length - 1; i >= 0; i--) if (s >= ep.rounds[i].start) return i;
    return 0;
  };

  function get(id) {
    if (cache[id]) return cache[id];
    const video = document.createElement('video');
    Object.assign(video, {muted: true, playsInline: true, loop: true, preload: 'auto'});
    video.src = `./static/episodes/${id}.mp4`;
    video.addEventListener('click', () => (video.paused ? video.play() : video.pause()));
    video.addEventListener('play', icon); video.addEventListener('pause', icon);
    stage.appendChild(video);
    const entry = cache[id] = {video, data: fetch(`./static/episodes/${id}.json`).then((r) => r.json())};
    return entry;
  }

  function icon() {
    const paused = !cur || cur.video.paused;
    play.innerHTML = paused ? ICON_PLAY : ICON_PAUSE;
  }

  function show(id) {
    const entry = get(id);
    entry.data.then((ep) => {
      if (cur && cur !== entry) cur.video.pause();
      cur = entry; cur.ep = ep; round = -1; full = false;
      Object.values(cache).forEach((e) => e.video.classList.toggle('is-shown', e === entry));
      entry.video.playbackRate = parseFloat(speed.value);
      const suite = ep.env.suite.replace('libero_', 'LIBERO-');
      caption.innerHTML = `${esc(suite)}, task ${ep.env.task_id}, initial state ${ep.env.trial_id}
        &middot; &ldquo;${esc(ep.task)}&rdquo;
        <span class="tag is-rounded ${ep.success ? 'is-success' : 'is-danger'} is-light">${ep.success ? 'success' : 'failure'}</span>${
        ep.note ? `<span class="ev-capnote">${esc(ep.note)}</span>` : ''}`;
      scrub.innerHTML = ep.rounds.map((r, i) =>
        `<div class="ev-seg${r.capped ? ' is-capped' : ''}" style="width:${100 * r.steps / ep.steps}%"
          title="Round ${i + 1}${r.capped ? ' (capped)' : ''}"></div>`
      ).join('') + '<div class="ev-fill"></div><div class="ev-head"></div>';
      cur.capRound = ep.rounds.findIndex((r) => r.capped);
      fired = null;
      entry.video.currentTime = 0;
      entry.video.play().catch(() => {});
      icon();
    });
  }

  function showRound(i) {
    const ep = cur.ep, r = ep.rounds[i], text = r.reasoning;
    round = i;
    head.innerHTML = `Round ${i + 1} of ${ep.rounds.length}
      <span class="ev-meta">&middot; ${r.steps} steps &middot; ${esc(r.outcome)}</span>${
      r.capped ? ' <span class="tag is-rounded ev-captag">capped at 16,384 tokens</span>' : ''}`;
    const short = text.length <= 2 * EXCERPT + 50;
    if (full || short) {
      reasoning.innerHTML = esc(text);
    } else {
      const a = text.lastIndexOf(' ', EXCERPT), b = text.indexOf(' ', text.length - EXCERPT);  // whole words
      reasoning.innerHTML = `${esc(text.slice(0, a))}<span class="ev-gap"> [&hellip; ${
        (b - a).toLocaleString()} characters &hellip;] </span>${esc(text.slice(b + 1))}`;
    }
    reasoning.innerHTML = reasoning.innerHTML.replace(CAP, '<span class="ev-cap">$&</span>');
    reasoning.scrollTop = r.capped ? reasoning.scrollHeight : 0;  // a capped round opens at its cap point
    toggle.style.visibility = short ? 'hidden' : 'visible';
    toggle.textContent = full ? 'Show excerpt' : 'Show full reasoning';
    const a = r.action.arm, g = r.action.gripper;
    const sign = (v) => (v > 0 ? `+${v}` : `${v}`);
    const chip = (k, v, unit) => `<span class="tag${v ? ' is-moved' : ''}"><b>${k}</b>${sign(v)}${unit}</span>`;
    action.innerHTML = [chip('x', a.x, ' cm'), chip('y', a.y, ' cm'), chip('z', a.z, ' cm'), chip('roll', a.roll, ' rad'),
      chip('pitch', a.pitch, ' rad'), chip('yaw', a.yaw, ' rad'),
      `<span class="tag is-moved"><b>gripper</b>${g.width} cm</span>`].join('');
    scrub.querySelectorAll('.ev-seg').forEach((el, j) => el.classList.toggle('is-active', j === i));
  }

  // the gripper path: a rotatable projection with start and end markers and a small x/y/z gizmo
  function draw(frame) {
    const ep = cur.ep, dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const ca = Math.cos(azimuth), sa = Math.sin(azimuth), el = 0.5;
    const proj = (p) => [p[0] * ca - p[1] * sa, (p[0] * sa + p[1] * ca) * Math.sin(el) + p[2] * Math.cos(el)];
    const pp = ep.eef.map(proj);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    pp.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    const k = 0.78 * Math.min(w / (x1 - x0 || 1), h / (y1 - y0 || 1));
    const X = (p) => w / 2 + (p[0] - (x0 + x1) / 2) * k, Y = (p) => h / 2 - (p[1] - (y0 + y1) / 2) * k;
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = ctx.lineCap = 'round';
    const line = (pts, color, width) => {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p)))); ctx.stroke();
    };
    line(pp, '#cbd6e0', 2);
    line(pp.slice(0, frame + 1), '#147372', 2.5);
    const dot = (p, r, fill, stroke) => {
      ctx.beginPath(); ctx.arc(X(p), Y(p), r, 0, 7); ctx.fillStyle = fill; ctx.fill();
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
    };
    ep.rounds.forEach((r) => dot(pp[r.start * ep.frames_per_step], 2.2, '#8a9bab'));
    ctx.font = '12px "Noto Sans", sans-serif';
    const tag = (p, text) => {  // label beside the marker, on the side with more room
      const x = X(p) < w * 0.7 ? X(p) + 8 : X(p) - 8 - ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(245, 247, 249, 0.85)'; ctx.fillRect(x - 2, Y(p) - 9, ctx.measureText(text).width + 4, 14);
      ctx.fillStyle = '#182c42'; ctx.fillText(text, x, Y(p) + 2);
    };
    dot(pp[0], 4, '#fff', '#687c91'); tag(pp[0], 'start');
    dot(pp[pp.length - 1], 4, '#fff', '#182c42'); tag(pp[pp.length - 1], 'end');
    if (cur.capRound >= 0) {
      const p = pp[ep.rounds[cur.capRound].start * ep.frames_per_step];
      dot(p, 5, '#e0a33a', '#fff'); tag(p, 'cap fired');
    }
    dot(pp[frame], 5.5, '#147372', '#fff');
    // gizmo: the world axes, bottom left
    const gx = 26, gy = h - 24, L = 16;
    [['x', [1, 0, 0]], ['y', [0, 1, 0]], ['z', [0, 0, 1]]].forEach(([name, v]) => {
      const [dx, dy] = proj(v);
      ctx.strokeStyle = '#9aa9b8'; ctx.lineWidth = 1.2; ctx.beginPath();
      ctx.moveTo(gx, gy); ctx.lineTo(gx + dx * L, gy - dy * L); ctx.stroke();
      ctx.fillStyle = '#687c91'; ctx.font = '11px "Noto Sans", sans-serif'; ctx.fillText(name, gx + dx * (L + 6) - 3, gy - dy * (L + 6) + 4);
    });
  }

  function update() {
    if (!cur || !cur.ep) return;
    const ep = cur.ep, v = cur.video, dur = ep.steps * stepDt(ep);
    const t = Math.min(v.currentTime, dur);
    const s = Math.min(ep.steps - 1, Math.floor(t / stepDt(ep)));
    const i = roundAt(ep, s);
    if (i !== round) showRound(i);
    const pct = `${100 * t / dur}%`;
    scrub.querySelector('.ev-head').style.left = pct;
    scrub.querySelector('.ev-fill').style.width = pct;
    time.textContent = `${clock(t)} / ${clock(dur)}`;
    draw(Math.min(ep.eef.length - 1, Math.round(t * ep.fps)));
    capBadge(ep, s);
  }

  // armed until playback reaches the capped round; then a flash, a short hold, and a badge that stays for the rest
  function capBadge(ep, s) {
    const c = cur.capRound, now = c >= 0 && s >= ep.rounds[c].start;
    if (now === fired) return;
    badge.hidden = c < 0;
    if (c >= 0) badge.innerHTML = now
      ? `<span class="ev-pulse"></span><span>Thinking cap fired<span class="ev-long"> in round ${c + 1}: reasoning stopped at 16,384 tokens</span></span>`
      : '<span class="ev-pulse"></span><span>Thinking cap on<span class="ev-long">: 16,384 tokens per round</span></span>';
    badge.classList.toggle('is-fired', now);
    if (now && fired === false && !cur.video.paused && !scrub.dataset.drag) {
      stage.classList.remove('is-firing'); void stage.offsetWidth; stage.classList.add('is-firing');
      const v = cur.video; v.pause();
      hold = setTimeout(() => { hold = 0; if (v === cur.video) v.play(); }, HOLD);
    }
    fired = now;
  }
  const unhold = () => { clearTimeout(hold); hold = 0; };

  function seek(e) {
    const ep = cur && cur.ep;
    if (!ep) return;
    const box = scrub.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    cur.video.currentTime = f * ep.steps * stepDt(ep);
  }

  (function tick() { update(); requestAnimationFrame(tick); })();
  play.addEventListener('click', () => {
    if (!cur) return;
    if (hold) { unhold(); cur.video.play(); return; }  // play during the hold skips it
    cur.video.paused ? cur.video.play() : cur.video.pause();
  });
  toggle.addEventListener('click', () => { full = !full; showRound(round); });
  speed.addEventListener('change', () => { if (cur) cur.video.playbackRate = parseFloat(speed.value); });
  scrub.addEventListener('pointerdown', (e) => {
    seeking = !!cur && (!cur.video.paused || !!hold); unhold(); if (cur) cur.video.pause();
    scrub.setPointerCapture(e.pointerId); seek(e); scrub.dataset.drag = '1';
  });
  scrub.addEventListener('pointermove', (e) => { if (scrub.dataset.drag) seek(e); });
  scrub.addEventListener('pointerup', () => { delete scrub.dataset.drag; if (seeking && cur) cur.video.play(); });
  canvas.addEventListener('pointerdown', (e) => { dragging = [e.clientX, azimuth]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (dragging) azimuth = dragging[1] + (e.clientX - dragging[0]) / 80; });
  canvas.addEventListener('pointerup', () => { dragging = null; });
  root.querySelectorAll('.ev-tabs li').forEach((li) => li.addEventListener('click', () => {
    root.querySelectorAll('.ev-tabs li').forEach((x) => x.classList.toggle('is-active', x === li));
    const id = li.dataset.id;
    $('.ev-body').hidden = !id;
    $('.ev-placeholder').hidden = !!id;
    unhold();
    if (id) show(id); else if (cur) cur.video.pause();
  }));
  // load every episode up front so switching tabs is instant; start the first one
  root.querySelectorAll('.ev-tabs li[data-id]').forEach((li) => li.dataset.id && get(li.dataset.id));
  icon();
  show(root.querySelector('.ev-tabs li.is-active').dataset.id);
})();
