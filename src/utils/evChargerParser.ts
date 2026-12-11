import type { EvConnectorAvailability } from '../types/platform';

const CONNECTOR_LABELS: Record<string, string> = {
  EV_CONNECTOR_TYPE_CCS_COMBO_2: 'CCS2',
  CCS_COMBO_2: 'CCS2',
  EV_CONNECTOR_TYPE_CCS_COMBO_1: 'CCS1',
  CCS_COMBO_1: 'CCS1',
  EV_CONNECTOR_TYPE_TYPE_2: 'Type 2 AC',
  TYPE_2: 'Type 2 AC',
  EV_CONNECTOR_TYPE_CHADEMO: 'CHAdeMO',
  CHADEMO: 'CHAdeMO',
  EV_CONNECTOR_TYPE_TESLA: 'Tesla / NACS',
  TESLA: 'Tesla / NACS',
  EV_CONNECTOR_TYPE_J1772: 'J1772',
  J1772: 'J1772',
  EV_CONNECTOR_TYPE_WALL_OUTLET: 'Wall Outlet',
  WALL_OUTLET: 'Wall Outlet',
  EV_CONNECTOR_TYPE_OTHER: 'Other EV Port',
  OTHER: 'Other EV Port',
};

export function formatEvConnectorType(raw: unknown): string {
  const key = String(raw ?? '').trim().toUpperCase();
  if (!key || key === 'EV_CONNECTOR_TYPE_UNSPECIFIED' || key === 'UNSPECIFIED') {
    return 'Unspecified Connector';
  }
  return (
    CONNECTOR_LABELS[key] ??
    key
      .replace(/^EV_CONNECTOR_TYPE_/, '')
      .replace(/_/g, ' ')
      .trim()
  );
}

export interface ParsedEvChargeMetadata {
  connectors: EvConnectorAvailability[];
  totalConnectorCount: number | null;
  availableConnectorCount: number | null;
  maxPowerKw: number | null;
  availabilityLastUpdateTime: string | null;
  connectorSummary: string;
  providerDataVerified: boolean;
}

/**
 * Parses Google Maps Places API (New) `evChargeOptions` payloads without ever fabricating
 * connector compatibility or live availability when omitted by the data provider.
 */
export function parseGooglePlacesEvChargeOptions(evChargeOptions: unknown): ParsedEvChargeMetadata {
  if (!evChargeOptions || typeof evChargeOptions !== 'object') {
    return {
      connectors: [],
      totalConnectorCount: null,
      availableConnectorCount: null,
      maxPowerKw: null,
      availabilityLastUpdateTime: null,
      connectorSummary: 'Connector & live availability unverified by provider',
      providerDataVerified: false,
    };
  }

  const raw = evChargeOptions as {
    connectorCount?: unknown;
    connectorAggregations?: unknown[];
  };

  const aggregations = Array.isArray(raw.connectorAggregations) ? raw.connectorAggregations : [];
  const connectors: EvConnectorAvailability[] = [];

  let sumPorts = 0;
  let sumAvail = 0;
  let hasAnyAvail = false;
  let maxKw: number | null = null;
  let latestUpdate: string | null = null;

  for (const agg of aggregations) {
    if (!agg || typeof agg !== 'object') continue;
    const item = agg as {
      type?: unknown;
      maxChargeRateKw?: unknown;
      count?: unknown;
      availableCount?: unknown;
      outOfServiceCount?: unknown;
      availabilityLastUpdateTime?: unknown;
    };

    const count = Number(item.count ?? 0);
    if (!Number.isFinite(count) || count <= 0) continue;

    const kw =
      typeof item.maxChargeRateKw === 'number' && Number.isFinite(item.maxChargeRateKw)
        ? Math.round(item.maxChargeRateKw)
        : null;
    const avail =
      typeof item.availableCount === 'number' && Number.isFinite(item.availableCount)
        ? Math.max(0, Math.round(item.availableCount))
        : null;
    const oos =
      typeof item.outOfServiceCount === 'number' && Number.isFinite(item.outOfServiceCount)
        ? Math.max(0, Math.round(item.outOfServiceCount))
        : null;

    let updatedIso: string | null = null;
    if (item.availabilityLastUpdateTime instanceof Date) {
      updatedIso = item.availabilityLastUpdateTime.toISOString();
    } else if (typeof item.availabilityLastUpdateTime === 'string' && item.availabilityLastUpdateTime.trim()) {
      updatedIso = item.availabilityLastUpdateTime.trim();
    }

    sumPorts += Math.round(count);
    if (avail !== null) {
      sumAvail += avail;
      hasAnyAvail = true;
    }
    if (kw !== null && (maxKw === null || kw > maxKw)) {
      maxKw = kw;
    }
    if (updatedIso && (!latestUpdate || updatedIso > latestUpdate)) {
      latestUpdate = updatedIso;
    }

    connectors.push({
      type: formatEvConnectorType(item.type),
      maxChargeRateKw: kw,
      count: Math.round(count),
      availableCount: avail,
      outOfServiceCount: oos,
      availabilityLastUpdateTime: updatedIso,
    });
  }

  const reportedTotal =
    typeof raw.connectorCount === 'number' && Number.isFinite(raw.connectorCount) && raw.connectorCount > 0
      ? Math.round(raw.connectorCount)
      : sumPorts > 0
      ? sumPorts
      : null;

  if (connectors.length === 0 && reportedTotal === null) {
    return {
      connectors: [],
      totalConnectorCount: null,
      availableConnectorCount: null,
      maxPowerKw: null,
      availabilityLastUpdateTime: null,
      connectorSummary: 'Connector & live availability unverified by provider',
      providerDataVerified: false,
    };
  }

  const connectorSummary =
    connectors.length > 0
      ? connectors
          .slice(0, 3)
          .map((c) => `${c.type}${c.maxChargeRateKw ? ` ${c.maxChargeRateKw} kW` : ''} (×${c.count})`)
          .join(' · ')
      : `${reportedTotal} EV port${reportedTotal === 1 ? '' : 's'} (connector type unspecified)`;

  return {
    connectors,
    totalConnectorCount: reportedTotal,
    availableConnectorCount: hasAnyAvail ? sumAvail : null,
    maxPowerKw: maxKw,
    availabilityLastUpdateTime: latestUpdate,
    connectorSummary,
    providerDataVerified: true,
  };
}

const OSM_SOCKET_LABELS: Array<{ key: string; label: string }> = [
  { key: 'socket:type2_combo', label: 'CCS2' },
  { key: 'socket:ccs2', label: 'CCS2' },
  { key: 'socket:ccs', label: 'CCS' },
  { key: 'socket:type2', label: 'Type 2 AC' },
  { key: 'socket:chademo', label: 'CHAdeMO' },
  { key: 'socket:tesla_supercharger', label: 'Tesla / NACS' },
  { key: 'socket:type1', label: 'J1772' },
  { key: 'socket:schuko', label: 'AC Socket' },
];

function parseNumericKw(raw: string | undefined): number | null {
  if (!raw) return null;
  const match = raw.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) && n > 0 && n <= 1000 ? Math.round(n) : null;
}

/**
 * Parses OpenStreetMap `amenity=charging_station` tags without ever fabricating
 * connector power or real-time port occupancy when omitted by OSM contributors.
 */
export function parseOverpassEvChargeTags(
  tags: Record<string, string | undefined> | null | undefined
): ParsedEvChargeMetadata {
  if (!tags || typeof tags !== 'object') {
    return {
      connectors: [],
      totalConnectorCount: null,
      availableConnectorCount: null,
      maxPowerKw: null,
      availabilityLastUpdateTime: null,
      connectorSummary: 'Connector & live occupancy unverified by OSM tags',
      providerDataVerified: false,
    };
  }

  const connectors: EvConnectorAvailability[] = [];
  let sumPorts = 0;
  let maxKw: number | null = parseNumericKw(tags.maxpower);

  for (const sock of OSM_SOCKET_LABELS) {
    const countRaw = tags[sock.key];
    if (!countRaw) continue;
    const countNum = countRaw === 'yes' ? 1 : Number(countRaw);
    if (!Number.isFinite(countNum) || countNum <= 0) continue;
    const kw = parseNumericKw(tags[`${sock.key}:output`]);
    if (kw !== null && (maxKw === null || kw > maxKw)) {
      maxKw = kw;
    }
    const roundedCount = Math.round(countNum);
    sumPorts += roundedCount;
    connectors.push({
      type: sock.label,
      maxChargeRateKw: kw,
      count: roundedCount,
      availableCount: null, // OSM static map tags do not provide live OCPP port occupancy
      outOfServiceCount: null,
      availabilityLastUpdateTime: null,
    });
  }

  const capNum = Number(tags.capacity);
  const reportedTotal =
    Number.isFinite(capNum) && capNum > 0
      ? Math.round(capNum)
      : sumPorts > 0
      ? sumPorts
      : null;

  if (connectors.length === 0 && reportedTotal === null && !tags.operator && !tags.network) {
    return {
      connectors: [],
      totalConnectorCount: null,
      availableConnectorCount: null,
      maxPowerKw: maxKw,
      availabilityLastUpdateTime: null,
      connectorSummary: 'Connector & live occupancy unverified by OSM tags',
      providerDataVerified: false,
    };
  }

  const connectorSummary =
    connectors.length > 0
      ? connectors
          .slice(0, 3)
          .map((c) => `${c.type}${c.maxChargeRateKw ? ` ${c.maxChargeRateKw} kW` : ''} (×${c.count})`)
          .join(' · ')
      : reportedTotal !== null
      ? `${reportedTotal} EV bay${reportedTotal === 1 ? '' : 's'} (${tags.operator || tags.network || 'OSM'})`
      : `OSM Station · ${tags.operator || tags.network || 'Connector specs unverified'}`;

  return {
    connectors,
    totalConnectorCount: reportedTotal,
    availableConnectorCount: null,
    maxPowerKw: maxKw,
    availabilityLastUpdateTime: null,
    connectorSummary,
    providerDataVerified: connectors.length > 0 || reportedTotal !== null,
  };
}

