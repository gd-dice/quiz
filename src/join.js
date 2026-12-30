'use strict';
function runStudent(app, code) {
const mem = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };
join();

async function join() {
  const saved = mem.get(`hu:${code}`) || {};
  // Remembers this phone, so a refresh or a dropped signal does not lose any answers.
  const me = { sid: /^[0-9a-f]{32}$/.test(saved.sid) ? saved.sid : uid(), ready: saved.ready || null, answers: saved.answers || {}, fin: !!saved.fin };
  const save = () => mem.set(`hu:${code}`, me);
  save();
  let bus, seal = null, state = null, questions = null, endsAt = 0, at = 0, heard = 0, over = false, screen = '';
  const picked = {}; // chosen but not locked yet

  const banner = h('div', { class: 'offline', role: 'status', hidden: true });
  const main = h('div');
  app.replaceChildren(banner, main);
  main.append(message('Joining the quiz…', 'This takes a few seconds.'));

  // This phone's own key, made fresh each time the page opens.
  const pair = await makeKeys();
  const pub = await publicOf(pair);
  const pid = await pidOf(pub);
  const topic = await room(code);
  const opened = Date.now();

  let order = Promise.resolve();
  const sealed = (k) => (data) => {
    order = order.then(async () => { if (seal) bus.send(`${topic}/host`, { t: 'x', pid, ...await seal.lock({ k, data }) }); }).catch(() => {});
  };
  const link = new Link({ offers: false, signal: sealed('sig'), relay: sealed('msg'), onmessage: receive, onpath: () => sync() });

  const hello = () => { if (!seal && !over) bus.send(`${topic}/host`, { t: 'hi', pid, pub }); };
  bus = new Bus({
    listen: `${topic}/${pid}`,
    onstatus: hello,
    onmessage: async (m) => {
      try {
        if (m.t === 'key' && !seal) {
          if (await codeOf(m.pub) !== code) return; // not the host this code belongs to
          const s = await Seal.make(pair.privateKey, m.pub, code, pid, false);
          if (!seal) { seal = s; sync(); }
        } else if (m.t === 'who') {
          if (link.direct) return;
          seal = null; hello();
        } else if (m.t === 'x' && seal) {
          const { k, data } = await seal.open(m);
          if (k === 'sig') link.onsignal(data);
          else if (k === 'msg') receive(data);
        }
      } catch { /* damaged or forged message */ }
    },
  });
  setInterval(() => {
    hello();
    if (!state && Date.now() - opened > 9000 && screen !== 'waiting') {
      screen = 'waiting';
      main.replaceChildren(message('Still looking for the quiz', bus.count ? 'Your teacher may not have opened it yet. This page joins by itself when they do.' : 'This phone cannot reach the internet. Check your mobile data.',
        h('p', { class: 'muted' }, `Code ${showCode(code)}`), h('a', { href: '#join' }, 'Enter a different code')));
    }
  }, 2000);
  addEventListener('pagehide', () => { if (!link.direct) sealed('bye')(null); });
  if (window.HU_BROKERS) window.__link = link;

  const send = (m) => link.send({ ...m, sid: me.sid, v: state?.v, hasQuiz: !!questions });

  let lastSync = 0;
  /** Every few seconds: check in, and resend anything the host has not confirmed. */
  function sync() {
    if (over || (!seal && !link.direct)) return;
    lastSync = Date.now();
    send({ t: 'sync' });
    if (!state) return;
    if (me.ready && !state.ready) send({ t: 'ready', profile: me.ready });
    for (const [q, o] of Object.entries(me.answers)) if (state.phase !== 'lobby' && !(q in state.answers)) send({ t: 'ans', q, o });
    if (me.fin && !state.done && state.phase === 'live') send({ t: 'fin' });
  }
  // Less often through the shared message services, which are free and public.
  setInterval(() => { if (link.direct || Date.now() - lastSync > 5500) sync(); }, 3000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

  function receive(m) {
    heard = Date.now();
    banner.hidden = true;
    if (m.t === 'closed') { over = true; if (!state?.result) main.replaceChildren(message('This quiz has closed', 'You can close this page.')); return; }
    if (m.t === 'tick') { if (state && m.v === state.v) endsAt = Date.now() + m.left; return; }
    if (m.t !== 'state' || (state && m.v < state.v)) return;
    const first = !state;
    state = m;
    if (m.questions) questions = m.questions;
    endsAt = Date.now() + m.left;
    if (m.phase === 'live') for (const [q, o] of Object.entries(m.answers)) me.answers[q] = o;
    save();
    if (first) sync();
    if (m.phase === 'live' && screen !== 'quiz' && questions) at = Math.max(0, questions.findIndex((q) => !(q.id in me.answers)));
    render();
  }

  setInterval(() => {
    if (over) return;
    const lost = state && Date.now() - heard > 15000;
    banner.hidden = !lost;
    if (lost) banner.textContent = 'Reconnecting… Keep this page open. Your answers are saved on this phone.';
    if (screen === 'quiz' || screen === 'done') {
      drawClock();
      if (screen === 'quiz' && endsAt - Date.now() <= 0) render();
    }
  }, 250);

  /* ---------- screens ---------- */
  function message(title, ...lines) {
    return h('div', { class: 'phone stack' }, h('h1', null, title), lines.map((l) => (typeof l === 'string' ? h('p', null, l) : l)));
  }

  function render() {
    if (!state) return;
    const next = state.removed ? 'removed'
      : state.phase === 'ended' ? 'ended'
      : !state.ready && !me.ready ? 'form'
      : state.phase === 'lobby' || !questions ? 'wait'
      : endsAt - Date.now() <= 0 ? 'timeup'
      : me.fin ? 'done' : 'quiz';
    const same = next === screen;
    // Never redraw a form while someone is typing in it.
    if (same && ['form', 'timeup', 'removed'].includes(next)) return;
    screen = next;
    if (!same) scrollTo(0, 0);
    if (next === 'quiz') { keepAwake(); drawQuiz(); return; }
    main.replaceChildren(...{
      removed: () => [message('You were removed from this quiz', 'If this is a mistake, talk to your teacher.')],
      form: () => [form()],
      wait: () => [message(`You’re ready, ${state.name || me.ready[state.fields[0].id]}`,
        state.phase === 'lobby' ? 'The quiz opens here when your teacher starts it. Keep this page open.' : 'Opening the quiz…',
        h('p', { class: 'muted' }, `${state.count} ${state.count === 1 ? 'question' : 'questions'}, ${state.minutes} ${state.minutes === 1 ? 'minute' : 'minutes'}`))],
      timeup: () => [message('Time’s up', 'Collecting the last answers…')],
      done: () => [head(), message('Your answers are in', state.count === Object.keys(me.answers).length ? 'You answered every question.' : `You answered ${Object.keys(me.answers).length} of ${state.count} questions.`, 'Results come when the quiz ends for everyone.')],
      ended: () => [ended()],
    }[next]());
    drawClock();
  }

  function ended() {
    if (!state.ready) return message('This quiz has ended', 'Ask your teacher if you should have taken part.');
    const r = state.result;
    if (!r) return message('The quiz has ended', 'Your teacher has your answers.');
    return h('div', { class: 'phone stack' }, h('h1', null, `Thanks for playing, ${state.name}`),
      h('div', { class: 'scorewell' }, h('p', { class: 'result' }, r.correct, h('small', null, `of ${state.count} correct`))),
      h('p', { style: 'font-size:1.3rem;text-align:center' }, `You placed ${r.rank} of ${r.of}.`));
  }

  function form() {
    const inputs = state.fields.map((f, i) => h('input', {
      type: f.type, required: f.required, maxlength: 200, 'data-f': f.id,
      autocomplete: i === 0 ? 'name' : f.type === 'email' ? 'email' : f.type === 'tel' ? 'tel' : 'off',
      ...(f.type === 'tel' ? { pattern: '[+0-9 ()\\-]{7,20}', title: 'Digits only, for example 98765 43210' } : {}),
    }));
    return h('div', { class: 'phone stack' }, h('h1', null, state.title), h('p', null, 'Fill in your details to join.'),
      h('form', { onsubmit: (e) => {
        e.preventDefault();
        for (const x of inputs) {
          x.value = x.value.trim();
          if (!x.checkValidity()) { x.reportValidity(); return; }
        }
        me.ready = Object.fromEntries(inputs.map((x) => [x.dataset.f, x.value]));
        save(); sync(); render();
      } },
      inputs.map((x, i) => h('label', { class: 'field' }, h('span', null, state.fields[i].label, !state.fields[i].required && ' (optional)'), x)),
      h('button', { class: 'primary big' }, 'I’m ready'),
      h('p', { class: 'muted' }, 'Only the person running this quiz receives your details.')));
  }

  let timer;
  function head() {
    timer = dial();
    return h('header', { class: 'quizhead' }, h('div', { class: 'title' }, state.title), timer.el);
  }
  function drawClock() { if (timer && state) timer.set(endsAt - Date.now(), state.total); }

  function drawQuiz() {
    const q = questions[at];
    const locked = q.id in me.answers;
    const answered = questions.filter((x) => x.id in me.answers).length;
    const all = answered === questions.length;
    const lock = h('button', { class: 'primary', type: 'button', disabled: picked[q.id] == null, onclick: () => {
      me.answers[q.id] = picked[q.id];
      save(); sync();
      step(1, true);
    } }, 'Lock answer');
    const finishBtn = h('button', { class: all ? 'primary' : '', type: 'button', onclick: () => {
      if (!all && !finishBtn.dataset.sure) { finishBtn.dataset.sure = 1; finishBtn.textContent = `Finish with ${questions.length - answered} unanswered?`; return; }
      me.fin = true; save(); sync(); render();
    } }, 'Finish quiz');

    const focusId = document.activeElement?.dataset?.k;
    main.replaceChildren(head(), h('div', { class: 'phone' },
      h('p', { class: 'muted', style: 'margin-bottom:.4rem' }, `Question ${at + 1} of ${questions.length}`),
      h('fieldset', { class: locked ? 'locked' : '' }, h('legend', { class: 'ask' }, q.text),
        q.options.map((o, i) => h('label', { class: 'answer' },
          h('input', { type: 'radio', name: `q-${q.id}`, 'data-k': `${q.id}-${o.o}`, disabled: locked, checked: (locked ? me.answers[q.id] : picked[q.id]) === o.o, onchange: () => { picked[q.id] = o.o; lock.disabled = false; } }),
          h('span', { class: 'bubble' }, 'ABCDEF'[i]), h('span', null, o.text)))),
      h('div', { class: 'actions' },
        locked ? (!all && h('button', { class: 'primary', type: 'button', onclick: () => step(1, true) }, 'Next question'))
          : [questions.length - answered > 1 && h('button', { type: 'button', onclick: () => step(1, true) }, 'Skip'), lock]),
      h('p', { class: 'muted', style: 'margin-top:.7rem' }, locked ? 'Answer locked.' : 'You can’t change an answer once it is locked.'),
      h('nav', { class: 'jump', 'aria-label': 'Questions' }, questions.map((x, i) => h('button', {
        type: 'button', class: x.id in me.answers ? 'on' : '', 'aria-current': i === at ? 'true' : null,
        'aria-label': `Question ${i + 1}${x.id in me.answers ? ', answered' : ''}`, onclick: () => { at = i; drawQuiz(); scrollTo(0, 0); },
      }, i + 1))),
      h('div', { class: 'actions' }, finishBtn)));
    drawClock();
    if (focusId) main.querySelector(`[data-k="${CSS.escape(focusId)}"]`)?.focus({ preventScroll: true });
  }
  /** Moves on, to the next unanswered question when there is one. */
  function step(by, unanswered) {
    const n = questions.length;
    for (let i = 1; i <= n; i++) {
      const j = (at + by * i + n) % n;
      if (!unanswered || !(questions[j].id in me.answers)) { at = j; break; }
    }
    drawQuiz(); scrollTo(0, 0);
  }

  let awake = false;
  function keepAwake() {
    if (awake || !navigator.wakeLock) return;
    awake = true;
    navigator.wakeLock.request('screen').then((l) => l.addEventListener('release', () => { awake = false; })).catch(() => { awake = false; });
  }
}
}

function askCode(app, wrong) {
  const input = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 14, required: true, class: 'codebox', placeholder: 'XXXXX-XXXXX' });
  const error = h('p', { class: 'error', role: 'alert' }, wrong && 'That code is not complete. It has 10 letters and numbers.');
  app.replaceChildren(h('div', { class: 'phone stack' }, h('h1', null, 'Join the quiz'),
    h('form', { onsubmit: (e) => {
      e.preventDefault();
      const c = readCode(input.value);
      if (c) location.hash = c; else error.textContent = 'That code is not complete. It has 10 letters and numbers.';
    } }, h('label', { class: 'field' }, h('span', null, 'Enter the code from the screen'), input), error, h('button', { class: 'primary big' }, 'Join'))));
}
