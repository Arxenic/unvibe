// The 3D guide bot. Bundled with three.js into web/vendor/guide3d.js by art/bot/build-web.mjs.
// mountGuide(canvas, { url }) -> { face(kind), wave(), think(on), dispose() }
// Faces: 'code' (</>), 'happy', 'think', 'wink', 'surprised', 'sleep'.
import { WebGLRenderer, Scene, PerspectiveCamera, HemisphereLight, DirectionalLight, CanvasTexture, MeshBasicMaterial, SRGBColorSpace, NeutralToneMapping, Clock, MathUtils } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const AMBER = '#ffa21a';

function drawFace(ctx, kind, t) {
  const W = ctx.canvas.width, H = ctx.canvas.height, cx = W / 2, cy = H / 2;
  ctx.fillStyle = '#050506'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = AMBER; ctx.fillStyle = AMBER; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(255,162,26,.9)'; ctx.shadowBlur = 30; ctx.lineWidth = 46;
  const path = (pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); };
  if (kind === 'code') {
    const blink = (t % 4.2) > 4.05; // a quick blink every few seconds
    const s = blink ? 0.12 : 1;
    path([[cx - 110, cy - 92 * s], [cx - 225, cy], [cx - 110, cy + 92 * s]]);
    path([[cx + 110, cy - 92 * s], [cx + 225, cy], [cx + 110, cy + 92 * s]]);
    path([[cx + 42, cy - 118 * s], [cx - 42, cy + 118 * s]]);
  } else if (kind === 'happy') {
    for (const dx of [-130, 130]) { ctx.beginPath(); ctx.arc(cx + dx, cy + 30, 66, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); }
  } else if (kind === 'wink') {
    ctx.beginPath(); ctx.arc(cx - 130, cy + 30, 66, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    path([[cx + 80, cy - 50], [cx + 180, cy], [cx + 80, cy + 50]]);
  } else if (kind === 'think') {
    for (let i = 0; i < 3; i++) {
      const up = Math.max(0, Math.sin(t * 6 - i * 0.9)) * 22;
      ctx.beginPath(); ctx.arc(cx - 150 + i * 150, cy - up, 34, 0, Math.PI * 2); ctx.fill();
    }
  } else if (kind === 'surprised') {
    path([[cx, cy - 110], [cx, cy + 30]]); ctx.beginPath(); ctx.arc(cx, cy + 100, 26, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'sleep') {
    for (const dx of [-130, 130]) path([[cx + dx - 60, cy + 10], [cx + dx + 60, cy + 10]]);
  }
}

export async function mountGuide(canvas, { url, interactive = true, close = false } = {}) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.outputColorSpace = SRGBColorSpace; renderer.toneMapping = NeutralToneMapping; renderer.toneMappingExposure = 1.05;
  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 1, 0.1, 50);
  if (close) { camera.position.set(0, 1.35, 5.2); camera.lookAt(0, 1.15, 0); } else { camera.position.set(0, 1.25, 6.4); camera.lookAt(0, 1.1, 0); }
  scene.add(new HemisphereLight(0xfff4e6, 0x1a1410, 1.6));
  const key = new DirectionalLight(0xffffff, 2.2); key.position.set(-2.5, 3.5, 4); scene.add(key);
  const rim = new DirectionalLight(0xffa040, 2.4); rim.position.set(2, 2.5, -3); scene.add(rim);

  const gltf = await new GLTFLoader().loadAsync(url);
  const bot = gltf.scene; scene.add(bot);
  const head = bot.getObjectByName('Head'), armR = bot.getObjectByName('ArmR'), armL = bot.getObjectByName('ArmL'), face = bot.getObjectByName('Face');

  // the face is drawn live on a canvas so it can change expression
  const fc = document.createElement('canvas'); fc.width = 640; fc.height = 360;
  const fctx = fc.getContext('2d');
  const ftex = new CanvasTexture(fc); ftex.colorSpace = SRGBColorSpace;
  if (face) face.material = new MeshBasicMaterial({ map: ftex, toneMapped: false });

  let kind = 'code', waveT = -1, thinking = false, raf = 0, visible = true, mx = 0, my = 0;
  const clock = new Clock();
  const resize = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();
  const onMove = (e) => { const r = canvas.getBoundingClientRect(); mx = MathUtils.clamp((e.clientX - (r.left + r.width / 2)) / 600, -1, 1); my = MathUtils.clamp((e.clientY - (r.top + r.height / 3)) / 600, -1, 1); };
  if (interactive) addEventListener('pointermove', onMove, { passive: true });
  const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible && !raf) loop(); }); io.observe(canvas);

  function loop() {
    raf = 0; if (!visible || document.hidden) return;
    const t = clock.getElapsedTime();
    if (!reduce) bot.position.y = Math.sin(t * 1.6) * 0.06;
    if (head) {
      const ty = thinking ? 0.25 : mx * 0.45, tx = thinking ? -0.12 : my * 0.25, tz = thinking ? 0.18 : 0;
      head.rotation.y += (ty - head.rotation.y) * 0.08; head.rotation.x += (tx - head.rotation.x) * 0.08; head.rotation.z += (tz - head.rotation.z) * 0.08;
    }
    if (armR) {
      if (waveT >= 0) { const p = (t - waveT) / 1.4; armR.rotation.z = p < 1 ? Math.sin(p * Math.PI) * (2.1 + Math.sin(p * Math.PI * 6) * 0.35) : 0; if (p >= 1) waveT = -1; }
      else armR.rotation.z = reduce ? 0 : Math.sin(t * 1.6 + 1) * 0.05;
    }
    if (armL) armL.rotation.z = reduce ? 0 : -Math.sin(t * 1.6) * 0.05;
    drawFace(fctx, thinking ? 'think' : kind, t); ftex.needsUpdate = true;
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !raf) loop(); });
  loop();
  return {
    face(k) { kind = k; },
    wave() { waveT = clock.getElapsedTime(); },
    think(on) { thinking = !!on; },
    dispose() { cancelAnimationFrame(raf); raf = 0; visible = false; ro.disconnect(); io.disconnect(); removeEventListener('pointermove', onMove); renderer.dispose(); },
  };
}
