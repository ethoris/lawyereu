// Stan powiadomień push na tym urządzeniu: przełącznik (zapamiętany lokalnie), rejestracja tokenu w bazie
// (RPC register_push_token) po zalogowaniu i przy każdym starcie, wyrejestrowanie przy wyłączeniu.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useRepository, useSession } from '../data/DataProvider';
import type { PushStatus } from '../lib/push';
import { configureForegroundHandler, obtainPushToken, pushSupported } from './native';

const PREF_KEY = 'radar.push.enabled';
const TOKEN_KEY = 'radar.push.token';

interface PushValue {
  /** Użytkownik włączył powiadomienia na tym urządzeniu. */
  enabled: boolean;
  status: PushStatus;
  detail: string | null;
  busy: boolean;
  /** false na webie. */
  supported: boolean;
  enable: () => Promise<void>;
  disable: () => Promise<void>;
  /** Po „Usuń moje dane”: wyłącza lokalnie bez wywołań serwera (tokeny usunęła już baza). */
  forgetLocal: () => Promise<void>;
}

const PushContext = createContext<PushValue | null>(null);

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function PushProvider({ children }: { children: ReactNode }) {
  const repo = useRepository();
  const { auth, userId } = useSession();
  const [loaded, setLoaded] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState<PushStatus>(pushSupported ? 'off' : 'unsupported-web');
  const [detail, setDetail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const token = useRef<string | null>(null);
  /** `${userId}:${token}` ostatniej udanej rejestracji – bez powtórnego RPC po włączeniu przełącznika. */
  const registeredFor = useRef<string | null>(null);

  useEffect(() => {
    configureForegroundHandler();
    let cancelled = false;
    void Promise.all([AsyncStorage.getItem(PREF_KEY), AsyncStorage.getItem(TOKEN_KEY)])
      .then(([pref, saved]) => {
        if (cancelled) return;
        token.current = saved;
        setEnabled(pushSupported && pref === '1');
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const savePref = useCallback(async (on: boolean, newToken: string | null) => {
    token.current = newToken;
    setEnabled(on);
    try {
      await AsyncStorage.multiSet([
        [PREF_KEY, on ? '1' : '0'],
        [TOKEN_KEY, newToken ?? ''],
      ]);
    } catch (e) {
      console.warn('[push] Zapis ustawienia:', message(e));
    }
  }, []);

  // Start aplikacji i każda nowa sesja (także po „Usuń moje dane”): odśwież rejestrację, bez pytania o zgodę.
  useEffect(() => {
    if (!loaded || !enabled || !pushSupported || auth !== 'signed-in' || !userId) return;
    let cancelled = false;
    void (async () => {
      const result = await obtainPushToken({ ask: false });
      if (cancelled) return;
      if (!result.ok) {
        setStatus(result.status);
        setDetail(result.detail ?? null);
        return;
      }
      try {
        const key = `${userId}:${result.token}`;
        if (registeredFor.current !== key) {
          await repo.registerPushToken(result.token, result.platform);
          registeredFor.current = key;
        }
        if (cancelled) return;
        if (result.token !== token.current) await savePref(true, result.token);
        setStatus('on');
        setDetail(null);
      } catch (e) {
        if (!cancelled) {
          setStatus('error');
          setDetail(message(e));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loaded, enabled, auth, userId, repo, savePref]);

  const enable = useCallback(async () => {
    if (!pushSupported) {
      setStatus('unsupported-web');
      return;
    }
    setBusy(true);
    setDetail(null);
    try {
      const result = await obtainPushToken({ ask: true });
      if (!result.ok) {
        setStatus(result.status);
        setDetail(result.detail ?? null);
        return;
      }
      if (auth !== 'signed-in') {
        setStatus('no-session');
        return;
      }
      await repo.registerPushToken(result.token, result.platform);
      registeredFor.current = `${userId}:${result.token}`;
      await savePref(true, result.token);
      setStatus('on');
    } catch (e) {
      setStatus('error');
      setDetail(message(e));
    } finally {
      setBusy(false);
    }
  }, [auth, userId, repo, savePref]);

  const disable = useCallback(async () => {
    setBusy(true);
    setDetail(null);
    try {
      if (auth === 'signed-in') {
        let current = token.current || null;
        if (!current) {
          const result = await obtainPushToken({ ask: false });
          current = result.ok ? result.token : null;
        }
        // Bez znanego tokenu usuwamy wszystkie tokeny użytkownika (konto anonimowe = jedno urządzenie).
        await repo.unregisterPushToken(current);
      }
      registeredFor.current = null;
      await savePref(false, null);
      setStatus('off');
    } catch (e) {
      setStatus('error');
      setDetail(`nie udało się wyłączyć powiadomień na serwerze (${message(e)})`);
    } finally {
      setBusy(false);
    }
  }, [auth, repo, savePref]);

  const forgetLocal = useCallback(async () => {
    registeredFor.current = null;
    await savePref(false, null);
    setStatus(pushSupported ? 'off' : 'unsupported-web');
    setDetail(null);
  }, [savePref]);

  const value = useMemo<PushValue>(
    () => ({ enabled, status, detail, busy, supported: pushSupported, enable, disable, forgetLocal }),
    [enabled, status, detail, busy, enable, disable, forgetLocal],
  );
  return <PushContext.Provider value={value}>{children}</PushContext.Provider>;
}

export function usePush(): PushValue {
  const ctx = useContext(PushContext);
  if (!ctx) throw new Error('usePush() poza <PushProvider>');
  return ctx;
}
