// 스테이지 2: 주방 리듬 게임
// 세 줄: 쫑베어(길게 누르기) / 헷몽이(단타) / 뿅밍(연타). 노트가 오른쪽에서 흘러와 판정선에 닿을 때 누른다.
import { W, H, DEV, el, toStage, loadImage, panel } from './stage.js';

// ---- 조정 값 ----
const APPROACH = 1.9;      // 노트가 화면 오른쪽 끝에서 판정선까지 오는 시간(초)
const PERFECT = 0.065;     // 판정 범위(초)
const GOOD = 0.14;
const MASH_RATE = 5;       // 연타 구간에서 초당 이만큼 누르면 만점
const AUDIO_LAG = 0;       // 소리가 그림보다 늦게/빨리 들리면 여기서 보정(초, +면 노트가 늦게 옴)
const VOLUME = 0.8;

const LANES = [
  { id: 'jjong', key: 'KeyD', label: 'D', y: 528, color: '#b9793f' },
  { id: 'het', key: 'KeyF', label: 'F', y: 608, color: '#e2565a' },
  { id: 'ppyong', key: 'KeyJ', label: 'J', y: 688, color: '#f2c83c' },
];
const LANE_TOP = 488;
const LANE_H = 80;
const HIT_X = 170;         // 판정선 x
const SPEED = (W + 40 - HIT_X) / APPROACH;
const CHAR_X = [192, 484, 776]; // 카운터 뒤 캐릭터 가운데 x
const CHAR_PX = 4.5;        // 캐릭터 확대 배율 (원본 64x76)
const CHAR_FEET = 442;     // 볼 바닥이 책상 윗면에 닿는 높이
const NOTE = 72;           // 줄에 흐르는 얼굴 크기

let assets = null;
async function loadAssets() {
  if (assets) return assets;
  const frames = { jjong: [1, 2, 3, 4], het: [1, 2, 3, 4], ppyong: [1, 2, 3] };
  const chars = {};
  const notes = {};
  await Promise.all([
    ...Object.entries(frames).map(async ([id, ns]) => {
      chars[id] = await Promise.all(ns.map((n) => loadImage(`assets/chars/${id}${n}.png`)));
      notes[id] = await loadImage(`assets/notes/${id}.png`);
    }),
  ]);
  const chart = await (await fetch('assets/s2/chart.json')).json();
  assets = { chars, notes, chart, song: null };
  return assets;
}

// 곡은 한 번만 받아서 풀어 둔다 (다시 도전 때 재사용)
let audioCtx = null;
async function loadSong(a) {
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') await audioCtx.resume();
  if (!a.song) {
    const buf = await (await fetch('assets/s2/song.mp3')).arrayBuffer();
    a.song = await new Promise((res, rej) => audioCtx.decodeAudioData(buf, res, rej));
  }
}

function buildUi() {
  const hud = document.createElement('div');
  hud.className = 'hud s2';
  hud.innerHTML = `
    <div class="s2-progress"><div class="s2-progress-fill"></div></div>
    <div class="score">0</div>
    <div class="combo"></div>
    <div class="s2-judge"></div>
    <div class="s2-cutin"><img draggable="false"><span>두다다다!</span></div>
    <div class="banner" style="white-space:pre-line"></div>`;
  el('layer').appendChild(hud);

  // 세로 화면용 버튼 (가로 화면에서는 줄을 직접 누른다)
  const controls = document.createElement('div');
  controls.className = 's2-controls';
  controls.innerHTML = LANES.map((l, i) =>
    `<button class="s2-btn" data-lane="${i}" style="--c:${l.color}"><img src="assets/notes/${l.id}.png" draggable="false"></button>`).join('');
  el('dock').appendChild(controls);

  const q = (s) => hud.querySelector(s);
  let judgeTimer = null;
  return {
    hud, controls,
    score(v) { q('.score').textContent = String(v); },
    combo(v) { q('.combo').textContent = v >= 5 ? `${v} COMBO` : ''; },
    progress(r) { q('.s2-progress-fill').style.width = Math.min(100, r * 100) + '%'; },
    judge(text, cls) {
      const j = q('.s2-judge');
      j.textContent = text;
      j.className = 's2-judge on ' + cls;
      clearTimeout(judgeTimer);
      judgeTimer = setTimeout(() => j.classList.remove('on'), 420);
    },
    cutin(on, src) {
      const c = q('.s2-cutin');
      c.classList.toggle('on', on);
      if (src) c.querySelector('img').src = src;
    },
    banner(text, on = true) {
      const b = q('.banner');
      b.textContent = text;
      b.classList.toggle('on', on);
    },
    press(i, down) { controls.children[i].classList.toggle('down', down); },
    remove() { hud.remove(); controls.remove(); },
  };
}

function round(a) {
  return new Promise((resolve) => {
    const ctx = el('game').getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const ui = buildUi();
    const { chart } = a;
    const beat = 60 / chart.bpm;
    const notes = chart.notes.map((n) => ({
      lane: n.l, t: chart.offset + n.b * beat, end: n.n ? chart.offset + (n.b + n.n) * beat : 0,
      state: 'wait', // wait -> (hold | mash) -> done | miss
      hits: 0, need: n.l === 2 ? Math.max(4, Math.round(n.n * beat * MASH_RATE)) : 0,
    }));
    const maxScore = notes.reduce((s, n) => s + (n.lane === 1 ? 100 : n.lane === 0 ? 300 : 500), 0);

    const s = { score: 0, combo: 0, maxCombo: 0, perfect: 0, good: 0, miss: 0, over: false, started: false };
    const held = [false, false, false];
    const anim = [0, 0, 0];       // 캐릭터 동작 프레임 카운터
    const flash = [0, 0, 0];      // 판정 원 반짝임
    const pops = [];              // 맞춘 노트가 터지는 효과

    // ---- 시간: 오디오 시계 기준 ----
    const src = audioCtx.createBufferSource();
    src.buffer = a.song;
    const gain = audioCtx.createGain();
    gain.gain.value = VOLUME;
    src.connect(gain).connect(audioCtx.destination);
    const t0 = audioCtx.currentTime + 0.25;
    src.start(t0);
    s.started = true;
    const now = () => audioCtx.currentTime - t0 - (audioCtx.outputLatency || 0) - AUDIO_LAG;

    function add(kind, points, lane) {
      if (kind === 'miss') { s.miss += 1; s.combo = 0; ui.judge('MISS', 'miss'); }
      else {
        s[kind] += 1;
        s.combo += 1;
        s.maxCombo = Math.max(s.maxCombo, s.combo);
        s.score += points;
        ui.judge(kind === 'perfect' ? 'PERFECT' : 'GOOD', kind);
        flash[lane] = 1;
      }
      ui.score(s.score);
      ui.combo(s.combo);
    }

    // ---- 입력 ----
    function down(lane) {
      if (s.over || held[lane]) return;
      held[lane] = true;
      ui.press(lane, true);
      anim[lane] += 1;
      const t = now();
      if (lane === 2) { // 연타: 구간 안이면 누를 때마다 센다
        const m = notes.find((n) => n.lane === 2 && n.state !== 'done' && n.state !== 'miss' && t >= n.t - GOOD && t <= n.end + 0.05);
        if (m) { m.state = 'mash'; m.hits += 1; flash[2] = 1; s.score += 10; ui.score(s.score); }
        return;
      }
      const n = notes.find((c) => c.lane === lane && c.state === 'wait' && Math.abs(c.t - t) <= GOOD);
      if (!n) return;
      const kind = Math.abs(n.t - t) <= PERFECT ? 'perfect' : 'good';
      if (lane === 1) {
        n.state = 'done';
        pops.push({ lane, t: 0 });
        add(kind, kind === 'perfect' ? 100 : 60, lane);
      } else {
        n.state = 'hold';
        n.kind = kind;
        flash[lane] = 1;
      }
    }
    function up(lane) {
      if (!held[lane]) return;
      held[lane] = false;
      ui.press(lane, false);
      if (lane !== 0 || s.over) return;
      const n = notes.find((c) => c.lane === 0 && c.state === 'hold');
      if (!n) return;
      // 끝나기 조금 전에 떼는 것은 봐준다
      if (now() >= n.end - 0.18) { n.state = 'done'; pops.push({ lane: 0, t: 0 }); add(n.kind, n.kind === 'perfect' ? 300 : 200, 0); }
      else { n.state = 'miss'; add('miss', 0, 0); }
    }

    const onKey = (e) => {
      const i = LANES.findIndex((l) => l.key === e.code);
      if (i < 0) return;
      e.preventDefault();
      if (e.type === 'keydown') { if (!e.repeat) down(i); } else up(i);
    };
    // 터치: 손가락마다 어느 줄을 누르고 있는지 기억한다
    const fingers = new Map();
    const onDown = (e) => {
      const btn = e.target.closest?.('.s2-btn');
      let lane = -1;
      if (btn) lane = Number(btn.dataset.lane);
      else if (e.target.closest?.('#stage') && !e.target.closest('.panel')) {
        const p = toStage(e);
        if (p.y >= LANE_TOP) lane = Math.min(2, Math.floor((p.y - LANE_TOP) / LANE_H));
      }
      if (lane < 0) return;
      e.preventDefault();
      fingers.set(e.pointerId, lane);
      down(lane);
    };
    const onUp = (e) => {
      const lane = fingers.get(e.pointerId);
      if (lane === undefined) return;
      fingers.delete(e.pointerId);
      if (![...fingers.values()].includes(lane)) up(lane);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    // 탭을 벗어나면 곡도 같이 멈춘다
    const onVis = () => { if (document.hidden) audioCtx.suspend(); else audioCtx.resume(); };
    document.addEventListener('visibilitychange', onVis);

    function update(t, dt) {
      let mashing = false;
      for (const n of notes) {
        if (n.state === 'wait') {
          if (n.lane === 2) { if (t > n.end) { n.state = 'miss'; add('miss', 0, 2); } }
          else if (t > n.t + GOOD) { n.state = 'miss'; add('miss', 0, n.lane); }
        } else if (n.state === 'hold') {
          anim[0] += dt * 8;
          if (t >= n.end) { n.state = 'done'; pops.push({ lane: 0, t: 0 }); add(n.kind, n.kind === 'perfect' ? 300 : 200, 0); }
        } else if (n.state === 'mash' && t > n.end) {
          const r = Math.min(1, n.hits / n.need);
          n.state = 'done';
          if (r >= 0.5) add(r >= 0.9 ? 'perfect' : 'good', Math.round(500 * r), 2);
          else add('miss', 0, 2);
        }
        if (n.lane === 2 && n.state !== 'done' && n.state !== 'miss' && t >= n.t - 0.1 && t <= n.end) mashing = true;
      }
      ui.cutin(mashing, `assets/chars/ppyong${2 + (Math.floor(anim[2]) % 2)}.png`);
      for (let i = 0; i < 3; i++) flash[i] = Math.max(0, flash[i] - dt * 4);
      for (let i = pops.length - 1; i >= 0; i--) { pops[i].t += dt * 4; if (pops[i].t >= 1) pops.splice(i, 1); }
      ui.progress(t / chart.duration);
      if (t >= chart.duration - 0.3) finish();
    }

    const xAt = (time, t) => HIT_X + (time - t) * SPEED;

    function drawNoteIcon(id, x, y, size, alpha = 1) {
      const img = a.notes[id];
      const k = size / 64;
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, Math.round(x - 32 * k), Math.round(y - 38 * k), 64 * k, 76 * k);
      ctx.globalAlpha = 1;
    }

    function draw(t) {
      ctx.clearRect(0, 0, W, H);

      // 카운터 뒤 캐릭터
      LANES.forEach((l, i) => {
        const fr = a.chars[l.id];
        let f = 0;
        if (i === 2) f = held[2] || flash[2] > 0.3 ? 1 + (Math.floor(anim[2]) % 2) : 0;
        else f = Math.floor(anim[i]) % fr.length;
        const w = 64 * CHAR_PX;
        const h = 76 * CHAR_PX;
        const bob = flash[i] > 0 ? -Math.round(flash[i] * 8) : 0;
        ctx.drawImage(fr[f], CHAR_X[i] - w / 2, CHAR_FEET - h + bob, w, h);
      });

      // 줄
      ctx.fillStyle = 'rgba(30, 14, 6, .55)';
      ctx.fillRect(0, LANE_TOP, W, LANE_H * 3);
      LANES.forEach((l, i) => {
        const top = LANE_TOP + i * LANE_H;
        if (held[i]) { ctx.fillStyle = 'rgba(255, 240, 200, .12)'; ctx.fillRect(0, top, W, LANE_H); }
        ctx.fillStyle = 'rgba(255, 226, 170, .35)';
        ctx.fillRect(0, top, W, 3);
      });
      // 판정선
      ctx.fillStyle = '#fff3d6';
      ctx.fillRect(HIT_X - 3, LANE_TOP, 6, LANE_H * 3);

      // 노트
      for (const n of notes) {
        if (n.state === 'done' || (n.state === 'miss' && n.lane === 1)) continue;
        const l = LANES[n.lane];
        const x = xAt(n.t, t);
        if (x > W + 60) continue;
        if (n.lane === 1) {
          if (x < -40) continue;
          drawNoteIcon(l.id, x, l.y, NOTE);
          continue;
        }
        const x2 = xAt(n.end, t);
        if (x2 < -40) continue;
        const from = n.state === 'hold' || n.state === 'mash' ? Math.max(x, HIT_X) : x;
        const dim = n.state === 'miss' ? 0.35 : 1;
        ctx.globalAlpha = dim;
        // 몸통
        ctx.fillStyle = '#2a1408';
        ctx.fillRect(from, l.y - 26, Math.max(0, x2 - from), 52);
        ctx.fillStyle = l.color;
        ctx.fillRect(from, l.y - 21, Math.max(0, x2 - from - 5), 42);
        ctx.fillStyle = 'rgba(255,255,255,.28)';
        ctx.fillRect(from, l.y - 21, Math.max(0, x2 - from - 5), 10);
        ctx.globalAlpha = 1;
        if (n.lane === 2) { // 연타: 얼굴을 줄줄이
          for (let px = Math.max(from, x) + 4; px < x2 - 30; px += 66) drawNoteIcon(l.id, px + 30, l.y, 58, dim);
          if (n.state === 'mash') {
            ctx.fillStyle = '#fff';
            ctx.font = '26px Galmuri11, sans-serif';
            ctx.textAlign = 'left';
            ctx.strokeStyle = '#2a1408';
            ctx.lineWidth = 6;
            ctx.strokeText(`× ${n.hits}`, HIT_X + 44, l.y - 30);
            ctx.fillText(`× ${n.hits}`, HIT_X + 44, l.y - 30);
          }
        } else {
          drawNoteIcon(l.id, n.state === 'hold' ? HIT_X : x, l.y, NOTE, dim);
        }
      }

      // 판정 자리 + 누르는 키
      LANES.forEach((l, i) => {
        const r = 34 + flash[i] * 10;
        ctx.lineWidth = 5;
        ctx.strokeStyle = held[i] ? '#fff' : l.color;
        ctx.fillStyle = `rgba(255, 243, 214, ${0.12 + flash[i] * 0.5})`;
        ctx.beginPath();
        ctx.arc(HIT_X, l.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        drawNoteIcon(l.id, 54, l.y, NOTE);
      });
      for (const p of pops) {
        ctx.strokeStyle = `rgba(255, 255, 255, ${1 - p.t})`;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(HIT_X, LANES[p.lane].y, 34 + p.t * 40, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (document.body.classList.contains('landscape') && t < 12) {
        ctx.font = '22px Galmuri11, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fff3d6';
        LANES.forEach((l) => ctx.fillText(l.label, 114, l.y + 8));
      }
    }

    let last = 0;
    let raf = 0;
    function frame(ms) {
      const dt = Math.min(0.05, (ms - last) / 1000 || 0);
      last = ms;
      const t = now();
      if (!s.over) {
        update(t, dt);
        draw(t);
        raf = requestAnimationFrame(frame);
      }
    }

    function finish() {
      if (s.over) return;
      s.over = true;
      cancelAnimationFrame(raf);
      try { src.stop(); } catch { /* 이미 끝남 */ }
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.removeEventListener('visibilitychange', onVis);
      ui.cutin(false);
      setTimeout(() => {
        ui.remove();
        resolve({ ...s, rate: s.score / maxScore });
      }, 600);
    }

    if (DEV) window.__stage2 = { s, notes, now, down, up, finish };
    ui.banner('노트가 판정선에 닿을 때 누르자!\n쫑베어는 길게, 뿅밍은 연타!');
    setTimeout(() => ui.banner('', false), 3200);
    raf = requestAnimationFrame(frame);
  });
}

const grade = (r) => (r >= 0.9 ? 'S' : r >= 0.75 ? 'A' : r >= 0.55 ? 'B' : 'C');

export async function runStage2() {
  const a = await loadAssets();
  for (;;) {
    // 소리를 켜려면 사용자가 한 번 눌러야 하므로 시작 버튼을 둔다
    await panel({
      title: '요리 타임!',
      text: '음악에 맞춰 눌러 보자.\n소리를 켜 주세요 ♪',
      buttons: [{ key: 'go', label: '시작' }],
    });
    const loading = Object.assign(document.createElement('div'), { className: 'hint', textContent: '음악 불러오는 중…' });
    el('layer').appendChild(loading);
    try {
      await loadSong(a);
    } catch (e) {
      loading.remove();
      await panel({ title: '음악을 불러오지 못했어요', text: '연결 상태를 확인하고 다시 시도해 주세요.', buttons: [{ key: 'retry', label: '다시 시도' }] });
      continue;
    }
    loading.remove();
    const r = await round(a);
    const g = grade(r.rate);
    const key = await panel({
      title: `맛있게 완성! ${g}`,
      text: `점수 ${r.score}\nPERFECT ${r.perfect}  GOOD ${r.good}  MISS ${r.miss}\n최대 콤보 ${r.maxCombo}`,
      buttons: [{ key: 'retry', label: '한 번 더' }, { key: 'ok', label: '계속' }],
    });
    el('game').getContext('2d').clearRect(0, 0, W, H);
    if (key === 'ok') return r;
  }
}
