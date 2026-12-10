import React from 'react';
import {
  ArrowLeftRight,
  CloudFog,
  CloudRain,
  Compass,
  LayoutGrid,
  Mic,
  MicOff,
  Moon,
  PanelRight,
  PictureInPicture2,
  Sun,
  UserCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { PlatformUser } from '../types/platform';
import {
  AccelerationTelemetry,
  CockpitLayoutMode,
  DrivingState,
  FloatingMiniMode,
  GearState,
  WeatherCondition,
} from '../types/trip';

interface CockpitTopBarProps {
  workspaceMode: 'cockpit' | 'hub';
  onChangeWorkspaceMode: (mode: 'cockpit' | 'hub') => void;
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
  onChangeLayout: (mode: CockpitLayoutMode) => void;
  onToggleSidebar: () => void;
  onToggleFloatingMini: () => void;
  onToggleSwapPanes: () => void;
  onToggleVoiceAlerts: () => void;
  onChangeMobilePane: (pane: 'reality' | 'map' | 'camera' | 'controls') => void;
  onChangeWeather: (weather: WeatherCondition) => void;
  onToggleSound: () => void;
}

const WEATHERS: Array<{ id: WeatherCondition; label: string; icon: React.ReactNode }> = [
  { id: 'clear', label: 'Clear', icon: <Sun className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'monsoon', label: 'Monsoon', icon: <CloudRain className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'fog', label: 'Fog', icon: <CloudFog className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'night', label: 'Night', icon: <Moon className="w-3.5 h-3.5" aria-hidden="true" /> },
];

const LAYOUT_MODES: Array<{ id: CockpitLayoutMode; label: string }> = [
  { id: 'split', label: 'Split View' },
  { id: 'reality', label: 'Main Screen' },
  { id: 'map', label: 'India Map' },
  { id: 'camera', label: '360° Cam AI' },
  { id: 'parking', label: 'Parking' },
];

const MOBILE_PANES: Array<{ id: 'reality' | 'map' | 'camera' | 'controls'; label: string }> = [
  { id: 'reality', label: 'Main View' },
  { id: 'map', label: 'India Map' },
  { id: 'camera', label: '360° Cam' },
  { id: 'controls', label: 'Drive & Alerts' },
];

function getActiveGearStyle(
  gear: GearState,
  drivingState: DrivingState,
  accel: AccelerationTelemetry
): { activeClass: string; dynamicsBadgeClass: string; dynamicsText: string } {
  if (drivingState === 'stop_and_wait') {
    return {
      activeClass:
        'text-amber-200 font-semibold px-2 py-0.5 bg-amber-950/75 border border-amber-500/70 rounded cockpit-pulse-hold',
      dynamicsBadgeClass: 'text-amber-300 border-amber-500/40 bg-amber-950/45',
      dynamicsText: 'HOLD',
    };
  }
  if (gear === 'D') {
    if (accel.state === 'accelerating') {
      return {
        activeClass:
          'text-emerald-200 font-semibold px-2 py-0.5 bg-emerald-950/80 border border-emerald-400/75 rounded cockpit-pulse-accel',
        dynamicsBadgeClass: 'text-emerald-300 border-emerald-500/45 bg-emerald-950/45',
        dynamicsText: `ACCEL ${accel.mps2 >= 0 ? '+' : ''}${accel.mps2.toFixed(1)}`,
      };
    }
    if (accel.state === 'braking') {
      return {
        activeClass:
          'text-rose-100 font-semibold px-2 py-0.5 bg-rose-950/85 border border-rose-500/80 rounded cockpit-pulse-brake',
        dynamicsBadgeClass: 'text-rose-300 border-rose-500/50 bg-rose-950/50',
        dynamicsText: `BRAKE ${accel.mps2.toFixed(1)}`,
      };
    }
    return {
      activeClass:
        'text-sky-100 font-semibold px-2 py-0.5 bg-sky-950/75 border border-sky-400/65 rounded cockpit-pulse-cruise',
      dynamicsBadgeClass: 'text-sky-300 border-sky-500/40 bg-sky-950/40',
      dynamicsText: 'CRUISE',
    };
  }
  if (accel.state === 'braking') {
    return {
      activeClass:
        'text-rose-100 font-semibold px-2 py-0.5 bg-rose-950/80 border border-rose-500/75 rounded cockpit-pulse-brake',
      dynamicsBadgeClass: 'text-rose-300 border-rose-500/45 bg-rose-950/45',
      dynamicsText: 'YIELD BRAKE',
    };
  }
  return {
    activeClass: 'text-white font-semibold px-2 py-0.5 bg-[#1E2430] border border-[#334155] rounded',
    dynamicsBadgeClass: 'text-slate-400 border-[#263042] bg-[#141821]',
    dynamicsText: 'STANDBY',
  };
}

export const CockpitTopBar: React.FC<CockpitTopBarProps> = ({
  workspaceMode,
  onChangeWorkspaceMode,
  authUser,
  onOpenAccount,
  gear,
  drivingState,
  acceleration,
  weather,
  soundEnabled,
  voiceAlertsEnabled,
  floatingMiniMode,
  swapMainPanes,
  layoutMode,
  sidebarVisible,
  mobilePane,
  onChangeLayout,
  onToggleSidebar,
  onToggleFloatingMini,
  onToggleSwapPanes,
  onToggleVoiceAlerts,
  onChangeMobilePane,
  onChangeWeather,
  onToggleSound,
}) => {
  const nextWeather = () => {
    const idx = WEATHERS.findIndex((w) => w.id === weather);
    onChangeWeather(WEATHERS[(idx + 1) % WEATHERS.length].id);
  };
  const activeWeather = WEATHERS.find((w) => w.id === weather) ?? WEATHERS[0];
  const gearStyle = getActiveGearStyle(gear, drivingState, acceleration);

  return (
    <header className="shrink-0 border-b border-[#232834] bg-[#0E1117]">
      <div className="h-12 md:h-14 px-3 md:px-4 flex items-center justify-between gap-2 md:gap-4">
        {/* Zone 1: Brand Title + Primary Mode Switch (Live Cockpit | Tesla360 Hub) */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-baseline gap-1.5 whitespace-nowrap shrink-0">
            <span className="font-display text-sm md:text-base font-bold tracking-tight text-white">
              Tesla360
            </span>
          </div>

          <div
            className="flex items-center gap-0.5 bg-[#141821] border border-[#232A38] p-0.5 rounded-lg shrink-0"
            role="group"
            aria-label="Workspace Switcher"
          >
            <button
              type="button"
              onClick={() => onChangeWorkspaceMode('cockpit')}
              aria-pressed={workspaceMode === 'cockpit'}
              data-testid="workspace-cockpit-btn"
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                workspaceMode === 'cockpit'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Compass className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Live Cockpit</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeWorkspaceMode('hub')}
              aria-pressed={workspaceMode === 'hub'}
              data-testid="workspace-hub-btn"
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                workspaceMode === 'hub'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tesla360 Hub</span>
            </button>
          </div>

          {workspaceMode === 'cockpit' && (
            <div
              className="hidden xl:flex items-center gap-1 text-xs font-mono-tabular text-slate-500"
              aria-label={`Vehicle gear ${gear}, ${acceleration.label}`}
              data-testid="gear-status-strip"
              data-accel-state={acceleration.state}
            >
              {(['P', 'R', 'N', 'D'] as GearState[]).map((g) => (
                <span
                  key={g}
                  data-active-gear={g === gear ? 'true' : undefined}
                  className={
                    g === gear
                      ? `${gearStyle.activeClass} transition-colors duration-300`
                      : 'px-1 py-0.5 text-slate-600'
                  }
                >
                  {g}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Zone 2: Clean Single-Line Cockpit View Links (when in Cockpit Mode) */}
        {workspaceMode === 'cockpit' && (
          <nav aria-label="Cockpit Views" className="hidden lg:flex items-center gap-4">
            {LAYOUT_MODES.map((m) => {
              const active = layoutMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeLayout(m.id)}
                  aria-pressed={active}
                  className={`text-xs font-medium py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'text-white border-[#3B82F6]'
                      : 'text-slate-400 border-transparent hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </nav>
        )}

        {/* Zone 3: Utility Controls & Account Trigger */}
        <div className="flex items-center gap-1.5 shrink-0">
          {workspaceMode === 'cockpit' && (
            <>
              <button
                type="button"
                onClick={onToggleFloatingMini}
                aria-pressed={floatingMiniMode !== 'none'}
                data-testid="toggle-mini-screen-btn"
                title="Open freely movable floating mini screen"
                className={`hidden sm:inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  floatingMiniMode !== 'none'
                    ? 'text-white bg-[#1D4ED8] border-[#3B82F6]'
                    : 'text-slate-200 bg-[#141821] hover:bg-[#1C222E] border-[#232834]'
                }`}
              >
                <PictureInPicture2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Mini</span>
              </button>

              {layoutMode === 'split' && (
                <button
                  type="button"
                  onClick={onToggleSwapPanes}
                  aria-pressed={swapMainPanes}
                  data-testid="swap-panes-btn"
                  title="Swap Main View and India Map sides"
                  aria-label="Swap left and right main screens"
                  className={`hidden lg:inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    swapMainPanes
                      ? 'text-[#38BDF8] bg-[#142033] border-[#38BDF8]/60'
                      : 'text-slate-300 bg-[#141821] hover:bg-[#1C222E] border-[#232834]'
                  }`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                onClick={onToggleSidebar}
                aria-pressed={sidebarVisible}
                data-testid="toggle-sidebar-btn"
                aria-label={sidebarVisible ? 'Hide Drive Console screen' : 'Show Drive Console screen'}
                className={`hidden lg:inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  sidebarVisible
                    ? 'text-slate-200 bg-[#141821] hover:bg-[#1C222E] border-[#232834]'
                    : 'text-white bg-[#1D4ED8] hover:bg-[#2563EB] border-[#3B82F6]'
                }`}
              >
                <PanelRight className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden xl:inline">{sidebarVisible ? 'Console' : 'Show'}</span>
              </button>

              <button
                type="button"
                onClick={nextWeather}
                aria-label={`Weather condition: ${activeWeather.label}. Click to cycle.`}
                className="hidden sm:flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium text-slate-200 bg-[#141821] hover:bg-[#1C222E] border border-[#232834] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {activeWeather.icon}
                <span className="hidden xl:inline">{activeWeather.label}</span>
              </button>

              <button
                type="button"
                onClick={onToggleVoiceAlerts}
                aria-pressed={voiceAlertsEnabled}
                data-testid="toggle-voice-btn"
                title={voiceAlertsEnabled ? 'Disable voice safety alerts' : 'Enable voice safety alerts'}
                aria-label={voiceAlertsEnabled ? 'Disable voice safety alerts' : 'Enable voice safety alerts'}
                className={`hidden sm:inline-flex p-1.5 text-slate-300 border rounded-lg transition-colors shrink-0 cursor-pointer ${
                  voiceAlertsEnabled
                    ? 'bg-[#122638] border-[#38BDF8]/60 text-[#38BDF8]'
                    : 'bg-[#141821] hover:bg-[#1C222E] border-[#232834] text-slate-500'
                }`}
              >
                {voiceAlertsEnabled ? (
                  <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={onToggleSound}
                aria-label={soundEnabled ? 'Mute safety chimes' : 'Enable safety chimes'}
                className="hidden sm:inline-flex p-1.5 text-slate-300 bg-[#141821] hover:bg-[#1C222E] border border-[#232834] rounded-lg transition-colors shrink-0 cursor-pointer"
              >
                {soundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                )}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onOpenAccount}
            data-testid="topbar-account-btn"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 bg-[#141821] hover:bg-[#1C222E] border border-[#232A38] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserCheck
              className={`w-3.5 h-3.5 ${authUser ? 'text-emerald-400' : 'text-slate-400'}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline max-w-[100px] truncate">
              {authUser ? authUser.name.split(' ')[0] : 'Sign In'}
            </span>
          </button>
        </div>
      </div>

      {/* Mobile Pane Bar (< lg, Cockpit Mode only) */}
      {workspaceMode === 'cockpit' && (
        <nav
          aria-label="Mobile Cockpit Panes"
          className="flex lg:hidden items-center gap-1 px-2 py-1 border-t border-[#1A1F2A] bg-[#0B0E14]"
        >
          {MOBILE_PANES.map((p) => {
            const active = mobilePane === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onChangeMobilePane(p.id)}
                aria-pressed={active}
                className={`flex-1 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap truncate cursor-pointer ${
                  active ? 'bg-[#3B82F6] text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
};
