import React from 'react';
import {
  BarChart3,
  BatteryCharging,
  Bot,
  Car,
  GitCompare,
  UserCheck,
  Zap,
} from 'lucide-react';
import type {
  EvChargingStation,
  HubSectionTab,
  PlatformUser,
  SavedComparison,
  VehicleSpec,
} from '../types/platform';
import { AiCarAssistant } from './hub/AiCarAssistant';
import { AnalyticsAdminDashboard } from './hub/AnalyticsAdminDashboard';
import { CustomerDashboard } from './hub/CustomerDashboard';
import { EvChargingPanel } from './hub/EvChargingPanel';
import { EvRangeMaintenance } from './hub/EvRangeMaintenance';
import { VehicleComparison } from './hub/VehicleComparison';
import { VehicleDiscovery360 } from './hub/VehicleDiscovery360';

interface Tesla360HubProps {
  activeTab: HubSectionTab;
  onChangeTab: (tab: HubSectionTab) => void;
  vehicles: VehicleSpec[];
  selectedVehicle: VehicleSpec | null;
  onSelectVehicle: (v: VehicleSpec) => void;
  favoriteIds: string[];
  onToggleFavorite: (vehicleId: string) => void;
  compareIds: string[];
  onChangeCompareIds: (ids: string[]) => void;
  onToggleCompareId: (vehicleId: string) => void;
  comparisons: SavedComparison[];
  onSaveComparison: (title: string, vehicleIds: string[]) => Promise<void>;
  onDeleteComparison: (id: string) => Promise<void>;
  user: PlatformUser | null;
  authToken: string | null;
  onAuthSuccess: (user: PlatformUser, token: string) => void;
  onLogout: () => Promise<void>;
  onRefreshVehicles: () => Promise<void>;
  batteryPct: number;
  onChangeBatteryPct: (pct: number) => void;
  predictedRangeKm: number;
  onPredictedRangeChange: (km: number) => void;
  chargers: EvChargingStation[];
  chargersLoading: boolean;
  chargersError: string | null;
  activeLocationLabel: string;
  activeRoadName: string | null;
  speedKmh: number;
  weather: string;
  onRescanChargers: () => void;
  onRouteToCharger: (charger: EvChargingStation) => void;
}

const HUB_TABS: Array<{ id: HubSectionTab; label: string; icon: React.ReactNode }> = [
  { id: 'discover', label: 'Discover & 360°', icon: <Car className="w-3.5 h-3.5" /> },
  { id: 'assistant', label: 'EV Advisor & Voice', icon: <Bot className="w-3.5 h-3.5" /> },
  { id: 'range_health', label: 'Range & Service', icon: <BatteryCharging className="w-3.5 h-3.5" /> },
  { id: 'compare', label: 'Compare EVs', icon: <GitCompare className="w-3.5 h-3.5" /> },
  { id: 'chargers', label: 'EV Charging', icon: <Zap className="w-3.5 h-3.5" /> },
  { id: 'customer', label: 'Customer', icon: <UserCheck className="w-3.5 h-3.5" /> },
  { id: 'analytics_admin', label: 'Analytics & Admin', icon: <BarChart3 className="w-3.5 h-3.5" /> },
];

export const Tesla360Hub: React.FC<Tesla360HubProps> = (props) => {
  return (
    <div
      className="flex-1 min-h-0 flex flex-col bg-[#0B0D11] overflow-hidden"
      data-testid="tesla360-hub-workspace"
    >
      <div className="shrink-0 border-b border-[#1E2533] bg-[#0D1119] px-3 md:px-6">
        <div className="max-w-[1440px] mx-auto flex items-center gap-1.5 overflow-x-auto py-2">
          {HUB_TABS.map((t) => {
            const active = props.activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => props.onChangeTab(t.id)}
                aria-pressed={active}
                data-testid={`hub-tab-${t.id}`}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-400 hover:text-white hover:bg-[#141A26]'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-5">
        <div className="max-w-[1440px] mx-auto">
          {props.activeTab === 'discover' && (
            <VehicleDiscovery360
              vehicles={props.vehicles}
              selectedVehicle={props.selectedVehicle}
              favoriteIds={props.favoriteIds}
              compareIds={props.compareIds}
              onSelectVehicle={props.onSelectVehicle}
              onToggleFavorite={props.onToggleFavorite}
              onToggleCompare={props.onToggleCompareId}
              onNavigateTab={props.onChangeTab}
            />
          )}

          {props.activeTab === 'assistant' && (
            <AiCarAssistant
              selectedVehicle={props.selectedVehicle}
              activeRoadName={props.activeRoadName}
              speedKmh={props.speedKmh}
              batteryPct={props.batteryPct}
              weather={props.weather}
              nearbyChargersCount={props.chargers.length}
            />
          )}

          {props.activeTab === 'range_health' && (
            <EvRangeMaintenance
              vehicles={props.vehicles}
              selectedVehicle={props.selectedVehicle}
              batteryPct={props.batteryPct}
              onChangeBatteryPct={props.onChangeBatteryPct}
              onSelectVehicle={props.onSelectVehicle}
              onPredictedRangeChange={props.onPredictedRangeChange}
            />
          )}

          {props.activeTab === 'compare' && (
            <VehicleComparison
              vehicles={props.vehicles}
              compareIds={props.compareIds}
              onChangeCompareIds={props.onChangeCompareIds}
              onSaveComparison={props.onSaveComparison}
              isAuthenticated={Boolean(props.user)}
            />
          )}

          {props.activeTab === 'chargers' && (
            <EvChargingPanel
              chargers={props.chargers}
              loading={props.chargersLoading}
              error={props.chargersError}
              predictedRangeKm={props.predictedRangeKm}
              batteryPct={props.batteryPct}
              activeLocationLabel={props.activeLocationLabel}
              onRescan={props.onRescanChargers}
              onRouteToCharger={props.onRouteToCharger}
            />
          )}

          {props.activeTab === 'customer' && (
            <CustomerDashboard
              user={props.user}
              vehicles={props.vehicles}
              favoriteIds={props.favoriteIds}
              comparisons={props.comparisons}
              onAuthSuccess={props.onAuthSuccess}
              onLogout={props.onLogout}
              onSelectVehicle={props.onSelectVehicle}
              onToggleFavorite={props.onToggleFavorite}
              onLoadComparison={props.onChangeCompareIds}
              onDeleteComparison={props.onDeleteComparison}
              onNavigateTab={props.onChangeTab}
            />
          )}

          {props.activeTab === 'analytics_admin' && (
            <AnalyticsAdminDashboard
              user={props.user}
              authToken={props.authToken}
              vehicles={props.vehicles}
              onAuthSuccess={props.onAuthSuccess}
              onRefreshVehicles={props.onRefreshVehicles}
            />
          )}
        </div>
      </div>
    </div>
  );
};
