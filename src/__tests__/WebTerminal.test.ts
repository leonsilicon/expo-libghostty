import type { Ghostty } from 'ghostty-web';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { setTerminalWasmUrl } from '../TerminalWasm';
import { loadGhostty } from '../WebTerminal';

const encoder = new TextEncoder();
let wasm: Uint8Array<ArrayBuffer>;

beforeAll(async () => {
  const path = createRequire(import.meta.url).resolve('ghostty-web/ghostty-vt.wasm');
  wasm = new Uint8Array(await readFile(path));
});

afterEach(() => {
  setTerminalWasmUrl(undefined);
  vi.unstubAllGlobals();
});

function stubFetch() {
  const fetch = vi.fn(async (_url: string) => new Response(wasm));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

/** Fills a terminal on one engine, closes it, and reads one on another that printed little. */
function rowsAfterClosing(first: Ghostty, second: Ghostty) {
  const closed = first.createTerminal(100, 40);
  for (let row = 0; row < 400; row++) closed.write(encoder.encode(`${'S'.repeat(100)}\r\n`));
  closed.free();
  const opened = second.createTerminal(100, 40);
  // Moving the cursor skips cells without writing them.
  opened.write(encoder.encode('hi\r\n\x1b[10;50Hthere'));
  return Array.from({ length: 40 }, (_, row) =>
    (opened.getLine(row) ?? [])
      .map(({ codepoint }) => (codepoint ? String.fromCodePoint(codepoint) : ' '))
      .join('')
      .trimEnd()
  );
}

const expected = Array.from({ length: 40 }, () => '');
expected[0] = 'hi';
expected[9] = `${' '.repeat(49)}there`;

describe('loadGhostty', () => {
  it('shows none of a closed terminal in a new one, from the configured URL', async () => {
    stubFetch();
    setTerminalWasmUrl('/memory.wasm');
    expect(rowsAfterClosing(await loadGhostty(), await loadGhostty())).toEqual(expected);
  });

  it('shows none of a closed terminal in a new one, from the embedded copy', async () => {
    expect(rowsAfterClosing(await loadGhostty(), await loadGhostty())).toEqual(expected);
  });

  it('fetches the configured URL once', async () => {
    const fetch = stubFetch();
    setTerminalWasmUrl('/once.wasm');
    const [first, second] = await Promise.all([loadGhostty(), loadGhostty()]);
    expect(first).not.toBe(second);
    expect(fetch.mock.calls).toEqual([['/once.wasm']]);
  });

  it('tries again after a failed load', async () => {
    const fetch = stubFetch();
    fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
    setTerminalWasmUrl('/retried.wasm');
    await expect(loadGhostty()).rejects.toThrow('Could not load /retried.wasm: 404');
    await expect(loadGhostty()).resolves.toBeDefined();
  });
});
