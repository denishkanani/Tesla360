export type RoadDamageType =
  | 'pothole'
  | 'alligator_crack'
  | 'rutting'
  | 'waterlogging'
  | 'broken_edge'
  | 'unmarked_speed_breaker';

export type TrafficVolumeTier = 'low' | 'medium' | 'high' | 'arterial';

export type RoadSeverityTier = 'low' | 'moderate' | 'high' | 'critical';

export interface RoadQualityReport {
  id: string;
  roadName: string;
  city: string;
  lat: number;
  lng: number;
  damageType: RoadDamageType;
  depthCm: number;
  areaSqM: number;
  trafficVolume: TrafficVolumeTier;
  monsoonActive: boolean;
  severityScore: number; // 0..100
  severityTier: RoadSeverityTier;
  priorityCode: 'P1' | 'P2' | 'P3' | 'P4';
  priorityLabel: string;
  estimatedIriMPerKm: number; // International Roughness Index (2=smooth, 12=severe)
  estimatedRepairInr: number;
  source: 'camera_cv' | 'field_survey' | 'simulated_sample';
  notes: string;
  createdAt: string;
}

export interface RoadDamageClassification {
  severityScore: number;
  severityTier: RoadSeverityTier;
  priorityCode: 'P1' | 'P2' | 'P3' | 'P4';
  priorityLabel: string;
  estimatedIriMPerKm: number;
  estimatedRepairInr: number;
  engineeringNote: string;
}

export interface HeatmapCellSummary {
  row: number;
  col: number;
  count: number;
  maxSeverity: number;
  avgSeverity: number;
  intensity: number; // 0..1
  centerLat: number;
  centerLng: number;
}

export interface RoadQualityHeatmapSummary {
  corridorHealthIndex: number; // 0..100 (100 = pristine highway)
  avgIriMPerKm: number;
  totalReports: number;
  p1UrgentCount: number;
  p2ScheduledCount: number;
  totalEstimatedRepairInr: number;
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number };
  cells: HeatmapCellSummary[];
  priorityQueue: RoadQualityReport[];
}

export const ROAD_DAMAGE_LABELS: Record<RoadDamageType, string> = {
  pothole: 'Deep Pothole',
  alligator_crack: 'Alligator Fatigue Cracking',
  rutting: 'Wheel-Track Rutting',
  waterlogging: 'Monsoon Waterlogging',
  broken_edge: 'Broken Shoulder / Edge',
  unmarked_speed_breaker: 'Unmarked Speed Breaker',
};

const BASE_TYPE_WEIGHT: Record<RoadDamageType, number> = {
  pothole: 46,
  waterlogging: 40,
  broken_edge: 34,
  alligator_crack: 30,
  rutting: 28,
  unmarked_speed_breaker: 32,
};

const TRAFFIC_MULTIPLIER: Record<TrafficVolumeTier, number> = {
  low: 0.85,
  medium: 1.0,
  high: 1.18,
  arterial: 1.32,
};

const REPAIR_RATE_INR_PER_SQM: Record<RoadDamageType, number> = {
  pothole: 4200,
  alligator_crack: 2600,
  rutting: 3100,
  waterlogging: 5800,
  broken_edge: 2900,
  unmarked_speed_breaker: 3500,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Classifies road surface damage severity, International Roughness Index (IRI),
 * maintenance priority tier, and estimated municipal repair cost in INR.
 */
export function classifyRoadDamageAndPriority(input: {
  damageType: RoadDamageType;
  depthCm: number;
  areaSqM: number;
  trafficVolume: TrafficVolumeTier;
  monsoonActive: boolean;
}): RoadDamageClassification {
  const depth = clamp(input.depthCm, 0.5, 45);
  const area = clamp(input.areaSqM, 0.1, 80);

  const base = BASE_TYPE_WEIGHT[input.damageType] ?? 32;
  const depthFactor = depth * (input.damageType === 'pothole' ? 2.4 : 1.5);
  const areaFactor = Math.sqrt(area) * 6.2;
  const monsoonAdd = input.monsoonActive ? (input.damageType === 'waterlogging' ? 16 : 9) : 0;

  const rawScore = (base + depthFactor + areaFactor + monsoonAdd) * TRAFFIC_MULTIPLIER[input.trafficVolume];
  const severityScore = Math.round(clamp(rawScore, 8, 100));

  let severityTier: RoadSeverityTier = 'low';
  let priorityCode: 'P1' | 'P2' | 'P3' | 'P4' = 'P4';
  let priorityLabel = 'P4 · Routine Monitoring (60d)';

  if (severityScore >= 78) {
    severityTier = 'critical';
    priorityCode = 'P1';
    priorityLabel = 'P1 · Urgent Dispatch (24–48h)';
  } else if (severityScore >= 58) {
    severityTier = 'high';
    priorityCode = 'P2';
    priorityLabel = 'P2 · Priority Patching (7d)';
  } else if (severityScore >= 36) {
    severityTier = 'moderate';
    priorityCode = 'P3';
    priorityLabel = 'P3 · Scheduled Resurfacing (30d)';
  }

  // Approximate International Roughness Index (m/km): 2.0 smooth expressway -> 11.5 severely damaged
  const estimatedIriMPerKm = Number(clamp(2.1 + (severityScore / 100) * 9.2, 2.0, 12.0).toFixed(1));

  // Repair cost estimate (INR): mobilization base + rate * area * depth multiplier
  const mobilizationInr = priorityCode === 'P1' ? 8500 : 4500;
  const depthCostMult = 1 + Math.max(0, depth - 4) * 0.06;
  const estimatedRepairInr = Math.round(
    (mobilizationInr + area * REPAIR_RATE_INR_PER_SQM[input.damageType] * depthCostMult) / 100
  ) * 100;

  const engineeringNote =
    priorityCode === 'P1'
      ? 'High wheel/suspension damage & hydroplaning hazard — immediate cold-mix/hot-mix patching required.'
      : priorityCode === 'P2'
      ? 'Rapid structural propagation expected under heavy axle loads — schedule crew within 7 days.'
      : priorityCode === 'P3'
      ? 'Surface distress detectable on ride telemetry — bundle into corridor preventive resurfacing.'
      : 'Minor surface anomaly — log for periodic baseline inspection.';

  return {
    severityScore,
    severityTier,
    priorityCode,
    priorityLabel,
    estimatedIriMPerKm,
    estimatedRepairInr,
    engineeringNote,
  };
}

/**
 * Aggregates GPS-tagged road damage records into a spatial heatmap grid (cols x rows),
 * computes corridor health score (0-100), average IRI, budget total, and sorted repair queue.
 */
export function buildRoadQualityHeatmap(
  reports: RoadQualityReport[],
  gridCols = 8,
  gridRows = 5
): RoadQualityHeatmapSummary {
  if (reports.length === 0) {
    return {
      corridorHealthIndex: 96,
      avgIriMPerKm: 2.3,
      totalReports: 0,
      p1UrgentCount: 0,
      p2ScheduledCount: 0,
      totalEstimatedRepairInr: 0,
      bounds: { minLat: 12.95, maxLat: 13.0, minLng: 77.58, maxLng: 77.65 },
      cells: [],
      priorityQueue: [],
    };
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const r of reports) {
    if (r.lat < minLat) minLat = r.lat;
    if (r.lat > maxLat) maxLat = r.lat;
    if (r.lng < minLng) minLng = r.lng;
    if (r.lng > maxLng) maxLng = r.lng;
  }

  // Pad bounds slightly so edge pins sit comfortably inside the heatmap
  const latPad = Math.max(0.008, (maxLat - minLat) * 0.14);
  const lngPad = Math.max(0.008, (maxLng - minLng) * 0.14);
  minLat -= latPad;
  maxLat += latPad;
  minLng -= lngPad;
  maxLng += lngPad;

  const latSpan = Math.max(0.001, maxLat - minLat);
  const lngSpan = Math.max(0.001, maxLng - minLng);

  const buckets = new Map<string, RoadQualityReport[]>();
  for (const r of reports) {
    const normX = clamp((r.lng - minLng) / lngSpan, 0, 0.9999);
    const normY = clamp(1 - (r.lat - minLat) / latSpan, 0, 0.9999); // North = row 0
    const col = Math.floor(normX * gridCols);
    const row = Math.floor(normY * gridRows);
    const key = `${row}:${col}`;
    const list = buckets.get(key) ?? [];
    list.push(r);
    buckets.set(key, list);
  }

  const cells: HeatmapCellSummary[] = [];
  for (let row = 0; row < gridRows; row++) {
    for (let col = 0; col < gridCols; col++) {
      const list = buckets.get(`${row}:${col}`) ?? [];
      if (list.length === 0) continue;
      const maxSev = Math.max(...list.map((i) => i.severityScore));
      const avgSev = Math.round(list.reduce((s, i) => s + i.severityScore, 0) / list.length);
      const densityBoost = Math.min(0.25, (list.length - 1) * 0.1);
      const intensity = Number(clamp((maxSev / 100) * 0.85 + densityBoost, 0.15, 1).toFixed(2));
      cells.push({
        row,
        col,
        count: list.length,
        maxSeverity: maxSev,
        avgSeverity: avgSev,
        intensity,
        centerLat: Number((maxLat - ((row + 0.5) / gridRows) * latSpan).toFixed(5)),
        centerLng: Number((minLng + ((col + 0.5) / gridCols) * lngSpan).toFixed(5)),
      });
    }
  }

  const avgSeverity = reports.reduce((s, r) => s + r.severityScore, 0) / reports.length;
  const p1UrgentCount = reports.filter((r) => r.priorityCode === 'P1').length;
  const p2ScheduledCount = reports.filter((r) => r.priorityCode === 'P2').length;
  const avgIriMPerKm = Number(
    (reports.reduce((s, r) => s + r.estimatedIriMPerKm, 0) / reports.length).toFixed(1)
  );
  const totalEstimatedRepairInr = reports.reduce((s, r) => s + r.estimatedRepairInr, 0);

  // Corridor health drops with average severity and urgent defect density
  const corridorHealthIndex = Math.round(
    clamp(100 - avgSeverity * 0.65 - p1UrgentCount * 4.2, 12, 98)
  );

  const priorityQueue = [...reports].sort((a, b) => {
    if (b.severityScore !== a.severityScore) return b.severityScore - a.severityScore;
    return b.estimatedRepairInr - a.estimatedRepairInr;
  });

  return {
    corridorHealthIndex,
    avgIriMPerKm,
    totalReports: reports.length,
    p1UrgentCount,
    p2ScheduledCount,
    totalEstimatedRepairInr,
    bounds: { minLat, maxLat, minLng, maxLng },
    cells,
    priorityQueue,
  };
}
