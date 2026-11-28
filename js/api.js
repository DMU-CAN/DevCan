export async function api(path, options = {}) {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const response = await fetch(path, { ...options, headers, credentials: 'same-origin' });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('로그인이 만료되었거나 서버에 연결할 수 없습니다. 페이지를 새로고침해주세요.');
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '요청에 실패했습니다.');
  return data;
}
