// 무대(968x732) 크기 맞춤, 배경 전환, 공용 UI 도우미
export const W = 968;
export const H = 732;
export const DEV = ['localhost', '127.0.0.1'].includes(location.hostname); // 내 컴퓨터에서 열었을 때만 테스트용 기능을 켠다
export const el = (id) => document.getElementById(id);
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const stage = el('stage');
const box = el('stage-box');
const app = el('app');
const dock = el('dock');

const FORCE_LANDSCAPE = true; // false 로 바꾸면 휴대폰 세로 화면에서 예전처럼 세로 배치로 나온다
let rotated = false;
let scale = 1;
export const getScale = () => scale;

export function fit() {
  // 주소창이 접히고 펴질 때도 맞도록 실제 보이는 영역을 기준으로 하고, 노치 여백(safe area)은 뺀다
  const vv = window.visualViewport;
  const realW = vv ? vv.width : window.innerWidth;
  const realH = vv ? vv.height : window.innerHeight;
  // 휴대폰을 세로로 들고 있으면 화면 전체를 90도 돌려 가로 게임으로 보여 준다 (기기를 눕혀서 플레이)
  const touch = navigator.maxTouchPoints > 0 || 'ontouchstart' in window || window.matchMedia('(pointer: coarse)').matches;
  rotated = FORCE_LANDSCAPE && touch && realH > realW;
  document.body.classList.toggle('rotated', rotated);
  const fullW = rotated ? realH : realW;
  const fullH = rotated ? realW : realH;
  app.style.width = fullW + 'px';
  app.style.height = fullH + 'px';
  app.style.left = rotated ? realW + 'px' : '0';
  const cs = getComputedStyle(app);
  const vw = fullW - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const vh = fullH - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  // 가로 고정일 때는 세로 배치(무대 아래 조작 영역)를 쓰지 않는다. PC 에서 창이 세로로 길면 가로 화면을 줄여서 보여 준다
  const portrait = !FORCE_LANDSCAPE && vh / vw > 1.15;
  scale = portrait ? vw / W : Math.min(vw / W, vh / H);
  // 무대가 작게 줄어든 화면에서는 무대 안 글씨와 버튼을 그만큼 키운다
  document.body.style.setProperty('--ui', Math.min(1.9, Math.max(1, 0.6 / scale)).toFixed(3));
  box.style.width = W * scale + 'px';
  box.style.height = H * scale + 'px';
  stage.style.transform = `scale(${scale})`;
  document.body.classList.toggle('portrait', portrait);
  document.body.classList.toggle('landscape', !portrait);
  // 세로 화면에서는 대사창을 무대 밖(아래)으로 빼서 글씨 크기를 지킨다
  if (portrait) {
    if (dock.parentNode !== app) app.appendChild(dock);
  } else if (dock.parentNode !== stage) {
    stage.insertBefore(dock, el('fade'));
  }
}

// 화면 좌표 -> 무대 좌표
export function toStage(e) {
  const r = stage.getBoundingClientRect();
  // 90도 돌린 상태: 무대의 가로축이 화면 아래쪽, 세로축이 화면 왼쪽을 향한다
  if (rotated) return { x: ((e.clientY - r.top) / r.height) * W, y: ((r.right - e.clientX) / r.width) * H };
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
}

export function loadImage(src) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('이미지를 못 불러옴: ' + src));
    i.src = src;
  });
}

export function setBg(name, dim = 0) {
  el('bg').style.backgroundImage = `url(assets/bg/${name}.webp)`;
  el('dim').style.opacity = dim;
}

export async function fadeOut() { el('fade').classList.add('on'); await wait(320); }
export async function fadeIn() { el('fade').classList.remove('on'); await wait(320); }

export function clearLayer() {
  el('layer').innerHTML = '';
  const c = el('game');
  c.getContext('2d').clearRect(0, 0, W, H);
}

// 가운데 패널. 버튼을 누르면 그 버튼의 key 로 resolve
export function panel({ title, text, buttons = [{ key: 'ok', label: '계속' }] }) {
  return new Promise((resolve) => {
    const p = document.createElement('div');
    p.className = 'panel';
    if (title) p.appendChild(Object.assign(document.createElement('h2'), { textContent: title }));
    if (text) p.appendChild(Object.assign(document.createElement('p'), { textContent: text }));
    const row = document.createElement('div');
    for (const b of buttons) {
      const btn = Object.assign(document.createElement('button'), { className: 'btn', textContent: b.label });
      btn.style.margin = '22px 8px 0';
      btn.addEventListener('click', (e) => { e.stopPropagation(); p.remove(); resolve(b.key); });
      row.appendChild(btn);
    }
    p.appendChild(row);
    p.addEventListener('pointerup', (e) => e.stopPropagation());
    el('layer').appendChild(p);
  });
}

// 아무 곳이나 탭(또는 스페이스/엔터)할 때까지 기다림
export function waitTap() {
  return new Promise((resolve) => {
    const done = (e) => {
      if (e.type === 'keydown' && e.code !== 'Space' && e.code !== 'Enter') return;
      window.removeEventListener('pointerup', done);
      window.removeEventListener('keydown', done);
      resolve();
    };
    window.addEventListener('pointerup', done);
    window.addEventListener('keydown', done);
  });
}
