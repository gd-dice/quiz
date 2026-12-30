'use strict';
function runHost(app) {
const LETTERS = 'ABCDEF';
const GRACE_MS = 2500; // answers already on their way when time runs out still count

/* ---------- saved data (this browser only) ---------- */
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const store = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; }
};

const newQuestion = () => ({ id: uid().slice(0, 8), text: '', options: ['', '', '', ''], answer: null });
const newQuiz = () => ({
  id: uid(), title: '', minutes: 10, shuffleQ: false, shuffleO: false, showScore: true,
  fields: [
    { id: 'name', label: 'Name', type: 'text', required: true },
    { id: 'email', label: 'Email ID', type: 'email', required: true },
    { id: 'phone', label: 'Phone', type: 'tel', required: true },
  ],
  questions: [newQuestion()],
});
const sample = () => ({
  ...newQuiz(), title: 'Design basics (example)', minutes: 5,
  questions: [
    ['Which colours are the primaries of light on a screen?', ['Red, yellow, blue', 'Red, green, blue', 'Cyan, magenta, yellow', 'Orange, green, violet'], 1],
    ['What is kerning?', ['Space between lines', 'Thickness of a letter', 'Space between two letters', 'Slant of a letter'], 2],
    ['Which file type keeps a logo sharp at any size?', ['JPG', 'PNG', 'GIF', 'SVG'], 3],
    ['Two colours opposite each other on the colour wheel are called', ['Analogous', 'Complementary', 'Monochrome', 'Neutral'], 1],
    ['Print artwork is usually prepared in RGB.', ['True', 'False'], 1],
  ].map(([text, options, answer]) => ({ id: uid().slice(0, 8), text, options, answer })),
});

let quizzes = load('hu:quizzes', null);
if (!quizzes) { quizzes = [sample()]; store('hu:quizzes', quizzes); }
const saveQuizzes = () => store('hu:quizzes', quizzes);

/* ---------- small helpers ---------- */
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const show = (...nodes) => { app.replaceChildren(...nodes); scrollTo(0, 0); };

/** A button that asks for a second press instead of opening a dialog. */
function confirmButton(label, sure, action, cls = '') {
  let armed;
  const b = h('button', { type: 'button', class: cls, onclick: () => {
    if (armed) { clearTimeout(armed); armed = null; b.textContent = label; action(); return; }
    b.textContent = sure;
    armed = setTimeout(() => { armed = null; b.textContent = label; }, 4000);
  } }, label);
  return b;
}
function download(name, type, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const slug = (s) => s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'quiz';

function problems(quiz) {
  const out = [];
  if (!quiz.title.trim()) out.push('Give the quiz a title.');
  if (!(quiz.minutes >= 1 && quiz.minutes <= 300)) out.push('Set the time to between 1 and 300 minutes.');
  if (!quiz.questions.length) out.push('Add at least one question.');
  quiz.questions.forEach((q, i) => {
    if (!q.text.trim()) out.push(`Question ${i + 1} has no text.`);
    if (q.options.filter((o) => o.trim()).length < 2) out.push(`Question ${i + 1} needs at least two options.`);
    else if (q.answer == null || !(q.options[q.answer] || '').trim()) out.push(`Mark the correct option for question ${i + 1}.`);
  });
  if (quiz.fields.some((f) => !f.label.trim())) out.push('Every student detail needs a label.');
  return out;
}

/* ---------- quiz list ---------- */
function library(message) {
  const file = h('input', { type: 'file', accept: '.json', hidden: true, onchange: async () => {
    try {
      const q = cleanQuiz(JSON.parse(await file.files[0].text()));
      quizzes.unshift(q); saveQuizzes(); library(`Added “${q.title}”.`);
    } catch { library('That file is not a quiz saved from Hands Up.'); }
  } });
  show(h('div', { class: 'page stack' },
    h('div', { class: 'row spread' }, h('h1', null, 'Your quizzes'),
      h('div', { class: 'row' },
        h('button', { type: 'button', onclick: () => file.click() }, 'Open a quiz file'), file,
        h('button', { class: 'primary', type: 'button', onclick: () => editor(newQuiz(), true) }, 'Create a quiz'))),
    message && h('p', { class: 'notice', role: 'status' }, message),
    !isPublic() && h('p', { class: 'notice' }, 'You are trying a copy on your own computer. You can write quizzes here, but students can only join once this page is on GitHub Pages.'),
    quizzes.length
      ? h('ul', { class: 'sheet' }, quizzes.map((q) => h('li', { class: 'quizrow' },
        h('div', { class: 'name' }, h('strong', null, q.title || 'Untitled quiz'),
          h('span', { class: 'muted' }, `${plural(q.questions.length, 'question')}, ${plural(q.minutes, 'minute')}`)),
        h('button', { class: 'primary', type: 'button', onclick: () => {
          if (problems(q).length) editor(q, false, true); else goLive(q);
        } }, 'Go live'),
        h('button', { type: 'button', onclick: () => editor(q) }, 'Edit'),
        h('button', { class: 'quiet', type: 'button', onclick: () => download(`${slug(q.title)}.json`, 'application/json', JSON.stringify(q, null, 2)) }, 'Save to file'),
        confirmButton('Delete', 'Press again to delete', () => { quizzes = quizzes.filter((x) => x !== q); saveQuizzes(); library(); }, 'quiet'))))
      : h('p', null, 'No quizzes yet. Create one, or open a quiz file you saved earlier.'),
    h('p', { class: 'muted' }, 'Quizzes are saved in this browser. Use “Save to file” to move one to another computer.'),
    connectionCheck(),
    h('p', null, h('a', { href: '#join' }, 'Student with a code? Join a quiz'))));
}

/** Sends a test message to itself through each service, to try a network before class. */
function connectionCheck() {
  const out = h('span', { role: 'status' });
  const btn = h('button', { type: 'button', onclick: async () => {
    btn.disabled = true; out.textContent = 'Checking…';
    let back = false;
    const t = `hands-up/check-${uid()}`;
    const b = new Bus({ listen: t, onstatus: () => {}, onmessage: () => { back = true; } });
    for (let i = 0; i < 8 && !(back && b.count === BROKERS.length); i++) { await new Promise((ok) => setTimeout(ok, 1000)); b.send(t, { t: 'check' }); }
    await new Promise((ok) => setTimeout(ok, 400));
    out.textContent = back ? `Ready. This network reaches ${b.count} of ${BROKERS.length} connection services, and one is enough.`
      : 'This network blocks the quiz. Try another one, such as your phone’s hotspot.';
    b.close(); btn.disabled = false;
  } }, 'Check connection');
  return h('div', { class: 'row' }, btn, out);
}

function cleanQuiz(q) {
  const str = (s) => String(s ?? '').slice(0, 2000);
  if (!Array.isArray(q.questions)) throw new Error('not a quiz');
  const base = newQuiz();
  return {
    ...base, title: str(q.title), minutes: Number(q.minutes) || 10,
    shuffleQ: !!q.shuffleQ, shuffleO: !!q.shuffleO, showScore: q.showScore !== false,
    fields: Array.isArray(q.fields) && q.fields.length
      ? q.fields.map((f, i) => ({ id: i ? uid().slice(0, 8) : 'name', label: str(f.label), type: ['text', 'email', 'tel'].includes(f.type) ? f.type : 'text', required: !i || !!f.required }))
      : base.fields,
    questions: q.questions.map((x) => ({ id: uid().slice(0, 8), text: str(x.text), options: x.options.map(str).slice(0, 6), answer: Number.isInteger(x.answer) ? x.answer : null })),
  };
}

/* ---------- quiz editor ---------- */
function editor(original, isNew = false, check = false) {
  const quiz = structuredClone(original);
  const errors = h('div', { role: 'alert' });
  const list = h('ol', { class: 'sheet' });
  const fields = h('div', { class: 'sheet' });

  const commit = () => {
    // Drop blank options, keeping the correct one pointed at the same text.
    for (const q of quiz.questions) {
      const right = q.answer;
      q.answer = null;
      q.options = q.options.filter((o, i) => {
        if (!o.trim()) return false;
        if (i === right) q.answer = q.options.slice(0, i).filter((x) => x.trim()).length;
        return true;
      });
      while (q.options.length < 2) q.options.push('');
    }
    const i = quizzes.findIndex((x) => x.id === quiz.id);
    if (i < 0) quizzes.unshift(quiz); else quizzes[i] = quiz;
    return saveQuizzes();
  };
  const showErrors = () => {
    const p = problems(quiz);
    errors.replaceChildren(...(p.length ? [h('div', { class: 'notice' }, h('p', { class: 'error' }, 'Before you go live:'), h('ul', null, p.map((x) => h('li', null, x))))] : []));
    if (p.length) errors.scrollIntoView({ block: 'center' });
    return p.length > 0;
  };

  const drawFields = () => fields.replaceChildren(...quiz.fields.map((f, i) => h('div', { class: 'fieldrow' },
    h('input', { type: 'text', value: f.label, maxlength: 60, 'aria-label': 'Detail to ask for', placeholder: 'For example, Roll number', oninput: (e) => { f.label = e.target.value; } }),
    h('select', { 'aria-label': 'Type of detail', disabled: i === 0, onchange: (e) => { f.type = e.target.value; } },
      [['text', 'Text'], ['email', 'Email'], ['tel', 'Phone']].map(([v, t]) => h('option', { value: v, selected: f.type === v }, t))),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.required, disabled: i === 0, onchange: (e) => { f.required = e.target.checked; } }), 'Required'),
    i === 0 ? h('span', { class: 'muted' }, 'Leaderboard')
      : h('button', { class: 'quiet', type: 'button', onclick: () => { quiz.fields.splice(i, 1); drawFields(); } }, 'Remove'))));

  const drawQuestions = (focus) => {
    list.replaceChildren(...quiz.questions.map((q, i) => h('li', { class: 'question' },
      h('span', { class: 'num' }, i + 1),
      h('div', null,
        h('textarea', { rows: 2, maxlength: 1000, 'aria-label': `Question ${i + 1}`, placeholder: 'Type the question', value: q.text, oninput: (e) => { q.text = e.target.value; } }),
        q.options.map((o, j) => h('div', { class: 'opt' },
          h('label', { class: 'pick', title: 'Mark as correct' },
            h('input', { type: 'radio', name: `right-${q.id}`, checked: q.answer === j, 'aria-label': `Option ${LETTERS[j]} is correct`, onchange: () => { q.answer = j; } }),
            h('span', { class: 'bubble' }, LETTERS[j])),
          h('input', { type: 'text', maxlength: 300, value: o, 'aria-label': `Question ${i + 1}, option ${LETTERS[j]}`, placeholder: `Option ${LETTERS[j]}`, oninput: (e) => { q.options[j] = e.target.value; } }),
          q.options.length > 2 && h('button', { class: 'quiet', type: 'button', 'aria-label': `Remove option ${LETTERS[j]}`, onclick: () => {
            q.options.splice(j, 1);
            if (q.answer === j) q.answer = null; else if (q.answer > j) q.answer--;
            drawQuestions();
          } }, 'Remove'))),
        h('div', { class: 'row', style: 'margin-top:.6rem' },
          q.options.length < 6 && h('button', { class: 'quiet', type: 'button', onclick: () => { q.options.push(''); drawQuestions(); } }, 'Add option'),
          h('button', { class: 'quiet push', type: 'button', disabled: i === 0, onclick: () => { quiz.questions.splice(i - 1, 0, quiz.questions.splice(i, 1)[0]); drawQuestions(); } }, 'Move up'),
          confirmButton('Delete question', 'Press again to delete', () => { quiz.questions.splice(i, 1); drawQuestions(); }, 'quiet'))))));
    if (focus) list.lastElementChild.querySelector('textarea').focus();
  };

  const paste = pasteDialog((qs) => {
    if (quiz.questions.length === 1 && !quiz.questions[0].text.trim()) quiz.questions = [];
    quiz.questions.push(...qs);
    drawQuestions();
  });

  drawFields(); drawQuestions();
  const toggle = (key, label) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: quiz[key], onchange: (e) => { quiz[key] = e.target.checked; } }), label);

  show(h('div', { class: 'page stack' },
    h('h1', null, isNew ? 'New quiz' : 'Edit quiz'), errors,
    h('div', { class: 'settings' },
      h('label', { class: 'field' }, h('span', null, 'Title'), h('input', { type: 'text', maxlength: 120, value: quiz.title, placeholder: 'For example, Typography week 3', oninput: (e) => { quiz.title = e.target.value; } })),
      h('label', { class: 'field minutes' }, h('span', null, 'Minutes for the whole quiz'), h('input', { type: 'number', min: 1, max: 300, value: quiz.minutes, oninput: (e) => { quiz.minutes = Number(e.target.value); } }))),
    h('div', null, toggle('shuffleQ', 'Give each student the questions in a different order'), toggle('shuffleO', 'Shuffle the options for each student'), toggle('showScore', 'Show students their score and rank when the quiz ends')),
    h('h2', null, 'Details to ask each student'), fields,
    h('button', { type: 'button', onclick: () => { quiz.fields.push({ id: uid().slice(0, 8), label: '', type: 'text', required: false }); drawFields(); fields.lastElementChild.querySelector('input').focus(); } }, 'Add a detail'),
    h('div', { class: 'row spread' }, h('div', null, h('h2', null, 'Questions'), h('p', { class: 'muted' }, 'Tap a letter to mark the correct option.')),
      h('button', { type: 'button', onclick: () => paste.showModal() }, 'Paste many questions')),
    list,
    h('button', { type: 'button', onclick: () => { quiz.questions.push(newQuestion()); drawQuestions(true); } }, 'Add question'), paste),
  h('div', { class: 'bar' }, h('div', { class: 'row' },
    h('button', { class: 'primary', type: 'button', onclick: () => { if (commit()) library('Quiz saved.'); else library('This browser is out of storage, so the quiz was not saved.'); } }, 'Save quiz'),
    h('button', { type: 'button', onclick: () => { if (showErrors()) return; commit(); goLive(quiz); } }, 'Save and go live'),
    confirmButton('Discard changes', 'Press again to discard', () => library(), 'quiet push'))));
  if (check) showErrors();
}

/** Questions separated by blank lines; options start with A) or a dash; * marks the correct one. */
function parseQuestions(text) {
  const out = [];
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const q = { id: uid().slice(0, 8), text: '', options: [], answer: null };
    for (const line of block.split('\n').map((l) => l.trim()).filter(Boolean)) {
      const key = line.match(/^(?:correct\s+)?answer\s*[:\-]\s*\(?([A-F])\b/i);
      const opt = line.match(/^(\*?)\s*(?:\(?[A-Fa-f][).:]|[-•])\s*(\*?)\s*(.+?)\s*(\*?)$/);
      if (key) q.answer = LETTERS.indexOf(key[1].toUpperCase());
      else if (opt && q.text && q.options.length < 6) {
        if (opt[1] || opt[2] || opt[4]) q.answer = q.options.length;
        q.options.push(opt[3]);
      } else if (!q.options.length) q.text += (q.text ? '\n' : '') + line.replace(/^(?:Q\s*)?\d+\s*[).:]\s*/i, '');
    }
    if (q.answer >= q.options.length) q.answer = null;
    if (q.text && q.options.length >= 2) out.push(q);
  }
  return out;
}
function pasteDialog(add) {
  const box = h('textarea', { rows: 12, 'aria-label': 'Questions to add', placeholder: 'What is kerning?\nA) Space between lines\n*B) Space between two letters\n\nWhich file type keeps a logo sharp?\nA) JPG\nB) SVG\nAnswer: B' });
  const msg = h('p', { class: 'error', role: 'alert' });
  const d = h('dialog', { class: 'stack' }, h('h2', null, 'Paste many questions'),
    h('p', null, 'Leave an empty line between questions. Put * before the correct option, or add a line such as “Answer: B”.'), box, msg,
    h('div', { class: 'row' },
      h('button', { class: 'primary', type: 'button', onclick: () => {
        const qs = parseQuestions(box.value);
        if (!qs.length) { msg.textContent = 'No questions found. Each one needs its text and at least two options.'; return; }
        add(qs); box.value = msg.textContent = ''; d.close();
      } }, 'Add questions'),
      h('button', { type: 'button', onclick: () => d.close() }, 'Cancel')));
  return d;
}

/* ---------- live session ---------- */
/* S is saved after every change, so refreshing or reopening this page picks the quiz up again. */
let S = load('hu:session', null);
let bus, topic, version = Date.now(), saveTimer, ticker, storageFailed = false;
const links = new Map();   // pid -> { link, seal, sid, heard }
const tabs = 'BroadcastChannel' in window ? new BroadcastChannel('hands-up') : null;

const saveSession = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSession, 250);
};
const flushSession = () => {
  if (!S) return;
  const ok = store('hu:session', S);
  if (!ok && !storageFailed) { storageFailed = true; redraw(); }
};
addEventListener('pagehide', flushSession);

async function goLive(quiz) {
  S = { keys: null, code: null, quiz: structuredClone(quiz), phase: 'lobby', endAt: 0, startedAt: 0, students: {}, downloaded: false };
  flushSession();
  await openSession();
}

async function openSession() {
  draw();
  if (!S.code) {
    const pair = await makeKeys();
    S.keys = { priv: await crypto.subtle.exportKey('jwk', pair.privateKey), pub: await publicOf(pair) };
    S.code = await codeOf(S.keys.pub);
    flushSession();
  }
  const priv = await crypto.subtle.importKey('jwk', S.keys.priv, CURVE, false, ['deriveBits']);
  topic = await room(S.code);
  tabs?.postMessage(S.code); // another tab running this quiz steps aside
  clearInterval(ticker);
  ticker = setInterval(tick, 250);
  bus = new Bus({ listen: `${topic}/host`, onstatus: redraw, onmessage: (m) => fromPhone(m, priv) });
  draw();
}
tabs?.addEventListener('message', (e) => {
  if (!S || e.data !== S.code) return;
  closeLinks(); S = null;
  show(h('div', { class: 'page stack' }, h('h1', null, 'This quiz is open in another tab'), h('p', null, 'Carry on there, or take over here.'),
    h('div', null, h('button', { class: 'primary', type: 'button', onclick: () => location.reload() }, 'Take over here'))));
});

const toPhone = (pid, m) => bus?.send(`${topic}/${pid}`, m);
async function fromPhone(m, priv) {
  if (!S || typeof m.pid !== 'string' || !/^[0-9a-f]{32}$/.test(m.pid)) return;
  let l = links.get(m.pid);
  try {
    if (m.t === 'hi') {
      if (!l) {
        if (links.size >= 400 || await pidOf(m.pub) !== m.pid) return;
        const seal = await Seal.make(priv, m.pub, S.code, m.pid, true);
        if (!S || links.has(m.pid)) return;
        l = { sid: null, seal, heard: Date.now(), order: Promise.resolve() };
        links.set(m.pid, l);
      }
      toPhone(m.pid, { t: 'key', pub: S.keys.pub });
    } else if (m.t === 'x') {
      if (!l) { toPhone(m.pid, { t: 'who' }); return; } // this page was refreshed, so ask for a new hello
      const { k, data } = await l.seal.open(m);
      if (links.get(m.pid) !== l) return;
      l.heard = Date.now();
      if (!l.link) addLink(m.pid, l); // starts once the phone has proved it holds its key
      if (k === 'sig') l.link.onsignal(data);
      else if (k === 'msg') onStudent(m.pid, data);
      else if (k === 'bye') forget(m.pid, l);
    }
  } catch { /* damaged or forged message */ }
}
function addLink(pid, l) {
  const sealed = (k) => (data) => {
    // One at a time, so messages leave in the order they were written.
    l.order = l.order.then(async () => toPhone(pid, { t: 'x', ...await l.seal.lock({ k, data }) })).catch(() => {});
  };
  l.link = new Link({
    offers: true, signal: sealed('sig'), relay: sealed('msg'),
    onmessage: (m) => { l.heard = Date.now(); onStudent(pid, m); },
    onpath: redraw,
  });
  redraw();
}
function forget(pid, l) { l.link?.close(); links.delete(pid); redraw(); }
// A closed or sleeping phone goes quiet. It says hello again by itself when it comes back.
setInterval(() => {
  for (const [pid, l] of links) if (!l.link?.direct && Date.now() - l.heard > 20000) forget(pid, l);
}, 2000);
function closeLinks() {
  clearInterval(ticker);
  bus?.close(); bus = null;
  for (const l of links.values()) l.link?.close();
  links.clear();
}

const ended = () => S.phase === 'ended';
const accepting = () => S.phase === 'live' || (ended() && Date.now() < S.endAt + GRACE_MS);
const touch = (st) => { st.v = ++version; };
const touchAll = () => Object.values(S.students).forEach(touch);

function onStudent(pid, m) {
  const l = links.get(pid);
  if (!S || !l || !m || typeof m.sid !== 'string' || !/^[0-9a-f]{32}$/.test(m.sid)) return;
  l.sid = m.sid;
  let st = Object.hasOwn(S.students, m.sid) ? S.students[m.sid] : null;
  if (!st) {
    st = S.students[m.sid] = { profile: null, answers: {}, done: false, removed: false, v: ++version };
    saveSession(); redraw();
  }
  let changed = false;
  if (!st.removed) {
    if (m.t === 'ready' && !st.profile && !ended()) {
      const p = cleanProfile(m.profile);
      if (p) { st.profile = p; st.readyAt = Date.now(); changed = true; }
    } else if (m.t === 'ans' && st.profile && accepting() && !Object.hasOwn(st.answers, m.q)) {
      const q = S.quiz.questions.find((x) => x.id === m.q);
      if (q && Number.isInteger(m.o) && m.o >= 0 && m.o < q.options.length) { st.answers[q.id] = { o: m.o, at: Date.now() }; changed = true; }
    } else if (m.t === 'fin' && st.profile && S.phase === 'live' && !st.done) { st.done = true; changed = true; }
  }
  if (changed) {
    if (ended()) touchAll(); else touch(st); // a last-second answer can move everyone's rank
    saveSession(); redraw();
  }
  if (changed || m.v !== st.v) l.link.send(stateFor(m.sid, st, !m.hasQuiz));
  else l.link.send({ t: 'tick', v: st.v, left: S.endAt - Date.now() });
}

function cleanProfile(p) {
  if (!p || typeof p !== 'object') return null;
  const out = {};
  for (const f of S.quiz.fields) {
    const v = typeof p[f.id] === 'string' ? p[f.id].replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    if (f.required && !v) return null;
    out[f.id] = v;
  }
  return out;
}

/** Same student, same order every time, even after a refresh. */
function seededOrder(n, seed) {
  let x = 2166136261;
  for (const c of seed) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
  const rand = () => { x = Math.imul(x ^ (x >>> 15), 2246822519) + 0x6d2b79f5 | 0; return ((x ^ (x >>> 13)) >>> 0) / 4294967296; };
  const a = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function stateFor(sid, st, withQuiz) {
  const { quiz } = S;
  const s = {
    t: 'state', v: st.v, phase: S.phase, title: quiz.title, count: quiz.questions.length, minutes: quiz.minutes,
    fields: quiz.fields, ready: !!st.profile, name: st.profile?.[quiz.fields[0].id], removed: st.removed, done: st.done,
    left: S.endAt - Date.now(), total: S.endAt - S.startedAt,
    answers: Object.fromEntries(Object.entries(st.answers).map(([k, a]) => [k, a.o])),
  };
  if (S.phase === 'live' && st.profile && !st.removed && withQuiz) {
    // The correct answers are never sent to a phone.
    const qs = quiz.shuffleQ ? seededOrder(quiz.questions.length, sid).map((i) => quiz.questions[i]) : quiz.questions;
    s.questions = qs.map((q) => ({
      id: q.id, text: q.text,
      options: (quiz.shuffleO ? seededOrder(q.options.length, sid + q.id) : [...q.options.keys()]).map((o) => ({ o, text: q.options[o] })),
    }));
  }
  if (ended() && st.profile && quiz.showScore) {
    const rows = ranking();
    const i = rows.findIndex((r) => r.sid === sid);
    if (i >= 0) s.result = { correct: rows[i].correct, rank: i + 1, of: rows.length };
  }
  return s;
}
function push(sid) {
  for (const l of links.values()) if (l.sid === sid && l.link) l.link.send(stateFor(sid, S.students[sid], true));
}
const pushAll = () => { touchAll(); Object.keys(S.students).forEach(push); };

/** Most correct first; a tie goes to whoever got their last correct answer in sooner. */
function ranking() {
  const { questions } = S.quiz;
  return Object.entries(S.students).filter(([, s]) => s.profile && !s.removed).map(([sid, st]) => {
    let correct = 0, last = 0;
    const marks = questions.map((q) => {
      const a = st.answers[q.id];
      if (!a) return null;
      if (a.o !== q.answer) return false;
      correct++; last = Math.max(last, a.at);
      return true;
    });
    return { sid, st, name: st.profile[S.quiz.fields[0].id], correct, last, marks };
  }).sort((a, b) => b.correct - a.correct || a.last - b.last || a.name.localeCompare(b.name));
}

const online = (sid) => [...links.values()].some((l) => l.sid === sid);
function headcount() {
  const all = Object.entries(S.students).filter(([, s]) => !s.removed);
  const ready = all.filter(([, s]) => s.profile);
  // Phones that opened the page but have not pressed "I'm ready" yet
  const waiting = all.filter(([sid, s]) => !s.profile && online(sid)).length;
  return { ready, waiting };
}

function start() {
  S.phase = 'live';
  S.startedAt = Date.now();
  S.endAt = S.startedAt + S.quiz.minutes * 60000;
  pushAll(); flushSession(); draw();
}
function finish() {
  S.phase = 'ended';
  S.endAt = Math.min(S.endAt, Date.now());
  pushAll(); flushSession(); draw();
}
function tick() {
  if (!S) return;
  if (S.phase === 'live' && Date.now() >= S.endAt) finish();
  drawClock();
}
function leave() {
  // Let phones know it is over before the connections close.
  for (const l of links.values()) l.link?.send({ t: 'closed' });
  setTimeout(() => { closeLinks(); S = null; localStorage.removeItem('hu:session'); library(); }, 500);
}

/* ---------- live screens ---------- */
let queued = false;
let view = {};
function redraw() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (S) paint(); }); } }
function draw() {
  view = {};
  if (S.phase === 'lobby') drawLobby(); else drawBoard();
  paint();
}
function paint() {
  if (!view.paint) return;
  if (view.warn) {
    const text = storageFailed ? 'This browser is out of storage. Do not refresh or close this page, or results will be lost.'
      : bus && !bus.count && Date.now() - bus.since > 8000 ? 'New students cannot join right now. Check this computer’s internet connection. This page keeps trying, and students already connected directly can carry on.' : '';
    view.warn.hidden = !text; view.warn.textContent = text;
  }
  view.paint();
}

/** The address of this page, without any code on the end. */
const joinBase = () => location.href.split('#')[0].split('?')[0].replace(/index\.html$/, '');
const isPublic = () => location.protocol === 'https:' || !!window.HU_BROKERS;
function drawLobby() {
  const warn = h('p', { class: 'notice', role: 'status', hidden: true });
  if (!S.code) {
    show(h('div', { class: 'page stack' }, h('h1', null, 'Opening the room…'), warn));
    view = { warn, paint() {} };
    return;
  }
  const qr = h('div', { class: 'qr' });
  const code = qrcode(0, 'M'); code.addData(`${joinBase()}#${S.code}`); code.make();
  qr.innerHTML = code.createSvgTag({ cellSize: 8, margin: 32, scalable: true, title: { id: 'qr', text: 'QR code to join' } });
  const wire = h('p', { class: 'muted', role: 'status' });
  const count = h('h2', { role: 'status', style: 'font-size:2rem' });
  const sub = h('p', { class: 'muted', style: 'font-size:1.15rem' });
  const names = h('ul', { class: 'names' });
  const startBtn = h('button', { class: 'primary big', type: 'button', onclick: start }, 'Start quiz');
  const anyway = confirmButton('Start without them', 'Press again to start', start);

  show(h('div', { class: 'wide' }, warn, h('h1', null, S.quiz.title),
    h('div', { class: 'lobby' },
      h('div', { class: 'card joincard' }, qr,
        isPublic()
          ? h('div', null, h('p', null, 'Scan to join, or open'), h('p', { class: 'address' }, `${joinBase().replace(/^https?:\/\//, '')}#join`),
            h('p', null, 'and enter the code'), h('p', { class: 'code' }, showCode(S.code)))
          : h('p', { class: 'notice' }, 'Phones cannot open this copy, because it is a file on your computer. Upload it to GitHub Pages and go live from there.')),
      h('div', null, count, sub, names, wire))),
  h('div', { class: 'bar' }, h('div', { class: 'row' }, startBtn, anyway,
    h('span', { class: 'muted' }, `${plural(S.quiz.questions.length, 'question')}, ${plural(S.quiz.minutes, 'minute')}`),
    confirmButton('Cancel quiz', 'Press again to cancel', leave, 'quiet push'))));

  view = { warn, paint() {
    const { ready, waiting } = headcount();
    count.textContent = ready.length || waiting ? `${ready.length} of ${ready.length + waiting} ready` : 'Waiting for students';
    sub.textContent = waiting ? `${plural(waiting, 'student')} still filling in details.` : ready.length ? 'Everyone who joined is ready.' : 'Names appear here as students press “I’m ready”.';
    wire.textContent = !bus ? '' : bus.count ? '' : 'Connecting to the internet…';
    startBtn.disabled = !ready.length || waiting > 0;
    anyway.hidden = !(ready.length && waiting);
    names.replaceChildren(...ready.sort((a, b) => a[1].readyAt - b[1].readyAt).map(([sid, st]) => h('li', { class: online(sid) ? '' : 'away' },
      h('span', { class: `bubble ${online(sid) ? 'on' : ''}`, 'aria-hidden': 'true' }),
      h('span', { class: 'who' }, st.profile[S.quiz.fields[0].id], !online(sid) && ' (disconnected)'),
      h('button', { class: 'quiet', type: 'button', 'aria-label': `Remove ${st.profile[S.quiz.fields[0].id]}`, onclick: () => { st.removed = true; touch(st); push(sid); saveSession(); redraw(); } }, 'Remove'))));
  } };
}

function drawClock() {
  if (view.timer && S.phase === 'live') view.timer.set(S.endAt - Date.now(), S.endAt - S.startedAt);
}

function drawBoard() {
  const live = S.phase === 'live';
  const warn = h('p', { class: 'notice', role: 'status', hidden: true });
  const timer = live && dial();
  const status = h('p', { class: 'muted', style: 'font-size:1.15rem', role: 'status' });
  const board = h('ol', { class: 'board', 'aria-label': 'Leaderboard' });
  const saved = h('span', { class: 'muted', role: 'status' });

  show(h('div', { class: 'wide' }, warn,
    h('div', { class: 'livehead' }, h('div', null, h('h1', null, live ? S.quiz.title : `${S.quiz.title}: final results`), status), timer && timer.el), board,
    h('p', { class: 'legend' }, h('span', null, h('span', { class: 'dots' }, h('i', { class: 'y' }, '✓')), 'Correct'), h('span', null, h('span', { class: 'dots' }, h('i', { class: 'n' }, '×')), 'Wrong'), h('span', null, h('span', { class: 'dots' }, h('i')), 'Not answered'),
      h('span', null, 'Ties go to whoever got there first.'))),
  h('div', { class: 'bar' }, h('div', { class: 'row' },
    live
      ? [confirmButton('End quiz now', 'Press again to end', finish, 'danger'),
        h('button', { type: 'button', onclick: () => { S.endAt += 60000; pushAll(); saveSession(); } }, 'Add 1 minute'),
        h('span', { class: 'muted push' }, `Late students can still join with code ${showCode(S.code)}`)]
      : [h('button', { class: 'primary', type: 'button', onclick: () => { download(`${slug(S.quiz.title)}-results.csv`, 'text/csv', '\ufeff' + resultsCsv()); S.downloaded = true; saveSession(); saved.textContent = 'Results file saved.'; } }, 'Download results'),
        h('span', { class: 'muted' }, 'Includes contact details and every answer.'), saved,
        h('div', { class: 'push' }, confirmButton('Close quiz', 'Press again: this clears the results', leave))])));

  const rows = new Map();
  view = { warn, timer, paint() {
    const list = ranking();
    const total = S.quiz.questions.length;
    const done = list.filter((r) => r.st.done).length;
    status.textContent = !list.length ? 'No students took part.'
      : live ? `${plural(list.length, 'student')}, ${done === list.length ? 'everyone has finished' : `${done} finished`}` : plural(list.length, 'student');
    const before = new Map([...rows].map(([sid, el]) => [sid, el.getBoundingClientRect().top]));
    list.forEach((r, i) => {
      let el = rows.get(r.sid);
      if (!el) {
        el = h('li', { class: 'entry' }, h('span', { class: 'rank' }), h('span', { class: 'who' }), h('span', { class: 'score' }), h('span', { class: 'dots', 'aria-hidden': 'true' }, r.marks.map(() => h('i'))));
        rows.set(r.sid, el);
      }
      const [rank, who, score, dots] = el.children;
      rank.textContent = i + 1;
      who.textContent = r.name;
      score.replaceChildren(String(r.correct), h('small', null, ` / ${total}`));
      r.marks.forEach((m, j) => { const d = dots.children[j]; d.className = m == null ? '' : m ? 'y' : 'n'; d.textContent = m == null ? '' : m ? '✓' : '×'; });
      el.classList.toggle('top', i < 3 && r.correct > 0);
      if (board.children[i] !== el) board.insertBefore(el, board.children[i] || null);
    });
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const [sid, el] of rows) {
        const dy = (before.get(sid) ?? 0) - el.getBoundingClientRect().top;
        if (before.has(sid) && Math.abs(dy) > 2) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    }
    drawClock();
  } };
}

/* ---------- results file ---------- */
function csvCell(v) {
  let s = String(v ?? '');
  if (/^\+?\d{8,}$/.test(s)) return `"=""${s}"""`;    // stops Excel turning phone numbers into 9.19E+11
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`;               // stops a typed-in formula from running
  return `"${s.replace(/"/g, '""')}"`;
}
function resultsCsv() {
  const { fields, questions } = S.quiz;
  const lines = [['Rank', ...fields.map((f) => f.label), 'Correct', 'Answered', 'Questions', 'Percent', ...questions.map((q, i) => `Q${i + 1}: ${q.text}`)]];
  lines.push(['', ...fields.map(() => ''), '', '', '', 'Correct answer', ...questions.map((q) => q.options[q.answer])]);
  ranking().forEach((r, i) => lines.push([
    i + 1, ...fields.map((f) => r.st.profile[f.id]), r.correct, r.marks.filter((m) => m != null).length, questions.length,
    Math.round((r.correct / questions.length) * 100), ...questions.map((q) => (r.st.answers[q.id] ? q.options[r.st.answers[q.id].o] : '')),
  ]));
  return lines.map((l) => l.map(csvCell).join(',')).join('\r\n');
}

if (S && S.keys) openSession(); else { S = null; library(); }
if (window.HU_BROKERS) window.__host = { get S() { return S; }, pushAll };
}
