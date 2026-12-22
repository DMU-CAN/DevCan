const form = document.getElementById('contactForm');
if (form) {
  form.addEventListener('submit', event => event.preventDefault());
  const button = form.querySelector('button[type="submit"]');
  if (button) { button.disabled = true; button.textContent = '온라인 접수 준비 중'; }
  const status = document.getElementById('applicationStatus');
  if (status) status.textContent = 'GitHub Pages에서는 지원서를 접수하지 않습니다. 동아리 담당자에게 문의해주세요.';
}
