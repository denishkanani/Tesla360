import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Loader2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { VehicleSpec } from '../../types/platform';
import { platformApi } from '../../services/platformApi';

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

interface AiCarAssistantProps {
  selectedVehicle: VehicleSpec | null;
  activeRoadName: string | null;
  speedKmh: number;
  batteryPct: number;
  weather: string;
  nearbyChargersCount: number;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const QUICK_PROMPTS = [
  'Compare Tesla Model 3 Long Range vs Hyundai Ioniq 5 for Indian highways',
  'How much range will I get at 100 km/h with AC on in 38°C summer?',
  'What EV maintenance checks are required at 40,000 km?',
  'Diagnose DTC P0A80 fault and safe driving guidance',
];

export const AiCarAssistant: React.FC<AiCarAssistantProps> = ({
  selectedVehicle,
  activeRoadName,
  speedKmh,
  batteryPct,
  weather,
  nearbyChargersCount,
}) => {
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hello! I am the Tesla360 Deterministic EV & DTC Engineering Advisor. Ask about vehicle specifications, physics-based range & fast-charging math, side-by-side EV comparisons, service intervals, or OBD-II fault codes (e.g. P0A80, P0AA6) — by typing or Voice.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [speakReplies, setSpeakReplies] = useState(true);
  const [listening, setListening] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    setVoiceSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
    return () => {
      recognitionRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, loading]);

  const speakText = (text: string) => {
    if (!speakReplies || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text.replace(/[*#_`]/g, ''));
      utter.lang = 'en-IN';
      utter.rate = 1.02;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore TTS runtime errors
    }
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || loading) return;

    const userMsg: ChatMsg = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);
    setErrorMsg(null);

    try {
      const res = await platformApi.queryAdvisor({
        question: text,
        history: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        context: {
          selectedVehicleId: selectedVehicle?.id,
          currentBatteryPct: batteryPct,
          currentSpeedKmh: speedKmh,
          weather,
          currentRoadName: activeRoadName,
          nearbyChargersCount,
        },
      });

      const botMsg: ChatMsg = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, botMsg]);
      speakText(res.reply);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach EV Engineering Advisor.';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  const toggleVoiceInput = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setErrorMsg('Voice input is not supported in this browser. Type your question below.');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setInput(transcript);
          void handleSend(transcript);
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setErrorMsg('Could not start microphone voice capture.');
    }
  };

  return (
    <div
      className="grid grid-cols-1 lg:grid-cols-12 gap-5"
      data-testid="hub-ai-assistant-section"
    >
      <div className="lg:col-span-8 bg-[#111622] border border-[#222B3B] rounded-2xl flex flex-col h-[560px] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E2738] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#162742] border border-[#2A497A] flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold text-white truncate">
                EV &amp; DTC Engineering Advisor (Rule-Based)
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                {selectedVehicle
                  ? `Active focus: ${selectedVehicle.make} ${selectedVehicle.model} (${selectedVehicle.trim})`
                  : 'Deterministic SQLite vehicle catalog, physics range & OBD-II rules'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setSpeakReplies((s) => {
                const next = !s;
                if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                  window.speechSynthesis.cancel();
                }
                return next;
              });
            }}
            aria-pressed={speakReplies}
            data-testid="ai-voice-tts-btn"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border cursor-pointer whitespace-nowrap shrink-0 ${
              speakReplies
                ? 'bg-[#122638] border-[#38BDF8]/60 text-[#38BDF8]'
                : 'bg-[#141A26] border-[#263044] text-slate-400'
            }`}
          >
            {speakReplies ? (
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{speakReplies ? 'Voice Reply On' : 'Voice Reply Off'}</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex items-start gap-3 ${m.role === 'user' ? 'flex-row-reverse' : ''}`}
            >
              <div
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${
                  m.role === 'user'
                    ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                    : 'bg-[#141D2E] border-[#263550] text-[#38BDF8]'
                }`}
              >
                {m.role === 'user' ? (
                  <User className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </div>

              <div
                className={`max-w-[82%] rounded-xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-[#1D4ED8] text-white'
                    : 'bg-[#0C1018] border border-[#1E2738] text-slate-200'
                }`}
              >
                <div>{m.content}</div>
                <div className="text-[10px] opacity-60 mt-1.5 font-mono-tabular flex items-center justify-between gap-3">
                  <span>{m.timestamp}</span>
                  {m.role === 'assistant' && (
                    <button
                      type="button"
                      onClick={() => speakText(m.content)}
                      className="underline hover:text-white cursor-pointer"
                    >
                      Speak
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-[#38BDF8]">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Evaluating deterministic vehicle rules and telemetry…</span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="bg-amber-950/50 border border-amber-500/60 rounded-xl px-4 py-3 text-xs text-amber-200"
            >
              {errorMsg}
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="p-3.5 border-t border-[#1E2738] bg-[#0C1018] flex items-center gap-2"
        >
          <button
            type="button"
            onClick={toggleVoiceInput}
            data-testid="ai-voice-mic-btn"
            title={
              voiceSupported
                ? listening
                  ? 'Stop voice listening'
                  : 'Ask using your voice'
                : 'Voice input unavailable in this browser'
            }
            className={`p-2.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${
              listening
                ? 'bg-rose-600 border-rose-400 text-white'
                : 'bg-[#141A26] hover:bg-[#1C2436] border-[#263044] text-slate-200'
            }`}
          >
            {listening ? (
              <MicOff className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Mic className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
            )}
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              listening
                ? 'Listening… speak your automotive question'
                : 'Ask about EV specs, real-world range, charging, or maintenance…'
            }
            data-testid="ai-assistant-input"
            className="flex-1 bg-[#111622] border border-[#242F44] rounded-lg px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
          />

          <button
            type="submit"
            disabled={loading || !input.trim()}
            data-testid="ai-assistant-send-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ask Advisor</span>
          </button>
        </form>
      </div>

      <div className="lg:col-span-4 space-y-4">
        <div className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5">
          <h3 className="font-display text-sm font-semibold text-white">Suggested Questions</h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Click any prompt to run the deterministic rule engine immediately.
          </p>
          <div className="mt-3 space-y-2">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => void handleSend(prompt)}
                className="w-full text-left p-3 rounded-xl bg-[#0C1018] hover:bg-[#151D2C] border border-[#1E2738] text-xs text-slate-200 transition-colors cursor-pointer"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5">
          <h3 className="font-display text-sm font-semibold text-white">Live Grounding Context</h3>
          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex items-center justify-between py-1.5 border-b border-[#1A2232]">
              <dt className="text-slate-400">Selected EV</dt>
              <dd className="text-white font-medium">
                {selectedVehicle ? `${selectedVehicle.make} ${selectedVehicle.model}` : 'Catalog'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-[#1A2232]">
              <dt className="text-slate-400">Battery SoC</dt>
              <dd className="text-emerald-300 font-mono-tabular">{batteryPct}%</dd>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-[#1A2232]">
              <dt className="text-slate-400">Live Speed</dt>
              <dd className="text-sky-300 font-mono-tabular">{Math.round(speedKmh)} km/h</dd>
            </div>
            <div className="flex items-center justify-between py-1.5">
              <dt className="text-slate-400">Active Road</dt>
              <dd className="text-slate-200 truncate max-w-[170px]">
                {activeRoadName || 'Standby'}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
};
