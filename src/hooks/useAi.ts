import { useCallback, useMemo, useRef, useState } from 'react';
import { createGeminiGenerate, withHooks, type GenRequest, type Generate } from '../ai/client';
import { defaultKV, limitReached, loadMonthUsage, recordCall, type MonthUsage, type UsageCounts } from '../ai/store';
import type { AiSettings } from '../domain/types';

export interface DialogOption<T> {
  label: string;
  value: T;
  primary?: boolean;
}

export interface DialogState {
  message: string;
  options: DialogOption<unknown>[];
  resolve: (v: unknown) => void;
}

const SESSION_KEY = 'arbitraz-pl-de:session-usage';

function loadSession(): UsageCounts {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') ?? { calls: 0, searchCalls: 0 };
  } catch {
    return { calls: 0, searchCalls: 0 };
  }
}

/** Klient AI z licznikiem wywołań (sesja i miesiąc), limitem miesięcznym i opisem bieżącej czynności. */
export function useAi(ai: AiSettings) {
  const kv = useMemo(() => defaultKV(), []);
  const [month, setMonth] = useState<MonthUsage>(() => loadMonthUsage(kv));
  const [session, setSession] = useState<UsageCounts>(loadSession);
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const aiRef = useRef(ai);
  aiRef.current = ai;

  const ask = useCallback(
    <T,>(message: string, options: DialogOption<T>[]) =>
      new Promise<T>((resolve) => {
        setDialog({
          message,
          options: options as DialogOption<unknown>[],
          resolve: (v) => {
            setDialog(null);
            resolve(v as T);
          },
        });
      }),
    [],
  );

  const gen: Generate = useMemo(() => {
    const base = createGeminiGenerate(ai.apiKey);
    return withHooks(base, {
      onLabel: (l) => setBusy(l),
      beforeCall: async (req: GenRequest) => {
        const limit = aiRef.current.monthlyLimit;
        const u = loadMonthUsage(kv);
        if (!limitReached(u, limit)) return true;
        return ask(
          `Osiągnięto miesięczny limit wywołań AI (${u.calls} z ${limit}). Wykonać kolejne wywołanie${req.label ? `: „${req.label}”` : ''}?`,
          [
            { label: 'Tak, wykonaj', value: true, primary: true },
            { label: 'Nie', value: false },
          ],
        );
      },
      afterCall: (req) => {
        const withSearch = (req.tools ?? []).includes('googleSearch');
        setMonth(recordCall(kv, withSearch));
        setSession((s) => {
          const next = { calls: s.calls + 1, searchCalls: s.searchCalls + (withSearch ? 1 : 0) };
          try {
            sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
          } catch {
            /* ignoruj */
          }
          return next;
        });
      },
    });
  }, [ai.apiKey, ask, kv]);

  /** Uruchamia zadanie AI ze wskaźnikiem ładowania. */
  const run = useCallback(async <T,>(label: string, task: (g: Generate) => Promise<T>): Promise<T> => {
    setBusy(label);
    try {
      return await task(gen);
    } finally {
      setBusy(null);
    }
  }, [gen]);

  return { gen, run, busy, setBusy, month, session, dialog, ask, kv };
}
