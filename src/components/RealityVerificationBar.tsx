import React from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  FlaskConical,
  LayoutGrid,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  UserCheck,
} from 'lucide-react';
import { RealityVerificationSummary } from '../types/trip';

interface RealityVerificationBarProps {
  summary: RealityVerificationSummary;
  expanded: boolean;
  onToggleExpanded: () => void;
  showDualSplitControl: boolean;
  showMapSplitControl: boolean;
  cameraScreenVisible: boolean;
  reality3DScreenVisible: boolean;
  mapScreenVisible: boolean;
  sidebarVisible: boolean;
  cameraSplitPct: number;
  leftPaneSplitPct: number;
  sidebarWidthPx: number;
  cameraElevationPct: number;
  minConfidence: number;
  strictLiveness: boolean;
  onToggleCameraScreen: () => void;
  onToggle3DScreen: () => void;
  onToggleMapScreen: () => void;
  onToggleSidebarScreen: () => void;
  onChangeCameraSplit: (pct: number) => void;
  onChangeLeftPaneSplit: (pct: number) => void;
  onChangeSidebarWidth: (px: number) => void;
  onChangeCameraElevation: (pct: number) => void;
  onChangeMinConfidence: (val: number) => void;
  onToggleStrictLiveness: () => void;
  onResetLayout: () => void;
}

export const RealityVerificationBar: React.FC<RealityVerificationBarProps> = ({
  summary,
  expanded,
  onToggleExpanded,
  showDualSplitControl,
  showMapSplitControl,
  cameraScreenVisible,
  reality3DScreenVisible,
  mapScreenVisible,
  sidebarVisible,
  cameraSplitPct,
  leftPaneSplitPct,
  sidebarWidthPx,
  cameraElevationPct,
  minConfidence,
  strictLiveness,
  onToggleCameraScreen,
  onToggle3DScreen,
  onToggleMapScreen,
  onToggleSidebarScreen,
  onChangeCameraSplit,
  onChangeLeftPaneSplit,
  onChangeSidebarWidth,
  onChangeCameraElevation,
  onChangeMinConfidence,
  onToggleStrictLiveness,
  onResetLayout,
}) => {
  const feedTone =
    summary.feedStatus === 'real_live_camera'
      ? 'text-emerald-400'
      : summary.feedStatus === 'simulated_test'
      ? 'text-amber-300'
      : 'text-slate-400';

  const peopleTone =
    summary.realPeopleCount > 0
      ? 'text-emerald-300'
      : summary.simulatedPeopleCount > 0
      ? 'text-rose-300'
      : summary.uncertainStaticPeopleCount > 0
      ? 'text-amber-300'
      : 'text-slate-400';

  return (
    <div
      className="relative z-30 border-b border-[#1A202C] bg-[#0B0F17] shrink-0"
      data-testid="reality-verification-bar"
    >
      {/* Always-visible 1-line Real-vs-Not Status + Adjustable All-Screens Drawer Toggle */}
      <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 text-[10.5px] leading-tight">
          {summary.feedStatus === 'real_live_camera' ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
          ) : summary.feedStatus === 'simulated_test' ? (
            <FlaskConical className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
          ) : (
            <Eye className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
          )}

          <span className={`font-semibold whitespace-nowrap shrink-0 ${feedTone}`} data-testid="feed-reality-verdict">
            {summary.feedHeadline}
          </span>
          <span className="text-slate-600 shrink-0" aria-hidden="true">
            ·
          </span>
          <span className={`truncate font-medium ${peopleTone}`} data-testid="people-reality-verdict">
            {summary.peopleHeadline}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleExpanded}
          aria-expanded={expanded}
          data-testid="toggle-reality-adjust"
          className={`px-2 py-1 text-[10px] font-medium rounded-md border transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
            expanded
              ? 'bg-[#1D283A] border-[#3B82F6] text-white'
              : 'bg-[#121722] border-[#232B3B] text-slate-300 hover:text-white hover:border-[#334155]'
          }`}
        >
          <SlidersHorizontal className="w-3 h-3 text-[#38BDF8]" aria-hidden="true" />
          <span>Adjust &amp; Verify</span>
          {expanded ? (
            <ChevronUp className="w-3 h-3" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3 h-3" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Floating Expandable Adjustable All-Screens + Real-Person Inspector Panel */}
      {expanded && (
        <div
          className="absolute left-0 right-0 top-full z-40 px-3 py-2.5 border-b border-[#253147] bg-[#0C111B]/98 shadow-2xl space-y-2.5 text-[11px] max-h-[70vh] overflow-y-auto"
          data-testid="reality-adjust-drawer"
        >
          {/* Row 1: Feed Provenance Explanation & Reset All Screens */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#18202E]">
            <p className="text-[11px] text-slate-300 min-w-0">
              <span className={`font-semibold ${feedTone}`}>
                {summary.feedIsReal ? 'Verified Physical Camera: ' : 'Not a Real Live Feed: '}
              </span>
              {summary.feedSubtext}
            </p>
            <button
              type="button"
              onClick={onResetLayout}
              data-testid="reset-all-screens-btn"
              className="px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:text-white bg-[#151C28] border border-[#253045] rounded inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
              <span>Reset All Screens</span>
            </button>
          </div>

          {/* Row 1.5: Quick Show / Hide Toggle for ALL 4 Cockpit Screens */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#18202E]">
            <span className="text-[10px] font-semibold text-slate-300 inline-flex items-center gap-1.5">
              <LayoutGrid className="w-3 h-3 text-[#38BDF8]" aria-hidden="true" />
              <span>All Screens (Show / Hide or Drag Any Divider)</span>
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {[
                {
                  id: 'cam',
                  label: 'Camera AI',
                  active: cameraScreenVisible,
                  onClick: onToggleCameraScreen,
                },
                {
                  id: '3d',
                  label: '3D Reality',
                  active: reality3DScreenVisible,
                  onClick: onToggle3DScreen,
                },
                {
                  id: 'map',
                  label: 'India Map',
                  active: mapScreenVisible,
                  onClick: onToggleMapScreen,
                },
                {
                  id: 'console',
                  label: 'Drive Console',
                  active: sidebarVisible,
                  onClick: onToggleSidebarScreen,
                },
              ].map((scr) => (
                <button
                  key={scr.id}
                  type="button"
                  data-testid={`screen-toggle-${scr.id}`}
                  aria-pressed={scr.active}
                  onClick={scr.onClick}
                  className={`px-2 py-0.5 text-[10px] font-medium rounded border transition-colors cursor-pointer ${
                    scr.active
                      ? 'bg-[#1E3A8A]/70 border-[#3B82F6] text-white'
                      : 'bg-[#121824] border-[#242F42] text-slate-400 hover:text-white'
                  }`}
                >
                  {scr.active ? '✓ ' : '+ '}
                  {scr.label}
                </button>
              ))}
            </div>
          </div>

          {/* Row 2: Adjustable Screen Proportions, 3D Camera Angle & AI Verification Thresholds */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {showDualSplitControl && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="cam-3d-split-slider" className="text-[10px] text-slate-400">
                    Camera / 3D Height Split
                  </label>
                  <span className="text-[10px] font-mono-tabular text-slate-200">
                    {cameraSplitPct}% Cam / {100 - cameraSplitPct}% 3D
                  </span>
                </div>
                <input
                  id="cam-3d-split-slider"
                  data-testid="cam-3d-split-slider"
                  type="range"
                  min={24}
                  max={62}
                  step={2}
                  value={cameraSplitPct}
                  onChange={(e) => onChangeCameraSplit(Number(e.target.value))}
                  className="w-full accent-[#3B82F6] h-1.5 bg-[#1B2433] rounded-lg cursor-pointer"
                />
                <div className="flex items-center gap-1 pt-0.5">
                  {[
                    { label: '3D Focus', pct: 26 },
                    { label: '50 / 50', pct: 48 },
                    { label: 'Cam Focus', pct: 60 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => onChangeCameraSplit(preset.pct)}
                      className={`px-1.5 py-0.5 text-[10px] rounded border cursor-pointer transition-colors ${
                        Math.abs(cameraSplitPct - preset.pct) <= 3
                          ? 'bg-[#2563EB] border-[#3B82F6] text-white'
                          : 'bg-[#141B27] border-[#222C3D] text-slate-400 hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {showMapSplitControl && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="reality-map-split-slider" className="text-[10px] text-slate-400">
                    Reality / India Map Width
                  </label>
                  <span className="text-[10px] font-mono-tabular text-slate-200">
                    {leftPaneSplitPct}% View / {100 - leftPaneSplitPct}% Map
                  </span>
                </div>
                <input
                  id="reality-map-split-slider"
                  data-testid="reality-map-split-slider"
                  type="range"
                  min={26}
                  max={74}
                  step={2}
                  value={leftPaneSplitPct}
                  onChange={(e) => onChangeLeftPaneSplit(Number(e.target.value))}
                  className="w-full accent-[#3B82F6] h-1.5 bg-[#1B2433] rounded-lg cursor-pointer"
                />
              </div>
            )}

            {sidebarVisible && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="sidebar-width-slider" className="text-[10px] text-slate-400">
                    Drive Console Width
                  </label>
                  <span className="text-[10px] font-mono-tabular text-slate-200">
                    {sidebarWidthPx} px
                  </span>
                </div>
                <input
                  id="sidebar-width-slider"
                  data-testid="sidebar-width-slider"
                  type="range"
                  min={280}
                  max={520}
                  step={10}
                  value={sidebarWidthPx}
                  onChange={(e) => onChangeSidebarWidth(Number(e.target.value))}
                  className="w-full accent-[#3B82F6] h-1.5 bg-[#1B2433] rounded-lg cursor-pointer"
                />
              </div>
            )}

            {reality3DScreenVisible && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="camera-elevation-slider" className="text-[10px] text-slate-400">
                    3D Street Camera Height / Zoom
                  </label>
                  <span className="text-[10px] font-mono-tabular text-[#38BDF8]">
                    {cameraElevationPct <= 20
                      ? 'Low Street'
                      : cameraElevationPct <= 55
                      ? 'Realistic Chase'
                      : 'Elevated'}
                  </span>
                </div>
                <input
                  id="camera-elevation-slider"
                  data-testid="camera-elevation-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={4}
                  value={cameraElevationPct}
                  onChange={(e) => onChangeCameraElevation(Number(e.target.value))}
                  className="w-full accent-[#38BDF8] h-1.5 bg-[#1B2433] rounded-lg cursor-pointer"
                />
              </div>
            )}

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="confidence-threshold-slider" className="text-[10px] text-slate-400">
                  Real Detection Confidence Floor
                </label>
                <span className="text-[10px] font-mono-tabular text-[#38BDF8]">
                  {Math.round(minConfidence * 100)}%
                </span>
              </div>
              <input
                id="confidence-threshold-slider"
                data-testid="confidence-threshold-slider"
                type="range"
                min={35}
                max={90}
                step={5}
                value={Math.round(minConfidence * 100)}
                onChange={(e) => onChangeMinConfidence(Number(e.target.value) / 100)}
                className="w-full accent-[#38BDF8] h-1.5 bg-[#1B2433] rounded-lg cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between gap-2 bg-[#111723] border border-[#1E2738] rounded-lg px-2.5 py-1.5">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold text-slate-200">
                  Strict Person Liveness Check
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  Requires live motion + 3D contrast (anti-photo)
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={strictLiveness}
                data-testid="strict-liveness-toggle"
                onClick={onToggleStrictLiveness}
                className={`px-2 py-1 text-[10px] font-semibold rounded border transition-colors shrink-0 cursor-pointer ${
                  strictLiveness
                    ? 'bg-emerald-950/80 border-emerald-500/70 text-emerald-300'
                    : 'bg-[#182030] border-[#2B374D] text-slate-400'
                }`}
              >
                {strictLiveness ? 'Strict ON' : 'Standard'}
              </button>
            </div>
          </div>

          {/* Row 3: Live Per-Person Real-vs-Not Verification Readout */}
          <div className="pt-2 border-t border-[#18202E]">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[10px] font-semibold text-slate-300 inline-flex items-center gap-1.5">
                <UserCheck className="w-3 h-3 text-[#38BDF8]" aria-hidden="true" />
                <span>People Real-vs-Not Verification ({summary.totalPeopleDetected})</span>
              </span>
              <span className="text-[10px] font-mono-tabular text-slate-400">
                Real: {summary.realPeopleCount} · Static: {summary.uncertainStaticPeopleCount} · Sim:{' '}
                {summary.simulatedPeopleCount}
              </span>
            </div>

            {summary.peopleChecks.length === 0 ? (
              <p className="text-[10px] text-slate-500 py-1">
                No people currently detected. Start your device camera to check real people live, or run
                Prototype Test to inspect how simulated people are flagged as Not Real.
              </p>
            ) : (
              <div className="space-y-1 max-h-24 overflow-y-auto pr-1" data-testid="people-verification-list">
                {summary.peopleChecks.map((person) => {
                  const statusColor =
                    person.status === 'verified_real'
                      ? 'text-emerald-400'
                      : person.status === 'simulated_not_real'
                      ? 'text-rose-300'
                      : person.status === 'uncertain_static'
                      ? 'text-amber-300'
                      : 'text-slate-400';

                  return (
                    <div
                      key={person.id}
                      className="flex items-center justify-between gap-2 py-1 px-2 rounded bg-[#111723] border border-[#1C2434]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {person.status === 'verified_real' ? (
                            <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
                          ) : (
                            <ShieldAlert className={`w-3 h-3 shrink-0 ${statusColor}`} aria-hidden="true" />
                          )}
                          <span className={`font-semibold whitespace-nowrap ${statusColor}`}>
                            {person.shortBadge}
                          </span>
                          <span className="text-slate-500" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-slate-200 truncate">{person.label}</span>
                        </div>
                        <p className="text-[10px] text-slate-400 truncate mt-0.5">{person.reason}</p>
                      </div>
                      <div className="text-right font-mono-tabular text-[10px] text-slate-300 shrink-0">
                        <div>{Math.round(person.confidence * 100)}%</div>
                        <div className="text-slate-500">{person.distanceMeters}m</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
