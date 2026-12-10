import { useCallback, useEffect, useRef, useState } from 'react';
import { LanguageType } from '../types';

/* ============================================================
   Web Speech API bindings.

   Both hooks are feature-detected: on a browser without the API
   (or a phone with no Hindi voice installed) they report
   `supported === false` so the UI can hide the control and keep
   the typed fallback working. Nothing here throws.
   ============================================================ */

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0?: { transcript?: string };
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

/** Exposed on window by Chrome/Edge/Safari (prefixed) when speech input exists. */
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export type SpeechErrorKind = 'denied' | 'network' | 'no-speech' | 'unsupported' | 'error';

/** The three reply languages the assistant supports. */
export type AssistantLanguage = 'en' | 'hi' | 'hinglish';

export const toBcp47 = (language: AssistantLanguage | LanguageType): string =>
  language === 'en' ? 'en-IN' : 'hi-IN';

const getRecognitionCtor = (): SpeechRecognitionCtor | null => {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return scope.SpeechRecognition || scope.webkitSpeechRecognition || null;
};

const mapError = (code?: string): SpeechErrorKind => {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'denied';
    case 'network':
      return 'network';
    case 'no-speech':
      return 'no-speech';
    default:
      return 'error';
  }
};

export interface UseSpeechRecognition {
  supported: boolean;
  listening: boolean;
  interim: string;
  error: SpeechErrorKind | null;
  start: () => void;
  stop: () => void;
  clearError: () => void;
}

/**
 * One-shot dictation in the current UI language. The final transcript is handed
 * to `onFinal`; nothing is sent to the server until the owner's words are shown.
 */
export const useSpeechRecognition = (
  language: AssistantLanguage,
  onFinal: (transcript: string) => void
): UseSpeechRecognition => {
  const [supported] = useState<boolean>(() => getRecognitionCtor() !== null);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<SpeechErrorKind | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;

  const stop = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch (e) {
      console.warn('Failed to stop speech recognition:', e);
    }
    setListening(false);
    setInterim('');
  }, []);

  const start = useCallback(() => {
    if (!supported || listening) return;
    const Ctor = getRecognitionCtor();
    if (!Ctor) return;

    try {
      const recognition = new Ctor();
      recognition.lang = toBcp47(language);
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result?.[0]?.transcript ?? '';
          if (result.isFinal) finalText += text;
          else interimText += text;
        }
        setInterim(interimText.trim());
        if (finalText.trim()) {
          setInterim('');
          onFinalRef.current(finalText.trim());
        }
      };

      recognition.onerror = (event) => {
        setError(mapError(event?.error));
        setListening(false);
        setInterim('');
      };

      recognition.onend = () => {
        setListening(false);
        setInterim('');
      };

      recognitionRef.current = recognition;
      setError(null);
      setInterim('');
      setListening(true);
      recognition.start();
    } catch (e) {
      console.warn('Speech recognition could not start:', e);
      setListening(false);
      setError('error');
    }
  }, [language, listening, supported]);

  /* Abort on unmount, and whenever the owner flips the language mid-listening. */
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        /* nothing to clean up */
      }
      recognitionRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!listening) return;
    try {
      recognitionRef.current?.abort();
    } catch {
      /* ignore */
    }
    setListening(false);
    setInterim('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  return {
    supported,
    listening,
    interim,
    error,
    start,
    stop,
    clearError: () => setError(null),
  };
};

export interface UseSpeechSynthesis {
  supported: boolean;
  speaking: boolean;
  voiceAvailable: boolean;
  speak: (text: string) => void;
  cancel: () => void;
}

const readVoices = (): SpeechSynthesisVoice[] => {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  try {
    return window.speechSynthesis.getVoices() || [];
  } catch {
    return [];
  }
};

/**
 * Reads an answer out loud in the current UI language. `voiceAvailable` is false
 * when the device has no voice for that language, so the UI can hide the toggle
 * instead of pretending to speak.
 */
export const useSpeechSynthesis = (language: AssistantLanguage): UseSpeechSynthesis => {
  const supported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined';

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(readVoices);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (!supported) return;
    const refresh = () => setVoices(readVoices());
    refresh();
    window.speechSynthesis?.addEventListener?.('voiceschanged', refresh);
    return () => {
      window.speechSynthesis?.removeEventListener?.('voiceschanged', refresh);
    };
  }, [supported]);

  const prefix = language === 'en' ? 'en' : 'hi';
  const voice = voices.find((candidate) => candidate.lang?.toLowerCase().startsWith(prefix));
  const voiceAvailable = !supported ? false : voices.length === 0 ? true : Boolean(voice);

  const cancel = useCallback(() => {
    if (!supported) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
    setSpeaking(false);
  }, [supported]);

  const speak = useCallback(
    (text: string) => {
      if (!supported || !text.trim()) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = toBcp47(language);
        if (voice) utterance.voice = voice;
        utterance.rate = 0.95;
        utterance.onend = () => setSpeaking(false);
        utterance.onerror = () => setSpeaking(false);
        setSpeaking(true);
        window.speechSynthesis.speak(utterance);
      } catch (e) {
        console.warn('Speech synthesis failed:', e);
        setSpeaking(false);
      }
    },
    [language, supported, voice]
  );

  useEffect(() => () => cancel(), [cancel]);

  return { supported, speaking, voiceAvailable, speak, cancel };
};
