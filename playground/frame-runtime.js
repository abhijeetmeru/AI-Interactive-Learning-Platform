// Runs INSIDE the sandboxed iframe (inlined into its srcdoc as a classic
// script). It owns one Worker per run, relays messages to the parent page,
// and caps console output. It never touches the parent: the iframe has no
// allow-same-origin, so it cannot read the app's DOM, storage or cookies.
(function () {
  var CONSOLE_LIMIT = 500;
  // Classic boot worker: imports the runtime module (blob:) and hands it the run.
  var BOOT =
    'self.onmessage = function (e) {' +
    '  self.onmessage = null;' +
    "  var u = URL.createObjectURL(new Blob([e.data.runtime], { type: 'text/javascript' }));" +
    '  import(u).then(function (m) { return m.main(e.data); }).catch(function (err) {' +
    "    postMessage({ type: 'error', error: { name: err.name || 'Error', message: 'The sandbox runtime failed to load: ' + err.message } });" +
    "    postMessage({ type: 'done', ok: false });" +
    '  });' +
    '};' +
    "postMessage({ type: 'worker-ready' });";
  var worker = null;
  var runId = 0;
  var count = 0;

  function toParent(msg) {
    msg.runId = runId;
    parent.postMessage(msg, '*');
  }

  window.addEventListener('message', function (e) {
    if (e.source !== parent) return; // only the app page may control this frame
    var msg = e.data || {};
    if (msg.type === 'run') {
      if (worker) worker.terminate();
      runId = msg.runId;
      count = 0;
      var url = URL.createObjectURL(new Blob([BOOT], { type: 'text/javascript' }));
      try {
        worker = new Worker(url);
      } catch (err) {
        toParent({ type: 'error', error: { name: 'Error', message: 'Could not start the sandbox worker: ' + err.message } });
        toParent({ type: 'done', ok: false });
        return;
      }
      worker.onmessage = function (ev) {
        var d = ev.data;
        if (d.type === 'worker-ready') {
          worker.postMessage({ runtime: msg.workerSource, modules: msg.modules, code: msg.code });
          return;
        }
        if (d.type === 'console') {
          count++;
          if (count === CONSOLE_LIMIT + 1) {
            toParent({ type: 'console', level: 'warn', args: [{ t: 'string', v: 'Console limit reached (' + CONSOLE_LIMIT + ' messages). Further output is hidden.' }] });
          }
          if (count > CONSOLE_LIMIT) return;
        }
        toParent(d);
      };
      worker.onerror = function (ev) {
        ev.preventDefault();
        toParent({ type: 'error', error: { name: 'Error', message: ev.message || 'The sandbox worker failed.' } });
        toParent({ type: 'done', ok: false });
      };
    } else if (msg.type === 'stop') {
      if (worker) worker.terminate();
      worker = null;
    }
  });
  parent.postMessage({ type: 'ready' }, '*');
})();
