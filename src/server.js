'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { encrypt, decrypt } = require('./crypto');
const { slotPath } = require('./config');

function getTimestampSuffix() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function openBrowser(url) {
  const { spawnSync } = require('child_process');
  const cmds = ['xdg-open', 'open', 'start'];
  for (const cmd of cmds) {
    const res = spawnSync(cmd, [url], { stdio: 'ignore' });
    if (res.status === 0 || res.error === undefined) break;
  }
}

function getHtml(slot, game) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>hkdat — slot ${slot}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Segoe UI', system-ui, sans-serif;
      background: #1e1e1e;
      color: #d4d4d4;
      display: flex;
      flex-direction: column;
      height: 100vh;
      overflow: hidden;
    }
    header {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 16px;
      background: #252526;
      border-bottom: 1px solid #3c3c3c;
      flex-shrink: 0;
    }
    header h1 {
      font-size: 15px;
      font-weight: 600;
      color: #cccccc;
      flex: 1;
    }
    header span#slot-label {
      font-size: 13px;
      color: #858585;
    }
    #toast {
      display: none;
      padding: 6px 14px;
      border-radius: 4px;
      font-size: 13px;
      font-weight: 500;
    }
    #toast.ok  { background: #2d4a2d; color: #89d185; display: inline-block; }
    #toast.err { background: #4b1818; color: #f48771; display: inline-block; }
    button#save-btn {
      background: #0e639c;
      color: #fff;
      border: none;
      border-radius: 4px;
      padding: 6px 18px;
      font-size: 13px;
      cursor: pointer;
      transition: background 0.15s;
    }
    button#save-btn:hover { background: #1177bb; }
    button#save-btn:disabled { background: #3c3c3c; color: #888; cursor: not-allowed; }
    #editor-container {
      flex: 1;
      overflow: hidden;
    }
  </style>
</head>
<body>
  <header>
    <h1>hkdat</h1>
    <span id="slot-label"><span style="color:#569cd6;font-weight:600">${game}</span> &nbsp;user${slot}.dat</span>
    <span id="toast"></span>
    <button id="save-btn">Save (Ctrl+Enter)</button>
  </header>
  <div id="editor-container"></div>

  <script src="https://cdn.jsdelivr.net/npm/monaco-editor@0.47.0/min/vs/loader.js"></script>
  <script>
    let editor;

    require.config({ paths: { vs: 'https://cdn.jsdelivr.net/npm/monaco-editor@0.47.0/min/vs' } });
    require(['vs/editor/editor.main'], function () {
      fetch('/api/save')
        .then(r => r.json())
        .then(data => {
          editor = monaco.editor.create(document.getElementById('editor-container'), {
            value: JSON.stringify(data, null, 2),
            language: 'json',
            theme: 'vs-dark',
            fontSize: 13,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            automaticLayout: true,
          });

          editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => doSave());
        })
        .catch(err => showToast('Failed to load save: ' + err.message, false));
    });

    function showToast(msg, ok) {
      const t = document.getElementById('toast');
      t.textContent = msg;
      t.className = ok ? 'ok' : 'err';
      clearTimeout(t._timer);
      t._timer = setTimeout(() => { t.className = ''; t.textContent = ''; }, 4000);
    }

    function doSave() {
      const btn = document.getElementById('save-btn');
      btn.disabled = true;
      const content = editor.getValue();
      fetch('/api/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      })
        .then(r => r.json())
        .then(res => {
          if (res.ok) {
            showToast('Saved — backup: ' + res.backupFile, true);
          } else {
            showToast('Error: ' + res.error, false);
          }
        })
        .catch(err => showToast('Network error: ' + err.message, false))
        .finally(() => { btn.disabled = false; });
    }

    document.getElementById('save-btn').addEventListener('click', doSave);
  </script>
</body>
</html>`;
}

function startServer(slot, saveFolder, game) {
  const datFile = slotPath(saveFolder, slot);

  if (!fs.existsSync(datFile)) {
    throw new Error(`Save file not found: ${datFile}`);
  }

  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(getHtml(slot, game));
      return;
    }

    if (req.method === 'GET' && req.url === '/api/save') {
      try {
        const buf = fs.readFileSync(datFile);
        const json = decrypt(buf);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(json);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    if (req.method === 'POST' && req.url === '/api/save') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        let parsed;
        try {
          parsed = JSON.parse(body);
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Invalid request body' }));
          return;
        }

        const content = parsed.content;

        try {
          JSON.parse(content);
        } catch {
          res.writeHead(422, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'JSON is not valid — save aborted' }));
          return;
        }

        try {
          const ts = getTimestampSuffix();
          const backupName = `user${slot}.${ts}.dat.bak`;
          const backupPath = path.join(saveFolder, backupName);
          fs.copyFileSync(datFile, backupPath);

          const enc = encrypt(content);
          fs.writeFileSync(datFile, enc);

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, backupFile: backupName }));
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: err.message }));
        }
      });
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    const url = `http://127.0.0.1:${port}`;
    process.stderr.write(`Serving slot ${slot} at ${url}\n`);
    openBrowser(url);
    process.stderr.write('Press Ctrl+C to stop\n');
  });

  return server;
}

module.exports = { startServer };
