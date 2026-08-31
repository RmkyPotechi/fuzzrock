const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });
const text = (data, status = 200, extra = {}) => new Response(data, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...extra } });
const encoder = new TextEncoder();

function cookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax${maxAge === undefined ? '' : `; Max-Age=${maxAge}`}`;
}
function getCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  const m = raw.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}
function bytesToHex(bytes) { return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join(''); }
function hexToBytes(hex) { const out = new Uint8Array(hex.length / 2); for (let i=0;i<out.length;i++) out[i]=parseInt(hex.slice(i*2,i*2+2),16); return out; }
function randomHex(n=32) { const b=new Uint8Array(n); crypto.getRandomValues(b); return bytesToHex(b); }
async function sha256(value) { return bytesToHex(await crypto.subtle.digest('SHA-256', encoder.encode(value))); }
async function passwordHash(password, saltHex) {
  const salt = hexToBytes(saltHex);
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name:'PBKDF2', salt, iterations:120000, hash:'SHA-256'}, key, 256);
  return `${saltHex}:${bytesToHex(bits)}`;
}
async function verifyPassword(password, stored) {
  const [salt, expected] = String(stored).split(':');
  if (!salt || !expected) return false;
  const actual = (await passwordHash(password, salt)).split(':')[1];
  if (actual.length !== expected.length) return false;
  return crypto.subtle.timingSafeEqual(hexToBytes(actual), hexToBytes(expected));
}
function normalizeEmail(email) { return String(email || '').trim().toLowerCase(); }
function validEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254; }
function validPassword(password) { return typeof password === 'string' && password.length >= 10 && password.length <= 200; }
function corsHeaders(env) { return { 'Access-Control-Allow-Origin': env.SITE_ORIGIN || '*', 'Access-Control-Allow-Credentials':'true', 'Access-Control-Allow-Headers':'Content-Type', 'Access-Control-Allow-Methods':'GET,POST,PUT,DELETE,OPTIONS' }; }
async function bodyJson(request) { try { return await request.json(); } catch { return {}; } }

async function currentAdmin(request, env) {
  const token = getCookie(request, 'keion_session');
  if (!token) return null;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(`SELECT admins.id, admins.email, admins.role, admins.approved FROM sessions JOIN admins ON admins.id=sessions.admin_id WHERE sessions.token_hash=? AND sessions.expires_at>? AND admins.approved=1`).bind(tokenHash, Math.floor(Date.now()/1000)).first();
  return row || null;
}

async function setSession(adminId, env) {
  const token = randomHex(32);
  const hash = await sha256(token);
  const expires = Math.floor(Date.now()/1000) + 60*60*24*7;
  await env.DB.prepare('INSERT INTO sessions(token_hash,admin_id,expires_at) VALUES(?,?,?)').bind(hash, adminId, expires).run();
  return cookie('keion_session', token, 60*60*24*7);
}

async function login(request, env) {
  const b = await bodyJson(request); const email=normalizeEmail(b.email); const password=String(b.password||'');
  if (!validEmail(email) || !password) return json({ok:false,error:'メールアドレスとパスワードを確認してね。'},400,corsHeaders(env));
  const admin = await env.DB.prepare('SELECT id,email,password_hash,approved FROM admins WHERE email=?').bind(email).first();
  if (!admin || !(await verifyPassword(password, admin.password_hash))) return json({ok:false,error:'メールアドレスまたはパスワードが違うよ。'},401,corsHeaders(env));
  if (!admin.approved) return json({ok:false,error:'この管理者アカウントはまだ承認されていないよ。'},403,corsHeaders(env));
  return json({ok:true,email:admin.email},200,{...corsHeaders(env),'Set-Cookie':await setSession(admin.id,env)});
}

async function register(request, env) {
  const b=await bodyJson(request); const email=normalizeEmail(b.email); const password=String(b.password||''); const setupCode=String(b.setupCode||'');
  if (!validEmail(email)) return json({ok:false,error:'有効なメールアドレスを入力してね。'},400,corsHeaders(env));
  if (!validPassword(password)) return json({ok:false,error:'パスワードは10文字以上にしてね。'},400,corsHeaders(env));
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM admins').first();
  const isFirst = Number(count?.n || 0) === 0;
  if (isFirst && (!env.ADMIN_SETUP_CODE || setupCode !== env.ADMIN_SETUP_CODE)) return json({ok:false,error:'最初の管理者登録には管理用セットアップコードが必要だよ。'},403,corsHeaders(env));
  if (!isFirst && setupCode) return json({ok:false,error:'通常の管理者登録ではセットアップコードは使わないよ。'},400,corsHeaders(env));
  const exists=await env.DB.prepare('SELECT id FROM admins WHERE email=?').bind(email).first();
  if (exists) return json({ok:false,error:'そのメールアドレスはすでに登録されているよ。'},409,corsHeaders(env));
  const hash=await passwordHash(password,randomHex(16));
  const approved=isFirst?1:0;
  const role=isFirst?'owner':'admin';
  await env.DB.prepare('INSERT INTO admins(email,password_hash,role,approved) VALUES(?,?,?,?)').bind(email,hash,role,approved).run();
  return json({ok:true,approved:!!approved,message:isFirst?'最初の管理者アカウントを作成したよ。':'登録完了。既存の管理者の承認を待ってね。'},201,corsHeaders(env));
}

async function publicData(env) {
  const cfg=await env.DB.prepare('SELECT eyebrow,title_line1,title_line2,description,site_name,site_subname FROM site_config WHERE id=1').first();
  const posts=await env.DB.prepare(`SELECT id,type,title,body,event_datetime,place,created_at FROM posts ORDER BY CASE WHEN type='event' THEN event_datetime ELSE created_at END DESC`).all();
  return {config:cfg,posts:posts.results||[]};
}

export default {
  async fetch(request, env) {
    const url=new URL(request.url); const cors=corsHeaders(env);
    if(request.method==='OPTIONS') return new Response(null,{status:204,headers:cors});
    try {
      if(url.pathname==='/api/public' && request.method==='GET') return json(await publicData(env),200,cors);
      if(url.pathname==='/api/register' && request.method==='POST') return register(request,env);
      if(url.pathname==='/api/login' && request.method==='POST') return login(request,env);
      if(url.pathname==='/api/logout' && request.method==='POST') return new Response(JSON.stringify({ok:true}),{status:200,headers:{...cors,'content-type':'application/json','Set-Cookie':cookie('keion_session','',0)}});
      const admin=await currentAdmin(request,env);
      if(!admin) return json({ok:false,error:'管理者としてログインしていないよ。'},401,cors);
      if(url.pathname==='/api/me' && request.method==='GET') return json({ok:true,email:admin.email,role:admin.role},200,cors);
      if(url.pathname==='/api/news' && request.method==='POST') {
        const b=await bodyJson(request); if(!b.title||!b.body) return json({ok:false,error:'タイトルと本文が必要だよ。'},400,cors);
        await env.DB.prepare(`INSERT INTO posts(type,title,body) VALUES('news',?,?)`).bind(String(b.title).trim(),String(b.body).trim()).run();
        return json({ok:true},201,cors);
      }
      if(url.pathname==='/api/event' && request.method==='POST') {
        const b=await bodyJson(request); if(!b.title||!b.datetime) return json({ok:false,error:'タイトルと日時が必要だよ。'},400,cors);
        await env.DB.prepare(`INSERT INTO posts(type,title,body,event_datetime,place) VALUES('event',?,?,?,?)`).bind(String(b.title).trim(),String(b.content||'').trim(),String(b.datetime).trim(),String(b.place||'').trim()).run();
        return json({ok:true},201,cors);
      }
      if(url.pathname==='/api/config' && request.method==='PUT') {
        const b=await bodyJson(request); const safe={eyebrow:String(b.eyebrow||''),titleLine1:String(b.titleLine1||''),titleLine2:String(b.titleLine2||''),description:String(b.description||''),siteName:String(b.siteName||''),siteSubname:String(b.siteSubname||'')};
        await env.DB.prepare(`UPDATE site_config SET eyebrow=?,title_line1=?,title_line2=?,description=?,site_name=?,site_subname=? WHERE id=1`).bind(safe.eyebrow,safe.titleLine1,safe.titleLine2,safe.description,safe.siteName,safe.siteSubname).run();
        return json({ok:true},200,cors);
      }
      if(url.pathname==='/api/admins' && request.method==='GET') {
        if(admin.role!=='owner') return json({ok:false,error:'管理者追加・承認はオーナーだけができるよ。'},403,cors);
        const rows=await env.DB.prepare('SELECT id,email,role,approved,created_at FROM admins ORDER BY id').all(); return json({ok:true,admins:rows.results||[]},200,cors);
      }
      if(url.pathname==='/api/admins/approve' && request.method==='POST') {
        if(admin.role!=='owner') return json({ok:false,error:'オーナーだけが承認できるよ。'},403,cors);
        const b=await bodyJson(request); await env.DB.prepare('UPDATE admins SET approved=1 WHERE id=?').bind(Number(b.id)).run(); return json({ok:true},200,cors);
      }
      if(url.pathname==='/api/admins/revoke' && request.method==='POST') {
        if(admin.role!=='owner') return json({ok:false,error:'オーナーだけが変更できるよ。'},403,cors);
        const b=await bodyJson(request); if(Number(b.id)===admin.id) return json({ok:false,error:'自分自身の権限はここから外せないよ。'},400,cors); await env.DB.prepare('UPDATE admins SET approved=0 WHERE id=?').bind(Number(b.id)).run(); return json({ok:true},200,cors);
      }
      return json({ok:false,error:'Not Found'},404,cors);
    } catch(e) { console.error(e); return json({ok:false,error:'サーバー側でエラーが起きたよ。'},500,cors); }
  }
};
