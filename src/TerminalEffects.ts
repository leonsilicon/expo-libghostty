export type TerminalCursorShape = 'block' | 'underline' | 'bar';

/** What the program asked of the terminal, beyond drawing cells. */
export type TerminalEffectHandlers = {
  /** BEL (0x07) outside an escape sequence. */
  bell(): void;
  /** OSC 0 / OSC 2. */
  title(title: string): void;
  /** OSC 7 (a `file://` URI), OSC 9;9 or OSC 1337 CurrentDir, passed through as sent. */
  directory(path: string): void;
  /** DECSCUSR (`CSI Ps SP q`). */
  cursor(shape: TerminalCursorShape, blink: boolean): void;
};

const ESC = 0x1b;
const BEL = 0x07;
const CAN = 0x18;
const SUB = 0x1a;
/** Longer OSC payloads are dropped, as no title or path needs more. */
const MAX_OSC_BYTES = 4096;

type State = 'ground' | 'escape' | 'csi' | 'osc' | 'oscEscape' | 'string' | 'stringEscape';

/**
 * Picks the effects libghostty reports natively (bell, title, working directory, cursor shape)
 * out of PTY output, for the web view: ghostty-web 0.4 parses them but does not expose them.
 * Sequences may be split across writes, so the scanner keeps its state between `scan` calls. A
 * BEL that ends an OSC is not a bell.
 */
export class TerminalEffectScanner {
  private state: State = 'ground';
  private params = '';
  private intermediates = '';
  private osc: number[] = [];
  private readonly decoder = new TextDecoder();

  constructor(private readonly handlers: TerminalEffectHandlers) {}

  scan(bytes: Uint8Array) {
    for (const byte of bytes) this.next(byte);
  }

  private next(byte: number) {
    switch (this.state) {
      case 'ground':
        if (byte === BEL) this.handlers.bell();
        else if (byte === ESC) this.state = 'escape';
        return;
      case 'escape':
        return this.escape(byte);
      case 'csi':
        if (byte === ESC) this.state = 'escape';
        else if (byte === CAN || byte === SUB) this.state = 'ground';
        else if (byte >= 0x30 && byte <= 0x3f) this.params += String.fromCharCode(byte);
        else if (byte >= 0x20 && byte <= 0x2f) this.intermediates += String.fromCharCode(byte);
        else if (byte >= 0x40 && byte <= 0x7e) {
          this.state = 'ground';
          if (byte === 0x71 /* q */ && this.intermediates === ' ') this.cursorStyle(this.params);
        }
        return;
      case 'osc':
        if (byte === BEL) {
          this.state = 'ground';
          this.dispatchOsc();
        } else if (byte === ESC) this.state = 'oscEscape';
        else if (byte === CAN || byte === SUB) this.state = 'ground';
        else if (this.osc.length < MAX_OSC_BYTES) this.osc.push(byte);
        else this.osc.length = MAX_OSC_BYTES + 1;
        return;
      case 'oscEscape':
        if (byte === 0x5c /* \ */) {
          this.state = 'ground';
          this.dispatchOsc();
        } else this.escape(byte);
        return;
      case 'string':
        // DCS, SOS, PM and APC end at ST; a BEL ends them too rather than swallowing output.
        if (byte === ESC) this.state = 'stringEscape';
        else if (byte === BEL || byte === CAN || byte === SUB) this.state = 'ground';
        return;
      case 'stringEscape':
        if (byte === 0x5c) this.state = 'ground';
        else this.escape(byte);
    }
  }

  private escape(byte: number) {
    switch (byte) {
      case 0x5b: // [
        this.state = 'csi';
        this.params = '';
        this.intermediates = '';
        return;
      case 0x5d: // ]
        this.state = 'osc';
        this.osc = [];
        return;
      case 0x50: // P (DCS)
      case 0x58: // X (SOS)
      case 0x5e: // ^ (PM)
      case 0x5f: // _ (APC)
        this.state = 'string';
        return;
      case ESC:
        this.state = 'escape';
        return;
      default:
        this.state = 'ground';
    }
  }

  private cursorStyle(params: string) {
    const value = params === '' ? 0 : Number(params);
    switch (value) {
      case 0:
      case 2:
        return this.handlers.cursor('block', false);
      case 1:
        return this.handlers.cursor('block', true);
      case 3:
        return this.handlers.cursor('underline', true);
      case 4:
        return this.handlers.cursor('underline', false);
      case 5:
        return this.handlers.cursor('bar', true);
      case 6:
        return this.handlers.cursor('bar', false);
    }
  }

  private dispatchOsc() {
    if (this.osc.length > MAX_OSC_BYTES) return;
    const payload = this.decoder.decode(new Uint8Array(this.osc));
    const split = payload.indexOf(';');
    if (split < 0) return;
    const command = payload.slice(0, split);
    const value = payload.slice(split + 1);
    if (command === '0' || command === '2') this.handlers.title(value);
    else if (command === '7') this.handlers.directory(value);
    else if (command === '9' && value.startsWith('9;')) this.handlers.directory(value.slice(2));
    else if (command === '1337' && value.startsWith('CurrentDir='))
      this.handlers.directory(value.slice('CurrentDir='.length));
  }
}
