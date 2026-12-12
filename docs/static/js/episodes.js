// Episode viewer: a replayed LIBERO episode, the model's reasoning and action for the current round, and the gripper's
// path. Each episode is static/episodes/<id>.mp4 (20 fps, one frame per simulator step) and <id>.json.
(function () {
  const root = document.getElementById('episode-viewer');
  if (!root) return;
  const video = root.querySelector('video');
  const scrub = root.querySelector('.ev-scrub');
  const head = root.querySelector('.ev-round');
  const reasoning = root.querySelector('.ev-reasoning');
  const toggle = root.querySelector('.ev-toggle');
  const action = root.querySelector('.ev-action');
  const caption = root.querySelector('.ev-caption');
  const canvas = root.querySelector('canvas');
  const speed = root.querySelector('.ev-speed');
  const EXCERPT = 420;  // characters of a round's reasoning shown from its start and its end
  let ep = null, round = -1, full = false, azimuth = -0.9, dragging = null;

  const esc = (s) => s.replace(/[&<>]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[c]));
  const step = () => Math.min(ep.eef.length - 1, Math.floor(video.currentTime * ep.fps));
  const roundAt = (s) => {
    for (let i = ep.rounds.length - 1; i >= 0; i--) if (s >= ep.rounds[i].start) return i;
    return 0;
  };

  function load(id) {
    fetch(`./static/episodes/${id}.json`).then((r) => r.json()).then((data) => {
      ep = data; round = -1;
      video.src = `./static/episodes/${id}.mp4`;
      video.playbackRate = parseFloat(speed.value);
      caption.innerHTML = `<b>${esc(ep.label)}</b> &middot; ${ep.env.suite.replace('libero_', 'LIBERO-')}, task ${ep.env.task_id},
        initial state ${ep.env.trial_id} &middot; &ldquo;${esc(ep.task)}&rdquo; &middot;
        <span class="${ep.success ? 'ev-ok' : 'ev-fail'}">${ep.success ? 'success' : 'failure'}</span>`;
      const total = ep.eef.length - 1;
      scrub.innerHTML = ep.rounds.map((r, i) =>
        `<div class="ev-seg" data-i="${i}" style="width:${100 * r.steps / total}%" title="Round ${i + 1}"></div>`
      ).join('') + '<div class="ev-head"></div>';
      scrub.querySelectorAll('.ev-seg').forEach((el) => el.addEventListener('click', () => {
        video.currentTime = (ep.rounds[+el.dataset.i].start + 0.5) / ep.fps;
      }));
      update();
    });
  }

  function showRound(i) {
    round = i;
    const r = ep.rounds[i], text = r.reasoning;
    head.innerHTML = `Round ${i + 1} of ${ep.rounds.length} <span class="ev-dim">&middot; ${r.steps} steps &middot; ${r.outcome}</span>`;
    if (full || text.length <= 2 * EXCERPT + 50) {
      reasoning.innerHTML = esc(text);
    } else {
      const a = text.lastIndexOf(' ', EXCERPT), b = text.indexOf(' ', text.length - EXCERPT);  // whole words
      reasoning.innerHTML = `${esc(text.slice(0, a))}<span class="ev-gap">&nbsp;[&hellip; ${
        (b - a).toLocaleString()} characters &hellip;]&nbsp;</span>${esc(text.slice(b + 1))}`;
    }
    toggle.style.display = text.length <= 2 * EXCERPT + 50 ? 'none' : '';
    toggle.textContent = full ? 'Show excerpt' : 'Show full reasoning';
    const a = r.action.arm, g = r.action.gripper;
    action.textContent = `arm  x ${a.x}  y ${a.y}  z ${a.z}  roll ${a.roll}  pitch ${a.pitch}  yaw ${a.yaw}\ngripper  width ${g.width}`;
    scrub.querySelectorAll('.ev-seg').forEach((el, j) => el.classList.toggle('ev-active', j === i));
  }

  function draw(s) {
    const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    const pts = ep.eef, ca = Math.cos(azimuth), sa = Math.sin(azimuth), el = 0.5;
    const proj = (p) => [p[0] * ca - p[1] * sa, (p[0] * sa + p[1] * ca) * Math.sin(el) + p[2] * Math.cos(el)];
    const pp = pts.map(proj);
    const xs = pp.map((p) => p[0]), ys = pp.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const k = 0.8 * Math.min(W / (x1 - x0 || 1), H / (y1 - y0 || 1));
    const X = (p) => W / 2 + (p[0] - (x0 + x1) / 2) * k, Y = (p) => H / 2 - (p[1] - (y0 + y1) / 2) * k;
    ctx.clearRect(0, 0, W, H);
    ctx.lineWidth = 2; ctx.lineJoin = 'round';
    ctx.strokeStyle = '#c9d3dc'; ctx.beginPath();
    pp.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p)))); ctx.stroke();
    ctx.strokeStyle = '#147372'; ctx.beginPath();
    pp.slice(0, s + 1).forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p)))); ctx.stroke();
    ep.rounds.forEach((r) => {
      ctx.fillStyle = '#687c91'; ctx.beginPath(); ctx.arc(X(pp[r.start]), Y(pp[r.start]), 2.5, 0, 7); ctx.fill();
    });
    ctx.fillStyle = '#e0623a'; ctx.beginPath(); ctx.arc(X(pp[s]), Y(pp[s]), 5, 0, 7); ctx.fill();
  }

  function update() {
    if (!ep) return;
    const s = step(), i = roundAt(s);
    if (i !== round) showRound(i);
    scrub.querySelector('.ev-head').style.left = `${100 * s / (ep.eef.length - 1)}%`;
    draw(s);
  }

  (function tick() { update(); requestAnimationFrame(tick); })();
  toggle.addEventListener('click', () => { full = !full; showRound(round); });
  speed.addEventListener('change', () => { video.playbackRate = parseFloat(speed.value); });
  canvas.addEventListener('pointerdown', (e) => { dragging = [e.clientX, azimuth]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (dragging) azimuth = dragging[1] + (e.clientX - dragging[0]) / 80; });
  canvas.addEventListener('pointerup', () => { dragging = null; });
  root.querySelectorAll('.ev-tabs li').forEach((li) => li.addEventListener('click', () => {
    root.querySelectorAll('.ev-tabs li').forEach((x) => x.classList.toggle('is-active', x === li));
    const id = li.dataset.id;
    root.querySelector('.ev-body').style.display = id ? '' : 'none';
    root.querySelector('.ev-placeholder').style.display = id ? 'none' : '';
    if (id) load(id);
  }));
  load(root.querySelector('.ev-tabs li.is-active').dataset.id);
})();
