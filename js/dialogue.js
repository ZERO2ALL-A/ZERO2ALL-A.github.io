// 대사 진행: 한 글자씩 출력, 탭하면 줄 완성 -> 다음 줄
import { el } from './stage.js';

export const CHARS = {
  jjung: '쭝라미', uyo: '우요냥', tyu: '튜덩이', tteong: '떵별이',
  het: '헷몽이', jjong: '쫑베어', ppyong: '뿅밍이', san: '산덕이',
};

let portraits = {}; // 대사용 스탠딩이 있는 캐릭터: { jjung: [너비, 높이], ... }
export function setPortraits(map) { portraits = map || {}; }

const CHAR_MS = 26;

// lines: [{ c: 'jjung', t: '대사' }] 또는 [{ n: '지문' }]
export function talk(lines) {
  return new Promise((resolve) => {
    const dialog = el('dialog');
    const text = el('dialog-text');
    const nameImg = el('name-img');
    const nameText = el('name-text');
    const portrait = el('portrait');
    const next = el('dialog-next');
    let i = -1;
    let full = '';
    let shown = 0;
    let timer = null;
    let lastSpeaker = null;

    function finishLine() {
      clearInterval(timer);
      timer = null;
      shown = full.length;
      text.textContent = full;
      next.classList.remove('off');
    }

    function showLine() {
      const line = lines[i];
      const c = line.c;
      full = line.t ?? line.n;
      shown = 0;
      text.textContent = '';
      text.style.color = c ? '' : '#7a5a44';
      next.classList.add('off');
      dialog.classList.toggle('narration', !c); // 지문일 때는 이름표 없는 대사창
      nameImg.hidden = !c;
      if (c) nameImg.src = `assets/ui/name_${c}.png`;
      nameText.textContent = c ? CHARS[c] : '';
      const size = c && portraits[c];
      portrait.hidden = !size;
      if (size) {
        // e: 표정 번호 (1 = 기본). 그 캐릭터에 없는 번호면 기본 표정
        const e = line.e > 1 && line.e <= (size[2] || 1) ? `_${line.e}` : '';
        portrait.src = `assets/portraits/${c}${e}.png`;
        portrait.style.setProperty('--w', size[0]); // 캐릭터마다 그림 크기가 달라서 같은 배율로 보이게 한다
        if (c !== lastSpeaker) {
          portrait.classList.remove('pop');
          void portrait.offsetWidth;
          portrait.classList.add('pop');
        }
      }
      lastSpeaker = c;
      timer = setInterval(() => {
        shown += 1;
        text.textContent = full.slice(0, shown);
        if (shown >= full.length) finishLine();
      }, CHAR_MS);
    }

    function advance(e) {
      if (e.type === 'keydown') {
        if (e.code !== 'Space' && e.code !== 'Enter') return;
        e.preventDefault();
      }
      if (timer) { finishLine(); return; }
      i += 1;
      if (i >= lines.length) {
        window.removeEventListener('pointerup', advance);
        window.removeEventListener('keydown', advance);
        dialog.hidden = true;
        resolve();
        return;
      }
      showLine();
    }

    dialog.hidden = false;
    window.addEventListener('pointerup', advance);
    window.addEventListener('keydown', advance);
    i = 0;
    showLine();
  });
}
