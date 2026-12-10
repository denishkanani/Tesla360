import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { VehicleRecord } from './db';

export interface AssistantChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantContextPayload {
  selectedVehicleId?: string;
  currentBatteryPct?: number;
  currentSpeedKmh?: number;
  weather?: string;
  currentRoadName?: string | null;
  nearbyChargersCount?: number;
}

export async function generateCarAssistantReply(params: {
  question: string;
  history: AssistantChatTurn[];
  vehicles: VehicleRecord[];
  context?: AssistantContextPayload;
}): Promise<{ reply: string; model: string }> {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets to activate live AI Car Assistant replies.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const catalogDigest = params.vehicles
    .slice(0, 14)
    .map(
      (v) =>
        `- ${v.year} ${v.make} ${v.model} ${v.trim} (${v.bodyStyle}, ${v.drivetrain}): ` +
        `₹${v.priceInrLakhs}L / $${v.priceUsd}, Real Range ${v.realWorldRangeKm} km (WLTP ${v.wltpRangeKm} km), ` +
        `Battery ${v.batteryKwh} kWh, Peak Charge ${v.peakChargeKw} kW, 0-100 km/h in ${v.zeroToHundredSec}s, ` +
        `${v.powerHp} hp, ${v.efficiencyWhPerKm} Wh/km, ADAS: ${v.adasLevel}. Features: ${v.autopilotFeatures.join('; ')}.`
    )
    .join('\n');

  const selectedVehicle = params.vehicles.find((v) => v.id === params.context?.selectedVehicleId);
  const liveTelemetryBlock = params.context
    ? [
        selectedVehicle
          ? `Active Vehicle: ${selectedVehicle.make} ${selectedVehicle.model} ${selectedVehicle.trim}`
          : null,
        typeof params.context.currentBatteryPct === 'number'
          ? `Battery SOC: ${params.context.currentBatteryPct}%`
          : null,
        typeof params.context.currentSpeedKmh === 'number'
          ? `Live Speed: ${params.context.currentSpeedKmh} km/h`
          : null,
        params.context.weather ? `Weather: ${params.context.weather}` : null,
        params.context.currentRoadName ? `Current Road: ${params.context.currentRoadName}` : null,
        typeof params.context.nearbyChargersCount === 'number'
          ? `Nearby EV Chargers scanned: ${params.context.nearbyChargersCount}`
          : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const systemInstruction = [
    'You are Tesla360 AI Car Assistant, an expert EV automotive engineer and showroom concierge for Indian & global electric vehicles.',
    'Answer concisely (3–6 short sentences or crisp bullet points), factually, and practically.',
    'Use the live Tesla360 vehicle catalog below as your primary source of truth for prices, specs, range, charging speeds, and ADAS features.',
    'Give clear real-world EV advice on range optimization, DC fast charging, predictive maintenance, and side-by-side comparisons.',
    'Never claim certified autonomous safety or invent live charging station coordinates not provided.',
    '',
    'TESLA360 LIVE VEHICLE CATALOG:',
    catalogDigest,
    liveTelemetryBlock ? `\nLIVE COCKPIT CONTEXT: ${liveTelemetryBlock}` : '',
  ].join('\n');

  const trimmedHistory = params.history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 600)}`)
    .join('\n');

  const prompt = trimmedHistory
    ? `Recent conversation:\n${trimmedHistory}\n\nLatest user question:\n${params.question}`
    : params.question;

  const model = 'gemini-4-hydrogen';
  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('The AI assistant returned an empty response. Please try asking again.');
  }

  return { reply: text, model };
}
