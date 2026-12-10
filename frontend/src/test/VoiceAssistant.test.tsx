import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { VoiceAssistant } from '../components/VoiceAssistant';
import { I18nProvider } from '../i18n/I18nContext';
import { api, ApiError } from '../api/client';
import { AssistantReply } from '../types';

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<any>('../api/client');
  return {
    ...actual,
    api: {
      ...actual.api,
      assistant: {
        query: vi.fn(),
        suggestions: vi.fn(),
      },
    },
  };
});

const reply = (overrides: Partial<AssistantReply> = {}): AssistantReply => ({
  intent: 'blocking_errors',
  locale: 'en',
  detected_language: 'en',
  reply:
    'There are 3 blocking errors in 2026-11, plus 1 warning. Export stays locked until they are fixed.',
  speech: 'There are 3 blocking errors in 2026-11.',
  provider: 'rule',
  confidence: 0.75,
  period: '2026-11',
  actions: [{ type: 'navigate', target: 'review', label: 'Open review', entry_id: 42 }],
  facts: {
    period: '2026-11',
    scheme: 'Regular',
    entries_total: 4,
    entries_reviewed: 4,
    readiness_pct: 25,
    blocking: 3,
    warning: 1,
    info: 0,
    sales: 125000,
    tax_collected: 22500,
    purchases_itc: 45000,
    excluded_entries: 3,
    next_action_key: 'fix_blocking_errors',
    next_action_params: { count: 3 },
    rate_table_version: '2023-10-01',
    rate_table_has_unverified: true,
    top_rule_ids: ['R01'],
    deadlines: [{ return_type: 'GSTR-1', due_date: '2026-12-11', verified: false }],
  },
  suggestions: [],
  read_only: true,
  ...overrides,
});

/** Minimal fake of the Web Speech API recognition surface. */
class FakeRecognition {
  static instance: FakeRecognition | null = null;
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onresult: ((event: any) => void) | null = null;
  onerror: ((event: any) => void) | null = null;
  onend: (() => void) | null = null;
  onstart: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn(() => this.onend?.());
  abort = vi.fn();
  constructor() {
    FakeRecognition.instance = this;
  }
}

const renderAssistant = async (onNavigate = vi.fn(), initialLang?: string) => {
  if (initialLang) localStorage.setItem('khatagst_lang', initialLang);
  render(
    <I18nProvider>
      <VoiceAssistant period="2026-11" onNavigate={onNavigate} />
    </I18nProvider>
  );
  await waitFor(() => expect(api.assistant.suggestions).toHaveBeenCalled());
  return onNavigate;
};

const openAssistant = () => {
  fireEvent.click(screen.getByRole('button', { name: /ask by voice|आवाज़ से पूछें/i }));
};

const typeAndSend = (text: string) => {
  fireEvent.change(screen.getByLabelText(/Type your question|अपना सवाल लिखें/), {
    target: { value: text },
  });
  fireEvent.click(screen.getByLabelText(/Send question|सवाल भेजें/));
};

beforeEach(() => {
  vi.mocked(api.assistant.suggestions).mockResolvedValue([
    { text: 'How many blocking errors are there?', label: 'How many blocking errors are there?' },
  ]);
  vi.mocked(api.assistant.query).mockResolvedValue(reply());
  localStorage.clear();
  FakeRecognition.instance = null;
});

afterEach(() => {
  vi.clearAllMocks();
  delete (window as any).SpeechRecognition;
  delete (window as any).webkitSpeechRecognition;
  delete (window as any).speechSynthesis;
  delete (window as any).SpeechSynthesisUtterance;
});

describe('VoiceAssistant — launcher', () => {
  it('names itself with a heading, a subtitle and a labelled button', async () => {
    await renderAssistant();

    expect(screen.getByRole('heading', { name: 'Ask KhataGST AI' })).toBeInTheDocument();
    expect(screen.getByText('Ask anything about your GST records')).toBeInTheDocument();

    const button = screen.getByRole('button', { name: /Tap to speak/i });
    // Visible text, not an unlabelled circle...
    expect(button).toHaveTextContent('Tap to speak');
    // ...with the microphone glyph next to it.
    expect(button.querySelector('svg')).not.toBeNull();
  });

  it('keeps the launch label visible at 360px, where it used to be hidden', async () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 });
    try {
      await renderAssistant();
      expect(screen.getByRole('button', { name: /Tap to speak/i })).toHaveTextContent(
        'Tap to speak'
      );
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        value: originalWidth,
      });
    }
  });

  it('orders heading, subtitle and button top to bottom and keeps the label unclipped', async () => {
    await renderAssistant();

    const heading = screen.getByRole('heading', { name: 'Ask KhataGST AI' });
    const subtitle = screen.getByText('Ask anything about your GST records');
    const button = screen.getByRole('button', { name: /Tap to speak/i });

    // Reading order matches the visual order the design asks for.
    const order = heading.compareDocumentPosition(subtitle);
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const buttonOrder = subtitle.compareDocumentPosition(button);
    expect(buttonOrder & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Heading and subtitle share the same card as the button, nothing is detached.
    const card = heading.parentElement!;
    expect(card).toContainElement(button);

    // The label must never be hidden at any breakpoint (the bug that made it look
    // blank was `hidden sm:inline`), and the button must meet the 44px touch target.
    const label = Array.from(button.querySelectorAll('span')).find((span) =>
      span.textContent?.includes('Tap to speak')
    );
    expect(label).toBeDefined();
    expect(label!.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    expect(label!.className).not.toMatch(/(^|\s)sr-only(\s|$)/);
    expect(button.className).toMatch(/\bh-12\b/);

    // Long Hindi copy can wrap instead of overflowing the card.
    expect(heading.className).toMatch(/\bnb-safe-text\b/);
    expect(subtitle.className).toMatch(/\bnb-safe-text\b/);
  });

  it('translates the launcher copy for Hindi users', async () => {
    await renderAssistant(vi.fn(), 'hi');

    expect(screen.getByRole('heading', { name: 'KhataGST AI से पूछें' })).toBeInTheDocument();
    expect(
      screen.getByText('अपने GST रिकॉर्ड के बारे में कुछ भी पूछें')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /बोलने के लिए दबाएँ/ })).toHaveTextContent(
      'बोलने के लिए दबाएँ'
    );
  });
});

describe('VoiceAssistant — panel and history', () => {
  it('opens from the floating button and shows suggestions', async () => {
    await renderAssistant();
    openAssistant();

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(await screen.findByText('How many blocking errors are there?')).toBeInTheDocument();
  });

  it('sends a typed question with the locale and the on-screen period', async () => {
    await renderAssistant();
    openAssistant();
    typeAndSend('how many blocking errors');

    await waitFor(() =>
      expect(api.assistant.query).toHaveBeenCalledWith({
        text: 'how many blocking errors',
        locale: 'en',
        period: '2026-11',
      })
    );

    expect(await screen.findByText(/There are 3 blocking errors/)).toBeInTheDocument();
    expect(screen.getByText(/Read from your validated entries/i)).toBeInTheDocument();
  });

  it('keeps the user bubble in the history after the answer arrives', async () => {
    await renderAssistant();
    openAssistant();
    typeAndSend('how many blocking errors');

    expect(await screen.findByText('how many blocking errors')).toBeInTheDocument();
    expect(await screen.findByText(/There are 3 blocking errors/)).toBeInTheDocument();
  });

  it('navigates where the answer points and closes itself', async () => {
    const onNavigate = await renderAssistant();
    openAssistant();
    typeAndSend('how many blocking errors');

    fireEvent.click(await screen.findByRole('button', { name: 'Open review' }));

    expect(onNavigate).toHaveBeenCalledWith('review', 42);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('VoiceAssistant — transcript review before sending', () => {
  beforeEach(() => {
    (window as any).SpeechRecognition = FakeRecognition;
  });

  it('puts the transcript in the editable field instead of sending it', async () => {
    await renderAssistant();
    openAssistant();

    fireEvent.click(screen.getByLabelText('Ask by voice'));
    const recognition = FakeRecognition.instance!;
    recognition.onresult?.({
      results: [{ isFinal: true, 0: { transcript: 'how many blocking errors' } }],
    });

    const input = screen.getByLabelText('Type your question') as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('how many blocking errors'));
    // Crucially: nothing has been sent yet.
    expect(api.assistant.query).not.toHaveBeenCalled();
    expect(screen.getByText(/Check and edit what was heard/i)).toBeInTheDocument();
  });

  it('sends the edited transcript, not the raw one', async () => {
    await renderAssistant();
    openAssistant();

    fireEvent.click(screen.getByLabelText('Ask by voice'));
    FakeRecognition.instance!.onresult?.({
      results: [{ isFinal: true, 0: { transcript: 'how many blokcing error' } }],
    });

    const input = screen.getByLabelText('Type your question');
    fireEvent.change(input, { target: { value: 'how many blocking errors' } });
    fireEvent.click(screen.getByLabelText('Send question'));

    await waitFor(() =>
      expect(api.assistant.query).toHaveBeenCalledWith(
        expect.objectContaining({ text: 'how many blocking errors' })
      )
    );
  });

  it('dictates in the Hindi locale and shows the Hindi transcript', async () => {
    vi.mocked(api.assistant.query).mockResolvedValue(
      reply({ locale: 'hi', detected_language: 'hi', reply: '2026-11 में 3 रोकने वाली गलतियाँ हैं।' })
    );
    await renderAssistant(vi.fn(), 'hi');
    openAssistant();

    fireEvent.click(screen.getByLabelText('आवाज़ से पूछें'));
    const recognition = FakeRecognition.instance!;
    expect(recognition.lang).toBe('hi-IN');

    recognition.onresult?.({
      results: [{ isFinal: true, 0: { transcript: 'कितनी गलतियाँ हैं' } }],
    });

    const input = screen.getByLabelText('अपना सवाल लिखें') as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('कितनी गलतियाँ हैं'));

    fireEvent.click(screen.getByLabelText('सवाल भेजें'));
    await waitFor(() =>
      expect(api.assistant.query).toHaveBeenCalledWith({
        text: 'कितनी गलतियाँ हैं',
        locale: 'hi',
        period: '2026-11',
      })
    );
  });
});

describe('VoiceAssistant — language handling', () => {
  it('replies in Hinglish when Hinglish is selected', async () => {
    vi.mocked(api.assistant.query).mockResolvedValue(
      reply({
        locale: 'hinglish',
        detected_language: 'hinglish',
        reply: '2026-11 mein 3 blocking galtiyan hain.',
      })
    );

    await renderAssistant();
    openAssistant();

    fireEvent.click(screen.getByRole('button', { name: 'Hinglish' }));
    typeAndSend('kitni blocking galtiyan hain');

    await waitFor(() =>
      expect(api.assistant.query).toHaveBeenCalledWith(
        expect.objectContaining({ locale: 'hinglish' })
      )
    );
    expect(await screen.findByText(/2026-11 mein 3 blocking galtiyan hain/)).toBeInTheDocument();
  });

  it('remembers the chosen reply language', async () => {
    await renderAssistant();
    openAssistant();

    fireEvent.click(screen.getByRole('button', { name: 'हिंदी' }));
    expect(localStorage.getItem('khatagst_assistant_lang')).toBe('hi');
  });

  it('defaults the reply language to the app language', async () => {
    await renderAssistant(vi.fn(), 'hi');
    openAssistant();
    expect(screen.getByRole('button', { name: 'हिंदी' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('VoiceAssistant — speech output', () => {
  const installSynthesis = (speak = vi.fn()) => {
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        getVoices: () => [{ lang: 'en-IN', name: 'English India' }],
        speak,
        cancel: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    (window as any).SpeechSynthesisUtterance = class {
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(public text: string) {}
    };
    return speak;
  };

  it('reads the answer aloud while voice replies are on', async () => {
    const speak = installSynthesis();
    await renderAssistant();
    openAssistant();
    typeAndSend('how many blocking errors');

    await waitFor(() => expect(speak).toHaveBeenCalledTimes(1));
    expect(await screen.findByLabelText('Read this again out loud')).toBeInTheDocument();
  });

  it('stays silent after the speak toggle is switched off', async () => {
    const speak = installSynthesis();
    await renderAssistant();
    openAssistant();

    const toggle = screen.getByLabelText('Speak replies');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    typeAndSend('how many blocking errors');
    await waitFor(() => expect(api.assistant.query).toHaveBeenCalled());
    expect(speak).not.toHaveBeenCalled();
  });

  it('offers a stop control while speaking', async () => {
    const speak = installSynthesis();
    const cancel = vi.fn();
    (window as any).speechSynthesis.cancel = cancel;

    await renderAssistant();
    openAssistant();
    typeAndSend('how many blocking errors');

    await waitFor(() => expect(speak).toHaveBeenCalled());
    const stop = await screen.findByLabelText('Stop');
    fireEvent.click(stop);
    expect(cancel).toHaveBeenCalled();
  });
});

describe('VoiceAssistant — errors and unsupported browsers', () => {
  it('hides the mic and explains typing when speech recognition is missing', async () => {
    await renderAssistant();
    openAssistant();

    expect(screen.queryByLabelText('Ask by voice')).toBeNull();
    expect(
      await screen.findByText(/Voice input is not available in this browser/i)
    ).toBeInTheDocument();

    typeAndSend('what should I do next');
    await waitFor(() => expect(api.assistant.query).toHaveBeenCalled());
  });

  it('explains a denied microphone in plain language', async () => {
    (window as any).SpeechRecognition = FakeRecognition;
    await renderAssistant();
    openAssistant();

    fireEvent.click(screen.getByLabelText('Ask by voice'));
    FakeRecognition.instance!.onerror?.({ error: 'not-allowed' });

    expect(
      await screen.findByText(/Microphone access is blocked/i)
    ).toBeInTheDocument();
  });

  it('handles a recognition network failure', async () => {
    (window as any).SpeechRecognition = FakeRecognition;
    await renderAssistant();
    openAssistant();

    fireEvent.click(screen.getByLabelText('Ask by voice'));
    FakeRecognition.instance!.onerror?.({ error: 'network' });

    expect(
      await screen.findByText(/Voice recognition needs a connection/i)
    ).toBeInTheDocument();
  });

  it('shows a friendly message when the server fails, without leaking details', async () => {
    vi.mocked(api.assistant.query).mockRejectedValue(new Error('ECONNREFUSED 500'));

    await renderAssistant();
    openAssistant();
    typeAndSend('how many blocking errors');

    expect(
      await screen.findByText('I could not reach the server. Please try again.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/ECONNREFUSED/)).toBeNull();
  });

  it('tells the owner to log in again when the session expired', async () => {
    vi.mocked(api.assistant.query).mockRejectedValue(
      new ApiError('unauthorized', 401, 'UNAUTHORIZED')
    );

    await renderAssistant();
    openAssistant();
    typeAndSend('how many blocking errors');

    expect(
      await screen.findByText(/Your session has expired/i)
    ).toBeInTheDocument();
  });

  it('reports an AI provider timeout as a plain failure, not a crash', async () => {
    vi.mocked(api.assistant.query).mockRejectedValue(
      new ApiError('provider timeout', 500, 'INTERNAL_SERVER_ERROR')
    );

    await renderAssistant();
    openAssistant();
    typeAndSend('what is the weather');

    expect(
      await screen.findByText('I could not reach the server. Please try again.')
    ).toBeInTheDocument();
    // The panel is still usable afterwards.
    expect(screen.getByLabelText('Type your question')).toBeInTheDocument();
  });
});

describe('VoiceAssistant — read-only behaviour', () => {
  it('only exposes navigation actions and never a mutation control', async () => {
    await renderAssistant();
    openAssistant();
    typeAndSend('how many blocking errors');

    const action = await screen.findByRole('button', { name: 'Open review' });
    expect(action).toBeInTheDocument();
    // No save/delete/apply control exists anywhere in the panel.
    expect(screen.queryByRole('button', { name: /save|delete|apply|update/i })).toBeNull();
    expect(screen.getByText(/No audio is recorded or uploaded/i)).toBeInTheDocument();
  });
});
