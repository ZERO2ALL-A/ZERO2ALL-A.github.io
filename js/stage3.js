// 스테이지 3: 케이크 버티기
// 좌우 버튼을 연타해 기울어지는 케이크의 균형을 잡고, 튕겨 나간 토핑을 터치해 되돌린다.
import { W, H, DEV, el, toStage, loadImage, wait, panel, getScale } from './stage.js';

// ---- 밸런스 값 ----
const TIME = 30;          // 버텨야 하는 시간(초)
const SAFE = 0.5;         // 안전 구역: |기울기| < SAFE  (기울기 범위는 -1 ~ 1)
const PUSH = 0.5;         // 버튼 한 번에 실리는 힘
const LEAN = 1.1;         // 기울수록 더 쏠리는 정도
const DRIFT = 0.85;       // 케이크가 스스로 흔들리는 힘
const DAMP = 1.6;         // 흔들림이 잦아드는 정도
const FALL_TIME = 2.6;    // 안전 구역 밖에서 이만큼(초) 버티지 못하면 실패
const RECOVER_TIME = 2.0; // 안전 구역 안에서 위험 게이지가 다 빠지는 시간
const MISS_KICK = 0.55;   // 토핑을 놓쳤을 때 케이크가 받는 충격
const TAP_RADIUS = 78;    // 토핑 터치 판정 반경
const MAX_ANGLE = 0.3;    // 최대 기울기 각도(라디안)
const CATCH_SPEED = 430;  // 튜덩이가 토핑을 쫓아 달리는 속도(px/초)
const CATCH_JUMP = 0.45;  // 튜덩이 점프 시간(초)
const CATCH_HOME = 110;   // 쉴 때 서 있는 자리(화면 끝에서)

const FLOOR = 612;                 // 캐릭터 발 위치
const SCALE = 2.5;                 // 캐릭터 확대 배율
// 캐릭터 도트(64x64, 오른쪽을 봄)에서 받쳐 든 손끝 위치
const HAND = { x: 50, y: 39 };
const PLATE_EDGE = 12;             // 받침 접시 옆 끝이 접시 바닥보다 이만큼 위에 있다
const PIVOT = { x: W / 2, y: FLOOR - (64 - HAND.y) * SCALE + PLATE_EDGE }; // 받침 가운데: 접시 끝이 손 높이에 오게
const CAKE_PX = 0.78;              // 케이크 그림 표시 배율

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 케이크 그림(assets/items/cake.png, 401x414) 안의 좌표
const CAKE_W = 401;
const CAKE_H = 414;
const CAKE_PIVOT = { x: 200, y: 405 }; // 받침 아래 가운데 = 기울어지는 중심
// 토핑이 놓이는 자리
const SLOTS = [
  { x: 62, y: 214, dir: -1 }, { x: 338, y: 214, dir: 1 },
  { x: 96, y: 112, dir: -1 }, { x: 306, y: 112, dir: 1 },
  { x: 150, y: 40, dir: -1 }, { x: 252, y: 40, dir: 1 },
];
const TOPPINGS = ['tange', 'strawberry', 'blueberry'];

let assets = null;
async function loadAssets() {
  if (assets) return assets;
  const names = ['jjung1', 'jjung2', 'tyu1', 'tyu2', 'san1', 'san2'];
  const [imgs, cake, toppings] = await Promise.all([
    Promise.all(names.map((n) => loadImage(`assets/chars/${n}.png`))),
    loadImage('assets/items/cake.png'),
    Promise.all(TOPPINGS.map((n) => loadImage(`assets/items/${n}.png`))),
  ]);
  assets = { jjung: imgs.slice(0, 2), tyu: imgs.slice(2, 4), san: imgs.slice(4, 6), cake, toppings };
  return assets;
}

function buildUi() {
  const hud = document.createElement('div');
  hud.className = 'hud';
  hud.innerHTML = `
    <div class="s3-danger"></div>
    <div class="score">토핑 0</div>
    <div class="s3-time"><div class="s3-time-fill"></div><span>TIME</span></div>
    <div class="banner" style="white-space:pre-line"></div>`;
  el('layer').appendChild(hud);

  const controls = document.createElement('div');
  controls.className = 's3-controls';
  controls.innerHTML = `
    <button class="s3-btn" data-dir="-1">◀</button>
    <div class="s3-gauge"><div class="s3-safe"></div><div class="s3-mark"></div></div>
    <button class="s3-btn" data-dir="1">▶</button>`;
  controls.querySelector('.s3-safe').style.width = SAFE * 100 + '%';

  // 세로 화면에서는 버튼을 무대 아래로 빼서 크게 보여 준다
  const place = () => {
    const parent = document.body.classList.contains('portrait') ? el('dock') : el('layer');
    if (controls.parentNode !== parent) parent.appendChild(controls);
  };
  place();
  window.addEventListener('resize', place);

  const q = (s) => hud.querySelector(s);
  let bannerTimer = null;
  return {
    controls,
    set(s) {
      q('.s3-time-fill').style.height = (s.time / TIME) * 100 + '%';
      q('.score').textContent = `토핑 ${s.saved}`;
      q('.s3-danger').style.opacity = s.danger;
      const mark = controls.querySelector('.s3-mark');
      mark.style.left = 50 + clamp(s.tilt, -1, 1) * 50 + '%';
      mark.classList.toggle('out', Math.abs(s.tilt) >= SAFE);
    },
    banner(text, ms = 1100) {
      const b = q('.banner');
      b.textContent = text;
      b.classList.add('on');
      clearTimeout(bannerTimer);
      if (ms) bannerTimer = setTimeout(() => b.classList.remove('on'), ms);
    },
    remove() {
      window.removeEventListener('resize', place);
      hud.remove();
      controls.remove();
    },
  };
}

// 한 판. 'clear' 또는 'fall'
function round(a) {
  return new Promise((resolve) => {
    const ctx = el('game').getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const ui = buildUi();

    const s = {
      time: TIME, tilt: 0, v: 0, drift: 0, driftT: 0.8, danger: 0,
      saved: 0, missed: 0, spawnT: 2.2, running: false, over: false, anim: 0,
    };
    const slots = SLOTS.map((p, i) => ({ ...p, on: true, kind: i % 3 }));
    const flyers = [];
    // 튜덩이: 날아간 토핑 밑으로 달려가고, 되돌릴 때 그 높이까지 뛰어오른다
    const catcher = { x: CATCH_HOME, face: 1, jump: 0, jumpH: 0, walk: 0 };

    const slotWorld = (sl) => {
      const ang = s.tilt * MAX_ANGLE;
      const lx = (sl.x - CAKE_PIVOT.x) * CAKE_PX;
      const ly = (sl.y - CAKE_PIVOT.y) * CAKE_PX;
      return {
        x: PIVOT.x + lx * Math.cos(ang) - ly * Math.sin(ang),
        y: PIVOT.y + lx * Math.sin(ang) + ly * Math.cos(ang),
      };
    };

    // ---- 입력 ----
    const push = (dir) => { if (s.running) { s.v += dir * PUSH; s.anim += 1; } };
    const onBtn = (e) => {
      const b = e.target.closest('.s3-btn');
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      push(Number(b.dataset.dir));
    };
    const onKey = (e) => {
      if (e.repeat) return;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') { push(-1); e.preventDefault(); }
      if (e.code === 'ArrowRight' || e.code === 'KeyD') { push(1); e.preventDefault(); }
    };
    const onTap = (e) => {
      if (!s.running) return;
      const p = toStage(e);
      let best = null;
      // 화면이 작아도 실제 손가락 기준 36px 이상은 판정되게 한다
      let bestD = Math.max(TAP_RADIUS, 36 / getScale());
      for (const f of flyers) {
        if (f.state !== 'fly') continue;
        const d = Math.hypot(f.x - p.x, f.y - p.y);
        if (d < bestD) { best = f; bestD = d; }
      }
      if (best) rescue(best);
    };
    ui.controls.addEventListener('pointerdown', onBtn);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onTap);

    function launch() {
      const on = slots.filter((sl) => sl.on);
      const sl = on.length ? on[Math.floor(Math.random() * on.length)] : slots[Math.floor(Math.random() * slots.length)];
      sl.on = false;
      const p = slotWorld(sl);
      flyers.push({
        slot: sl, kind: sl.kind, state: 'fly', x: p.x, y: p.y,
        vx: sl.dir * rand(130, 250), vy: -rand(390, 480), t: 0, fx: 0, fy: 0,
      });
      s.v += sl.dir * 0.15;
    }

    function rescue(f) {
      f.state = 'back';
      f.t = 0;
      f.fx = f.x;
      f.fy = f.y;
      catcher.jump = CATCH_JUMP;
      catcher.jumpH = clamp(FLOOR - f.y - 90, 50, 300); // 손이 토핑 높이에 닿을 만큼
      if (Math.abs(f.x - catcher.x) > 4) catcher.face = Math.sign(f.x - catcher.x);
      catcher.tx = f.x - catcher.face * 40;             // 뛰면서 토핑 바로 앞까지 붙는다
      s.saved += 1;
    }

    function update(dt) {
      s.time -= dt;
      if (s.time <= 0) { s.time = 0; finish('clear'); return; }
      const hard = 1 + (1 - s.time / TIME) * 0.6; // 뒤로 갈수록 조금씩 어려워짐

      // 케이크 흔들림
      s.driftT -= dt;
      if (s.driftT <= 0) {
        s.drift = (Math.random() < 0.5 ? -1 : 1) * rand(0.5, 1) * DRIFT * hard;
        s.driftT = rand(1.1, 2.3);
      }
      s.v += (s.drift + s.tilt * LEAN) * dt;
      s.v *= Math.max(0, 1 - DAMP * dt);
      s.tilt += s.v * dt;
      if (Math.abs(s.tilt) > 1) { s.tilt = Math.sign(s.tilt); s.v *= -0.2; }

      // 위험 게이지
      if (Math.abs(s.tilt) >= SAFE) s.danger += dt / FALL_TIME;
      else s.danger -= dt / RECOVER_TIME;
      s.danger = clamp(s.danger, 0, 1);
      if (s.danger >= 1) { finish('fall'); return; }

      // 토핑
      s.spawnT -= dt;
      if (s.spawnT <= 0) { launch(); s.spawnT = rand(2.3, 3.3) / hard; }
      for (const f of flyers) {
        if (f.state === 'fly') {
          f.vy += 560 * dt;
          f.x += f.vx * dt;
          f.y += f.vy * dt;
          if (f.x < 40 || f.x > W - 40) { f.x = clamp(f.x, 40, W - 40); f.vx *= -0.5; }
          if (f.y > FLOOR + 6) {
            f.state = 'gone';
            f.t = 0;
            s.missed += 1;
            s.v += Math.sign(f.x - PIVOT.x || 1) * MISS_KICK;
            ui.banner('토핑이 떨어졌어!', 700);
            navigator.vibrate?.(60);
          }
        } else if (f.state === 'back') {
          f.t += dt / 0.35;
          const to = slotWorld(f.slot);
          const k = Math.min(1, f.t);
          f.x = f.fx + (to.x - f.fx) * k;
          f.y = f.fy + (to.y - f.fy) * k - Math.sin(k * Math.PI) * 60;
          if (k >= 1) { f.slot.on = true; f.state = 'done'; }
        } else if (f.state === 'gone') {
          f.t += dt;
        }
      }
      for (let i = flyers.length - 1; i >= 0; i--) {
        const f = flyers[i];
        if (f.state === 'done' || (f.state === 'gone' && f.t > 0.4)) flyers.splice(i, 1);
      }
      // 튜덩이 이동
      let goal;
      let speed = CATCH_SPEED;
      if (catcher.jump > 0) {
        catcher.jump -= dt;
        goal = catcher.tx;
        speed = 1500;
      } else {
        // 가장 먼저 바닥에 닿을 토핑을 쫓는다. 없으면 가까운 쪽 가장자리에서 대기
        let chase = null;
        for (const f of flyers) if (f.state === 'fly' && (!chase || f.y > chase.y)) chase = f;
        goal = chase ? chase.x : (catcher.x < W / 2 ? CATCH_HOME : W - CATCH_HOME - 70);
      }
      const d = clamp(goal - catcher.x, -speed * dt, speed * dt);
      if (Math.abs(goal - catcher.x) > 6) {
        catcher.x += d;
        catcher.walk += dt * 12;
        if (catcher.jump <= 0) catcher.face = Math.sign(d);
      } else if (catcher.jump <= 0 && !flyers.some((f) => f.state === 'fly')) {
        catcher.face = catcher.x < W / 2 ? 1 : -1; // 쉴 때는 케이크 쪽을 본다
      }
      catcher.x = clamp(catcher.x, 60, W - 110);
    }

    function sprite(img, x, feetY, flip) {
      const w = 64 * SCALE;
      ctx.save();
      ctx.translate(Math.round(x), Math.round(feetY - w));
      if (flip) { ctx.translate(w, 0); ctx.scale(-1, 1); }
      ctx.drawImage(img, 0, 0, w, w);
      ctx.restore();
    }

    function topping(kind, x, y, px, alpha = 1) {
      const img = a.toppings[kind];
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, Math.round(x - (img.width * px) / 2), Math.round(y - (img.height * px) / 2), img.width * px, img.height * px);
      ctx.globalAlpha = 1;
    }

    function draw() {
      ctx.clearRect(0, 0, W, H);
      const ang = s.tilt * MAX_ANGLE;
      const fr = Math.floor(s.anim / 2) % 2;
      const half = CAKE_PIVOT.x * CAKE_PX;

      // 케이크 + 받침 + 얹힌 토핑
      ctx.save();
      ctx.translate(PIVOT.x, PIVOT.y);
      ctx.rotate(ang);
      ctx.imageSmoothingEnabled = true; // 케이크는 큰 그림을 줄여 그리므로 부드럽게
      ctx.drawImage(a.cake, -CAKE_PIVOT.x * CAKE_PX, -CAKE_PIVOT.y * CAKE_PX, CAKE_W * CAKE_PX, CAKE_H * CAKE_PX);
      ctx.imageSmoothingEnabled = false;
      for (const sl of slots) {
        if (sl.on) topping(sl.kind, (sl.x - CAKE_PIVOT.x) * CAKE_PX, (sl.y - CAKE_PIVOT.y) * CAKE_PX, 2.5);
      }
      ctx.restore();

      // 받치는 두 친구: 받침 양 끝 높이를 따라 움직인다
      // 쭝라미(왼쪽)와 산덕이(오른쪽)가 접시 양 끝을 손으로 받친다. 손끝이 접시 끝 안쪽으로 살짝 들어가게
      const dy = Math.sin(ang) * half;
      const handX = HAND.x * SCALE;
      const reach = half * Math.cos(ang) - 10;
      sprite(a.jjung[fr], PIVOT.x - reach - handX, FLOOR - dy * 0.9, false);
      sprite(a.san[fr], PIVOT.x + reach + handX - 64 * SCALE, FLOOR + dy * 0.9, true);

      // 튜덩이는 케이크 앞쪽 바닥을 뛰어다닌다
      const hop = catcher.jump > 0 ? Math.sin((1 - catcher.jump / CATCH_JUMP) * Math.PI) * catcher.jumpH : 0;
      const cf = catcher.jump > 0 ? 1 : Math.floor(catcher.walk) % 2;
      sprite(a.tyu[cf], catcher.x - 32 * SCALE, FLOOR + 34 - hop, catcher.face < 0);

      // 날아가는 토핑
      for (const f of flyers) {
        if (f.state === 'gone') topping(f.kind, f.x, FLOOR + 4, 3.5, Math.max(0, 1 - f.t / 0.4));
        else topping(f.kind, f.x, f.y, 3.5);
      }
    }

    let last = 0;
    let raf = 0;
    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      if (s.running) update(dt);
      if (!s.over) {
        draw();
        ui.set(s);
        raf = requestAnimationFrame(frame);
      }
    }

    function finish(result) {
      if (s.over) return;
      s.over = true;
      s.running = false;
      cancelAnimationFrame(raf);
      ui.controls.removeEventListener('pointerdown', onBtn);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onTap);
      if (result === 'clear') { s.tilt = 0; s.danger = 0; flyers.length = 0; slots.forEach((sl) => { sl.on = true; }); }
      else s.tilt = Math.sign(s.tilt || 1);
      draw();
      ui.set(s);
      setTimeout(() => {
        ui.remove();
        resolve({ result, saved: s.saved, missed: s.missed });
      }, 800);
    }

    if (DEV) window.__stage3 = { s, flyers, catcher, push, rescue, finish };

    raf = requestAnimationFrame(frame);
    ui.banner('◀ ▶ 를 연타해서 균형을 잡고\n날아간 토핑을 터치해 되돌리자!', 0);
    wait(2200).then(() => { ui.banner('버텨!', 700); s.running = true; });
  });
}

export async function runStage3() {
  const a = await loadAssets();
  for (;;) {
    const r = await round(a);
    if (r.result === 'clear') {
      await panel({
        title: '케이크 사수 성공!',
        text: `되돌린 토핑 ${r.saved}개` + (r.missed ? `\n놓친 토핑 ${r.missed}개` : '\n하나도 안 놓쳤어!'),
        buttons: [{ key: 'ok', label: '계속' }],
      });
      return r;
    }
    await panel({
      title: '케이크가 쓰러졌어!',
      text: '게이지가 가운데 구역에 머물도록\n반대쪽 버튼을 연타해 보자.',
      buttons: [{ key: 'retry', label: '다시 도전' }],
    });
    el('game').getContext('2d').clearRect(0, 0, W, H);
  }
}
