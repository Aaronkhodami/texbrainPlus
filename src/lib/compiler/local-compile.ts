// compile through a tex installation on this machine instead of the wasm engine.
// the server lives in local-compile/server.mjs. when it is not running,
// callers fall back to the wasm engine.

import { get } from 'svelte/store';
import { preferences } from '$lib/stores/preferences';
import type { CompileResult } from './latex-engine';

const DEFAULT_URL = 'http://127.0.0.1:7333';

function serverUrl(): string {
  try { return localStorage.getItem('texbrain-local-compile-url') || DEFAULT_URL; } catch { return DEFAULT_URL; }
}

let lastCheck = 0;
let lastOk = false;

export async function localServerAvailable(): Promise<boolean> {
  const now = Date.now();
  if (now - lastCheck < 5000) return lastOk;
  lastCheck = now;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 800);
    const r = await fetch(`${serverUrl()}/health`, { signal: ctrl.signal });
    clearTimeout(t);
    lastOk = r.ok;
  } catch { lastOk = false; }
  return lastOk;
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// the project of the last local compile, synctex answers for that build
let lastProjectId: string | null = null;

async function lookup(kind: 'edit' | 'view', body: Record<string, unknown>): Promise<any | null> {
  if (!lastProjectId) return null;
  try {
    const resp = await fetch(`${serverUrl()}/synctex/${kind}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: lastProjectId, ...body })
    });
    const data = await resp.json();
    return data.found ? data : null;
  } catch { return null; }
}

// a point on a pdf page (in points, from the top left) -> file and line
export function synctexEdit(page: number, x: number, y: number): Promise<{ file: string; line: number; column: number } | null> {
  return lookup('edit', { page, x, y });
}

// a place in a source file -> the box on the pdf page that it produced
export interface PdfBox { page: number; x: number; y: number; width: number; height: number }

// boxes lists every pdf line the source line produced, the first one repeats at the top
export function synctexView(file: string, line: number, column: number): Promise<(PdfBox & { boxes: PdfBox[] }) | null> {
  return lookup('view', { file, line, column });
}

export async function compileLocal(
  mainFile: string,
  files: Map<string, string>,
  binaryFiles?: Map<string, ArrayBuffer>
): Promise<CompileResult> {
  lastProjectId = mainFile.split('/')[0] || 'default';
  const body = {
    projectId: lastProjectId,
    mainFile,
    draft: get(preferences).draftMode,
    files: Object.fromEntries(files),
    binaryFiles: Object.fromEntries([...(binaryFiles || [])].map(([p, b]) => [p, toBase64(b)]))
  };
  const resp = await fetch(`${serverUrl()}/compile`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await resp.json();
  if (!resp.ok || data.error) throw new Error(data.error || `local compile server returned ${resp.status}`);
  return {
    pdf: data.pdf ? fromBase64(data.pdf) : undefined,
    status: data.status,
    log: data.log
  };
}
