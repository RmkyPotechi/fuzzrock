const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });
const text = (data, status = 200, extra = {}) => new Response(data, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...extra } });

function cookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax${maxAge === undefined ? '' : `; Max-Age=${maxAge}`}`;
}
function getCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  const m = raw.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}
function redirect(url, headers = {}) { return new Response(null, { status: 302, headers: { Location: url, ...headers } }); }
function randomState() { const a = new Uint8Array(24); crypto.getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2,'0')).join(''); }
function apiHeaders(token) { return { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }; }

async function github(path, options = {}, token) {
  const res = await fetch(`https://api.github.com${path}`, { ...options, headers: { ...apiHeaders(token), ...(options.headers || {}) } });
  const data = await res.json().catch(() => null);
  return { res, data };
}

async function currentAdmin(request, env) {
  const token = getCookie(request, 'keion_session');
  if (!token) return null;
  const { res, data } = await github('/user', {}, token);
  if (!res.ok || !data?.login) return null;
  const admins = String(env.ADMIN_USERS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!admins.includes(String(data.login).toLowerCase())) return null;
  const [owner, repo] = String(env.GITHUB_REPO).split('/');
  const permission = await github(`/repos/${owner}/${repo}/collaborators/${encodeURIComponent(data.login)}/permission`, {}, token);
  const level = permission.data?.permission;
  if (!permission.res.ok || !['admin','maintain','push'].includes(level)) return null;
  return { login: data.login, token };
}

async function createIssue(env, token, title, body) {
  const [owner, repo] = String(env.GITHUB_REPO).split('/');
  return github(`/repos/${owner}/${repo}/issues`, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({title, body}) }, token);
}

async function updateConfig(env, token, config) {
  const [owner, repo] = String(env.GITHUB_REPO).split('/');
  const path = '/repos/' + owner + '/' + repo + '/contents/site-config.json';
  const got = await github(path, {}, token);
  if (!got.res.ok) return got;
  const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(config, null, 2) + '\n')));
  return github(path, { method:'PUT', headers:{'content-type':'application/json'}, body:JSON.stringify({message:'chore: update portal settings',content:encoded,sha:got.data.sha,branch:'main'}) }, token);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = env.SITE_ORIGIN || '*';
    const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials':'true', 'Access-Control-Allow-Headers':'Content-Type', 'Access-Control-Allow-Methods':'GET,POST,PUT,OPTIONS' };
    if (request.method === 'OPTIONS') return new Response(null, { status:204, headers:cors });

    if (url.pathname === '/auth/login') {
      const state = randomState();
      return redirect(`https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(env.GITHUB_CLIENT_ID)}&redirect_uri=${encodeURIComponent(env.GITHUB_CALLBACK_URL)}&scope=public_repo%20read:user&state=${state}`, { 'Set-Cookie': cookie('keion_oauth_state', state, 600) });
    }

    if (url.pathname === '/auth/callback') {
      const state = url.searchParams.get('state');
      const expected = getCookie(request, 'keion_oauth_state');
      if (!state || !expected || state !== expected) return text('認証状態が確認できないよ。もう一度ログインしてね。', 400);
      const code = url.searchParams.get('code');
      if (!code) return text('GitHub認証に失敗したよ。', 400);
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', { method:'POST', headers:{Accept:'application/json','Content-Type':'application/json'}, body:JSON.stringify({client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,code,redirect_uri:env.GITHUB_CALLBACK_URL}) });
      const tokenData = await tokenRes.json();
      if (!tokenData.access_token) return text('GitHubからアクセストークンを取得できなかったよ。', 400);
      const admins = String(env.ADMIN_USERS || '').split(',').map(s=>s.trim().toLowerCase());
      const me = await github('/user', {}, tokenData.access_token);
      if (!me.res.ok || !admins.includes(String(me.data?.login || '').toLowerCase())) return text('このGitHubアカウントは管理者として登録されていないよ。', 403);
      const [owner, repo] = String(env.GITHUB_REPO).split('/');
      const perm = await github(`/repos/${owner}/${repo}/collaborators/${encodeURIComponent(me.data.login)}/permission`, {}, tokenData.access_token);
      if (!perm.res.ok || !['admin','maintain','push'].includes(perm.data?.permission)) return text('このGitHubアカウントには投稿権限がないよ。', 403);
      return redirect(`${env.SITE_ORIGIN}/admin.html`, { 'Set-Cookie': cookie('keion_session', tokenData.access_token, 28800) + '; ' + cookie('keion_oauth_state','',0) });
    }

    if (url.pathname === '/auth/logout') return redirect(`${env.SITE_ORIGIN}/admin.html`, { 'Set-Cookie': cookie('keion_session','',0) });

    const admin = await currentAdmin(request, env);
    if (!admin) return json({ ok:false, error:'管理者としてログインしていないよ。' }, 401, cors);

    if (url.pathname === '/api/me' && request.method === 'GET') return json({ ok:true, login:admin.login }, 200, cors);
    if (url.pathname === '/api/news' && request.method === 'POST') {
      const b = await request.json();
      if (!b.title || !b.body) return json({ok:false,error:'タイトルと本文が必要だよ。'},400,cors);
      const r = await createIssue(env, admin.token, `[お知らせ] ${String(b.title).trim()}`, String(b.body).trim());
      return json({ok:r.res.ok,url:r.data?.html_url,error:r.data?.message}, r.res.ok?200:502, cors);
    }
    if (url.pathname === '/api/event' && request.method === 'POST') {
      const b = await request.json();
      if (!b.title || !b.datetime) return json({ok:false,error:'タイトルと日時が必要だよ。'},400,cors);
      const body = `日時: ${String(b.datetime).trim()}\n場所: ${String(b.place || '—').trim()}\n内容: ${String(b.content || '—').trim()}`;
      const r = await createIssue(env, admin.token, `[予定] ${String(b.title).trim()}`, body);
      return json({ok:r.res.ok,url:r.data?.html_url,error:r.data?.message}, r.res.ok?200:502, cors);
    }
    if (url.pathname === '/api/config' && request.method === 'PUT') {
      const config = await request.json();
      const safe = { eyebrow:String(config.eyebrow||''), titleLine1:String(config.titleLine1||''), titleLine2:String(config.titleLine2||''), description:String(config.description||''), siteName:String(config.siteName||''), siteSubname:String(config.siteSubname||'') };
      const r = await updateConfig(env, admin.token, safe);
      return json({ok:r.res.ok,error:r.data?.message}, r.res.ok?200:502, cors);
    }
    return json({ok:false,error:'Not Found'},404,cors);
  }
};
