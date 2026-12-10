/**
 * Safe Web Speech API safety alert announcer with cooldown deduplication
 * so cockpit voice alerts remain calm, clear, and never spam the driver.
 */

const lastSpokenMap = new Map<string, number>();

export function announceSafetyAlert(
  key: string,
  message: string,
  enabled: boolean,
  cooldownMs = 9000
): boolean {
  if (!enabled) return false;
  if (typeof window === 'undefined' || typeof window.speechSynthesis === 'undefined') {
    return false;
  }
  const cleaned = message.trim();
  if (!cleaned) return false;

  const now = Date.now();
  const prev = lastSpokenMap.get(key) ?? 0;
  if (now - prev < cooldownMs) return false;
  lastSpokenMap.set(key, now);

  try {
    const utter = new SpeechSynthesisUtterance(cleaned);
    utter.lang = 'en-IN';
    utter.rate = 1.04;
    utter.pitch = 1.0;
    utter.volume = 0.85;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export function cancelVoiceAlerts(): void {
  if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}
