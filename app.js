const REPO = 'RmkyPotechi/fuzzrock';
const API = `https://api.github.com/repos/${REPO}/issues?state=open&per_page=100`;

const $ = (s) => document.querySelector(s);

function parseBody(body = '') {
  const lines = body.split(/\r?\n/);
  const fields = {};
  let current = null;
  for (const line of lines) {
    const m = line.match(/^\s*(日時|場所|内容|日付|時間)\s*[：:]\s*(.*)\s*$/);
    if (m) { fields[m[1]] = m[2].trim(); current = m[1]; continue; }
    if (current && line.trim()) fields[current] = `${fields[current]}\n${line.trim()}`;
  }
  return fields;
}

function cleanMarkdown(text = '') {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[[^\]]+\]\([^)]*\)/g, '$1')
    .replace(/[#*_`>~-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatDate(value) {
  if (!value) return '日時未設定';
  const d = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat('ja-JP', { month:'numeric', day:'numeric', weekday:'short' }).format(d);
}

function formatDateTime(value) {
  if (!value) return '日時未設定';
  const d = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat('ja-JP', { year:'numeric', month:'numeric', day:'numeric', weekday:'short', hour:'2-digit', minute:'2-digit' }).format(d);
}

function parseEvent(issue) {
  const f = parseBody(issue.body || '');
  const raw = f['日時'] || f['日付'] || '';
  const date = raw ? new Date(raw.replace(' ', 'T')) : null;
  return { issue, fields:f, title:issue.title.replace(/^\[予定\]\s*/,'').trim(), rawDate:raw, date, place:f['場所'] || '—', content:f['内容'] || cleanMarkdown(issue.body || '') };
}

function renderNews(items) {
  const list = $('#news-list');
  $('#news-count').textContent = `${items.length}件`;
  if (!items.length) { list.innerHTML = '<div class="empty">まだお知らせはないよ。</div>'; return; }
  list.innerHTML = items.slice(0, 6).map(i => {
    const text = cleanMarkdown(i.body || '').slice(0, 180) || '詳細は投稿ページを確認してね。';
    return `<a class="news-card" href="${i.html_url}" target="_blank" rel="noopener"><span class="news-date">${formatDate(i.created_at)}</span><h3>${escapeHtml(i.title.replace(/^\[お知らせ\]\s*/,'').trim())}</h3><p>${escapeHtml(text)}</p><span class="read">GitHubで詳細を見る ↗</span></a>`;
  }).join('');
}

function renderSchedule(items) {
  const list = $('#schedule-list');
  const now = new Date();
  const events = items.map(parseEvent).sort((a,b) => (a.date?.getTime() || Infinity) - (b.date?.getTime() || Infinity));
  $('#schedule-count').textContent = `${events.length}件`;
  if (!events.length) { list.innerHTML = '<div class="empty">まだ予定はないよ。</div>'; return; }
  list.innerHTML = events.slice(0, 20).map(e => {
    const past = e.date && e.date < now ? ' past' : '';
    return `<a class="schedule-item${past}" href="${e.issue.html_url}" target="_blank" rel="noopener"><div class="schedule-date">${escapeHtml(formatDate(e.rawDate))}<small>${e.date && !Number.isNaN(e.date.getTime()) ? escapeHtml(new Intl.DateTimeFormat('ja-JP',{hour:'2-digit',minute:'2-digit'}).format(e.date)) : ''}</small></div><div class="schedule-main"><h3>${escapeHtml(e.title)}</h3><p>${escapeHtml(e.content.slice(0,120))}</p></div><div class="schedule-place">${escapeHtml(e.place)}</div></a>`;
  }).join('');

  const next = events.find(e => e.date && e.date >= now) || events.find(e => e.date);
  if (next) {
    $('#next-event-title').textContent = next.title;
    $('#next-event-time').textContent = formatDateTime(next.rawDate) + (next.place !== '—' ? ` · ${next.place}` : '');
  } else {
    $('#next-event-title').textContent = '予定なし';
    $('#next-event-time').textContent = '新しい予定を待っています';
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
}

async function load() {
  try {
    const res = await fetch(API, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error(`GitHub API ${res.status}`);
    const issues = (await res.json()).filter(i => !i.pull_request);
    const news = issues.filter(i => /^\[お知らせ\]/i.test(i.title)).sort((a,b) => new Date(b.created_at)-new Date(a.created_at));
    const schedule = issues.filter(i => /^\[予定\]/i.test(i.title));
    renderNews(news);
    renderSchedule(schedule);
  } catch (err) {
    console.error(err);
    $('#news-list').innerHTML = '<div class="empty">お知らせを読み込めなかったよ。GitHub Pagesの公開設定を確認してね。</div>';
    $('#schedule-list').innerHTML = '<div class="empty">スケジュールを読み込めなかったよ。</div>';
    $('#next-event-title').textContent = '読み込み失敗';
    $('#next-event-time').textContent = 'しばらくしてから再読み込みしてね';
  }
}

load();
