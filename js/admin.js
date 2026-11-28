import { api } from './api.js';

const tabs = [
  { key: 'members', label: '임원진', icon: 'users', columns: ['order', 'name', 'roleLabel', 'grade'], fields: [
    ['imageFile', '사진 업로드', 'file'], ['name', '이름'], ['photoUrl', '사진 URL'], ['role', '역할', 'select', ['president', 'vp', 'general']], ['roleLabel', '역할명'], ['grade', '학년/학과'], ['skills', '기술', 'array'], ['order', '순서', 'number']
  ] },
  { key: 'activities', label: '활동', icon: 'zap', columns: ['order', 'icon', 'title', 'desc'], fields: [
    ['icon', '아이콘'], ['title', '제목'], ['desc', '설명', 'textarea'], ['tags', '태그', 'array'], ['order', '순서', 'number']
  ] },
  { key: 'projects', label: '프로젝트', icon: 'folder-kanban', columns: ['order', 'year', 'category', 'title', 'team'], fields: [
    ['year', '연도'], ['category', '카테고리', 'select', ['app', 'game', 'hw', 'env']], ['badge', '배지'], ['icon', '아이콘'], ['title', '제목'], ['subtitle', '부제'], ['team', '팀'], ['desc', '설명', 'textarea'], ['tags', '태그', 'array'], ['order', '순서', 'number']
  ] },
  { key: 'notices', label: '공지사항', icon: 'megaphone', columns: ['order', 'pinned', 'badge', 'title', 'date'], fields: [
    ['badge', '배지'], ['badgeType', '배지 타입', 'select', ['default', 'pin', 'event']], ['icon', '아이콘'], ['title', '제목'], ['summary', '요약', 'textarea'], ['date', '날짜'], ['detailHtml', '상세 HTML', 'textarea'], ['pinned', '상단 고정', 'checkbox'], ['order', '순서', 'number']
  ] },
  { key: 'gallery', label: '갤러리', icon: 'image', columns: ['order', 'imageUrl', 'category', 'title', 'date'], fields: [
    ['imageFile', '이미지 업로드', 'file'], ['imageUrl', '이미지 URL'], ['size', '크기', 'select', ['normal', 'large', 'tall']], ['category', '카테고리', 'select', ['news', 'study', 'event', 'project']], ['title', '제목'], ['date', '날짜'], ['order', '순서', 'number']
  ] },
  { key: 'applications', label: '지원서', icon: 'file-text', columns: ['studentId', 'name', 'dept', 'phone', 'interest', 'message', 'submittedAt'], readonly: true }
];

const state = {
  user: null,
  active: tabs[0],
  items: [],
  editing: null,
  busy: false,
  loading: 0
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 3000);
}

function esc(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function sortItems(items) {
  if (state.active.key === 'notices') {
    return [...items].sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      return (a.order ?? 999) - (b.order ?? 999);
    });
  }
  return [...items].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
}

function renderTabs() {
  $('#adminTabs').innerHTML = tabs.map(tab => `
    <button class="admin-tab ${tab.key === state.active.key ? 'active' : ''}" data-tab="${tab.key}" type="button">
      <i data-lucide="${tab.icon}"></i>${tab.label}
    </button>
  `).join('');
  $$('.admin-tab').forEach(btn => {
    btn.onclick = () => {
      if (state.busy) return;
      state.active = tabs.find(tab => tab.key === btn.dataset.tab);
      loadTable().catch(showError);
    };
  });
  if (window.lucide) lucide.createIcons();
}

function setAlert(message = '') {
  const el = $('#adminAlert');
  el.hidden = !message;
  el.textContent = message;
}

function showError(error) { setAlert(error.message || '요청에 실패했습니다.'); toast(error.message); }

async function loadTable() {
  const version = ++state.loading;
  const active = state.active;
  renderTabs();
  setAlert('');
  $('#panelTitle').textContent = active.label;
  $('#newItemBtn').hidden = !!active.readonly;
  $('#tableBody').innerHTML = '<tr><td>불러오는 중…</td></tr>';
  const items = await api('/api/admin/collections/' + active.key);
  if (version !== state.loading) return;
  state.items = sortItems(items);
  renderTable();
}

function renderTable() {
  const columns = state.active.columns;
  $('#tableHead').innerHTML = `<tr>${columns.map(col => `<th>${esc(col)}</th>`).join('')}<th>관리</th></tr>`;
  $('#tableBody').innerHTML = state.items.map(item => `
    <tr>
      ${columns.map(col => `<td>${formatCell(col, item[col])}</td>`).join('')}
      <td>
        <div class="admin-row-actions">
          ${state.active.readonly ? '' : `<button class="admin-small-btn" data-edit="${esc(item.id)}" type="button">수정</button>`}
          <button class="admin-small-btn" data-delete="${esc(item.id)}" type="button">삭제</button>
        </div>
      </td>
    </tr>
  `).join('') || `<tr><td colspan="${columns.length + 1}">데이터가 없습니다.</td></tr>`;

  $$('[data-edit]').forEach(btn => { btn.onclick = () => openEditor(state.items.find(item => item.id === btn.dataset.edit)); });
  $$('[data-delete]').forEach(btn => { btn.onclick = () => deleteItem(state.items.find(item => item.id === btn.dataset.delete)).catch(showError); });
}

function formatCell(col, value) {
  if (['imageUrl', 'photoUrl'].includes(col) && value) return `<img class="admin-preview" src="${esc(value)}" alt="" />`;
  if (Array.isArray(value)) return esc(value.join(', '));
  if (typeof value === 'boolean') return value ? 'Y' : 'N';
  if (col === 'submittedAt' && value) return esc(new Date(value).toLocaleString('ko-KR'));
  return esc(value ?? '');
}

function openEditor(item = null) {
  if (state.busy) return;
  state.editing = item;
  $('#editorTitle').textContent = item ? `${state.active.label} 수정` : `${state.active.label} 추가`;
  $('#deleteItemBtn').hidden = !item;
  $('#editorFields').innerHTML = state.active.fields.map(([key, label, type = 'text', options = []]) => renderField(key, label, type, options, item)).join('');
  $('#editorModal').hidden = false;
  if (window.lucide) lucide.createIcons();
}

function renderField(key, label, type, options, item) {
  const value = item?.[key] ?? '';
  const full = type === 'textarea' || type === 'file' ? ' full' : '';
  if (type === 'textarea') {
    return `<label class="${full}">${label}<textarea name="${key}">${esc(value)}</textarea></label>`;
  }
  if (type === 'select') {
    return `<label>${label}<select name="${key}">${options.map(option => `<option value="${esc(option)}" ${value === option ? 'selected' : ''}>${esc(option)}</option>`).join('')}</select></label>`;
  }
  if (type === 'checkbox') {
    return `<label><span>${label}</span><input type="checkbox" name="${key}" ${value ? 'checked' : ''} /></label>`;
  }
  if (type === 'file') {
    return `<label class="${full}">${label}<input type="file" name="${key}" accept="image/*" /></label>`;
  }
  return `<label>${label}<input type="${type}" name="${key}" value="${esc(Array.isArray(value) ? value.join(', ') : value)}" /></label>`;
}

function closeEditor() {
  if (state.busy) return;
  $('#editorModal').hidden = true;
  state.editing = null;
  $('#editorForm').reset();
}

async function compressImage(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('JPG, PNG, WebP 이미지를 선택해주세요.');
  if (file.size > 20 * 1024 * 1024) throw new Error('원본 사진은 20MB 이하여야 합니다.');
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.82));
    if (!blob || blob.size > 2 * 1024 * 1024) throw new Error('압축된 사진이 2MB를 초과합니다. 작은 사진을 선택해주세요.');
    return blob;
  } finally { bitmap.close(); }
}

async function saveItem(event) {
  event.preventDefault();
  if (state.busy) return;
  const form = new FormData(event.currentTarget);
  const collection = state.active.key;
  const id = state.editing?.id || crypto.randomUUID();
  const payload = {};
  for (const [key, , type = 'text'] of state.active.fields) {
    if (type === 'file') continue;
    if (type === 'checkbox') payload[key] = form.get(key) === 'on';
    else if (type === 'array') payload[key] = String(form.get(key) || '').split(',').map(part => part.trim()).filter(Boolean);
    else if (type === 'number') payload[key] = Number(form.get(key) || 0);
    else payload[key] = String(form.get(key) || '').trim();
  }
  state.busy = true;
  const button = event.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = '저장 중…';
  try {
    let body = JSON.stringify(payload);
    const file = form.get('imageFile');
    if (file?.size) {
      body = new FormData();
      body.set('data', JSON.stringify(payload));
      body.set('image', await compressImage(file), 'photo.webp');
    }
    await api('/api/admin/collections/' + collection + '/' + encodeURIComponent(id), { method: 'PUT', body });
    state.busy = false;
    closeEditor();
    toast('저장되었습니다.');
    await loadTable();
  } catch (error) { showError(error); }
  finally { state.busy = false; button.disabled = false; button.textContent = '저장'; }
}

async function deleteItem(item) {
  if (!item || state.busy || !confirm('정말 삭제할까요?')) return;
  state.busy = true;
  try {
    await api('/api/admin/collections/' + state.active.key + '/' + encodeURIComponent(item.id), { method: 'DELETE' });
    state.busy = false;
    if (state.editing?.id === item.id) closeEditor();
    toast('삭제되었습니다.');
    await loadTable();
  } finally { state.busy = false; }
}

async function seedInitialData() {
  if (state.busy || !confirm('누락된 기본 콘텐츠를 추가할까요? 기존 항목은 덮어쓰지 않습니다.')) return;
  state.busy = true;
  try {
    await api('/api/admin/seed', { method: 'POST' });
    toast('기본 콘텐츠를 추가했습니다.');
    await loadTable();
  } finally { state.busy = false; }
}

async function exportData() {
  const data = await api('/api/admin/export');
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'devcan-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function boot() {
  $('#loginLink').href = '/admin';
  try {
    state.user = await api('/api/admin/session');
    $('#loginView').hidden = true;
    $('#dashboardView').hidden = false;
    $('#adminIdentity').textContent = state.user.development ? '로컬 개발 모드' : state.user.email;
    $('#logoutBtn').hidden = state.user.development;
    $('#logoutBtn').onclick = () => { location.href = '/cdn-cgi/access/logout'; };
    $('#newItemBtn').onclick = () => openEditor();
    $('#editorClose').onclick = closeEditor;
    $('#editorModal').onclick = e => { if (e.target.id === 'editorModal') closeEditor(); };
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeEditor(); });
    $('#editorForm').onsubmit = saveItem;
    $('#deleteItemBtn').onclick = () => deleteItem(state.editing).catch(showError);
    $('#seedBtn').onclick = () => seedInitialData().catch(showError);
    $('#exportBtn').onclick = () => exportData().catch(showError);
    await loadTable();
  } catch (error) {
    if (state.user) showError(error);
    else $('#loginMessage').textContent = error.message;
  }
}

boot();
