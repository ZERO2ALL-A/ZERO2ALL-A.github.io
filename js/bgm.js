// 배경음: 긴 파일이라 통째로 풀지 않고 <audio> 로 흘려 듣는다. 끝나면 처음부터 반복
import { DEV } from './stage.js';

const VOLUME = 0.45;
const audio = new Audio();
audio.src = 'assets/bgm.mp3';
audio.loop = true;
audio.preload = 'none';
audio.volume = VOLUME;

if (DEV) window.__bgm = audio;

let wanted = false; // 지금 장면에서 배경음이 나와야 하는지
let fadeId = 0;

function fadeTo(target, ms, then) {
  clearInterval(fadeId);
  const from = audio.volume;
  const t0 = performance.now();
  fadeId = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    audio.volume = from + (target - from) * k;
    if (k >= 1) { clearInterval(fadeId); if (then) then(); }
  }, 40);
}

// 버튼을 누른 직후(사용자 조작 안)에서 불러야 브라우저가 재생을 허용한다
export function playBgm() {
  wanted = true;
  audio.play().then(() => fadeTo(VOLUME, 600)).catch(() => {});
}

export function pauseBgm() {
  wanted = false;
  fadeTo(0, 500, () => audio.pause());
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) audio.pause();
  else if (wanted) audio.play().catch(() => {});
});
