/* YujiLab — 勉強（問題を解いて、解説で学ぶ）
 * 問題は data/study/index.json に並んだ「教材セット」から読み込む。
 * 報酬の仕組み：XP・レベル・コンボ・ときどき出るボーナス（いつ出るか分からない報酬が一番やる気を引き出す）・
 * 毎日の目標とストリーク（連続日数）。間違えた問題はセッションの最後にもう一度出る。
 */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'yujilab.study.v1';
  const DAILY_GOAL = 10;
  const SESSION = 10;

  /* ───── 保存 ───── */
  let st;
  function load() {
    try { st = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { st = {}; }
    st.xp = st.xp || 0;
    st.days = st.days || {};
    st.q = st.q || {};
    st.sound = st.sound !== false;
    st.best = st.best || 0;
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  const today = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD（端末の時刻で）
  function streak() {
    let n = 0;
    const d = new Date();
    if (!(st.days[today()] >= DAILY_GOAL)) d.setDate(d.getDate() - 1); // 今日まだ未達でも昨日までの連続は数える
    for (;;) {
      const k = d.toLocaleDateString('sv-SE');
      if (st.days[k] >= DAILY_GOAL) { n++; d.setDate(d.getDate() - 1); } else break;
    }
    return n;
  }

  /* ───── レベル ───── */
  // レベル n → n+1 に必要なXPは 60 + 40n（だんだん重くなる）
  function levelOf(xp) {
    let lv = 1, need = 100, rest = xp;
    while (rest >= need) { rest -= need; lv++; need = 60 + 40 * lv; }
    return { lv, cur: rest, need };
  }
  const TITLES = ['見習い', '学徒', '探究者', '論客', '碩学', '賢者', '博識の人', '知の巨人'];
  const titleOf = (lv) => TITLES[Math.min(TITLES.length - 1, Math.floor((lv - 1) / 3))];

  /* ───── 効果音（Web Audio、外部ファイル不要） ───── */
  let ac;
  function tone(notes) {
    if (!st.sound) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = ac.currentTime;
      notes.forEach(([f, t, dur, type = 'sine', vol = 0.18]) => {
        const o = ac.createOscillator();
        const g = ac.createGain();
        o.type = type;
        o.frequency.value = f;
        g.gain.setValueAtTime(0, t0 + t);
        g.gain.linearRampToValueAtTime(vol, t0 + t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + t + dur);
        o.connect(g).connect(ac.destination);
        o.start(t0 + t);
        o.stop(t0 + t + dur + 0.05);
      });
    } catch {}
  }
  const SND = {
    ok: () => tone([[880, 0, 0.18], [1318.5, 0.08, 0.3]]),
    combo: (n) => tone([[660 * Math.pow(1.06, Math.min(n, 10)), 0, 0.12], [990 * Math.pow(1.06, Math.min(n, 10)), 0.07, 0.25]]),
    lucky: () => tone([[784, 0, 0.12], [988, 0.08, 0.12], [1175, 0.16, 0.12], [1568, 0.24, 0.4]]),
    ng: () => tone([[220, 0, 0.25, 'triangle', 0.15]]),
    level: () => tone([[523, 0, 0.15], [659, 0.12, 0.15], [784, 0.24, 0.15], [1047, 0.36, 0.6]]),
    goal: () => tone([[784, 0, 0.2], [1047, 0.15, 0.2], [1319, 0.3, 0.5]]),
  };

  /* ───── 演出 ───── */
  function confetti(n = 36) {
    const fx = $('#fx');
    const colors = ['#e8b25a', '#b3261e', '#1f4e8c', '#3b8f5a', '#f4efe4'];
    for (let i = 0; i < n; i++) {
      const p = document.createElement('i');
      p.className = 'cf';
      p.style.left = 50 + (Math.random() - 0.5) * 30 + 'vw';
      p.style.background = colors[i % colors.length];
      p.style.setProperty('--dx', (Math.random() - 0.5) * 90 + 'vw');
      p.style.setProperty('--dy', 40 + Math.random() * 60 + 'vh');
      p.style.setProperty('--r', Math.random() * 720 - 360 + 'deg');
      p.style.animationDelay = Math.random() * 0.15 + 's';
      fx.appendChild(p);
      setTimeout(() => p.remove(), 1800);
    }
  }
  function floatText(text, cls = '') {
    const el = document.createElement('div');
    el.className = 'float ' + cls;
    el.textContent = text;
    $('#fx').appendChild(el);
    setTimeout(() => el.remove(), 1400);
  }
  function overlay(html, ms = 2200) {
    const el = document.createElement('div');
    el.className = 'overlay';
    el.innerHTML = `<div class="ov-card">${html}</div>`;
    $('#fx').appendChild(el);
    const close = () => el.remove();
    el.addEventListener('click', close);
    setTimeout(close, ms);
  }

  /* ───── 上部のステータス ───── */
  function renderPlayer() {
    const { lv, cur, need } = levelOf(st.xp);
    const done = st.days[today()] || 0;
    const pct = Math.min(1, done / DAILY_GOAL);
    const C = 2 * Math.PI * 15;
    $('#player').innerHTML = `
      <div class="lv"><b>Lv.${lv}</b><span>${titleOf(lv)}</span></div>
      <div class="xpbar"><i style="width:${(cur / need) * 100}%"></i><span>${cur} / ${need} XP</span></div>
      <div class="ring" title="今日の目標">
        <svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" class="bg"/><circle cx="18" cy="18" r="15" class="fg" style="stroke-dasharray:${C};stroke-dashoffset:${C * (1 - pct)}"/></svg>
        <span>${Math.min(done, DAILY_GOAL)}/${DAILY_GOAL}</span>
      </div>
      <div class="streak ${streak() ? 'on' : ''}">🔥<b>${streak()}</b></div>`;
    $('#study-sound').innerHTML = st.sound
      ? '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4zM17 10l4 4M21 10l-4 4"/></svg>';
  }

  /* ───── 教材 ───── */
  let decks = null;
  const deckCache = {};
  async function loadDecks() {
    if (decks) return decks;
    const r = await fetch(`data/study/index.json?t=${Date.now()}`, { cache: 'no-store' });
    decks = (await r.json()).decks || [];
    return decks;
  }
  async function loadDeck(id) {
    if (deckCache[id]) return deckCache[id];
    const meta = decks.find((d) => d.id === id);
    const r = await fetch(`data/study/${meta.file}?t=${Date.now()}`, { cache: 'no-store' });
    const d = await r.json();
    d.id = id;
    d.questions.forEach((q) => (q.key = `${id}:${q.id}`));
    deckCache[id] = d;
    return d;
  }
  function deckStats(d) {
    const qs = d.questions;
    const mastered = qs.filter((q) => (st.q[q.key] || {}).streak >= 2).length;
    const seen = qs.filter((q) => st.q[q.key]).length;
    return { total: qs.length, mastered, seen };
  }

  /* ───── 画面：教材一覧 ───── */
  const S = { view: 'home', deck: null, queue: [], i: 0, combo: 0, answered: null, gained: 0, correct: 0, n: 0, retry: new Set(), maxCombo: 0, topic: null };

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
      try { d = await loadDeck(m.id); } catch { continue; }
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
    $$('[data-start]', body).forEach((b) => b.addEventListener('click', () => start(b.dataset.start)));
    $$('[data-topic]', body).forEach((s) => s.addEventListener('change', () => s.value && start(s.dataset.topic, s.value)));
  }

  /* ───── 出題の順番：未挑戦 → 前に間違えた → 久しぶりのもの ───── */
  function pickQueue(d, topic) {
    let qs = d.questions.filter((q) => !topic || q.topic === topic);
    const now = Date.now();
    const pri = (q) => {
      const r = st.q[q.key];
      if (!r) return 0 + Math.random();
      if (r.streak === 0) return 1 + Math.random();
      if (r.streak < 2) return 2 + Math.random();
      return 4 - Math.min(1, (now - r.last) / (14 * 86400000)) + Math.random() * 0.3; // 習得済みは古いものから
    };
    return qs.sort((a, b) => pri(a) - pri(b)).slice(0, SESSION);
  }

  async function start(id, topic) {
    const d = await loadDeck(id);
    Object.assign(S, { view: 'quiz', deck: d, queue: pickQueue(d, topic), i: 0, combo: 0, answered: null, gained: 0, correct: 0, n: 0, retry: new Set(), maxCombo: 0, topic });
    renderQuiz();
  }

  /* ───── 画面：問題 ───── */
  function shuffleChoices(q) {
    if (q._order) return q._order;
    q._order = q.choices.map((_, i) => i).sort(() => Math.random() - 0.5);
    return q._order;
  }

  function renderQuiz() {
    const q = S.queue[S.i];
    const body = $('#study-body');
    if (!q) return renderResult();
    const order = shuffleChoices(q);
    const a = S.answered;
    const isRetry = S.retry.has(q.key) && S.i >= SESSION;
    body.innerHTML = `<div class="quiz">
      <div class="qhead">
        <button class="link" id="q-quit">✕ やめる</button>
        <div class="dots">${S.queue.map((x, i) => `<i class="${i < S.i ? 'done' : i === S.i ? 'now' : ''}"></i>`).join('')}</div>
        <span class="combo ${S.combo >= 2 ? 'on' : ''}">${S.combo >= 2 ? `${S.combo}連続` : ''}</span>
      </div>
      ${q.topic ? `<div class="qtopic">${esc(q.topic)}${isRetry ? ' ・ もう一度' : ''}</div>` : ''}
      <div class="qtext">${esc(q.q)}</div>
      <div class="choices">${order
        .map((ci, k) => {
          let cls = '';
          if (a) {
            if (ci === q.answer) cls = 'right';
            else if (ci === a.pick) cls = 'wrong';
            else cls = 'dim';
          }
          return `<button class="choice ${cls}" data-c="${ci}" ${a ? 'disabled' : ''}><span class="k">${'ABCD'[k]}</span>${esc(q.choices[ci])}</button>`;
        })
        .join('')}</div>
      ${
        a
          ? `<div class="explain ${a.ok ? 'ok' : 'ng'}">
              <div class="verdict">${a.ok ? (a.lucky ? '🎉 正解！ラッキーボーナス' : '◎ 正解') : '△ 惜しい。ここで覚えよう'}<span>+${a.xp} XP</span></div>
              <div class="ex-body">${esc(q.explanation)}</div>
              ${q.source ? `<div class="src">出典：${esc(q.source)}</div>` : ''}
              <button class="btn primary next" id="q-next">${S.i + 1 < S.queue.length ? 'なるほど、次へ' : '結果を見る'}</button>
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

  function addXP(n) {
    const before = levelOf(st.xp).lv;
    st.xp += n;
    S.gained += n;
    const after = levelOf(st.xp).lv;
    if (after > before) {
      setTimeout(() => {
        SND.level();
        confetti(70);
        overlay(`<div class="ov-big">Lv.${after}</div><div>レベルアップ！</div><div class="ov-sub">称号：${titleOf(after)}</div>`, 2600);
      }, 500);
    }
  }

  function answer(q, pick) {
    const ok = pick === q.answer;
    const r = (st.q[q.key] = st.q[q.key] || { seen: 0, right: 0, streak: 0, last: 0 });
    r.seen++;
    r.last = Date.now();
    let xp, lucky = false;
    if (ok) {
      r.right++;
      r.streak++;
      S.combo++;
      S.correct++;
      S.maxCombo = Math.max(S.maxCombo, S.combo);
      xp = 10 + Math.min(S.combo - 1, 5) * 2;
      // ときどき（約15%）XPが3倍。いつ来るか分からないのがポイント
      if (Math.random() < 0.15) { lucky = true; xp *= 3; }
      if (lucky) { SND.lucky(); confetti(40); } else if (S.combo >= 3) SND.combo(S.combo); else SND.ok();
      if (S.combo === 5 || S.combo === 10) setTimeout(() => floatText(`${S.combo}連続正解！`, 'big'), 200);
      floatText(`+${xp}`, lucky ? 'gold' : '');
    } else {
      r.streak = 0;
      S.combo = 0;
      xp = 3; // 解説を読めば学びになるので、間違えても少しもらえる
      SND.ng();
      if (!S.retry.has(q.key)) {
        S.retry.add(q.key);
        S.queue.push(q); // 最後にもう一度
      }
    }
    S.n++;
    const before = st.days[today()] || 0;
    st.days[today()] = before + 1;
    addXP(xp);
    if (before + 1 === DAILY_GOAL) {
      setTimeout(() => {
        SND.goal();
        confetti(60);
        overlay(`<div class="ov-big">🔥 ${streak()}日</div><div>今日の目標達成！</div><div class="ov-sub">${streak() > 1 ? '連続記録を更新中' : '明日も続けると連続記録になります'}</div>`, 2600);
      }, 700);
    }
    save();
    S.answered = { pick, ok, xp, lucky };
    renderPlayer();
    renderQuiz();
  }

  /* ───── 画面：結果 ───── */
  function renderResult() {
    const acc = S.n ? Math.round((S.correct / S.n) * 100) : 0;
    const perfect = S.n && S.correct === S.n;
    if (perfect) { st.xp += 20; S.gained += 20; save(); renderPlayer(); confetti(80); SND.level(); }
    else confetti(30);
    const s = deckStats(S.deck);
    $('#study-body').innerHTML = `<div class="result">
      <div class="r-big">${perfect ? 'パーフェクト！' : acc >= 70 ? 'いい調子！' : 'おつかれさま！'}</div>
      <div class="r-grid">
        <div><b>+${S.gained}</b><span>獲得XP${perfect ? '（全問正解ボーナス+20込み）' : ''}</span></div>
        <div><b>${acc}%</b><span>正答率（${S.correct}/${S.n}）</span></div>
        <div><b>${S.maxCombo}</b><span>最大連続正解</span></div>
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

  /* ───── 起動 ───── */
  load();
  $('#study-sound').addEventListener('click', () => { st.sound = !st.sound; save(); renderPlayer(); if (st.sound) SND.ok(); });
  window.Study = {
    render() {
      renderPlayer();
      if (S.view === 'home') renderHome();
    },
  };
  if (!$('#view-study').hidden) window.Study.render();
})();
