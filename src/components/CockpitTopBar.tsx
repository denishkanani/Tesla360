import React from 'react';
import { CloudRain, CloudFog, Moon, Sun, Volume2, VolumeX } from 'lucide-react';
import {
  AccelerationTelemetry,
  CockpitLayoutMode,
  DrivingState,
  GearState,
  WeatherCondition,
} from '../types/trip';

interface CockpitTopBarProps {
  gear: GearState;
  drivingState: DrivingState;
  acceleration: AccelerationTelemetry;
  weather: WeatherCondition;
  soundEnabled: boolean;
  layoutMode: CockpitLayoutMode;
  mobilePane: 'reality' | 'map' | 'camera' | 'controls';
  onChangeLayout: (mode: CockpitLayoutMode) => void;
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
  { id: 'split', label: 'Split Cockpit' },
  { id: 'reality', label: '3D Reality' },
  { id: 'map', label: 'India Map' },
  { id: 'camera', label: '360° Camera AI' },
  { id: 'parking', label: 'Parking Assist' },
];

const MOBILE_PANES: Array<{ id: 'reality' | 'map' | 'camera' | 'controls'; label: string }> = [
  { id: 'reality', label: '3D View' },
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
  gear,
  drivingState,
  acceleration,
  weather,
  soundEnabled,
  layoutMode,
  mobilePane,
  onChangeLayout,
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
      <div className="h-12 md:h-14 px-3 md:px-5 flex items-center justify-between gap-4 md:gap-8">
        {/* Zone 1: Brand Title + Dynamic Acceleration Gear Indicator */}
        <div className="flex items-center gap-3 shrink-0">
          <span className="font-display text-sm md:text-base font-semibold tracking-tight text-white whitespace-nowrap shrink-0">
            IndiaDrive AI
          </span>
          <div
            className="hidden sm:flex items-center gap-1 text-xs font-mono-tabular text-slate-500"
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
          <span
            className={`hidden md:inline-flex items-center px-2 py-0.5 text-[10px] font-mono-tabular font-semibold rounded border transition-colors duration-300 whitespace-nowrap ${gearStyle.dynamicsBadgeClass}`}
            data-testid="topbar-accel-badge"
          >
            {gearStyle.dynamicsText}
          </span>
        </div>

        {/* Zone 2: Clean Single-Line Layout Links */}
        <nav aria-label="Cockpit Views" className="hidden lg:flex items-center gap-5">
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

        {/* Zone 3: Weather Cycle & Audio Chimes */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={nextWeather}
            aria-label={`Weather condition: ${activeWeather.label}. Click to cycle.`}
            className="flex items-center gap-1.5 px-2.5 md:px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#141821] hover:bg-[#1C222E] border border-[#232834] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {activeWeather.icon}
            <span>{activeWeather.label}</span>
          </button>

          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundEnabled ? 'Mute safety chimes' : 'Enable safety chimes'}
            className="p-1.5 md:p-2 text-slate-300 bg-[#141821] hover:bg-[#1C222E] border border-[#232834] rounded-lg transition-colors shrink-0 cursor-pointer"
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-500" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Pane Bar (< lg) */}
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
    </header>
  );
};
