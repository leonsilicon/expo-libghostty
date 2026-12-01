// Kept free of imports: native bundles load this module too, and must not pull in ghostty-web.

let wasmUrl: string | undefined;

/**
 * Web only: where `TerminalView` loads ghostty-web's `ghostty-vt.wasm` from, as a URL `fetch`
 * accepts (relative URLs resolve against the document). Call it before the first view mounts.
 *
 * Without it, the view loads the copy ghostty-web embeds in its JavaScript as a `data:` URL, then
 * falls back to `./ghostty-vt.wasm` and `/ghostty-vt.wasm`. Serve the file yourself (copy
 * `ghostty-web/ghostty-vt.wasm` into your public folder) when a Content Security Policy blocks
 * `data:` fetches, or so the browser can cache it. Native platforms ignore it.
 */
export function setTerminalWasmUrl(url: string | undefined) {
  wasmUrl = url;
}

/** The URL `setTerminalWasmUrl` set, if any. */
export function terminalWasmUrl() {
  return wasmUrl;
}
