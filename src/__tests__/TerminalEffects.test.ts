import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TerminalEffectScanner } from '../TerminalEffects';

const handlers = {
  bell: vi.fn<() => void>(),
  title: vi.fn<(title: string) => void>(),
  directory: vi.fn<(path: string) => void>(),
  cursor: vi.fn<(shape: string, blink: boolean) => void>(),
};

const encoder = new TextEncoder();
let scanner: TerminalEffectScanner;
const scan = (...chunks: (string | Uint8Array)[]) => {
  for (const chunk of chunks)
    scanner.scan(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
};

beforeEach(() => {
  vi.clearAllMocks();
  scanner = new TerminalEffectScanner(handlers);
});

describe('TerminalEffectScanner', () => {
  it('rings the bell for a bare BEL only', () => {
    scan('ding\x07');
    expect(handlers.bell).toHaveBeenCalledTimes(1);

    scan('\x1b]0;title\x07', '\x1b]7;file:///tmp\x07');
    expect(handlers.bell).toHaveBeenCalledTimes(1);
  });

  it('reads titles ended by BEL or ST, across writes', () => {
    scan('\x1b]0;first\x07');
    scan('\x1b]2;sec', 'ond\x1b', '\\');
    expect(handlers.title.mock.calls).toEqual([['first'], ['second']]);
  });

  it('decodes a UTF-8 title split mid-character', () => {
    const bytes = encoder.encode('\x1b]2;界面\x07');
    scan(bytes.slice(0, 6), bytes.slice(6));
    expect(handlers.title).toHaveBeenCalledWith('界面');
  });

  it('passes working directories through as sent', () => {
    scan('\x1b]7;file://host/Users/me\x07');
    scan('\x1b]9;9;/tmp/a\x1b\\');
    scan('\x1b]1337;CurrentDir=/tmp/b\x07');
    scan('\x1b]9;4;1;50\x07');
    expect(handlers.directory.mock.calls).toEqual([
      ['file://host/Users/me'],
      ['/tmp/a'],
      ['/tmp/b'],
    ]);
  });

  it('maps DECSCUSR to cursor shapes and blinking', () => {
    for (const param of ['', '0', '1', '2', '3', '4', '5', '6']) scan(`\x1b[${param} q`);
    expect(handlers.cursor.mock.calls).toEqual([
      ['block', false],
      ['block', false],
      ['block', true],
      ['block', false],
      ['underline', true],
      ['underline', false],
      ['bar', true],
      ['bar', false],
    ]);
  });

  it('ignores other CSI sequences and a q without the space', () => {
    scan('\x1b[2q', '\x1b[1;31m', '\x1b[?25l');
    expect(handlers.cursor).not.toHaveBeenCalled();
  });

  it('skips DCS strings and aborted OSCs', () => {
    scan('\x1bPq#0;2;0;0;0\x1b\\');
    scan('\x1b]0;lost\x1b[6 q');
    expect(handlers.title).not.toHaveBeenCalled();
    expect(handlers.cursor).toHaveBeenCalledWith('bar', false);
    expect(handlers.bell).not.toHaveBeenCalled();
  });

  it('drops oversized OSC payloads', () => {
    scan(`\x1b]0;${'x'.repeat(5000)}\x07`);
    expect(handlers.title).not.toHaveBeenCalled();
    scan('\x1b]0;ok\x07');
    expect(handlers.title).toHaveBeenCalledWith('ok');
  });
});
