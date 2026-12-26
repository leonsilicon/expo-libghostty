import * as React from 'react';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { View } from 'react-native';

import type { TerminalViewProps, TerminalViewRef } from './ExpoLibghostty.types';
import { decodeBase64, themeBackground, WebTerminal, type WebTerminalEvents } from './WebTerminal';

/**
 * The web terminal view: ghostty-web (libghostty-vt compiled to WebAssembly, drawn on a canvas)
 * behind the same props and ref as the native views. The grid fits the view in whole cells and
 * `onResize` reports it with the cell size in CSS pixels. See the README's platform table for what
 * differs from iOS and Android.
 */
export default function TerminalView({
  ref,
  fontSize,
  fontFamily,
  cell,
  theme,
  backgroundOpacity,
  cursorStyle,
  cursorThickness,
  readOnly = false,
  onInput,
  onResize,
  onBell,
  onTitleChange,
  onDirectoryChange,
  onCursorMove,
  style,
  accessibilityLabel = 'Terminal',
  ...props
}: TerminalViewProps) {
  const host = useRef<React.ComponentRef<typeof View>>(null);
  const terminal = useRef<WebTerminal | null>(null);
  // Like the native wrapper, imperative calls wait for the first grid size.
  const ready = useRef(false);
  const pending = useRef<{ run(): void; fail(error: unknown): void }[]>([]);
  const failure = useRef<{ error: unknown }>(undefined);
  const events = useRef<WebTerminalEvents>({});

  useLayoutEffect(() => {
    events.current = {
      onInput: onInput && ((event) => onInput({ nativeEvent: event })),
      onResize: (event) => {
        ready.current = true;
        for (const task of pending.current.splice(0)) task.run();
        onResize?.({ nativeEvent: event });
      },
      onBell: onBell && (() => onBell({ nativeEvent: {} })),
      onTitleChange: onTitleChange && ((title) => onTitleChange({ nativeEvent: { title } })),
      onDirectoryChange:
        onDirectoryChange && ((path) => onDirectoryChange({ nativeEvent: { path } })),
      onCursorMove: onCursorMove && ((cursor) => onCursorMove({ nativeEvent: cursor })),
      onError: (error) => {
        console.error('expo-libghostty: could not load the terminal renderer', error);
        failure.current = { error };
        for (const task of pending.current.splice(0)) task.fail(error);
      },
    };
  });

  const options = {
    fontSize,
    fontFamily,
    cell,
    theme,
    backgroundOpacity,
    cursorStyle,
    cursorThickness,
    readOnly,
  };

  useEffect(() => {
    const element = host.current as unknown as HTMLElement | null;
    if (!element) return;
    const instance = new WebTerminal(element, options, () => events.current);
    terminal.current = instance;
    return () => {
      instance.dispose();
      terminal.current = null;
    };
    // The terminal lives as long as the view; prop changes reach it through update().
  }, []);

  useEffect(() => {
    terminal.current?.update(options);
  });

  useImperativeHandle(ref, (): TerminalViewRef => {
    const whenReady = (call: (view: WebTerminal) => void) =>
      new Promise<void>((resolve, reject) => {
        if (failure.current) return reject(failure.current.error);
        const task = {
          run() {
            try {
              call(terminal.current!);
              resolve();
            } catch (error) {
              reject(error);
            }
          },
          fail: reject,
        };
        if (ready.current && terminal.current) task.run();
        else pending.current.push(task);
      });
    return {
      write: (base64) => whenReady((view) => view.write(decodeBase64(base64))),
      writeBytes: (bytes) => whenReady((view) => view.write(bytes)),
      writeText: (text) => whenReady((view) => view.writeText(text)),
      finish: (exitCode) => whenReady((view) => view.finish(exitCode)),
      focus: () => whenReady((view) => view.focus()),
    };
  }, []);

  return (
    <View
      {...props}
      ref={host}
      accessibilityLabel={accessibilityLabel}
      style={[
        { overflow: 'hidden', backgroundColor: themeBackground(theme, backgroundOpacity) },
        style,
        // Pointers reach the views behind, so a ScrollView around it pans and wheels.
        readOnly && { pointerEvents: 'none' },
      ]}
    />
  );
}
