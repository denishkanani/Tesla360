import React, { useState } from 'react';
import { Car, FlaskConical, Gauge, Info, Map, Shield } from 'lucide-react';
import type { LatLngLiteral } from '../../types/trip';
import { AutonomousParkingSimulator } from './AutonomousParkingSimulator';
import { AutomotivePhysicsLabPanel } from './AutomotivePhysicsLabPanel';
import { RoadQualityIntelligencePanel } from './RoadQualityIntelligencePanel';
import { V2xAndCanSecurityPanel } from './V2xAndCanSecurityPanel';

type EngineeringLabTab = 'parking' | 'road_quality' | 'physics' | 'v2x_security';

interface Tesla360EngineeringLabProps {
  activePosition: LatLngLiteral | null;
  activeRoadName: string | null;
}

const DEFAULT_LAB_POSITION: LatLngLiteral = { lat: 12.9756, lng: 77.6066 };

export const Tesla360EngineeringLab: React.FC<Tesla360EngineeringLabProps> = ({
  activePosition,
  activeRoadName,
}) => {
  const safePosition = activePosition ?? DEFAULT_LAB_POSITION;
  const [activeTab, setActiveTab] = useState<EngineeringLabTab>('parking');

  const TABS: Array<{ id: EngineeringLabTab; label: string; icon: React.ReactNode }> = [
    {
      id: 'parking',
      label: 'Autonomous Parking Simulator',
      icon: <Car className="w-3.5 h-3.5" aria-hidden="true" />,
    },
    {
      id: 'road_quality',
      label: 'Road Quality Intelligence',
      icon: <Map className="w-3.5 h-3.5" aria-hidden="true" />,
    },
    {
      id: 'physics',
      label: 'Motor, Suspension & Aero Lab',
      icon: <Gauge className="w-3.5 h-3.5" aria-hidden="true" />,
    },
    {
      id: 'v2x_security',
      label: 'V2X & CAN Cybersecurity',
      icon: <Shield className="w-3.5 h-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <main
      className="flex-1 min-h-0 overflow-y-auto bg-[#090C12] text-slate-100"
      data-testid="engineering-lab-workspace"
    >
      <div className="max-w-[1440px] mx-auto px-4 md:px-6 py-4 space-y-4">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 border-b border-[#1E293B] pb-3.5">
          <div>
            <div className="flex items-center gap-2">
              <FlaskConical className="w-5 h-5 text-cyan-400" aria-hidden="true" />
              <h1 className="font-display text-lg md:text-xl font-semibold tracking-tight text-white">
                Tesla360 Engineering Lab
              </h1>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Interactive automotive engineering workbench for autonomous parking path planning, GPS road-quality mapping, EV vehicle dynamics, V2X, and synthetic CAN cybersecurity.
            </p>
          </div>
        </div>

        {/* Sub-Tabs */}
        <nav
          aria-label="Engineering Lab Modules"
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
        >
          {TABS.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                aria-pressed={active}
                data-testid={`lab-tab-${t.id}`}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                    : 'bg-[#101520] border-[#1E293B] text-slate-300 hover:text-white hover:border-[#334155]'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Honest Research Simulation Disclaimer */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-[#101520] border border-amber-500/30 text-xs text-amber-200/90"
          data-testid="lab-simulation-banner"
        >
          <div className="flex items-center gap-2">
            <Info className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
            <span>
              <strong className="text-white font-medium">Engineering Research Simulation</strong> — Parking trajectories, physics models, V2X packets, and CAN bus frames are synthetic prototypes and are not connected to physical vehicle actuators or networks.
            </span>
          </div>
        </div>

        {/* Active Module */}
        {activeTab === 'parking' && <AutonomousParkingSimulator />}
        {activeTab === 'road_quality' && (
          <RoadQualityIntelligencePanel
            activePosition={safePosition}
            activeRoadName={activeRoadName}
          />
        )}
        {activeTab === 'physics' && <AutomotivePhysicsLabPanel />}
        {activeTab === 'v2x_security' && <V2xAndCanSecurityPanel />}
      </div>
    </main>
  );
};
