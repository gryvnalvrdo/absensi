'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

type ToastKind = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ToastApi {
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);
const AUTO_DISMISS_MS = 4500;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, number>>(new Map());

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (kind: ToastKind, message: string) => {
      const clean = message.trim();
      if (!clean) return;
      const id = nextIdRef.current++;
      setItems((prev) => [...prev.slice(-2), { id, kind, message: clean }]);
      const timer = window.setTimeout(() => {
        dismiss(id);
      }, AUTO_DISMISS_MS);
      timersRef.current.set(id, timer);
    },
    [dismiss]
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      success: (message) => push('success', message),
      error: (message) => push('error', message),
      info: (message) => push('info', message),
    }),
    [push]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-50 flex flex-col gap-2 md:inset-x-auto md:right-5 md:bottom-5 md:w-96"
      >
        {items.map((item) => (
          <div
            key={item.id}
            role={item.kind === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs shadow-lg backdrop-blur transition-all duration-200 ${
              item.kind === 'success'
                ? 'border-[#269E2E]/25 bg-[#DEF0E0]/95 text-[#166B1D]'
                : item.kind === 'error'
                  ? 'border-[#EA4604]/25 bg-[#FEF1EB]/95 text-[#BF3500]'
                  : 'border-black/10 bg-white/95 text-[#232425]'
            }`}
          >
            {item.kind === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#269E2E]" />
            ) : item.kind === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-[#EA4604]" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-[#2A58EF]" />
            )}
            <p className="min-w-0 flex-1 text-sm leading-snug font-medium">
              {item.message}
            </p>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="Tutup notifikasi"
              className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-full text-current/75 transition-colors hover:bg-black/5 hover:text-current lg:min-h-7 lg:min-w-7"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

const NOOP_TOAST: ToastApi = {
  success: () => {},
  error: () => {},
  info: () => {},
};

export function useToast(): ToastApi {
  return useContext(ToastContext) ?? NOOP_TOAST;
}
