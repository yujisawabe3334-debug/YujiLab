/* YujiLab — 勉強（問題を解いて、解説で学ぶ）
 * 問題は data/study/index.json に並んだ教材セットから読み込む。
 * 答えるとすぐ解説が出る。間違えた問題はそのセットの最後にもう一度出る。
 * 2回連続で正解した問題を「習得」として数える。記録はこの端末の中だけに保存。
 */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'yujilab.study.v1';
  const SESSION = 10;

  let st;
  function load() {
    try { st = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { st = {}; }
    st.q = st.q || {};
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ q: st.q })); } catch {} };

  /* ───── 教材 ───── */
  let decks = null;
  const deckCache = {};
  async function loadDecks() {
    if (decks) return decks;
    const r = await fetch(`data/study/index.json?t=${Date.now()}`, { cache: 'no-store' });
    decks = (await r.json()).decks || [];
    return decks;
  }
  /* ───── 鍵付きの教材（パスワードは端末に一度だけ保存） ───── */
  const PASS = 'yujilab.pass';
  const getPass = () => { try { return localStorage.getItem(PASS); } catch { return null; } };
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function decrypt(obj, pass) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: b64(obj.salt), iterations: obj.iter, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']
    );
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(obj.iv) }, key, b64(obj.data));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  const raw = {};
  async function loadDeck(id, tryPass) {
    if (deckCache[id]) return deckCache[id];
    const meta = decks.find((d) => d.id === id);
    if (!raw[id]) {
      const r = await fetch(`data/study/${meta.file}?t=${Date.now()}`, { cache: 'no-store' });
      raw[id] = await r.json();
    }
    let d = raw[id];
    if (d.enc) {
      const pass = tryPass || getPass();
      if (!pass) throw { locked: true };
      try { d = await decrypt(d, pass); } catch { throw { locked: true, wrong: !!tryPass }; }
      if (tryPass) try { localStorage.setItem(PASS, tryPass); } catch {}
    }
    d.id = id;
    d.questions.forEach((q) => (q.key = `${id}:${q.id}`));
    deckCache[id] = d;
    return d;
  }
  function deckStats(d) {
    const qs = d.questions;
    return {
      total: qs.length,
      mastered: qs.filter((q) => (st.q[q.key] || {}).streak >= 2).length,
      seen: qs.filter((q) => st.q[q.key]).length,
    };
  }

  /* ───── 画面：教材一覧 ───── */
  const S = { view: 'home', deck: null, queue: [], i: 0, answered: null, correct: 0, n: 0, retry: new Set(), topic: null };

  async function renderHome() {
    S.view = 'home';
    const body = $('#study-body');
    let list;
    try { list = await loadDecks(); } catch {
      body.innerHTML = '<div class="empty">教材を読み込めませんでした。</div>';
      return;
    }
    const cards = [];
    for (const m of list) {
      let d;
      try { d = await loadDeck(m.id); } catch (e) {
        if (e && e.locked) cards.push(`<div class="deck">
          <div class="deck-h"><h3>🔒 ${esc(m.label || '鍵付きの教材')}</h3></div>
          <p class="help">パスワードを一度入れると、このiPhoneでは次から自動で開きます。</p>
          <form class="add" data-unlock="${m.id}" autocomplete="off">
            <input type="password" placeholder="パスワード" autocomplete="current-password">
            <button type="submit">開く</button>
          </form>
        </div>`);
        continue;
      }
      const s = deckStats(d);
      const topics = [...new Set(d.questions.map((q) => q.topic).filter(Boolean))];
      cards.push(`<div class="deck">
        <div class="deck-h"><h3>${esc(d.title)}</h3>${m.demo ? '<span class="tag">お試し</span>' : ''}</div>
        ${d.description ? `<p class="help">${esc(d.description)}</p>` : ''}
        <div class="mastery"><i style="width:${(s.mastered / s.total) * 100}%"></i></div>
        <div class="small">習得 ${s.mastered}/${s.total}問 ・ 挑戦済み ${s.seen}問</div>
        <div class="btns">
          <button class="btn primary" data-start="${m.id}">${s.seen ? '続きから' : 'はじめる'}（${Math.min(SESSION, s.total)}問）</button>
          ${topics.length > 1 ? `<select class="btn" data-topic="${m.id}"><option value="">分野をしぼる</option>${topics.map((t) => `<option>${esc(t)}</option>`).join('')}</select>` : ''}
        </div>
      </div>`);
    }
    body.innerHTML = `<div class="list">${cards.join('') || '<div class="empty">まだ教材がありません。</div>'}
      <p class="foot">解く → 解説を読む、をくり返して覚えるための問題です。2回連続で正解すると「習得」になります。</p></div>`;
    $$('[data-unlock]', body).forEach((f) =>
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = $('input', f);
        const btn = $('button', f);
        btn.disabled = true;
        btn.textContent = '確認中…';
        try {
          await loadDeck(f.dataset.unlock, input.value);
          renderHome();
        } catch {
          btn.disabled = false;
          btn.textContent = '開く';
          input.value = '';
          input.placeholder = 'パスワードが違います';
        }
      })
    );
    $$('[data-start]', body).forEach((b) => b.addEventListener('click', () => start(b.dataset.start)));
    $$('[data-topic]', body).forEach((s) => s.addEventListener('change', () => s.value && start(s.dataset.topic, s.value)));
  }

  /* ───── 出題の順番：未挑戦 → 前に間違えた → 習得途中 → 習得済み（古いものから） ───── */
  function pickQueue(d, topic) {
    const now = Date.now();
    const pri = (q) => {
      const r = st.q[q.key];
      if (!r) return Math.random();
      if (r.streak === 0) return 1 + Math.random();
      if (r.streak < 2) return 2 + Math.random();
      return 4 - Math.min(1, (now - r.last) / (14 * 86400000)) + Math.random() * 0.3;
    };
    return d.questions.filter((q) => !topic || q.topic === topic).sort((a, b) => pri(a) - pri(b)).slice(0, SESSION);
  }

  async function start(id, topic) {
    const d = await loadDeck(id);
    Object.assign(S, { view: 'quiz', deck: d, queue: pickQueue(d, topic), i: 0, answered: null, correct: 0, n: 0, retry: new Set(), topic });
    S.base = S.queue.length;
    renderQuiz();
  }

  /* ───── 画面：問題 ───── */
  function order(q) {
    if (!q._order) q._order = q.choices.map((_, i) => i).sort(() => Math.random() - 0.5);
    return q._order;
  }

  function renderQuiz() {
    const q = S.queue[S.i];
    const body = $('#study-body');
    if (!q) return renderResult();
    const a = S.answered;
    const again = S.i >= S.base;
    body.innerHTML = `<div class="quiz">
      <div class="qhead">
        <button class="link" id="q-quit">✕ やめる</button>
        <div class="dots">${S.queue.map((x, i) => `<i class="${i < S.i ? 'done' : i === S.i ? 'now' : ''}"></i>`).join('')}</div>
      </div>
      ${q.topic || again ? `<div class="qtopic">${esc(q.topic || '')}${again ? '（もう一度）' : ''}</div>` : ''}
      <div class="qtext">${esc(q.q)}</div>
      <div class="choices">${order(q)
        .map((ci, k) => {
          let cls = '';
          if (a) cls = ci === q.answer ? 'right' : ci === a.pick ? 'wrong' : 'dim';
          return `<button class="choice ${cls}" data-c="${ci}" ${a ? 'disabled' : ''}><span class="k">${'ABCD'[k]}</span>${esc(q.choices[ci])}</button>`;
        })
        .join('')}</div>
      ${
        a
          ? `<div class="explain ${a.ok ? 'ok' : 'ng'}">
              <div class="verdict">${a.ok ? '正解' : '不正解'}</div>
              <div class="ex-body">${esc(q.explanation)}</div>
              ${q.source ? `<div class="src">出典：${esc(q.source)}</div>` : ''}
              <button class="btn primary next" id="q-next">${S.i + 1 < S.queue.length ? '次へ' : '結果を見る'}</button>
            </div>`
          : ''
      }
    </div>`;
    $('#q-quit').addEventListener('click', renderHome);
    if (!a) $$('.choice', body).forEach((b) => b.addEventListener('click', () => answer(q, +b.dataset.c)));
    else {
      $('#q-next').addEventListener('click', () => { S.answered = null; S.i++; renderQuiz(); window.scrollTo({ top: 0 }); });
      $('.explain', body).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function answer(q, pick) {
    const ok = pick === q.answer;
    const r = (st.q[q.key] = st.q[q.key] || { seen: 0, right: 0, streak: 0, last: 0 });
    r.seen++;
    r.last = Date.now();
    if (ok) {
      r.right++;
      r.streak++;
      S.correct++;
    } else {
      r.streak = 0;
      if (!S.retry.has(q.key)) {
        S.retry.add(q.key);
        S.queue.push(q);
      }
    }
    S.n++;
    save();
    S.answered = { pick, ok };
    renderQuiz();
  }

  /* ───── 画面：結果 ───── */
  function renderResult() {
    const s = deckStats(S.deck);
    const acc = S.n ? Math.round((S.correct / S.n) * 100) : 0;
    $('#study-body').innerHTML = `<div class="result">
      <div class="r-big">おつかれさま</div>
      <div class="r-grid">
        <div><b>${acc}%</b><span>正答率（${S.correct}/${S.n}）</span></div>
        <div><b>${s.mastered}/${s.total}</b><span>この教材の習得数</span></div>
      </div>
      <div class="btns" style="justify-content:center">
        <button class="btn primary" id="r-again">もう1セット</button>
        <button class="btn" id="r-home">教材一覧へ</button>
      </div>
    </div>`;
    $('#r-again').addEventListener('click', () => start(S.deck.id, S.topic));
    $('#r-home').addEventListener('click', renderHome);
  }

  load();
  window.Study = { render() { if (S.view === 'home') renderHome(); } };
  if (!$('#view-study').hidden) window.Study.render();
})();
