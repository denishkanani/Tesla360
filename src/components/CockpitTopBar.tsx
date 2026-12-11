import React, { useState, useRef, useEffect } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Camera,
  ChevronDown,
  CloudFog,
  CloudRain,
  Mic,
  MicOff,
  Moon,
  PanelLeft,
  PictureInPicture2,
  Satellite,
  SlidersHorizontal,
  Sun,
  UserCheck,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { PlatformUser, WorkspaceMode } from '../types/platform';
import {
  AccelerationTelemetry,
  CameraConnectionStatus,
  CockpitLayoutMode,
  DrivingState,
  FloatingMiniMode,
  GearState,
  GpsPermissionStatus,
  WeatherCondition,
} from '../types/trip';

interface CockpitTopBarProps {
  workspaceMode: WorkspaceMode;
  onChangeWorkspaceMode: (mode: WorkspaceMode) => void;
  authUser: PlatformUser | null;
  onOpenAccount: () => void;
  gear: GearState;
  drivingState: DrivingState;
  acceleration: AccelerationTelemetry;
  weather: WeatherCondition;
  soundEnabled: boolean;
  voiceAlertsEnabled: boolean;
  floatingMiniMode: FloatingMiniMode;
  swapMainPanes: boolean;
  layoutMode: CockpitLayoutMode;
  sidebarVisible: boolean;
  mobilePane: 'reality' | 'map' | 'camera' | 'controls';
  gpsStatus: GpsPermissionStatus;
  gpsAccuracyMeters: number | null;
  cameraStatus: CameraConnectionStatus;
  networkOnline: boolean;
  onChangeLayout: (mode: CockpitLayoutMode) => void;
  onToggleSidebar: () => void;
  onToggleFloatingMini: () => void;
  onToggleSwapPanes: () => void;
  onToggleVoiceAlerts: () => void;
  onChangeMobilePane: (pane: 'reality' | 'map' | 'camera' | 'controls') => void;
  onChangeWeather: (weather: WeatherCondition) => void;
  onToggleSound: () => void;
  onOpenDiagnostics?: () => void;
}

const WEATHERS: Array<{ id: WeatherCondition; label: string; icon: React.ReactNode }> = [
  { id: 'clear', label: 'Clear', icon: <Sun className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'monsoon', label: 'Monsoon', icon: <CloudRain className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'fog', label: 'Fog', icon: <CloudFog className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'night', label: 'Night', icon: <Moon className="w-3.5 h-3.5" aria-hidden="true" /> },
];

const WORKSPACE_OPTIONS: Array<{ id: WorkspaceMode; label: string; shortLabel: string }> = [
  { id: 'cockpit', label: 'Live Cockpit', shortLabel: 'Cockpit' },
  { id: 'intelligence', label: 'Vehicle Intelligence', shortLabel: 'Intel' },
  { id: 'lab', label: 'Engineering Lab', shortLabel: 'Lab' },
  { id: 'hub', label: 'Tesla360 Hub', shortLabel: 'Hub' },
];

const LAYOUT_MODES: Array<{ id: CockpitLayoutMode; label: string }> = [
  { id: 'map', label: 'Navigation' },
  { id: 'camera', label: 'Live Camera' },
  { id: 'split', label: 'Split' },
  { id: 'reality', label: '3D View' },
  { id: 'parking', label: 'Parking' },
];

const MOBILE_PANES: Array<{ id: 'reality' | 'map' | 'camera' | 'controls'; label: string }> = [
  { id: 'map', label: 'Map' },
  { id: 'camera', label: 'Camera' },
  { id: 'controls', label: 'Route' },
  { id: 'reality', label: '3D' },
];

export const CockpitTopBar: React.FC<CockpitTopBarProps> = ({
  workspaceMode,
  onChangeWorkspaceMode,
  authUser,
  onOpenAccount,
  weather,
  soundEnabled,
  voiceAlertsEnabled,
  floatingMiniMode,
  swapMainPanes,
  layoutMode,
  sidebarVisible,
  mobilePane,
  gpsStatus,
  gpsAccuracyMeters,
  cameraStatus,
  networkOnline,
  onChangeLayout,
  onToggleSidebar,
  onToggleFloatingMini,
  onToggleSwapPanes,
  onToggleVoiceAlerts,
  onChangeMobilePane,
  onChangeWeather,
  onToggleSound,
  onOpenDiagnostics,
}) => {
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const prefsRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (prefsRef.current && !prefsRef.current.contains(e.target as Node)) {
        setPrefsOpen(false);
      }
      if (workspaceRef.current && !workspaceRef.current.contains(e.target as Node)) {
        setWorkspaceMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const activeWeather = WEATHERS.find((w) => w.id === weather) ?? WEATHERS[0];
  const activeWorkspace = WORKSPACE_OPTIONS.find((w) => w.id === workspaceMode) ?? WORKSPACE_OPTIONS[0];

  const gpsStatusColor =
    gpsStatus === 'active'
      ? 'text-emerald-400'
      : gpsStatus === 'poor_accuracy' || gpsStatus === 'stale' || gpsStatus === 'initializing'
      ? 'text-amber-300'
      : gpsStatus === 'denied' ||
        gpsStatus === 'unavailable' ||
        gpsStatus === 'disconnected' ||
        gpsStatus === 'invalid_data'
      ? 'text-rose-400'
      : 'text-zinc-400';

  const gpsShortLabel =
    gpsStatus === 'active'
      ? gpsAccuracyMeters != null
        ? `GPS ±${gpsAccuracyMeters}m`
        : 'GPS Active'
      : gpsStatus === 'poor_accuracy'
      ? gpsAccuracyMeters != null
        ? `GPS ±${gpsAccuracyMeters}m`
        : 'GPS Poor'
      : gpsStatus === 'stale'
      ? 'GPS Stale'
      : gpsStatus === 'disconnected'
      ? 'GPS Off'
      : gpsStatus === 'invalid_data'
      ? 'GPS Invalid'
      : gpsStatus === 'denied'
      ? 'GPS Denied'
      : gpsStatus === 'unavailable'
      ? 'GPS Off'
      : gpsStatus === 'initializing'
      ? 'GPS Locking'
      : 'GPS Ready';

  const cameraStatusColor =
    cameraStatus === 'live'
      ? 'text-emerald-400'
      : cameraStatus === 'requesting'
      ? 'text-amber-300'
      : cameraStatus === 'denied' ||
        cameraStatus === 'error' ||
        cameraStatus === 'unavailable' ||
        cameraStatus === 'disconnected'
      ? 'text-rose-400'
      : 'text-zinc-400';

  const cameraShortLabel =
    cameraStatus === 'live'
      ? 'CAM LIVE'
      : cameraStatus === 'requesting'
      ? 'CAM Init'
      : cameraStatus === 'disconnected'
      ? 'CAM Off'
      : cameraStatus === 'denied'
      ? 'CAM Denied'
      : cameraStatus === 'unavailable'
      ? 'No CAM'
      : cameraStatus === 'error'
      ? 'CAM Err'
      : 'CAM Ready';

  return (
    <header className="shrink-0 border-b border-white/[0.08] bg-[#080B10] relative z-40">
      <div className="h-13 px-4 md:px-6 flex items-center justify-between gap-6">
        {/* Zone 1: Brand Wordmark + Minimal Workspace Selector */}
        <div className="flex items-center gap-4 shrink-0">
          <span className="font-display text-base font-semibold tracking-[0.14em] uppercase text-white whitespace-nowrap shrink-0">
            TESLA360
          </span>

          <span className="h-4 w-px bg-white/[0.1]" aria-hidden="true" />

          <div ref={workspaceRef} className="relative">
            <button
              type="button"
              onClick={() => setWorkspaceMenuOpen((o) => !o)}
              aria-expanded={workspaceMenuOpen}
              aria-haspopup="menu"
              data-testid="workspace-switcher-trigger"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap cursor-pointer py-1"
            >
              <span>{activeWorkspace.label}</span>
              <ChevronDown className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
            </button>

            {workspaceMenuOpen && (
              <div
                role="menu"
                className="absolute left-0 top-full mt-2 w-52 rounded-xl bg-[#0D1119] border border-white/[0.12] shadow-2xl py-1.5 z-50"
              >
                {WORKSPACE_OPTIONS.map((opt) => {
                  const active = workspaceMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitem"
                      data-testid={`workspace-${opt.id}-btn`}
                      onClick={() => {
                        onChangeWorkspaceMode(opt.id);
                        setWorkspaceMenuOpen(false);
                      }}
                      className={`w-full text-left px-3.5 py-2 text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                        active
                          ? 'text-white bg-white/[0.08]'
                          : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <span className="w-1.5 h-1.5 rounded-full bg-white" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Zone 2: Clean Single-Line Cockpit Navigation (Text Links with Crisp Active Indicator) */}
        {workspaceMode === 'cockpit' && (
          <nav aria-label="Cockpit Views" className="hidden lg:flex items-center gap-7">
            {LAYOUT_MODES.map((m) => {
              const active = layoutMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeLayout(m.id)}
                  aria-pressed={active}
                  data-testid={`nav-layout-${m.id}`}
                  className={`relative text-[13px] font-medium py-3.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {m.label}
                  {active && (
                    <span
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-white rounded-full"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        )}

        {/* Zone 3: Calm Live Hardware Status + Compact Cockpit Controls */}
        <div className="flex items-center gap-4 shrink-0">
          {workspaceMode === 'cockpit' && (
            <div
              className="hidden md:flex items-center gap-3 text-[11px] font-mono-tabular whitespace-nowrap shrink-0"
              aria-label="Live sensor and network status"
            >
              <span
                className={`inline-flex items-center gap-1.5 ${gpsStatusColor}`}
                data-testid="topbar-gps-status"
                title={`GPS status: ${gpsStatus}`}
              >
                <Satellite className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{gpsShortLabel}</span>
              </span>

              <span className="text-zinc-700" aria-hidden="true">·</span>

              <span
                className={`inline-flex items-center gap-1.5 ${cameraStatusColor}`}
                data-testid="topbar-camera-status"
                title={`Camera status: ${cameraStatus}`}
              >
                {cameraStatus === 'live' ? (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" aria-hidden="true" />
                ) : (
                  <Camera className="w-3 h-3 shrink-0" aria-hidden="true" />
                )}
                <span>{cameraShortLabel}</span>
              </span>

              <span className="hidden xl:inline text-zinc-700" aria-hidden="true">·</span>

              <span
                className={`hidden xl:inline-flex items-center gap-1.5 ${
                  networkOnline ? 'text-zinc-400' : 'text-rose-400'
                }`}
                data-testid="topbar-network-status"
              >
                {networkOnline ? (
                  <Wifi className="w-3 h-3 shrink-0" aria-hidden="true" />
                ) : (
                  <WifiOff className="w-3 h-3 shrink-0" aria-hidden="true" />
                )}
                <span>{networkOnline ? 'Online' : 'Offline'}</span>
              </span>
            </div>
          )}

          <div className="flex items-center gap-2 shrink-0">
            {workspaceMode === 'cockpit' && (
              <>
                {/* Consolidated Cockpit Display & Audio Settings Popover */}
                <div ref={prefsRef} className="relative hidden sm:block">
                  <button
                    type="button"
                    onClick={() => setPrefsOpen((o) => !o)}
                    aria-expanded={prefsOpen}
                    aria-label="Cockpit display and audio controls"
                    data-testid="topbar-prefs-btn"
                    className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                      prefsOpen
                        ? 'bg-white/[0.1] border-white/[0.2] text-white'
                        : 'bg-transparent border-white/[0.08] text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>

                  {prefsOpen && (
                    <div className="absolute right-0 top-full mt-2 w-64 rounded-xl bg-[#0D1119] border border-white/[0.12] shadow-2xl p-3 space-y-3 z-50">
                      <div className="text-[11px] font-medium text-zinc-400">Cockpit Environment</div>

                      <div className="grid grid-cols-2 gap-1.5">
                        {WEATHERS.map((w) => {
                          const active = w.id === weather;
                          return (
                            <button
                              key={w.id}
                              type="button"
                              onClick={() => onChangeWeather(w.id)}
                              className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-white text-black border-white'
                                  : 'bg-white/[0.03] border-white/[0.08] text-zinc-300 hover:text-white hover:bg-white/[0.07]'
                              }`}
                            >
                              {w.icon}
                              <span>{w.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
                        <button
                          type="button"
                          onClick={onToggleVoiceAlerts}
                          data-testid="toggle-voice-btn"
                          className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded-lg hover:bg-white/[0.05] text-zinc-200 cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2">
                            {voiceAlertsEnabled ? (
                              <Mic className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                            ) : (
                              <MicOff className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
                            )}
                            <span>Voice Safety Alerts</span>
                          </span>
                          <span className="font-mono-tabular text-[11px] text-zinc-400">
                            {voiceAlertsEnabled ? 'On' : 'Off'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={onToggleSound}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded-lg hover:bg-white/[0.05] text-zinc-200 cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2">
                            {soundEnabled ? (
                              <Volume2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                            ) : (
                              <VolumeX className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
                            )}
                            <span>Cockpit Chimes</span>
                          </span>
                          <span className="font-mono-tabular text-[11px] text-zinc-400">
                            {soundEnabled ? 'On' : 'Off'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            onToggleFloatingMini();
                            setPrefsOpen(false);
                          }}
                          data-testid="toggle-mini-screen-btn"
                          className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded-lg hover:bg-white/[0.05] text-zinc-200 cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2">
                            <PictureInPicture2 className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                            <span>Floating Mini Window</span>
                          </span>
                          <span className="font-mono-tabular text-[11px] text-zinc-400">
                            {floatingMiniMode !== 'none' ? 'Open' : 'Off'}
                          </span>
                        </button>

                        {layoutMode === 'split' && (
                          <button
                            type="button"
                            onClick={onToggleSwapPanes}
                            data-testid="swap-panes-btn"
                            className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded-lg hover:bg-white/[0.05] text-zinc-200 cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-2">
                              <ArrowLeftRight className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                              <span>Swap Split Panes</span>
                            </span>
                            <span className="font-mono-tabular text-[11px] text-zinc-400">
                              {swapMainPanes ? 'Swapped' : 'Default'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onToggleSidebar}
                  aria-pressed={sidebarVisible}
                  data-testid="toggle-sidebar-btn"
                  aria-label={sidebarVisible ? 'Hide Navigation Panel' : 'Show Navigation Panel'}
                  title={sidebarVisible ? 'Hide Navigation Panel' : 'Show Navigation Panel'}
                  className={`hidden lg:inline-flex items-center gap-1.5 p-2 rounded-lg border transition-colors cursor-pointer ${
                    sidebarVisible
                      ? 'bg-transparent border-white/[0.08] text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                      : 'bg-white text-black border-white'
                  }`}
                >
                  <PanelLeft className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </>
            )}

            {onOpenDiagnostics && (
              <button
                type="button"
                onClick={onOpenDiagnostics}
                data-testid="topbar-diagnostics-btn"
                title="System Diagnostics & Calibration"
                aria-label="System Diagnostics and Calibration"
                className="p-2 rounded-lg border bg-transparent border-white/[0.08] text-zinc-400 hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={onOpenAccount}
              data-testid="topbar-account-btn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.1] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserCheck
                className={`w-3.5 h-3.5 ${authUser ? 'text-emerald-400' : 'text-zinc-400'}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline max-w-[96px] truncate">
                {authUser ? authUser.name.split(' ')[0] : 'Sign In'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Compact Mobile Hardware Status + Navigation (< lg, Cockpit Mode only) */}
      {workspaceMode === 'cockpit' && (
        <div className="lg:hidden border-t border-white/[0.06] bg-[#06080C]">
          <div
            className="flex md:hidden items-center justify-between gap-2 px-4 py-1.5 text-[10.5px] font-mono-tabular border-b border-white/[0.05]"
            aria-label="Mobile live hardware status"
          >
            <span className={`inline-flex items-center gap-1.5 ${gpsStatusColor}`}>
              <Satellite className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{gpsShortLabel}</span>
            </span>
            <span className={`inline-flex items-center gap-1.5 ${cameraStatusColor}`}>
              {cameraStatus === 'live' ? (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" aria-hidden="true" />
              ) : (
                <Camera className="w-3 h-3 shrink-0" aria-hidden="true" />
              )}
              <span>{cameraShortLabel}</span>
            </span>
            <span className={`inline-flex items-center gap-1 ${networkOnline ? 'text-zinc-400' : 'text-rose-400'}`}>
              {networkOnline ? (
                <Wifi className="w-3 h-3 shrink-0" aria-hidden="true" />
              ) : (
                <WifiOff className="w-3 h-3 shrink-0" aria-hidden="true" />
              )}
              <span>{activeWeather.label}</span>
            </span>
          </div>

          <nav aria-label="Mobile Cockpit Panes" className="flex items-center px-2 py-1.5 gap-1">
            {MOBILE_PANES.map((p) => {
              const active = mobilePane === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onChangeMobilePane(p.id)}
                  aria-pressed={active}
                  data-testid={`mobile-pane-${p.id}`}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap truncate cursor-pointer ${
                    active ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </nav>
        </div>
      )}
    </header>
  );
};
