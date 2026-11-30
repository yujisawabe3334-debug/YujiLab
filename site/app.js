/* YujiLab — ニュースとメモ */
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 86400000;

function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), ms);
}

function ago(ts) {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (m < 1) return 'たった今';
  if (m < 60) return `${m}分前`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}時間前`;
  return `${Math.round(h / 24)}日前`;
}

function fmtNum(n) {
  if (n == null) return '—';
  if (n >= 10000) return (n / 10000).toFixed(n >= 100000 ? 0 : 1) + '万';
  return n.toLocaleString('ja-JP');
}

/* ───────────── タブ ───────────── */
// 後でセクションを増やすときは、index.html に <section data-tab="..."> とタブボタンを足すだけでよい
function showTab(name) {
  $$('.view').forEach((v) => (v.hidden = v.dataset.tab !== name));
  $$('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  try { localStorage.setItem('yujilab.tab', name); } catch {}
  window.scrollTo(0, 0);
  if (name === 'memo') renderMemo();
  if (name === 'study' && window.Study) window.Study.render();
}
$$('.tabbar button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

/* ───────────── ニュース ───────────── */
const news = { data: null, cat: 'top', open: new Set() };

async function loadNews(manual) {
  const btn = $('#news-reload');
  btn.classList.add('spin');
  try {
    const res = await fetch(`data/news.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    news.data = await res.json();
    renderNews();
    if (manual) toast('最新の状態です');
  } catch (e) {
    if (!news.data) {
      $('#news-list').innerHTML = `<div class="empty">ニュースを読み込めませんでした。<br>電波の良い場所でもう一度お試しください。</div>`;
      $('#news-updated').textContent = '';
    } else if (manual) toast('更新できませんでした');
  } finally {
    btn.classList.remove('spin');
  }
}

function renderNews() {
  const d = news.data;
  if (!d) return;
  const gen = d.generated_at ? new Date(d.generated_at) : null;
  const okFeeds = (d.feeds || []).filter((f) => f.ok).length;
  $('#news-updated').textContent = gen
    ? `${ago(gen.getTime())}に更新 ・ ${okFeeds}/${(d.feeds || []).length}の配信元から収集`
    : '';

  $('#news-cats').innerHTML = (d.categories || [])
    .map((c) => `<button class="chip ${c.id === news.cat ? 'on' : ''}" data-cat="${c.id}">${esc(c.name)}</button>`)
    .join('');
  $$('#news-cats .chip').forEach((b) =>
    b.addEventListener('click', () => {
      news.cat = b.dataset.cat;
      renderNews();
      window.scrollTo({ top: 0 });
    })
  );

  let items = d.items || [];
  if (news.cat === 'top') items = items.filter((x) => x.lang === 'ja');
  else items = items.filter((x) => x.cats.includes(news.cat)).sort((a, b) => b.stars - a.stars || b.score - a.score);
  items = items.slice(0, 40);

  if (!items.length) {
    $('#news-list').innerHTML = `<div class="empty">${
      (d.items || []).length ? 'このカテゴリのニュースはまだありません。' : 'まだニュースがありません。<br>1時間以内に自動で集まり始めます。'
    }</div>`;
    return;
  }

  $('#news-list').innerHTML = items
    .map((x, i) => {
      const others = x.links.slice(1);
      const pubs = x.publishers.length;
      const open = news.open.has(x.id);
      return `<article class="news ${i < 3 && x.stars === 3 ? 'big' : ''}">
        <div class="meta">
          <span class="imp s${x.stars}" title="重要度"><i></i><i></i><i></i></span>
          <span>${esc(x.source)}</span><span>・</span><span>${ago(x.time * 1000)}</span>
        </div>
        <a href="${esc(x.url)}" target="_blank" rel="noopener"><h3>${esc(x.title)}</h3></a>
        <div class="row">
          <span>${pubs > 1 ? `<span class="count">${pubs}社</span>が報道` : ''}${
            x.editorial.length ? `${pubs > 1 ? ' ・ ' : ''}主要ニュース` : ''
          }</span>
          ${others.length ? `<button class="more" data-id="${x.id}">${open ? '閉じる' : `他の報道 ${others.length}件`}</button>` : ''}
        </div>
        ${
          open
            ? `<ul class="others">${others
                .map((o) => `<li><a href="${esc(o.url)}" target="_blank" rel="noopener"><b>${esc(o.source)}</b>${esc(o.title)}</a></li>`)
                .join('')}</ul>`
            : ''
        }
      </article>`;
    })
    .join('');

  $$('#news-list .more').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.id;
      news.open.has(id) ? news.open.delete(id) : news.open.add(id);
      renderNews();
    })
  );
}
$('#news-reload').addEventListener('click', () => loadNews(true));

/* ───────────── メモ（保存） ───────────── */
const KEY = 'yujilab.memos.v1';
let memos = [];
function loadMemos() {
  try { memos = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { memos = []; }
}
function saveMemos() {
  try { localStorage.setItem(KEY, JSON.stringify(memos)); } catch { toast('保存できませんでした'); }
}

/* ───────────── Wikipedia ───────────── */
const api = (lang) => `https://${lang}.wikipedia.org/w/api.php`;

async function wikiPage(lang, title) {
  const p = new URLSearchParams({
    action: 'query', titles: title, redirects: '1', prop: 'extracts|info|pageimages|pageprops',
    exintro: '1', explaintext: '1', exchars: '900', inprop: 'url', pithumbsize: '240',
    format: 'json', formatversion: '2', origin: '*',
  });
  const r = await fetch(`${api(lang)}?${p}`);
  const j = await r.json();
  const pg = j.query && j.query.pages && j.query.pages[0];
  if (!pg || pg.missing || pg.invalid) return null;
  return {
    lang, title: pg.title, extract: (pg.extract || '').trim(), url: pg.fullurl,
    thumb: pg.thumbnail ? pg.thumbnail.source : null,
    disambig: !!(pg.pageprops && 'disambiguation' in pg.pageprops),
  };
}

async function wikiSearch(lang, q) {
  const p = new URLSearchParams({ action: 'query', list: 'search', srsearch: q, srlimit: '8', format: 'json', formatversion: '2', origin: '*' });
  const r = await fetch(`${api(lang)}?${p}`);
  const j = await r.json();
  return ((j.query && j.query.search) || []).map((s) => ({
    title: s.title, snippet: s.snippet.replace(/<[^>]+>/g, ''),
  }));
}

async function pageviews(lang, title) {
  const d = (x) => x.toISOString().slice(0, 10).replace(/-/g, '');
  const end = new Date(Date.now() - DAY);
  const start = new Date(Date.now() - 30 * DAY);
  const art = encodeURIComponent(title.replace(/ /g, '_'));
  const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${lang}.wikipedia/all-access/user/${art}/daily/${d(start)}/${d(end)}`;
  const r = await fetch(url);
  if (!r.ok) return 0;
  const j = await r.json();
  return (j.items || []).reduce((s, x) => s + x.views, 0);
}

// 30日間の閲覧数から重要度ランクを決める（英語版は母数が大きいので基準を上げる）
function tierOf(views, lang) {
  if (views == null) return '?';
  const k = lang === 'en' ? 4 : 1;
  if (views >= 300000 * k) return 'S';
  if (views >= 60000 * k) return 'A';
  if (views >= 8000 * k) return 'B';
  return 'C';
}
const TIER_LABEL = { S: '誰もが知る超重要語', A: '教養として重要', B: '知っておくと強い', C: 'やや専門的', '?': '未評価' };
const TIER_RANK = { S: 4, A: 3, B: 2, C: 1, '?': 0 };

async function resolveWiki(term) {
  for (const lang of ['ja', 'en']) {
    let page = await wikiPage(lang, term);
    let cands = [];
    if (!page || page.disambig) {
      cands = await wikiSearch(lang, term);
      if (!page && cands.length) page = await wikiPage(lang, cands[0].title);
    }
    if (page) {
      const views = await pageviews(lang, page.title);
      return { page, views, cands };
    }
  }
  return null;
}

async function enrich(memo, title, lang) {
  const res = title ? { page: await wikiPage(lang, title), cands: [] } : await resolveWiki(memo.term);
  if (!res || !res.page) {
    memo.wiki = null;
    memo.views30 = null;
    memo.tier = '?';
    return memo;
  }
  const views = res.views != null ? res.views : await pageviews(res.page.lang, res.page.title);
  memo.wiki = res.page;
  memo.views30 = views;
  memo.tier = tierOf(views, res.page.lang);
  memo.viewsAt = Date.now();
  if (res.page.disambig) memo.ambiguous = true;
  else delete memo.ambiguous;
  return memo;
}

/* ───────────── メモ（追加・一覧） ───────────── */
$('#memo-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#memo-input');
  const term = input.value.trim();
  if (!term) return;
  if (memos.some((m) => m.term === term)) {
    toast('すでにメモにあります');
    return;
  }
  const memo = {
    id: Date.now().toString(36), term, note: '', created: Date.now(), tier: '?', loading: true,
    srs: { due: Date.now(), ivl: 0, ease: 2.5, reps: 0 },
  };
  memos.unshift(memo);
  input.value = '';
  input.blur();
  saveMemos();
  setSeg('list');
  renderMemo();
  try {
    await enrich(memo);
    if (!memo.wiki) toast('Wikipediaに記事が見つかりませんでした。自分のメモを書いておきましょう', 3200);
    else if (memo.ambiguous) toast('意味が複数あります。タップして正しい記事を選べます', 3200);
  } catch {
    toast('通信できませんでした。あとで「閲覧数を更新」できます');
  }
  delete memo.loading;
  saveMemos();
  renderMemo();
});

function sortedMemos() {
  const by = $('#memo-sort').value;
  const arr = [...memos];
  if (by === 'new') arr.sort((a, b) => b.created - a.created);
  else if (by === 'due') arr.sort((a, b) => a.srs.due - b.srs.due);
  else arr.sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier] || (b.views30 || 0) - (a.views30 || 0));
  return arr;
}
$('#memo-sort').addEventListener('change', () => {
  try { localStorage.setItem('yujilab.sort', $('#memo-sort').value); } catch {}
  renderMemo();
});

function dueList() {
  const now = Date.now();
  return memos.filter((m) => m.srs.due <= now).sort((a, b) => a.srs.due - b.srs.due);
}

function renderMemo() {
  const due = dueList().length;
  const badge = $('#due-badge');
  badge.hidden = !due;
  badge.textContent = due;
  $('#memo-count').textContent = memos.length ? `${memos.length}語` : '';

  if (!$('#review-wrap').hidden) return renderReview();

  if (!memos.length) {
    $('#memo-list').innerHTML = `<div class="empty">知らなかった言葉や概念を上の欄に入れてみましょう。<br>Wikipediaから説明と注目度を自動で取ってきて、<br>重要なものから復習できます。</div>`;
    return;
  }
  $('#memo-list').innerHTML = sortedMemos()
    .map((m) => {
      const sum = m.loading ? '調べています…' : m.wiki ? m.wiki.extract : m.note || 'Wikipediaに記事なし';
      const next = m.srs.due <= Date.now() ? '復習できます' : `次の復習 ${new Date(m.srs.due).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })}`;
      return `<button class="memo" data-id="${m.id}">
        <div class="tier ${m.tier}">${m.loading ? '…' : m.tier}</div>
        <div class="body">
          <h3>${esc(m.term)}</h3>
          <p>${esc(sum)}</p>
          <div class="small">${m.views30 != null ? `月${fmtNum(m.views30)}回閲覧 ・ ` : ''}${next}</div>
        </div>
      </button>`;
    })
    .join('');
  $$('#memo-list .memo').forEach((b) => b.addEventListener('click', () => openMemo(b.dataset.id)));
}

/* ───────────── シート（詳細） ───────────── */
function openSheet(html) {
  $('#sheet').innerHTML = `<div class="grab"></div>${html}`;
  $('#sheet').hidden = false;
  $('#sheet-bg').hidden = false;
  $('#sheet').scrollTop = 0;
}
function closeSheet() {
  $('#sheet').hidden = true;
  $('#sheet-bg').hidden = true;
  renderMemo();
}
$('#sheet-bg').addEventListener('click', closeSheet);

function openMemo(id) {
  const m = memos.find((x) => x.id === id);
  if (!m) return;
  const w = m.wiki;
  const nextDue = m.srs.due <= Date.now() ? '今日' : new Date(m.srs.due).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' });
  openSheet(`
    <h2>${esc(m.term)}</h2>
    <div class="wtitle">${w ? `Wikipedia（${w.lang === 'ja' ? '日本語' : '英語'}版）「${esc(w.title)}」` : 'Wikipediaに記事が見つかりませんでした'}</div>
    <div class="stats">
      <div class="stat"><b><span class="tier ${m.tier}" style="display:inline-grid;width:26px;height:26px;font-size:14px;border-radius:7px;vertical-align:-4px">${m.tier}</span></b><span>${TIER_LABEL[m.tier]}</span></div>
      <div class="stat"><b>${fmtNum(m.views30)}</b><span>30日の閲覧数</span></div>
      <div class="stat"><b>${nextDue}</b><span>次の復習</span></div>
    </div>
    ${m.ambiguous ? `<p class="help">⚠ この言葉には複数の意味があります。「別の記事を選ぶ」から正しいものを選んでください。</p>` : ''}
    <div class="extract">${w && w.thumb ? `<img class="thumb" src="${esc(w.thumb)}" alt="">` : ''}${esc(w ? w.extract : '')}</div>
    <label for="note">自分のメモ（どこで聞いたか・自分の言葉での説明など）</label>
    <textarea id="note" placeholder="例：憲法の授業で出てきた。〇〇とセットで覚える">${esc(m.note)}</textarea>
    <div class="btns">
      ${w ? `<a class="btn primary" href="${esc(w.url)}" target="_blank" rel="noopener">Wikipediaで読む</a>` : ''}
      <a class="btn" href="https://www.google.com/search?q=${encodeURIComponent(m.term)}" target="_blank" rel="noopener">Googleで調べる</a>
      <button class="btn" id="m-cands">別の記事を選ぶ</button>
      <button class="btn" id="m-refresh">閲覧数を更新</button>
      <button class="btn danger" id="m-del">削除</button>
    </div>
    <div id="cands-wrap"></div>
  `);
  $('#note').addEventListener('input', (e) => {
    m.note = e.target.value;
    saveMemos();
  });
  $('#m-refresh').addEventListener('click', async (e) => {
    e.target.textContent = '更新中…';
    try {
      if (m.wiki) {
        m.views30 = await pageviews(m.wiki.lang, m.wiki.title);
        m.tier = tierOf(m.views30, m.wiki.lang);
        m.viewsAt = Date.now();
      } else await enrich(m);
      saveMemos();
      openMemo(id);
    } catch {
      toast('通信できませんでした');
      e.target.textContent = '閲覧数を更新';
    }
  });
  $('#m-del').addEventListener('click', (e) => {
    if (e.target.dataset.sure) {
      memos = memos.filter((x) => x.id !== id);
      saveMemos();
      closeSheet();
      toast('削除しました');
    } else {
      e.target.dataset.sure = '1';
      e.target.textContent = 'もう一度押すと削除';
    }
  });
  $('#m-cands').addEventListener('click', async () => {
    const wrap = $('#cands-wrap');
    wrap.innerHTML = '<p class="help">候補を探しています…</p>';
    try {
      const lang = (m.wiki && m.wiki.lang) || 'ja';
      const list = await wikiSearch(lang, m.term);
      if (!list.length) return (wrap.innerHTML = '<p class="help">候補が見つかりませんでした。</p>');
      wrap.innerHTML = `<label>どの意味ですか？</label><ul class="cands">${list
        .map((c) => `<li><button data-t="${esc(c.title)}">${esc(c.title)}<small>${esc(c.snippet)}</small></button></li>`)
        .join('')}</ul>`;
      $$('.cands button', wrap).forEach((b) =>
        b.addEventListener('click', async () => {
          b.textContent = '読み込み中…';
          await enrich(m, b.dataset.t, lang);
          saveMemos();
          openMemo(id);
        })
      );
    } catch {
      wrap.innerHTML = '<p class="help">通信できませんでした。</p>';
    }
  });
}

/* ───────────── 復習（間隔反復） ───────────── */
function setSeg(name) {
  $$('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.seg === name));
  $('#memo-list-wrap').hidden = name !== 'list';
  $('#review-wrap').hidden = name !== 'review';
}
$$('.seg button').forEach((b) =>
  b.addEventListener('click', () => {
    setSeg(b.dataset.seg);
    review.shown = false;
    renderMemo();
  })
);

const review = { shown: false, doneToday: 0 };

// 評価ごとの次回間隔（日）。0 = 10分後にもう一度
function nextSrs(s, g) {
  let { ivl, ease, reps } = s;
  if (g === 0) return { ivl: 0, ease: Math.max(1.3, ease - 0.2), reps: 0, due: Date.now() + 10 * 60000 };
  if (g === 1) { ivl = Math.max(1, Math.round(ivl * 1.2)); ease = Math.max(1.3, ease - 0.15); }
  else if (g === 2) { ivl = reps === 0 ? 2 : reps === 1 ? 4 : Math.round(ivl * ease); }
  else { ivl = reps === 0 ? 4 : Math.round(ivl * ease * 1.3); ease += 0.15; }
  ivl = Math.max(1, ivl);
  return { ivl, ease, reps: reps + 1, due: Date.now() + ivl * DAY };
}
const ivlText = (s) => (s.ivl === 0 ? '10分' : s.ivl < 30 ? `${s.ivl}日` : `${Math.round(s.ivl / 30)}か月`);

function renderReview() {
  const q = dueList();
  const box = $('#review-card');
  if (!q.length) {
    const next = memos.length ? Math.min(...memos.map((m) => m.srs.due)) : null;
    box.innerHTML = `<div class="done"><div class="big">${review.doneToday ? 'おつかれさま！' : '復習するものはありません'}</div>${
      review.doneToday ? `今回 ${review.doneToday} 語を復習しました。<br>` : ''
    }${next ? `次の復習は ${new Date(next).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })} ごろです。` : 'メモを追加すると、ここで復習できます。'}</div>`;
    return;
  }
  const m = q[0];
  const w = m.wiki;
  const grades = [
    ['もう一度', 0], ['難しい', 1], ['覚えた', 2], ['簡単', 3],
  ];
  box.innerHTML = `<div class="rcard ${review.shown ? 'shown' : ''}">
    <div class="progress"><span>残り ${q.length} 語</span><span class="tier-label">${TIER_LABEL[m.tier]}</span></div>
    <div class="term">${esc(m.term)}</div>
    ${
      review.shown
        ? `<div class="answer">${esc(w ? w.extract : '（Wikipediaの説明なし）')}${m.note ? `<div class="note">📝 ${esc(m.note)}</div>` : ''}</div>
           <div class="grades">${grades
             .map(([l, g]) => `<button class="g${g}" data-g="${g}">${l}<small>${ivlText(nextSrs(m.srs, g))}</small></button>`)
             .join('')}</div>`
        : `<p class="help" style="text-align:center">どんな意味か、頭の中で説明してみよう</p><button class="reveal">答えを見る</button>`
    }
  </div>`;
  if (!review.shown) {
    $('.reveal', box).addEventListener('click', () => { review.shown = true; renderReview(); });
  } else {
    $$('.grades button', box).forEach((b) =>
      b.addEventListener('click', () => {
        m.srs = nextSrs(m.srs, +b.dataset.g);
        review.shown = false;
        review.doneToday++;
        saveMemos();
        renderMemo();
      })
    );
  }
}

/* ───────────── バックアップ ───────────── */
$('#memo-settings').addEventListener('click', () => {
  openSheet(`
    <h2>バックアップ</h2>
    <p class="help">メモはこのiPhoneの中だけに保存されています。機種変更やデータ消去に備えて、ときどき書き出しておくと安心です。<br>
    ※ ホーム画面のアイコンから開いた場合と、Safariで開いた場合とでは保存場所が別になります。いつもホーム画面から開いてください。</p>
    <div class="btns">
      <button class="btn primary" id="b-export">書き出す（${memos.length}語）</button>
      <label class="btn" style="margin:0;color:inherit;font-size:14px">読み込む<input type="file" id="b-import" accept="application/json,.json" hidden></label>
    </div>
  `);
  $('#b-export').addEventListener('click', async () => {
    const json = JSON.stringify({ app: 'yujilab', version: 1, exported: new Date().toISOString(), memos }, null, 1);
    const name = `yujilab-memo-${new Date().toISOString().slice(0, 10)}.json`;
    const file = new File([json], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); } catch {}
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = name;
      a.click();
    }
  });
  $('#b-import').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      const incoming = Array.isArray(j) ? j : j.memos;
      if (!Array.isArray(incoming)) throw 0;
      const have = new Set(memos.map((m) => m.term));
      const add = incoming.filter((m) => m && m.term && m.srs && !have.has(m.term));
      memos = [...add, ...memos];
      saveMemos();
      closeSheet();
      toast(`${add.length}語を読み込みました`);
    } catch {
      toast('読み込めないファイルです');
    }
  });
});

// 閲覧数は7日ごとに自動で更新（重要度ランクを新鮮に保つ）
async function refreshStaleViews() {
  const stale = memos.filter((m) => m.wiki && (!m.viewsAt || Date.now() - m.viewsAt > 7 * DAY)).slice(0, 10);
  for (const m of stale) {
    try {
      m.views30 = await pageviews(m.wiki.lang, m.wiki.title);
      m.tier = tierOf(m.views30, m.wiki.lang);
      m.viewsAt = Date.now();
    } catch { break; }
  }
  if (stale.length) { saveMemos(); renderMemo(); }
}

/* ───────────── 起動 ───────────── */
loadMemos();
// 前回追加途中で閉じたメモは調べ直す
memos.filter((m) => m.loading).forEach((m) => {
  enrich(m).catch(() => {}).finally(() => { delete m.loading; saveMemos(); renderMemo(); });
});
try { $('#memo-sort').value = localStorage.getItem('yujilab.sort') || 'importance'; } catch {}
let startTab = 'news';
try { startTab = localStorage.getItem('yujilab.tab') || 'news'; } catch {}
showTab(startTab);
renderMemo();
loadNews();
refreshStaleViews();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    const gen = news.data && news.data.generated_at && Date.parse(news.data.generated_at);
    if (!gen || Date.now() - gen > 30 * 60000) loadNews();
    renderMemo();
  }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
