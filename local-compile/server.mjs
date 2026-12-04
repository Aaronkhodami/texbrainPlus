// local compile server for texbrain. no dependencies, node 18+.
//   node local-compile/server.mjs
// env: PORT (7333), ENGINE (pdf|xelatex|lualatex, default pdf), ORIGINS (comma list)
// listens on 127.0.0.1 only, shell-escape is off.

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.PORT || 7333);
const ENGINE = process.env.ENGINE || 'pdf';
const ORIGINS = new Set(
  (process.env.ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173')
    .split(',').map(s => s.trim()).filter(Boolean)
);
const ROOT = path.join(os.tmpdir(), 'texbrain-local');
fs.mkdirSync(ROOT, { recursive: true });

// latexmk reads this so every engine writes a .synctex.gz, which is what
// click-to-source and click-to-pdf lean on
const RC = path.join(ROOT, 'latexmkrc');
fs.writeFileSync(RC, [
  "$pdflatex = 'pdflatex -synctex=1 %O %S';",
  "$xelatex = 'xelatex -synctex=1 %O %S';",
  "$lualatex = 'lualatex -synctex=1 %O %S';",
  ''
].join('\n'));

// where the last pdf of each project is, for the synctex lookups
const lastBuild = new Map();

// one persistent work dir per project id, so aux files survive between compiles
function workDirFor(id) {
  const h = crypto.createHash('sha1').update(String(id || 'default')).digest('hex').slice(0, 12);
  return path.join(ROOT, h);
}

// reject absolute paths and anything that climbs out of the work dir
function safeJoin(root, rel) {
  if (typeof rel !== 'string' || !rel || rel.includes('\0')) throw new Error('bad path');
  const full = path.resolve(root, rel);
  if (full !== root && !full.startsWith(root + path.sep)) throw new Error('path escapes work dir: ' + rel);
  return full;
}

function run(cmd, args, cwd, timeoutMs = 120000) {
  return new Promise(resolve => {
    let out = '';
    let child;
    try {
      child = spawn(cmd, args, { cwd, windowsHide: true });
    } catch (e) { return resolve({ code: -1, out: String(e), spawnFailed: true }); }
    const timer = setTimeout(() => { out += '\n[timeout]'; child.kill(); }, timeoutMs);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    child.on('error', e => { clearTimeout(timer); resolve({ code: -1, out: out + String(e), spawnFailed: true }); });
    child.on('close', code => { clearTimeout(timer); resolve({ code: code ?? -1, out }); });
  });
}

let queue = Promise.resolve(); // compiles run one at a time

async function compile(body) {
  const { mainFile, files = {}, binaryFiles = {}, projectId, draft = false } = body;
  const root = workDirFor(projectId);
  fs.mkdirSync(root, { recursive: true });

  for (const [p, content] of Object.entries(files)) {
    const f = safeJoin(root, p);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, content, 'utf8');
  }
  for (const [p, b64] of Object.entries(binaryFiles)) {
    const f = safeJoin(root, p);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, Buffer.from(b64, 'base64'));
  }

  let mainAbs = safeJoin(root, mainFile);
  if (draft) {
    // draft mode: a wrapper turns every \includegraphics into an empty box of
    // the right size, so heavy images are never read. it gets its own aux files
    const dir = path.dirname(mainAbs);
    const wrapper = path.join(dir, '_draft_' + path.basename(mainAbs));
    fs.writeFileSync(wrapper,
      `\\PassOptionsToPackage{draft}{graphicx}\\PassOptionsToPackage{draft}{graphics}\\input{"${path.basename(mainAbs)}"}\n`);
    mainAbs = wrapper;
  }
  const base = mainAbs.replace(/\.tex$/i, '');
  const pdfPath = base + '.pdf';
  const logPath = base + '.log';
  try { fs.rmSync(pdfPath, { force: true }); } catch { /* ignore */ }

  const flag = ENGINE === 'xelatex' ? '-xelatex' : ENGINE === 'lualatex' ? '-lualatex' : '-pdf';
  let r = await run('latexmk', [
    '-r', RC, flag, '-cd', '-interaction=nonstopmode', '-file-line-error', '-halt-on-error',
    '-no-shell-escape', mainAbs
  ], root);

  let extra = '';
  if (r.spawnFailed || /perl|not recognized|cannot find/i.test(r.out) && !fs.existsSync(logPath)) {
    // latexmk unavailable: plain two-pass engine run
    const eng = ENGINE === 'pdf' ? 'pdflatex' : ENGINE;
    for (let i = 0; i < 2; i++) {
      r = await run(eng, ['-synctex=1', '-interaction=nonstopmode', '-file-line-error', '-halt-on-error',
        '-no-shell-escape', path.basename(mainAbs)], path.dirname(mainAbs));
      if (r.code !== 0) break;
    }
    extra = '[fallback: latexmk not available]\n';
  }

  let log = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
  if (!log) log = r.out;
  const pdf = fs.existsSync(pdfPath) ? fs.readFileSync(pdfPath).toString('base64') : null;
  if (draft) extra += '[draft mode: images are skipped, turn Draft off for the full compile]\n';
  if (pdf) lastBuild.set(String(projectId || 'default'), { root, pdfPath });
  return { status: r.code, log: extra + log, pdf };
}

// "Key:value" lines of synctex output, the first record only
function parseSynctex(out) {
  const rec = {};
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z]+):(.*)$/);
    if (!m) continue;
    if (m[1] in rec && (m[1] === 'Output' || m[1] === 'Page' || m[1] === 'Input')) break;
    rec[m[1]] = m[2];
  }
  return rec;
}

async function synctexLookup(kind, body) {
  const b = lastBuild.get(String(body.projectId || 'default'));
  if (!b || !fs.existsSync(b.pdfPath)) throw new Error('no compiled pdf yet');
  const dir = path.dirname(b.pdfPath);
  if (kind === 'edit') {
    const { page, x, y } = body;
    const r = await run('synctex', ['edit', '-o', `${Number(page)}:${Number(x)}:${Number(y)}:${b.pdfPath}`], dir, 20000);
    const rec = parseSynctex(r.out);
    if (!rec.Input) return { found: false };
    let rel = path.resolve(dir, rec.Input);
    if (rel.startsWith(b.root + path.sep)) rel = rel.slice(b.root.length + 1);
    return { found: true, file: rel.split(path.sep).join('/'), line: Number(rec.Line), column: Number(rec.Column) };
  }
  const { file, line, column = 0 } = body;
  const r = await run('synctex', ['view', '-i', `${Number(line)}:${Number(column)}:${safeJoin(b.root, file)}`, '-o', b.pdfPath], dir, 20000);
  // one record per pdf box the source line made (a wrapped paragraph has several)
  const boxes = [];
  let cur = null;
  for (const l of r.out.split(/\r?\n/)) {
    const m = l.match(/^([A-Za-z]+):(.*)$/);
    if (!m) continue;
    if (m[1] === "Page") { cur = { page: Number(m[2]) }; boxes.push(cur); }
    else if (cur && ["h", "v", "W", "H"].includes(m[1])) cur[m[1]] = Number(m[2]);
  }
  const first = boxes[0];
  if (!first) return { found: false };
  const same = boxes.filter(b => b.page === first.page && Number.isFinite(b.v) && Number.isFinite(b.H))
    .map(b => ({ page: b.page, x: b.h, y: b.v - b.H, width: b.W, height: b.H }));
  if (same.length === 0) return { found: false };
  return { found: true, ...same[0], boxes: same };
}

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
}

const server = http.createServer((req, res) => {
  cors(req, res);
  const origin = req.headers.origin;
  // browsers always send Origin on cross-site requests, refuse unknown ones
  if (origin && !ORIGINS.has(origin)) { res.writeHead(403).end('origin not allowed'); return; }
  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }

  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, engine: ENGINE }));
    return;
  }

  if (req.method === 'POST' && (req.url === '/synctex/edit' || req.url === '/synctex/view')) {
    const kind = req.url.endsWith('edit') ? 'edit' : 'view';
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { res.writeHead(400).end('bad json'); return; }
      synctexLookup(kind, body).then(
        result => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(result)); },
        err => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ found: false, error: String(err.message || err) })); }
      );
    });
    return;
  }

  if (req.method === 'POST' && req.url === '/compile') {
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
      res.writeHead(415).end(); return;
    }
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > 200 * 1024 * 1024) { res.writeHead(413).end(); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { res.writeHead(400).end('bad json'); return; }
      queue = queue.then(() => compile(body)).then(
        result => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(result)); },
        err => { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: String(err.message || err) })); }
      );
    });
    return;
  }

  res.writeHead(404).end();
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`texbrain local compile server on http://127.0.0.1:${PORT} (engine: ${ENGINE})`);
  console.log(`allowed origins: ${[...ORIGINS].join(', ')}`);
});
