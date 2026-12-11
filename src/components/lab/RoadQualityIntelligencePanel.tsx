import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, MapPin, PlusCircle, Trash2 } from 'lucide-react';
import { platformApi } from '../../services/platformApi';
import type { LatLngLiteral } from '../../types/trip';
import {
  buildRoadQualityHeatmap,
  classifyRoadDamageAndPriority,
  ROAD_DAMAGE_LABELS,
  type RoadDamageType,
  type RoadQualityReport,
  type TrafficVolumeTier,
} from '../../utils/roadQualityEngine';

interface RoadQualityIntelligencePanelProps {
  activePosition: LatLngLiteral;
  activeRoadName: string | null;
}

export const RoadQualityIntelligencePanel: React.FC<RoadQualityIntelligencePanelProps> = ({
  activePosition,
  activeRoadName,
}) => {
  const [reports, setReports] = useState<RoadQualityReport[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);

  // Form state for logging new GPS road damage
  const [roadName, setRoadName] = useState<string>(activeRoadName || 'MG Road · Indiranagar Corridor');
  const [city, setCity] = useState<string>('Bengaluru');
  const [lat, setLat] = useState<number>(Number(activePosition.lat.toFixed(5)));
  const [lng, setLng] = useState<number>(Number(activePosition.lng.toFixed(5)));
  const [damageType, setDamageType] = useState<RoadDamageType>('pothole');
  const [depthCm, setDepthCm] = useState<number>(8.5);
  const [areaSqM, setAreaSqM] = useState<number>(1.6);
  const [trafficVolume, setTrafficVolume] = useState<TrafficVolumeTier>('arterial');
  const [monsoonActive, setMonsoonActive] = useState<boolean>(true);
  const [notes, setNotes] = useState<string>('');

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await platformApi.getRoadQualityReports();
      setReports(res.reports);
      setSelectedReportId((prev) => prev ?? res.reports[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load road quality database.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const livePreview = useMemo(
    () =>
      classifyRoadDamageAndPriority({
        damageType,
        depthCm,
        areaSqM,
        trafficVolume,
        monsoonActive,
      }),
    [damageType, depthCm, areaSqM, trafficVolume, monsoonActive]
  );

  const heatmap = useMemo(() => buildRoadQualityHeatmap(reports, 8, 5), [reports]);

  const selectedReport = useMemo(
    () => reports.find((r) => r.id === selectedReportId) ?? heatmap.priorityQueue[0] ?? null,
    [reports, selectedReportId, heatmap.priorityQueue]
  );

  const handleUseVehicleGps = () => {
    setLat(Number(activePosition.lat.toFixed(5)));
    setLng(Number(activePosition.lng.toFixed(5)));
    if (activeRoadName) setRoadName(activeRoadName);
  };

  const handleLogDamage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roadName.trim()) {
      setError('Enter a road or corridor name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await platformApi.createRoadQualityReport({
        roadName: roadName.trim(),
        city: city.trim() || 'Bengaluru',
        lat,
        lng,
        damageType,
        depthCm,
        areaSqM,
        trafficVolume,
        monsoonActive,
        source: 'field_survey',
        notes: notes.trim(),
      });
      setReports((prev) => [res.report, ...prev]);
      if (res.recordToken) {
        setRecordTokens((prev) => ({ ...prev, [res.report.id]: res.recordToken! }));
      }
      setSelectedReportId(res.report.id);
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save road quality record.');
    } finally {
      setSaving(false);
    }
  };

  const [recordTokens, setRecordTokens] = useState<Record<string, string>>({});

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await platformApi.deleteRoadQualityReport(id, recordTokens[id]);
      setReports((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete record.');
    }
  };

  const handleExportGeoJson = () => {
    const geojson = {
      type: 'FeatureCollection',
      metadata: {
        generator: 'Tesla360 Road Quality Intelligence',
        exportedAt: new Date().toISOString(),
        corridorHealthIndex: heatmap.corridorHealthIndex,
        totalEstimatedRepairInr: heatmap.totalEstimatedRepairInr,
      },
      features: reports.map((r) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [r.lng, r.lat] },
        properties: {
          id: r.id,
          roadName: r.roadName,
          damageType: r.damageType,
          severityScore: r.severityScore,
          priorityCode: r.priorityCode,
          estimatedIriMPerKm: r.estimatedIriMPerKm,
          estimatedRepairInr: r.estimatedRepairInr,
          source: r.source,
        },
      })),
    };
    const blob = new Blob([JSON.stringify(geojson, null, 2)], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tesla360-road-quality.geojson';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // SVG Heatmap coordinates
  const svgW = 640;
  const svgH = 310;
  const padL = 48;
  const padR = 20;
  const padT = 20;
  const padB = 34;
  const innerW = svgW - padL - padR;
  const innerH = svgH - padT - padB;
  const cols = 8;
  const rows = 5;
  const cellW = innerW / cols;
  const cellH = innerH / rows;

  const projectPoint = (ptLat: number, ptLng: number) => {
    const latSpan = Math.max(0.001, heatmap.bounds.maxLat - heatmap.bounds.minLat);
    const lngSpan = Math.max(0.001, heatmap.bounds.maxLng - heatmap.bounds.minLng);
    const x = padL + ((ptLng - heatmap.bounds.minLng) / lngSpan) * innerW;
    const y = padT + (1 - (ptLat - heatmap.bounds.minLat) / latSpan) * innerH;
    return { x, y };
  };

  return (
    <div className="space-y-4" data-testid="road-quality-panel">
      {/* Top Corridor Health KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Corridor Health Index</div>
          <div
            className={`mt-1 text-2xl font-mono tabular-nums font-semibold ${
              heatmap.corridorHealthIndex >= 70
                ? 'text-emerald-400'
                : heatmap.corridorHealthIndex >= 45
                ? 'text-amber-400'
                : 'text-rose-400'
            }`}
            data-testid="rq-health-index"
          >
            {heatmap.corridorHealthIndex}
            <span className="text-xs text-slate-500">/100</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {heatmap.totalReports} GPS-tagged defects
          </div>
        </div>

        <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Avg Surface Roughness (IRI)</div>
          <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-white">
            {heatmap.avgIriMPerKm}
            <span className="text-xs text-slate-400 ml-1">m/km</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Smooth &lt; 3.0 · Severe &gt; 8.0</div>
        </div>

        <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">P1 Urgent Dispatch (48h)</div>
          <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-rose-400">
            {heatmap.p1UrgentCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            +{heatmap.p2ScheduledCount} P2 Priority (7d)
          </div>
        </div>

        <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Est. Maintenance Budget</div>
          <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-cyan-400">
            ₹{heatmap.totalEstimatedRepairInr.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Illustrative municipal patch rate</div>
        </div>
      </div>

      {/* Main Heatmap + GPS Logger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Spatial Road Quality Heatmap & Maintenance Queue */}
        <div className="lg:col-span-7 space-y-4">
          <section className="bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">GPS Road-Quality Severity Heatmap</h2>
                <p className="text-xs text-slate-400">
                  Spatial clustering of logged potholes, waterlogging, and pavement distress (click any pin to inspect).
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportGeoJson}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#161E2E] hover:bg-[#1E293B] border border-[#2B374E] text-slate-200 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export GeoJSON</span>
              </button>
            </div>

            <div className="bg-[#090D15] border border-[#1A2232] rounded-lg p-2">
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="w-full h-auto block"
                role="img"
                aria-label="Road quality GPS severity heatmap"
              >
                {/* Background spatial grid */}
                {Array.from({ length: cols + 1 }).map((_, c) => (
                  <line
                    key={`v-${c}`}
                    x1={padL + c * cellW}
                    y1={padT}
                    x2={padL + c * cellW}
                    y2={padT + innerH}
                    stroke="#1E293B"
                    strokeWidth={1}
                  />
                ))}
                {Array.from({ length: rows + 1 }).map((_, r) => (
                  <line
                    key={`h-${r}`}
                    x1={padL}
                    y1={padT + r * cellH}
                    x2={padL + innerW}
                    y2={padT + r * cellH}
                    stroke="#1E293B"
                    strokeWidth={1}
                  />
                ))}

                {/* Heat cells */}
                {heatmap.cells.map((cell) => {
                  const fill =
                    cell.maxSeverity >= 78
                      ? `rgba(244, 63, 94, ${0.18 + cell.intensity * 0.35})`
                      : cell.maxSeverity >= 55
                      ? `rgba(245, 158, 11, ${0.16 + cell.intensity * 0.3})`
                      : `rgba(16, 185, 129, ${0.14 + cell.intensity * 0.25})`;
                  return (
                    <rect
                      key={`${cell.row}-${cell.col}`}
                      x={padL + cell.col * cellW + 1}
                      y={padT + cell.row * cellH + 1}
                      width={cellW - 2}
                      height={cellH - 2}
                      fill={fill}
                      rx={4}
                    />
                  );
                })}

                {/* Individual GPS pins with collision-free smart anchoring */}
                {(() => {
                  const placedLabels: Array<{ x: number; y: number }> = [];
                  return reports.map((r) => {
                    const pt = projectPoint(r.lat, r.lng);
                    const isSelected = selectedReport?.id === r.id;
                    const pinColor =
                      r.priorityCode === 'P1'
                        ? '#F43F5E'
                        : r.priorityCode === 'P2'
                        ? '#F59E0B'
                        : r.priorityCode === 'P3'
                        ? '#38BDF8'
                        : '#10B981';

                    const anchorEnd = pt.x > padL + innerW * 0.54;
                    const shortName =
                      r.roadName.length > 15 ? `${r.roadName.slice(0, 14).trim()}…` : r.roadName;
                    const labelText = `${r.priorityCode} · ${shortName}`;
                    const labelW = Math.max(58, labelText.length * 5.6 + 10);

                    let labelY = pt.y + 3;
                    for (const prev of placedLabels) {
                      if (Math.abs(prev.x - pt.x) < 135 && Math.abs(prev.y - labelY) < 15) {
                        labelY = prev.y < padT + 26 ? prev.y + 16 : prev.y - 16;
                      }
                    }
                    labelY = Math.max(padT + 11, Math.min(padT + innerH - 6, labelY));
                    placedLabels.push({ x: pt.x, y: labelY });

                    const textX = anchorEnd ? pt.x - 10 : pt.x + 10;
                    const rectX = anchorEnd ? textX - labelW + 4 : textX - 4;

                    return (
                      <g
                        key={r.id}
                        className="cursor-pointer"
                        onClick={() => setSelectedReportId(r.id)}
                      >
                        {isSelected && (
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={11.5}
                            fill="none"
                            stroke="#FFFFFF"
                            strokeWidth={1.5}
                          />
                        )}
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={6}
                          fill={pinColor}
                          stroke="#090D15"
                          strokeWidth={2}
                        />
                        <rect
                          x={rectX}
                          y={labelY - 9.5}
                          width={labelW}
                          height={13.5}
                          rx={3}
                          fill="rgba(9, 13, 21, 0.84)"
                          stroke={isSelected ? '#38BDF8' : 'rgba(51, 65, 85, 0.55)'}
                          strokeWidth={0.75}
                        />
                        <text
                          x={textX}
                          y={labelY}
                          textAnchor={anchorEnd ? 'end' : 'start'}
                          fill={isSelected ? '#FFFFFF' : '#E2E8F0'}
                          fontSize={9}
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        >
                          {labelText}
                        </text>
                      </g>
                    );
                  });
                })()}

                {/* Axis coordinate labels */}
                <text x={padL} y={svgH - 10} fill="#64748B" fontSize={10} fontFamily="monospace">
                  {heatmap.bounds.minLng.toFixed(4)}°E
                </text>
                <text
                  x={padL + innerW}
                  y={svgH - 10}
                  textAnchor="end"
                  fill="#64748B"
                  fontSize={10}
                  fontFamily="monospace"
                >
                  {heatmap.bounds.maxLng.toFixed(4)}°E
                </text>
                <text x={6} y={padT + 10} fill="#64748B" fontSize={9.5} fontFamily="monospace">
                  {heatmap.bounds.maxLat.toFixed(3)}N
                </text>
                <text x={6} y={padT + innerH} fill="#64748B" fontSize={9.5} fontFamily="monospace">
                  {heatmap.bounds.minLat.toFixed(3)}N
                </text>
              </svg>
            </div>

            {selectedReport && (
              <div className="p-3 rounded-lg bg-[#0B0F18] border border-[#223047] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-semibold text-white">
                    {selectedReport.roadName}{' '}
                    <span className="font-mono text-slate-400">
                      ({selectedReport.lat.toFixed(4)}, {selectedReport.lng.toFixed(4)})
                    </span>
                  </div>
                  <div className="text-slate-400 mt-0.5">
                    {ROAD_DAMAGE_LABELS[selectedReport.damageType]} · Depth {selectedReport.depthCm} cm ·{' '}
                    Area {selectedReport.areaSqM} m² · IRI {selectedReport.estimatedIriMPerKm} m/km ·{' '}
                    <span className="text-slate-300">
                      {selectedReport.source === 'simulated_sample'
                        ? 'Sample Corridor Seed'
                        : selectedReport.source === 'camera_cv'
                        ? 'Camera CV Detection'
                        : 'Field GPS Log'}
                    </span>
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="text-rose-300 font-semibold">{selectedReport.priorityLabel}</div>
                  <div className="text-cyan-300">
                    Est. ₹{selectedReport.estimatedRepairInr.toLocaleString('en-IN')}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Prioritized Maintenance Queue */}
          <section className="bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Maintenance Priority Queue</h2>
              <span className="text-xs text-slate-400 font-mono tabular-nums">
                {loading ? 'Loading...' : `${heatmap.priorityQueue.length} records in SQLite`}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#1E293B] text-slate-400">
                    <th className="py-2 pr-2 font-medium">Priority</th>
                    <th className="py-2 pr-2 font-medium">Road & Coordinates</th>
                    <th className="py-2 pr-2 font-medium">Damage</th>
                    <th className="py-2 pr-2 font-medium text-right">Severity</th>
                    <th className="py-2 pr-2 font-medium text-right">Est. Cost</th>
                    <th className="py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#182132]">
                  {heatmap.priorityQueue.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => setSelectedReportId(item.id)}
                      className={`cursor-pointer hover:bg-[#141B29] ${
                        selectedReport?.id === item.id ? 'bg-[#152033]' : ''
                      }`}
                    >
                      <td className="py-2.5 pr-2 font-mono font-semibold">
                        <span
                          className={
                            item.priorityCode === 'P1'
                              ? 'text-rose-400'
                              : item.priorityCode === 'P2'
                              ? 'text-amber-400'
                              : 'text-cyan-400'
                          }
                        >
                          {item.priorityCode}
                        </span>
                      </td>
                      <td className="py-2.5 pr-2">
                        <div className="text-white font-medium">{item.roadName}</div>
                        <div className="text-[10px] font-mono tabular-nums text-slate-500">
                          {item.lat.toFixed(4)}, {item.lng.toFixed(4)} ·{' '}
                          {item.source === 'simulated_sample' ? 'Sample' : 'Logged'}
                        </div>
                      </td>
                      <td className="py-2.5 pr-2 text-slate-300">
                        {ROAD_DAMAGE_LABELS[item.damageType]}
                      </td>
                      <td className="py-2.5 pr-2 text-right font-mono tabular-nums text-white">
                        {item.severityScore}/100
                      </td>
                      <td className="py-2.5 pr-2 text-right font-mono tabular-nums text-cyan-300">
                        ₹{item.estimatedRepairInr.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDelete(item.id);
                          }}
                          aria-label={`Delete road report ${item.roadName}`}
                          className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Right: Log New GPS Road Damage & Live Classifier */}
        <aside className="lg:col-span-5 bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">Log GPS Road Defect</h2>
              <p className="text-xs text-slate-400">
                Classifies damage severity, roughness (IRI), and repair priority in real time.
              </p>
            </div>
            <button
              type="button"
              onClick={handleUseVehicleGps}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium bg-[#162238] border border-[#3B82F6]/50 text-cyan-300 rounded-lg cursor-pointer shrink-0"
            >
              <MapPin className="w-3 h-3" aria-hidden="true" />
              <span>Use Vehicle GPS</span>
            </button>
          </div>

          <form onSubmit={handleLogDamage} className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Road / Junction Name</span>
              <input
                type="text"
                value={roadName}
                onChange={(e) => setRoadName(e.target.value)}
                data-testid="rq-road-input"
                placeholder="e.g. Sarjapur Main Rd · Wipro Gate"
                className="w-full bg-[#0B0F18] border border-[#263248] rounded-lg px-3 py-2 text-xs text-white"
              />
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Latitude</span>
                <input
                  type="number"
                  step="0.0001"
                  value={lat}
                  onChange={(e) => setLat(Number(e.target.value))}
                  className="w-full bg-[#0B0F18] border border-[#263248] rounded-lg px-2 py-1.5 text-xs font-mono text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Longitude</span>
                <input
                  type="number"
                  step="0.0001"
                  value={lng}
                  onChange={(e) => setLng(Number(e.target.value))}
                  className="w-full bg-[#0B0F18] border border-[#263248] rounded-lg px-2 py-1.5 text-xs font-mono text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">City</span>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full bg-[#0B0F18] border border-[#263248] rounded-lg px-2 py-1.5 text-xs text-white"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Damage Classification</span>
                <select
                  value={damageType}
                  onChange={(e) => setDamageType(e.target.value as RoadDamageType)}
                  className="w-full bg-[#0B0F18] border border-[#263248] rounded-lg px-2.5 py-2 text-xs text-white"
                >
                  {(Object.keys(ROAD_DAMAGE_LABELS) as RoadDamageType[]).map((k) => (
                    <option key={k} value={k}>
                      {ROAD_DAMAGE_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Traffic Corridor Load</span>
                <select
                  value={trafficVolume}
                  onChange={(e) => setTrafficVolume(e.target.value as TrafficVolumeTier)}
                  className="w-full bg-[#0B0F18] border border-[#263248] rounded-lg px-2.5 py-2 text-xs text-white"
                >
                  <option value="low">Low (Residential)</option>
                  <option value="medium">Medium (Collector)</option>
                  <option value="high">High (Urban Main)</option>
                  <option value="arterial">Arterial / Ring Road</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-400">Depth</span>
                  <span className="font-mono text-white">{depthCm} cm</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={25}
                  step={0.5}
                  value={depthCm}
                  onChange={(e) => setDepthCm(Number(e.target.value))}
                  className="w-full accent-[#3B82F6]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-400">Area</span>
                  <span className="font-mono text-white">{areaSqM} m²</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={12}
                  step={0.2}
                  value={areaSqM}
                  onChange={(e) => setAreaSqM(Number(e.target.value))}
                  className="w-full accent-[#3B82F6]"
                />
              </label>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={monsoonActive}
                onChange={(e) => setMonsoonActive(e.target.checked)}
                className="accent-[#3B82F6]"
              />
              <span>Active Monsoon / Water Ingress Risk</span>
            </label>

            {/* Live Classification Preview */}
            <div className="p-3 rounded-lg bg-[#0B0F18] border border-[#223047] space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Calculated Priority</span>
                <span className="font-mono font-semibold text-amber-300">
                  {livePreview.priorityLabel} ({livePreview.severityScore}/100)
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-300">
                <span>Est. IRI: {livePreview.estimatedIriMPerKm} m/km</span>
                <span>Repair: ₹{livePreview.estimatedRepairInr.toLocaleString('en-IN')}</span>
              </div>
              <p className="text-[11px] text-slate-400">{livePreview.engineeringNote}</p>
            </div>

            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Field Notes (Optional)</span>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Right lane approach to metro pillar 42"
                className="w-full bg-[#0B0F18] border border-[#263248] rounded-lg px-3 py-1.5 text-xs text-white"
              />
            </label>

            {error && <div className="text-xs text-rose-400">{error}</div>}

            <button
              type="submit"
              disabled={saving}
              data-testid="rq-submit-btn"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white rounded-lg cursor-pointer"
            >
              <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{saving ? 'Saving to SQLite...' : 'Save GPS Defect to Heatmap'}</span>
            </button>
          </form>
        </aside>
      </div>
    </div>
  );
};
