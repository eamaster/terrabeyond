import { useCallback, useLayoutEffect, useRef, useState } from 'react';

interface CanvasListenerEntry {
  canvas: HTMLCanvasElement;
  onLost: (e: Event) => void;
  onRestored: () => void;
}

/**
 * Safely binds `webglcontextlost` and `webglcontextrestored` listeners to an R3F canvas,
 * detaching them synchronously on unmount so switching 3D <-> 2D never triggers spurious
 * context-loss state updates or callbacks.
 */
export function useSafeWebglCanvasListeners(onContextLost?: () => void) {
  const [contextLost, setContextLost] = useState(false);
  const mountedRef = useRef(true);
  const onLostCallbackRef = useRef(onContextLost);
  const listenersRef = useRef<CanvasListenerEntry | null>(null);

  useLayoutEffect(() => {
    onLostCallbackRef.current = onContextLost;
  }, [onContextLost]);

  const detach = useCallback(() => {
    const entry = listenersRef.current;
    if (entry) {
      entry.canvas.removeEventListener('webglcontextlost', entry.onLost);
      entry.canvas.removeEventListener('webglcontextrestored', entry.onRestored);
      listenersRef.current = null;
    }
  }, []);

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      detach();
    };
  }, [detach]);

  const bindCanvasListeners = useCallback(
    (canvas: HTMLCanvasElement) => {
      detach();
      const onLost = (e: Event) => {
        if (!mountedRef.current) return;
        e.preventDefault();
        setContextLost(true);
        onLostCallbackRef.current?.();
      };
      const onRestored = () => {
        if (!mountedRef.current) return;
        setContextLost(false);
      };
      canvas.addEventListener('webglcontextlost', onLost);
      canvas.addEventListener('webglcontextrestored', onRestored);
      listenersRef.current = { canvas, onLost, onRestored };
    },
    [detach],
  );

  return { contextLost, setContextLost, bindCanvasListeners };
}
