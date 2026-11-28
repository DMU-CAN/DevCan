import { api } from './api.js';

const form = document.getElementById('contactForm');
const button = form?.querySelector('button[type="submit"]');
const status = document.getElementById('applicationStatus');
let widget;
let token = '';
let development = false;

function setStatus(message) { if (status) status.textContent = message; }

async function init() {
  if (!form) return;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    if (!development && !token) { setStatus('봇 방지 인증을 완료해주세요.'); return; }
    button.disabled = true;
    button.textContent = '접수 중…';
    setStatus('');
    const data = Object.fromEntries(new FormData(form));
    data.turnstileToken = token;
    try {
      await api('/api/applications', { method: 'POST', body: JSON.stringify(data) });
      form.reset();
      const message = '지원서가 접수되었습니다. 입력하신 연락처로 연락드리겠습니다.';
      setStatus(message);
      window.showToast?.(message);
    } catch (error) { setStatus(error.message); }
    finally {
      token = '';
      if (widget !== undefined) window.turnstile.reset(widget);
      button.disabled = !development;
      button.textContent = '지원하기';
    }
  });
  try {
    const config = await api('/api/config');
    development = config.development;
    if (!config.applicationsEnabled) { setStatus('현재 지원 접수를 준비 중입니다.'); return; }
    if (development) { button.disabled = false; return; }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onload = () => {
      widget = window.turnstile.render('#turnstileWidget', {
        sitekey: config.turnstileSiteKey,
        action: 'application',
        theme: 'dark',
        callback: value => { token = value; button.disabled = false; setStatus(''); },
        'expired-callback': () => { token = ''; button.disabled = true; },
        'error-callback': () => { token = ''; button.disabled = true; setStatus('봇 방지 인증을 불러오지 못했습니다. 새로고침해주세요.'); }
      });
    };
    script.onerror = () => setStatus('봇 방지 인증을 불러오지 못했습니다. 새로고침해주세요.');
    document.head.append(script);
  } catch { setStatus('접수 서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.'); }
}

init();
