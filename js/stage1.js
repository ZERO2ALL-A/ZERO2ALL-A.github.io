// 스테이지 1: 과수원 낙하물 캐치
// 우요냥이 나무 사이를 옮겨 다니며 과일을 떨어뜨리고, 떵별이를 좌우로 움직여 받는다.
import { W, H, DEV, el, toStage, loadImage, wait, panel } from './stage.js';

// ---- 밸런스 값 (여기만 고치면 난이도가 바뀜) ----
const GOAL = 40;            // 바구니를 채우는 데 필요한 과일 수
const TIME = 60;            // 제한 시간(초)
const FEVER_TIME = 7;       // 피버 지속(초)
const MID_STAR_AT = 12;     // 이만큼 모으면 첫 황금 별이 떨어짐
const FINAL_STAR_AT = GOAL - 4; // 이만큼 모으면 마지막 황금 별 단계
const PINE_RATE = 0.22;     // 코코넛(피해야 하는 것) 비율
const KEY_SPEED = 560;      // 키보드 이동 속도(px/초)

const TREES = [130, 352, 590, 806]; // 나무별 우요냥 위치(x)
const CAT_Y = 250;                   // 우요냥 도트의 윗변 y
const GROUND = 704;                  // 떵별이 발 위치
const P_SCALE = 2.5;                 // 떵별이 확대 배율 (64px 도트)
const C_SCALE = 2.25;
const BASKET_Y = GROUND - 64 * P_SCALE + 41 * P_SCALE; // 바구니 윗면
const CATCH_HALF = 52;

// ---- 황금 별 열매 도트 (그림 파일이 생기면 assets/items/star.png 로 교체) ----
const PAL = { s: '#ffd23c', S: '#fff3a0' };
const STAR = [
  '.....s.....', '....sSs....', '....sSs....', 'sssssSSssss', '.ssSSSSSss.', '..sSSSSSs..',
  '..ssSSSss..', '.sssSsSsss.', '.sss...sss.', 'ss.......ss',
];

function makeSprite(map, pal = PAL) {
  const h = map.length;
  const w = Math.max(...map.map((r) => r.length));
  const c = document.createElement('canvas');
  c.width = w + 2;
  c.height = h + 2;
  const g = c.getContext('2d');
  const at = (x, y) => (map[y] && map[y][x] && map[y][x] !== '.' ? map[y][x] : null);
  // 어두운 외곽선
  g.fillStyle = '#3a1c10';
  for (let y = -1; y <= h; y++) {
    for (let x = -1; x <= w; x++) {
      if (at(x, y)) continue;
      if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) g.fillRect(x + 1, y + 1, 1, 1);
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = at(x, y);
      if (k) { g.fillStyle = pal[k]; g.fillRect(x + 1, y + 1, 1, 1); }
    }
  }
  return c;
}

const FRUITS = ['strawberry', 'tange', 'blueberry', 'kiwi'];
const HAZARD = 'coconut'; // 받으면 콤보가 끊기는 것
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

let assets = null;
async function loadAssets() {
  if (assets) return assets;
  const [p1, p2, p3, c1, c2] = await Promise.all(
    ['tteong1', 'tteong2', 'tteong3', 'uyo1', 'uyo2'].map((n) => loadImage(`assets/chars/${n}.png`)),
  );
  const names = [...FRUITS, HAZARD];
  const imgs = await Promise.all(names.map((n) => loadImage(`assets/items/${n}.png`)));
  const items = { star: makeSprite(STAR) };
  names.forEach((n, i) => { items[n] = imgs[i]; });
  assets = { player: [p1, p2, p3], cat: [c1, c2], items };
  return assets;
}

function buildHud() {
  const hud = document.createElement('div');
  hud.className = 'hud';
  hud.innerHTML = `
    <div class="fever-glow"></div>
    <div class="score">0</div>
    <div class="gauge"><div class="gauge-fill"></div><span class="gauge-star">★</span></div>
    <div class="timer">${TIME}</div>
    <div class="combo"></div>
    <div class="banner"></div>`;
  el('layer').appendChild(hud);
  // 세로 화면: 무대 아래를 드래그해도 움직이므로 손가락이 게임을 가리지 않는다
  const pad = document.createElement('div');
  pad.className = 's1-pad';
  pad.innerHTML = '<b>◀</b><span>여기를 좌우로 밀어서<br>떵별이 움직이기</span><b>▶</b>';
  el('dock').appendChild(pad);
  const q = (s) => hud.querySelector(s);
  let bannerTimer = null;
  return {
    root: hud,
    remove() { hud.remove(); pad.remove(); },
    set(s) {
      q('.gauge-fill').style.width = (s.gauge / GOAL) * 100 + '%';
      q('.timer').textContent = Math.ceil(s.time);
      q('.timer').classList.toggle('low', s.time <= 10);
      q('.score').textContent = s.score;
      q('.combo').textContent = s.combo >= 2 ? `${s.combo} 콤보!` : '';
      hud.classList.toggle('fever', s.fever > 0);
    },
    banner(text, ms = 1200) {
      const b = q('.banner');
      b.textContent = text;
      b.classList.add('on');
      clearTimeout(bannerTimer);
      if (ms) bannerTimer = setTimeout(() => b.classList.remove('on'), ms);
    },
  };
}

// 한 판. 'clear' 또는 'timeout' 으로 끝난다.
function round(a) {
  return new Promise((resolve) => {
    const canvas = el('game');
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const hud = buildHud();

    const s = {
      gauge: 0, combo: 0, maxCombo: 0, score: 0, time: TIME, fever: 0,
      finalPhase: false, midStarDone: false, starWait: 0, spawnT: 1.0,
      running: false, over: false,
    };
    const player = { x: W / 2, target: null, walk: 0, hurt: 0 };
    const cat = { tree: 1, x: TREES[1], y: CAT_Y, hop: null, shake: 0, nextHop: 3 };
    const items = [];
    const keys = new Set();

    // ---- 입력 ----
    const onPointer = (e) => {
      if (e.pointerType === 'mouse' || e.buttons || e.type === 'pointerdown') player.target = toStage(e).x;
    };
    const onKeyDown = (e) => {
      if (['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(e.code)) { keys.add(e.code); player.target = null; e.preventDefault(); }
    };
    const onKeyUp = (e) => keys.delete(e.code);
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('pointermove', onPointer);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    function spawn(type, opt = {}) {
      items.push({
        type,
        x: clamp(opt.x ?? cat.x + rand(-95, 95), 40, W - 40),
        y: opt.y ?? cat.y + 90,
        vx: opt.vx ?? 0,
        vy: opt.vy ?? rand(190, 270) + (s.gauge / GOAL) * 90,
        g: opt.g ?? 110,
        spin: rand(-2, 2), rot: 0, dead: 0,
      });
    }
    const fruit = () => FRUITS[Math.floor(Math.random() * FRUITS.length)];
    const starOnScreen = () => items.some((it) => it.type === 'star' && !it.dead);

    function bundle() {
      hud.banner('우요냥의 보너스 다발!');
      cat.shake = 0.5;
      for (let i = 0; i < 6; i++) {
        spawn(fruit(), { x: cat.x, vx: -150 + i * 60 + rand(-15, 15), vy: rand(-140, -60), g: 420 });
      }
    }

    function caught(it) {
      if (it.type === HAZARD) {
        s.combo = 0;
        player.hurt = 0.6;
        navigator.vibrate?.(60);
        hud.banner('앗, 코코넛!', 700);
        return;
      }
      if (it.type === 'star') {
        if (s.finalPhase) { s.gauge = GOAL; s.score += 1000; finish('clear'); return; }
        s.midStarDone = true;
        s.fever = FEVER_TIME;
        s.score += 300;
        hud.banner('피버 타임!');
        return;
      }
      s.combo += 1;
      s.maxCombo = Math.max(s.maxCombo, s.combo);
      s.score += 100 + Math.min(s.combo, 30) * 10;
      const cap = GOAL - 1; // 마지막 한 칸은 황금 별로만 채운다
      s.gauge = Math.min(cap, s.gauge + (s.fever > 0 ? 2 : 1));
      if (s.combo % 10 === 0) bundle();
      if (!s.finalPhase && s.gauge >= FINAL_STAR_AT) {
        s.finalPhase = true;
        s.starWait = 0.6;
        hud.banner('마지막 황금 별 열매를 받아!', 2500);
      }
    }

    function update(dt) {
      s.time -= dt;
      if (s.fever > 0) s.fever -= dt;
      if (s.time <= 0) { s.time = 0; finish('timeout'); return; }

      // 떵별이
      const before = player.x;
      if (keys.has('ArrowLeft') || keys.has('KeyA')) player.x -= KEY_SPEED * dt;
      if (keys.has('ArrowRight') || keys.has('KeyD')) player.x += KEY_SPEED * dt;
      if (player.target != null) {
        const d = player.target - player.x;
        player.x += clamp(d, -1500 * dt, 1500 * dt);
      }
      player.x = clamp(player.x, 50, W - 50);
      if (Math.abs(player.x - before) > 0.5) player.walk += dt * 10;
      if (player.hurt > 0) player.hurt -= dt;

      // 우요냥
      if (cat.shake > 0) cat.shake -= dt;
      if (cat.hop) {
        cat.hop.t += dt / 0.55;
        const t = Math.min(1, cat.hop.t);
        cat.x = cat.hop.from + (cat.hop.to - cat.hop.from) * t;
        cat.y = CAT_Y - Math.sin(t * Math.PI) * 90;
        if (t >= 1) { cat.hop = null; cat.y = CAT_Y; s.spawnT = 0.35; }
      } else {
        cat.nextHop -= dt;
        if (cat.nextHop <= 0) {
          let to = cat.tree;
          while (to === cat.tree) to = Math.floor(Math.random() * TREES.length);
          cat.hop = { from: cat.x, to: TREES[to], t: 0 };
          cat.tree = to;
          cat.nextHop = rand(2.4, 4);
        }
      }

      // 낙하물 생성
      if (!cat.hop) {
        s.spawnT -= dt;
        if (s.spawnT <= 0) {
          const fever = s.fever > 0;
          let type = fever || Math.random() > PINE_RATE ? fruit() : HAZARD;
          if (!starOnScreen()) {
            if (s.finalPhase) {
              s.starWait -= 1;
              if (s.starWait <= 0) { type = 'star'; s.starWait = 3; }
            } else if (!s.midStarDone && s.gauge >= MID_STAR_AT && !fever) {
              s.starWait -= 1;
              if (s.starWait <= 0) { type = 'star'; s.starWait = 5; }
            }
          }
          spawn(type);
          cat.shake = 0.22;
          s.spawnT = fever ? 0.3 : 0.82 - (s.gauge / GOAL) * 0.3;
        }
      }

      // 낙하물 이동/판정
      for (const it of items) {
        if (it.dead) { it.dead += dt; continue; }
        it.vy += it.g * dt;
        it.x += it.vx * dt;
        it.y += it.vy * dt;
        it.rot += it.spin * dt;
        if (it.x < 30 || it.x > W - 30) it.vx *= -0.6;
        const inX = Math.abs(it.x - player.x) < CATCH_HALF;
        if (it.vy > 0 && inX && it.y > BASKET_Y - 8 && it.y < BASKET_Y + 36) {
          it.dead = 1; // 바로 사라짐
          caught(it);
          if (s.over) return;
        } else if (it.y > GROUND - 8) {
          it.y = GROUND - 8;
          it.dead = 0.01; // 바닥에서 서서히 사라짐
        }
      }
      for (let i = items.length - 1; i >= 0; i--) if (items[i].dead > 0.45) items.splice(i, 1);
    }

    function draw() {
      ctx.clearRect(0, 0, W, H);
      // 우요냥
      const cf = cat.shake > 0 ? 1 : 0;
      const cw = 64 * C_SCALE;
      const jitter = cat.shake > 0 ? Math.sin(performance.now() / 22) * 3 : 0;
      ctx.drawImage(a.cat[cf], Math.round(cat.x - cw / 2 + jitter), Math.round(cat.y), cw, cw);
      // 낙하물
      for (const it of items) {
        const img = a.items[it.type];
        const sc = it.type === 'star' ? 5 : 3.5;
        ctx.save();
        ctx.globalAlpha = it.dead ? Math.max(0, 1 - it.dead / 0.45) : 1;
        ctx.translate(Math.round(it.x), Math.round(it.y));
        if (it.type === 'star') {
          const p = 1 + Math.sin(performance.now() / 120) * 0.08;
          ctx.scale(p, p);
        } else {
          ctx.rotate(it.rot * 0.25);
        }
        ctx.drawImage(img, (-img.width * sc) / 2, (-img.height * sc) / 2, img.width * sc, img.height * sc);
        ctx.restore();
      }
      // 떵별이 (+ 바구니에 쌓인 과일)
      const pw = 64 * P_SCALE;
      const px = Math.round(player.x - pw / 2 + 2.5 * P_SCALE / 2);
      const py = GROUND - pw;
      const pile = Math.floor((s.gauge / GOAL) * 5);
      for (let i = 0; i < pile; i++) {
        const img = a.items[FRUITS[i % FRUITS.length]];
        ctx.drawImage(img, Math.round(player.x - 46 + i * 17), BASKET_Y - 20 - (i % 2) * 5, img.width * 2, img.height * 2);
      }
      if (!(player.hurt > 0 && Math.floor(player.hurt * 16) % 2)) {
        ctx.drawImage(a.player[Math.floor(player.walk) % a.player.length], px, py, pw, pw);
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
        hud.set(s);
        raf = requestAnimationFrame(frame);
      }
    }

    function finish(result) {
      if (s.over) return;
      s.over = true;
      s.running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      draw();
      hud.set(s);
      setTimeout(() => {
        hud.remove();
        resolve({ result, score: s.score, maxCombo: s.maxCombo });
      }, 700);
    }

    // 개발용: 콘솔에서 상태를 확인/조작할 수 있게 노출
    if (DEV) window.__stage1 = { s, player, cat, items, spawn, finish };

    raf = requestAnimationFrame(frame);
    hud.banner('드래그하거나 ← → 키로\n떵별이를 움직여 과일을 받자!', 0);
    hud.root.querySelector('.banner').style.whiteSpace = 'pre-line';
    wait(1900).then(() => { hud.banner('시작!', 700); s.running = true; });
  });
}

export async function runStage1() {
  const a = await loadAssets();
  for (;;) {
    const r = await round(a);
    if (r.result === 'clear') {
      await panel({
        title: '바구니 가득!',
        text: `점수 ${r.score}\n최대 ${r.maxCombo} 콤보`,
        buttons: [{ key: 'ok', label: '계속' }],
      });
      return r;
    }
    await panel({
      title: '시간 초과!',
      text: '바구니가 아직 덜 찼어.\n한 번 더 모아 보자!',
      buttons: [{ key: 'retry', label: '다시 도전' }],
    });
    el('game').getContext('2d').clearRect(0, 0, W, H);
  }
}
