import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Mic,
  MicOff,
  Pencil,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

import { api, ApiError } from '../api/client';
import { useTranslation } from '../i18n/I18nContext';
import {
  AssistantLanguage,
  useSpeechRecognition,
  useSpeechSynthesis,
} from '../hooks/useVoice';
import { AssistantAction, AssistantReply } from '../types';
import { cn, IconButton } from './ui';
import type { NavTab } from './BottomNav';

interface VoiceAssistantProps {
  /** Return period being discussed, so the answer matches the screen behind it. */
  period: string;
  onNavigate: (tab: NavTab, entryId?: number | null) => void;
}

interface Bubble {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  reply?: AssistantReply;
  failed?: boolean;
  /** Original question, so a failed answer can be retried in one tap. */
  retryOf?: string;
}

/** idle -> listening -> draft -> thinking -> speaking; errors are reported separately. */
type AssistantState = 'idle' | 'listening' | 'draft' | 'thinking' | 'speaking';

const SPEAK_STORAGE_KEY = 'khatagst_assistant_speak';
const LANG_STORAGE_KEY = 'khatagst_assistant_lang';
const MAX_BUBBLES = 30;
/** The composer grows with the question, then scrolls instead of eating the transcript. */
const MAX_INPUT_HEIGHT = 96;

const readSpeakPreference = (): boolean => {
  try {
    return localStorage.getItem(SPEAK_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
};

const readLanguagePreference = (fallback: 'en' | 'hi'): AssistantLanguage => {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'en' || saved === 'hi' || saved === 'hinglish') return saved;
  } catch {
    /* storage may be disabled; fall through to the app language */
  }
  return fallback;
};

const LANGUAGE_OPTIONS: Array<{ id: AssistantLanguage; label: string }> = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'हिंदी' },
  { id: 'hinglish', label: 'Hinglish' },
];

/**
 * Bilingual (English / Hindi / Hinglish) voice assistant.
 *
 * Audio never leaves the device: speech recognition turns the owner's voice into
 * text locally, and the text — after they have read and edited it — is the only
 * thing sent to the backend. The backend answers from deterministic validation
 * results for this owner only, so every reply could also be seen on the Review
 * or Summary screen.
 *
 * The panel is read-only by design: it can navigate, never mutate. Any change to
 * an invoice happens in Review, through the existing confirmed flow.
 */
export const VoiceAssistant: React.FC<VoiceAssistantProps> = ({ period, onNavigate }) => {
  const { t, language: uiLanguage } = useTranslation();

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [state, setState] = useState<AssistantState>('idle');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [replyLanguage, setReplyLanguage] = useState<AssistantLanguage>(() =>
    readLanguagePreference(uiLanguage)
  );
  const [speakEnabled, setSpeakEnabled] = useState<boolean>(readSpeakPreference);
  /** Which answer is being read aloud, so only that bubble offers "Stop". */
  const [speakingId, setSpeakingId] = useState<number | null>(null);

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const nextId = useRef(1);

  const synthesis = useSpeechSynthesis(replyLanguage);

  /** Recognition fills the draft — it never sends on its own. */
  const recognition = useSpeechRecognition(replyLanguage, (transcript) => {
    setDraft(transcript);
    setState('draft');
    window.setTimeout(() => inputRef.current?.focus(), 40);
  });

  const ask = useCallback(
    async (raw: string) => {
      const question = raw.trim();
      if (!question || state === 'thinking') return;

      setDraft('');
      setSpeakingId(null);
      // A new question interrupts the previous answer instead of talking over it.
      synthesis.cancel();
      setState('thinking');
      setBubbles((prev) =>
        [...prev, { id: nextId.current++, role: 'user' as const, text: question }].slice(
          -MAX_BUBBLES
        )
      );

      try {
        const reply = await api.assistant.query({
          text: question,
          // The reply language is a hint: the backend answers in whatever the
          // owner actually wrote in when it can tell.
          locale: replyLanguage,
          period,
        });

        const bubbleId = nextId.current++;
        const shouldSpeak = speakEnabled && synthesis.voiceAvailable;

        setBubbles((prev) =>
          [
            ...prev,
            {
              id: bubbleId,
              role: 'assistant' as const,
              text: reply.reply,
              reply,
            },
          ].slice(-MAX_BUBBLES)
        );

        if (shouldSpeak) {
          setState('speaking');
          setSpeakingId(bubbleId);
          synthesis.speak(reply.speech || reply.reply);
        } else {
          setState('idle');
        }
      } catch (err) {
        // Auth expiry and network failure are different problems for the owner.
        const isAuth = err instanceof ApiError && err.status === 401;
        setBubbles((prev) =>
          [
            ...prev,
            {
              id: nextId.current++,
              role: 'assistant' as const,
              text: isAuth ? t('assistant.errorAuth') : t('assistant.requestFailed'),
              failed: true,
              // A expired session cannot be retried by resending; it needs a login.
              retryOf: isAuth ? undefined : question,
            },
          ].slice(-MAX_BUBBLES)
        );
        setState('idle');
      }
    },
    [period, replyLanguage, speakEnabled, state, synthesis, t]
  );

  /* Suggestions follow the reply language, but the typed/voice input works without them. */
  useEffect(() => {
    let cancelled = false;
    api.assistant
      .suggestions(replyLanguage)
      .then((items) => {
        if (!cancelled) setSuggestions(items.map((item) => item.text));
      })
      .catch(() => {
        if (!cancelled) setSuggestions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [replyLanguage]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [bubbles, state, open]);

  const closePanel = useCallback(() => {
    setOpen(false);
    // Give the focus back to the launcher instead of dropping it on <body>.
    window.setTimeout(() => triggerRef.current?.focus(), 0);
  }, []);

  /* Closing the sheet must stop the mic, the voice, and any stale mic error. */
  useEffect(() => {
    if (!open) {
      recognition.stop();
      recognition.clearError();
      synthesis.cancel();
      setState('idle');
      setSpeakingId(null);
      setDraft('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closePanel();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, closePanel]);

  /* The speaking state must end when the utterance ends. */
  useEffect(() => {
    if (state === 'speaking' && !synthesis.speaking) {
      setState('idle');
      setSpeakingId(null);
    }
  }, [synthesis.speaking, state]);

  /* Grow the composer with what has been written or dictated. */
  useEffect(() => {
    const el = inputRef.current;
    if (!el || !el.scrollHeight) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_INPUT_HEIGHT)}px`;
  }, [draft, recognition.interim, state, open]);

  const toggleSpeak = () => {
    const next = !speakEnabled;
    setSpeakEnabled(next);
    if (!next) {
      synthesis.cancel();
      setSpeakingId(null);
      setState('idle');
    }
    try {
      localStorage.setItem(SPEAK_STORAGE_KEY, next ? 'on' : 'off');
    } catch (e) {
      console.warn('Could not persist the speak preference:', e);
    }
  };

  const changeLanguage = (next: AssistantLanguage) => {
    setReplyLanguage(next);
    synthesis.cancel();
    recognition.stop();
    setSpeakingId(null);
    setState('idle');
    try {
      localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch (e) {
      console.warn('Could not persist the assistant language:', e);
    }
  };

  const clearConversation = () => {
    setBubbles([]);
    setDraft('');
    synthesis.cancel();
    recognition.stop();
    setSpeakingId(null);
    setState('idle');
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const runAction = (action: AssistantAction) => {
    closePanel();
    onNavigate(action.target as NavTab, action.entry_id ?? null);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    void ask(draft);
  };

  /* Enter sends, Shift+Enter starts a new line. */
  const onComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void ask(draft);
    }
  };

  const startListening = () => {
    recognition.clearError();
    setDraft('');
    setSpeakingId(null);
    setState('listening');
    recognition.start();
  };

  const stopListening = () => {
    recognition.stop();
    // Keep whatever was heard so the owner can review it before sending.
    setState(recognition.interim ? 'draft' : 'idle');
  };

  useEffect(() => {
    if (recognition.error) setState('idle');
  }, [recognition.error]);

  const recognitionError = (): string | null => {
    switch (recognition.error) {
      case 'denied':
        return t('assistant.errorDenied');
      case 'network':
        return t('assistant.errorNetwork');
      case 'no-speech':
        return t('assistant.errorNoSpeech');
      case 'error':
        return t('assistant.errorGeneric');
      default:
        return null;
    }
  };

  const busy = state === 'thinking';
  const listening = state === 'listening';
  const error = recognitionError();
  /* The disclaimer belongs to the conversation, not to every single answer. */
  const firstAnswerId = bubbles.find((bubble) => bubble.role === 'assistant')?.id ?? null;

  /* ---------------- closed state: the launcher card ---------------- */
  if (!open) {
    return (
      <div
        className={cn(
          // Sits above the mobile dock, and in the page corner on desktop.
          'fixed right-3 z-50 w-[260px] max-w-[85vw]',
          'bottom-[calc(5.75rem+env(safe-area-inset-bottom))]',
          'lg:bottom-8 lg:right-8'
        )}
      >
        <div className="nb-card px-3.5 py-3">
          <h2
            id="assistant-launch-title"
            className="nb-safe-text text-[14px] font-bold leading-tight text-ink"
          >
            {t('assistant.launchTitle')}
          </h2>
          <p
            id="assistant-launch-subtitle"
            className="nb-safe-text mt-0.5 text-[12px] leading-snug text-muted"
          >
            {t('assistant.launchSubtitle')}
          </p>

          {/* Icon + visible label: the control never reads as an empty circle */}
          <button
            ref={triggerRef}
            type="button"
            onClick={() => {
              setOpen(true);
              // Focus the panel, not the field: on a phone that avoids throwing the
              // keyboard up over the sheet before voice or typing is chosen.
              window.setTimeout(() => panelRef.current?.focus(), 60);
            }}
            // Name keeps the visible label (WCAG label-in-name) and still says what it opens.
            aria-label={`${t('assistant.tapToSpeak')}: ${t('assistant.open')}`}
            aria-describedby="assistant-launch-subtitle"
            title={t('assistant.open')}
            aria-haspopup="dialog"
            aria-expanded={false}
            className={cn(
              'nb-hover mt-2.5 flex h-12 w-full items-center justify-center gap-2',
              'rounded-full border-[1.5px] border-ink bg-ink px-4 text-white'
            )}
            style={{ boxShadow: 'var(--shadow-sm)' }}
          >
            <Mic className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            <span className="text-[14px] font-semibold leading-snug">
              {t('assistant.tapToSpeak')}
            </span>
          </button>
        </div>
      </div>
    );
  }

  /* ---------------- open state: the assistant sheet ---------------- */
  return (
    <div
      role="dialog"
      ref={panelRef}
      tabIndex={-1}
      aria-label={t('assistant.title')}
      aria-modal="false"
      className={cn(
        'nb-card fixed z-50 flex flex-col overflow-hidden p-0',
        'h-[min(78vh,620px)]',
        'left-3 right-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))]',
        'lg:bottom-8 lg:left-auto lg:right-8 lg:w-[420px]'
      )}
    >
      {/* Header: identity, what period the answers cover, and the panel controls */}
      <div className="flex items-center justify-between gap-2 border-b-[1.5px] border-ink px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-[1.5px] border-ink bg-green"
            aria-hidden="true"
          >
            <Sparkles className="h-4 w-4 text-ink" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-[14px] font-bold leading-tight text-ink">
              {t('assistant.title')}
            </h2>
            <p className="truncate text-[12px] leading-tight text-muted">
              {t('assistant.periodContext', { period })}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {synthesis.supported && synthesis.voiceAvailable ? (
            <IconButton
              label={t('assistant.speakReplies')}
              active={speakEnabled}
              aria-pressed={speakEnabled}
              onClick={toggleSpeak}
            >
              {speakEnabled ? (
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <VolumeX className="h-4 w-4" aria-hidden="true" />
              )}
            </IconButton>
          ) : null}

          {bubbles.length > 0 ? (
            <IconButton label={t('assistant.clear')} onClick={clearConversation}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </IconButton>
          ) : null}

          <IconButton label={t('assistant.close')} onClick={closePanel}>
            <X className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      {/* Language selector: the reply follows what the owner writes, this is the fallback */}
      <div
        role="group"
        aria-label={t('assistant.replyLanguage')}
        className="flex flex-wrap items-center gap-1.5 border-b-[1.5px] border-ink/15 px-3 py-1.5"
      >
        <span className="mr-0.5 text-[12px] font-medium text-muted">
          {t('assistant.replyLanguage')}
        </span>
        {LANGUAGE_OPTIONS.map((option) => {
          const active = replyLanguage === option.id;
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => changeLanguage(option.id)}
              aria-pressed={active}
              className={cn(
                'rounded-full border-[1.5px] border-ink px-3 text-[12px] font-semibold',
                active ? 'bg-green text-ink' : 'bg-white text-ink'
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {/* Transcript — the only growing region, so the composer is never pushed off-screen */}
      <div
        ref={scrollRef}
        role="log"
        aria-live="polite"
        aria-busy={busy}
        aria-label={t('assistant.transcript')}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-3"
      >
        {bubbles.length === 0 ? (
          <div className="flex flex-col gap-4 py-1">
            <div className="rounded-2xl rounded-tl-md border-[1.5px] border-ink bg-lavender-tint px-3 py-3">
              <p className="text-[13px] leading-relaxed text-ink">{t('assistant.intro')}</p>
            </div>

            {suggestions.length > 0 ? (
              <div className="flex flex-col gap-2">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">
                  {t('assistant.suggestions')}
                </p>
                <div className="flex flex-col items-start gap-2">
                  {suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => void ask(suggestion)}
                      className="nb-row nb-hover w-full px-3 py-2.5 text-left text-[13px] font-medium leading-snug text-ink"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {bubbles.map((bubble) =>
          bubble.role === 'user' ? (
            <div key={bubble.id} className="flex justify-end">
              <p
                className="max-w-[85%] rounded-2xl rounded-tr-md border-[1.5px] border-ink bg-ink px-3 py-2 text-[13px] leading-relaxed text-white"
                aria-label={`${t('assistant.you')}: ${bubble.text}`}
              >
                {bubble.text}
              </p>
            </div>
          ) : (
            <div key={bubble.id} className="flex flex-col gap-2">
              <div
                className={cn(
                  'max-w-[92%] rounded-2xl rounded-tl-md border-[1.5px] border-ink px-3 py-2 text-[13px] leading-relaxed',
                  bubble.failed ? 'bg-danger-tint text-ink' : 'bg-lavender-tint text-ink'
                )}
              >
                <div className="flex items-start gap-1.5">
                  {bubble.failed ? (
                    <AlertCircle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blocking-text"
                      aria-hidden="true"
                    />
                  ) : null}
                  <p className="nb-safe-text min-w-0">{bubble.text}</p>
                </div>

                {/* The grounding note is a footnote on the conversation, shown once */}
                {bubble.reply && bubble.id === firstAnswerId ? (
                  <p className="mt-2 border-t border-ink/15 pt-1.5 text-[12px] leading-snug text-muted">
                    {t('assistant.groundedNote')}
                  </p>
                ) : null}
              </div>

              {/* Where the answer points — read-only navigation, never an edit */}
              {bubble.reply?.actions?.length ? (
                <div className="flex flex-wrap gap-2">
                  {bubble.reply.actions.map((action, index) => (
                    <button
                      key={`${bubble.id}-${action.target}-${index}`}
                      type="button"
                      onClick={() => runAction(action)}
                      className="nb-pill nb-hover border-[1.5px] border-ink bg-green px-3 text-[12px] font-semibold text-ink"
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
              ) : null}

              {/* A failed answer can be retried in place, without retyping */}
              {bubble.failed && bubble.retryOf ? (
                <button
                  type="button"
                  onClick={() => void ask(bubble.retryOf!)}
                  disabled={busy}
                  className={cn(
                    'nb-pill nb-hover w-fit border-[1.5px] border-ink px-3 text-[12px] font-semibold',
                    busy ? 'bg-disabled-bg text-disabled-text' : 'bg-white text-ink'
                  )}
                >
                  {t('assistant.retry')}
                </button>
              ) : null}

              {/* Per-message speech controls: replay, and stop only on the answer playing */}
              {bubble.reply && synthesis.supported && synthesis.voiceAvailable ? (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setState('speaking');
                      setSpeakingId(bubble.id);
                      synthesis.speak(bubble.reply!.speech || bubble.reply!.reply);
                    }}
                    className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink underline decoration-1 underline-offset-2"
                    aria-label={t('assistant.replay')}
                  >
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('assistant.replay')}
                  </button>

                  {speakingId === bubble.id && synthesis.speaking ? (
                    <button
                      type="button"
                      onClick={() => {
                        synthesis.cancel();
                        setSpeakingId(null);
                        setState('idle');
                      }}
                      className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink underline decoration-1 underline-offset-2"
                      aria-label={t('assistant.stopSpeaking')}
                    >
                      <Square className="h-3 w-3" aria-hidden="true" />
                      {t('assistant.stopSpeaking')}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          )
        )}

        {busy ? (
          <div className="flex flex-col gap-2">
            <div
              className="flex w-fit items-center gap-1.5 rounded-2xl rounded-tl-md border-[1.5px] border-ink bg-lavender-tint px-3 py-3"
              aria-hidden="true"
            >
              <span className="h-2 w-2 animate-bounce rounded-full bg-ink/40 [animation-delay:-300ms]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-ink/40 [animation-delay:-150ms]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-ink/40" />
            </div>
            <span className="sr-only">{t('assistant.thinking')}</span>
          </div>
        ) : null}
      </div>

      {/* Live status: one visible line per state, never colour alone */}
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-[26px] items-center gap-1.5 border-t border-ink/15 px-3 py-0.5 text-[12px] font-medium text-ink"
      >
        {listening ? (
          <>
            <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-ink" aria-hidden="true" />
            {t('assistant.listening')}
          </>
        ) : state === 'draft' ? (
          <>
            <Pencil className="h-3 w-3 shrink-0" aria-hidden="true" />
            {t('assistant.reviewTranscript')}
          </>
        ) : busy ? (
          t('assistant.thinking')
        ) : speakingId !== null ? (
          <>
            <Volume2 className="h-3 w-3 shrink-0" aria-hidden="true" />
            {t('assistant.speaking')}
          </>
        ) : (
          <span className="text-muted">{t('assistant.idleHint')}</span>
        )}
      </div>

      {/* Input: typing, dictating and sending all land in the same editable field */}
      <form onSubmit={submit} className="flex items-end gap-2 border-t-[1.5px] border-ink px-3 py-2.5">
        <label htmlFor="assistant-input" className="sr-only">
          {t('assistant.inputLabel')}
        </label>
        <textarea
          id="assistant-input"
          ref={inputRef}
          rows={1}
          value={listening && recognition.interim ? recognition.interim : draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (state === 'draft') setState('idle');
          }}
          onKeyDown={onComposerKeyDown}
          placeholder={listening ? t('assistant.listening') : t('assistant.placeholder')}
          aria-label={t('assistant.inputLabel')}
          readOnly={listening}
          className={cn(
            'nb-input block min-h-[44px] min-w-0 flex-1 resize-none px-3 py-2.5 text-[13px] leading-snug text-ink',
            'placeholder:text-muted focus-visible:outline-none',
            listening && 'bg-lavender-tint'
          )}
        />

        {recognition.supported ? (
          <button
            type="button"
            onClick={() => (listening ? stopListening() : startListening())}
            aria-label={listening ? t('assistant.stopListening') : t('assistant.mic')}
            aria-pressed={listening}
            title={listening ? t('assistant.stopListening') : t('assistant.mic')}
            className={cn(
              'relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[1.5px] border-ink',
              listening ? 'bg-ink text-white' : 'nb-hover bg-white text-ink'
            )}
          >
            {listening ? (
              <span
                className="absolute inset-0 animate-ping rounded-full border-[1.5px] border-ink/30"
                aria-hidden="true"
              />
            ) : null}
            {listening ? (
              <MicOff className="h-[18px] w-[18px]" aria-hidden="true" />
            ) : (
              <Mic className="h-[18px] w-[18px]" aria-hidden="true" />
            )}
          </button>
        ) : null}

        <button
          type="submit"
          aria-label={t('assistant.send')}
          title={t('assistant.send')}
          disabled={busy || !draft.trim()}
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[1.5px] border-ink',
            busy || !draft.trim()
              ? 'bg-disabled-bg text-disabled-text'
              : 'nb-hover bg-green text-ink'
          )}
        >
          <Send className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </form>

      {/* Honest capability and privacy notes: never pretend the mic or a voice exists */}
      <div className="flex flex-col gap-1 border-t-[1.5px] border-ink/15 px-3 py-1.5">
        <p className="flex items-start gap-1.5 text-[12px] leading-snug text-muted">
          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t('assistant.noAudioNote')}
        </p>

        {!recognition.supported ? (
          <p className="flex items-start gap-1.5 text-[12px] leading-snug text-muted">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {t('assistant.unsupportedMic')}
          </p>
        ) : null}

        {synthesis.supported && !synthesis.voiceAvailable ? (
          <p className="text-[12px] leading-snug text-muted">{t('assistant.unsupportedSpeak')}</p>
        ) : null}

        {error ? (
          <p className="flex items-start gap-1.5 text-[12px] leading-snug text-blocking-text">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
};
