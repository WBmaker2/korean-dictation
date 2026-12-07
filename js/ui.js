// 화면 그리기에 쓰는 작은 DOM 헬퍼 모음.

/** HTML 템플릿에 값을 넣기 전에 항상 거쳐야 하는 이스케이프. */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

/** 공백을 눈에 보이게 표시한다. */
export function fmtText(text) {
  return String(text ?? '').replace(/ /g, '␣');
}

let announceTimer = null;

/** aria-live 영역에 짧은 안내를 보낸다. 같은 문장을 다시 읽히도록 잠깐 비웠다가 넣는다. */
export function announce(message) {
  const region = document.getElementById('live');
  if (!region) return;
  region.textContent = '';
  window.clearTimeout(announceTimer);
  announceTimer = window.setTimeout(() => {
    region.textContent = message;
  }, 60);
}

/** <dialog>를 body에 붙이고 모달로 연다. 닫히면 DOM에서 제거한다. */
export function mountDialog(dialog) {
  document.body.append(dialog);

  dialog.addEventListener('close', () => dialog.remove());

  // 바깥(백드롭)을 클릭했을 때만 닫는다.
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside = event.clientX >= rect.left
      && event.clientX <= rect.right
      && event.clientY >= rect.top
      && event.clientY <= rect.bottom;
    if (!inside) dialog.close();
  });

  dialog.showModal();
  return dialog;
}

/** '2026-12-07' → '2026년 12월 7일' */
export function formatDateKey(key) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key ?? ''));
  if (!match) return String(key ?? '');
  return `${match[1]}년 ${Number(match[2])}월 ${Number(match[3])}일`;
}
