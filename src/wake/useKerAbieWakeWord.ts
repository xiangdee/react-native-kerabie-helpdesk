import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { greetingHints, heardWake, wakeNames } from './wakeWord';

export interface KerAbieWakeWordOptions {
  /** The agent's name, for example "Kerabie Agent" or "Ted". Saying it (alone, or after "hi", "hey", "hello") wakes the agent. */
  name: string;
  /** Called once when the name is heard. Start the agent here. Listening stops until `enabled` is true again. */
  onWake: () => void;
  /**
   * Listen only while this is true. Pass false while a call is going (the microphone is the call's), while the agent is
   * unavailable, and whenever your app should not be listening. Default true.
   */
  enabled?: boolean;
  /** Other spellings the speech engine produces for the name ("carabie" for "Kerabie"). */
  aliases?: string[];
  /** BCP 47 language of the speech, for example "en-US" (default) or "en-NG". */
  language?: string;
  /** Only use recognition that runs on the phone, so no audio leaves it (default true). When the phone cannot, it does not listen. */
  onDeviceOnly?: boolean;
}

export type KerAbieWakeWordState = 'off' | 'asking' | 'listening' | 'denied' | 'unsupported';

/** How long to wait before listening again after the speech engine stops by itself (it ends a session after a while). */
const RESTART_DELAY_MS = 400;
/** After this many failures in a row it gives up, rather than draining the battery in a loop. */
const MAX_FAILURES = 5;

/**
 * Wake the AI agent by saying its name. Needs `expo-speech-recognition` and a development build (not Expo Go). It listens
 * only while the app is in the foreground and `enabled` is true, asks for microphone and speech permission the first time,
 * and by default only uses recognition that runs on the phone.
 *
 *   const agent = useKerAbieAgent({ ... })
 *   const wake = useKerAbieWakeWord({ name: 'Ted', enabled: agent.call.state.phase === 'idle', onWake: agent.start })
 */
export function useKerAbieWakeWord({ name, onWake, enabled = true, aliases, language = 'en-US', onDeviceOnly = true }: KerAbieWakeWordOptions) {
  const [state, setState] = useState<KerAbieWakeWordState>('off');
  // The app's state can be unknown for a moment at start (null on some Android builds): only a known background counts as not being on screen.
  const [foreground, setForeground] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
  const onWakeRef = useRef(onWake);
  onWakeRef.current = onWake;
  const names = useRef(wakeNames(name, aliases));
  names.current = wakeNames(name, aliases);
  const listening = useRef(false);
  /** We want to be listening. Cleared only by our own stop, so an engine that ends or errors by itself is started again. */
  const wanted = useRef(false);
  const failures = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setForeground(s === 'active'));
    setForeground(AppState.currentState === 'active');
    return () => sub.remove();
  }, []);

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    wanted.current = false;
    if (listening.current) {
      listening.current = false;
      try { ExpoSpeechRecognitionModule.abort(); } catch { /* already stopped */ }
    }
  }, []);

  const begin = useCallback(() => {
    if (listening.current) return;
    listening.current = true;
    wanted.current = true;
    if (__DEV__) console.log('[Kerabie wake] asking the phone to listen (SDK source, with audio logs)');
    if (__DEV__ && Platform.OS === 'ios') {
      // Another audio library (a call SDK) may have left the phone's audio session in a mode with no microphone.
      try { console.log('[Kerabie wake] audio session before listening:', JSON.stringify(ExpoSpeechRecognitionModule.getAudioSessionCategoryAndOptionsIOS())); } catch (e) { console.log('[Kerabie wake] audio session could not be read:', String(e)); }
    }
    try {
      ExpoSpeechRecognitionModule.start({
        lang: language,
        interimResults: true,
        continuous: true,
        requiresOnDeviceRecognition: onDeviceOnly,
        // Helps the engine hear the name as a word it should expect.
        contextualStrings: greetingHints(name),
        // In development: loudness events show whether the microphone is delivering sound at all.
        ...(__DEV__ ? { volumeChangeEventOptions: { enabled: true, intervalMillis: 250 } } : {}),
      });
    } catch (e) {
      if (__DEV__) console.log('[Kerabie wake] could not start:', String(e));
      listening.current = false;
      failures.current += 1;
    }
  }, [language, name, onDeviceOnly]);

  // Decide whether to listen: enabled, in the foreground, permitted and supported.
  useEffect(() => {
    if (!enabled || !foreground) {
      if (__DEV__) console.log('[Kerabie wake] not listening:', { enabled, foreground });
      stop();
      setState('off');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        if (onDeviceOnly && !ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) { if (!cancelled) setState('unsupported'); return; }
        if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) { if (!cancelled) setState('unsupported'); return; }
        if (!cancelled) setState('asking');
        const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
        if (cancelled) return;
        if (!perm.granted) { setState('denied'); return; }
        failures.current = 0;
        setState('listening');
        begin();
      } catch {
        if (!cancelled) setState('unsupported');
      }
    })();
    return () => {
      cancelled = true;
      stop();
    };
  }, [enabled, foreground, onDeviceOnly, begin, stop]);

  useSpeechRecognitionEvent('result', (event) => {
    const heard = event.results?.[0]?.transcript;
    // In development, show what the phone heard, so a name it keeps mishearing can be added to `aliases`.
    if (__DEV__ && heard) console.log('[Kerabie wake] heard:', JSON.stringify(heard), heardWake(heard, names.current) ? '-> wake' : '');
    if (!heard || !heardWake(heard, names.current)) return;
    // Stop first: the call that follows needs the microphone.
    stop();
    setState('off');
    onWakeRef.current();
  });

  // The engine ends a session by itself after a while, and reports silence as an error: listen again in both cases, unless
  // it keeps failing. (Starting again only on 'end' was not enough: the error cleared the flag 'end' looked at, so after the
  // first quiet moment it never listened again.)
  const again = useCallback(() => {
    listening.current = false;
    if (!wanted.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!wanted.current) return;
      if (failures.current >= MAX_FAILURES) {
        if (__DEV__) console.log('[Kerabie wake] gave up after', failures.current, 'failures in a row');
        return;
      }
      begin();
    }, RESTART_DELAY_MS);
  }, [begin]);

  // Development only: where the chain stops when nothing is heard (microphone opened, sound arriving, speech detected).
  const volumeTicks = useRef(0);
  useSpeechRecognitionEvent('audiostart', () => { if (__DEV__) console.log('[Kerabie wake] microphone opened'); });
  useSpeechRecognitionEvent('audioend', () => { if (__DEV__) console.log('[Kerabie wake] microphone closed'); });
  useSpeechRecognitionEvent('speechstart', () => { if (__DEV__) console.log('[Kerabie wake] speech detected'); });
  useSpeechRecognitionEvent('nomatch', () => { if (__DEV__) console.log('[Kerabie wake] speech heard but not understood'); });
  useSpeechRecognitionEvent('volumechange', (e) => {
    // Roughly every two seconds: -2 is silence, up to 10 for loud.
    // Anything above silence is logged at once, so speaking shows up even between the two-second ticks.
    if (__DEV__ && (e.value > -1.5 || volumeTicks.current++ % 8 === 0)) console.log('[Kerabie wake] sound level', e.value.toFixed(1), e.value > -1.5 ? '(sound)' : '');
  });

  useSpeechRecognitionEvent('start', () => {
    if (__DEV__) console.log('[Kerabie wake] the phone started listening');
  });

  useSpeechRecognitionEvent('end', () => {
    if (__DEV__) console.log('[Kerabie wake] the phone stopped listening; starting again:', wanted.current);
    again();
  });

  useSpeechRecognitionEvent('error', (event) => {
    if (__DEV__) console.log('[Kerabie wake] error:', event.error, event.message ?? '');
    // Hearing nothing for a while is normal, not a failure.
    if (event.error !== 'no-speech' && event.error !== 'aborted') failures.current += 1;
    if (event.error === 'not-allowed') {
      wanted.current = false;
      setState('denied');
    }
    again();
  });

  return { state };
}
