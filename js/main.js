// 전체 진행: 타이틀 -> 대화 -> 스테이지 ... -> 엔딩
import { el, fit, wait, setBg, fadeIn, fadeOut, clearLayer, panel, waitTap, loadImage } from './stage.js';
import { talk, setPortraits } from './dialogue.js';
import { SCRIPT } from './script.js';
import { runStage1 } from './stage1.js';
import { runStage2 } from './stage2.js';
import { runStage3 } from './stage3.js';
import { playBgm, pauseBgm } from './bgm.js';

const SAVE_KEY = 'jjung-xmas-step';

// [종류, 인자...]  save: true 인 단계는 이어하기 지점
const FLOW = [
  { type: 'talk', id: 'intro', bg: 'home0' },
  { type: 'talk', id: 's1_pre', bg: 'orchard', save: true },
  { type: 'game', n: 1, bg: 'orchard' },
  { type: 'talk', id: 's1_post', bg: 'orchard' },
  { type: 'show', bg: 'home1', save: true },   // 벽/바닥 인테리어 완료
  { type: 'talk', id: 's2_pre', bg: 'kitchen' },
  { type: 'game', n: 2, bg: 'kitchen' },
  { type: 'talk', id: 's2_post', bg: 'kitchen' },
  { type: 'show', bg: 'home2', save: true },   // 트리까지 인테리어 완료
  { type: 'talk', id: 's3_pre', bg: 'living' },
  { type: 'game', n: 3, bg: 'living' },
  { type: 'talk', id: 's3_post', bg: 'living' },
  { type: 'talk', id: 'ending', bg: 'home3', dim: 0.45, save: true },
];

let layout = {};

async function title() {
  clearLayer();
  setBg('home0', 0.5);
  const layer = el('layer');
  const place = (cls, src, r) => {
    const img = Object.assign(document.createElement('img'), { className: cls, src, draggable: false });
    Object.assign(img.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
    layer.appendChild(img);
    return img;
  };
  place('title-logo', 'assets/ui/logo.png', layout.logo);
  const start = place('title-start', 'assets/ui/start.png', layout.start);
  const saved = Number(localStorage.getItem(SAVE_KEY) || 0);
  let cont = null;
  if (saved > 0) {
    cont = Object.assign(document.createElement('button'), { className: 'btn small', textContent: '이어하기' });
    Object.assign(cont.style, { position: 'absolute', left: '50%', top: '630px', transform: 'translateX(-50%)', margin: 0 });
    layer.appendChild(cont);
  }
  await fadeIn();
  const from = await new Promise((resolve) => {
    start.addEventListener('click', () => { playBgm(); resolve(0); });
    if (cont) cont.addEventListener('click', () => { playBgm(); resolve(saved); });
  });
  await fadeOut();
  return from;
}

async function play(from) {
  for (let i = from; i < FLOW.length; i++) {
    const step = FLOW[i];
    if (step.save) localStorage.setItem(SAVE_KEY, String(i));
    clearLayer();
    setBg(step.bg, step.dim || 0);
    await fadeIn();
    if (step.type === 'talk') {
      await talk(SCRIPT[step.id]);
    } else if (step.type === 'show') {
      const hint = Object.assign(document.createElement('div'), { className: 'hint', textContent: '▼ 눌러서 계속' });
      el('layer').appendChild(hint);
      await wait(400);
      await waitTap();
    } else if (step.type === 'game') {
      if (step.n === 1) await runStage1(layout);
      else if (step.n === 2) { pauseBgm(); await runStage2(); playBgm(); } // 리듬 게임은 자기 곡을 튼다
      else await runStage3();
    }
    await fadeOut();
  }
  // 엔딩 후
  clearLayer();
  setBg('home3', 0.45);
  await fadeIn();
  await panel({ title: 'Merry Christmas!', text: '끝까지 함께해 줘서 고마워!', buttons: [{ key: 'ok', label: '처음으로' }] });
  localStorage.removeItem(SAVE_KEY);
  await fadeOut();
}

async function boot() {
  fit();
  window.addEventListener('resize', fit);
  window.visualViewport?.addEventListener('resize', fit);
  window.addEventListener('orientationchange', () => setTimeout(fit, 250));
  // 두 손가락 확대, 더블탭 확대 막기 (iOS 사파리는 viewport 설정만으로는 안 막힘)
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  layout = await (await fetch('assets/layout.json')).json();
  setPortraits(layout.portraits);
  // 배경을 미리 받아 두어 장면 전환 때 깜빡이지 않게 한다
  const bgs = [...new Set(FLOW.map((s) => s.bg))];
  await Promise.all([
    ...bgs.map((b) => loadImage(`assets/bg/${b}.webp`)),
    loadImage('assets/ui/dialog.png'),
    loadImage('assets/ui/dialog_plain.png'),
  ].map((p) => p.catch(() => null)));
  await Promise.race([document.fonts?.ready, wait(1500)]); // 글꼴이 늦어도 1.5초 넘게 기다리지 않는다
  el('loading').remove();
  for (;;) {
    const from = await title();
    await play(from);
  }
}

boot();
