'use strict';
/* One page for everyone: a code on the end of the address opens the student side. */
(() => {
  const app = document.getElementById('app');
  addEventListener('hashchange', () => location.reload());
  const hash = decodeURIComponent(location.hash.slice(1));
  if (!window.crypto?.subtle || !window.WebSocket) {
    app.append(h('div', { class: 'phone stack' }, h('h1', null, 'This browser cannot open the quiz'), h('p', null, 'Open the link in an up-to-date Chrome, Safari, Edge or Firefox. The address must start with https.')));
  } else if (hash) {
    document.title = 'Join the quiz';
    const code = readCode(hash);
    if (code) runStudent(app, code); else askCode(app, hash !== 'join');
  } else runHost(app);
})();
