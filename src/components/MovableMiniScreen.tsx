import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  GripHorizontal,
  Maximize2,
  Minimize2,
  Move,
  X,
} from 'lucide-react';
import { FloatingMiniMode } from '../types/trip';

interface MovableMiniScreenProps {
  mode: Exclude<FloatingMiniMode, 'none'>;
  title: string;
  onSwitchMode: (mode: Exclude<FloatingMiniMode, 'none'>) => void;
  onClose: () => void;
  children: React.ReactNode;
}

interface MiniWinRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const STORAGE_KEY = 'tesla360_movable_mini_v1';

function clampRect(rect: MiniWinRect): MiniWinRect {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const width = Math.max(260, Math.min(Math.min(560, vw - 24), rect.width));
  const height = Math.max(190, Math.min(Math.min(430, vh - 88), rect.height));
  const x = Math.max(12, Math.min(vw - width - 12, rect.x));
  const y = Math.max(60, Math.min(vh - height - 12, rect.y));
  return { x, y, width, height };
}

function loadInitialRect(): MiniWinRect {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const fallback: MiniWinRect = {
    x: Math.max(24, vw - 420),
    y: Math.max(72, vh - 310),
    width: 380,
    height: 258,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return clampRect(fallback);
    const parsed = JSON.parse(raw) as Partial<MiniWinRect>;
    if (
      typeof parsed.x === 'number' &&
      typeof parsed.y === 'number' &&
      typeof parsed.width === 'number' &&
      typeof parsed.height === 'number'
    ) {
      return clampRect({
        x: parsed.x,
        y: parsed.y,
        width: parsed.width,
        height: parsed.height,
      });
    }
  } catch {
    // ignore storage read error
  }
  return clampRect(fallback);
}

export const MovableMiniScreen: React.FC<MovableMiniScreenProps> = ({
  mode,
  title,
  onSwitchMode,
  onClose,
  children,
}) => {
  const [rect, setRect] = useState<MiniWinRect>(loadInitialRect);
  const [minimized, setMinimized] = useState(false);
  const [dragging, setDragging] = useState(false);
  const rectRef = useRef(rect);
  rectRef.current = rect;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rect));
    } catch {
      // ignore storage write error
    }
  }, [rect]);

  useEffect(() => {
    const onResize = () => setRect((prev) => clampRect(prev));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleDragStart = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    setDragging(true);
    const startX = e.clientX;
    const startY = e.clientY;
    const originX = rectRef.current.x;
    const originY = rectRef.current.y;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      setRect((prev) => clampRect({ ...prev, x: originX + dx, y: originY + dy }));
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, []);

  const handleResizeStart = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origW = rectRef.current.width;
    const origH = rectRef.current.height;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      setRect((prev) => clampRect({ ...prev, width: origW + dx, height: origH + dy }));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, []);

  return (
    <div
      data-testid="movable-mini-screen"
      role="dialog"
      aria-label={`Movable mini screen: ${title}`}
      style={{
        left: `${rect.x}px`,
        top: `${rect.y}px`,
        width: `${rect.width}px`,
        height: minimized ? '40px' : `${rect.height}px`,
      }}
      className={`fixed z-50 flex flex-col rounded-xl border bg-[#0B0F17] shadow-2xl overflow-hidden transition-shadow ${
        dragging ? 'border-[#38BDF8] shadow-[#38BDF8]/20' : 'border-[#2B374C]'
      }`}
    >
      {/* Draggable Header Bar */}
      <div
        data-testid="movable-mini-drag-handle"
        onPointerDown={handleDragStart}
        className={`h-10 px-2.5 bg-[#101622] border-b border-[#1E293B] flex items-center justify-between gap-2 shrink-0 select-none ${
          dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
          <Move className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
          <span className="text-[11px] font-semibold text-white truncate">{title}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <div className="flex items-center bg-[#0B0F17] border border-[#243045] rounded p-0.5">
            <button
              type="button"
              data-testid="mini-mode-camera"
              onClick={() => onSwitchMode('camera')}
              aria-pressed={mode === 'camera'}
              className={`px-1.5 py-0.5 text-[9.5px] font-medium rounded inline-flex items-center gap-1 cursor-pointer ${
                mode === 'camera' ? 'bg-[#2563EB] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Camera className="w-2.5 h-2.5" aria-hidden="true" />
              <span>Cam</span>
            </button>
            <button
              type="button"
              data-testid="mini-mode-3d"
              onClick={() => onSwitchMode('3d')}
              aria-pressed={mode === '3d'}
              className={`px-1.5 py-0.5 text-[9.5px] font-medium rounded cursor-pointer ${
                mode === '3d' ? 'bg-[#2563EB] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              3D
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMinimized((m) => !m)}
            aria-label={minimized ? 'Expand mini screen' : 'Minimize mini screen'}
            className="p-1 text-slate-400 hover:text-white rounded hover:bg-[#1C2536] cursor-pointer"
          >
            {minimized ? (
              <Maximize2 className="w-3 h-3" aria-hidden="true" />
            ) : (
              <Minimize2 className="w-3 h-3" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            data-testid="movable-mini-close"
            onClick={onClose}
            aria-label="Dock mini screen back to cockpit"
            className="p-1 text-slate-400 hover:text-rose-300 rounded hover:bg-[#1C2536] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Live Mini Screen Body */}
      {!minimized && (
        <div className="relative flex-1 min-h-0 bg-[#0B0D11] overflow-hidden">
          {children}

          {/* Corner Drag-to-Resize Handle */}
          <div
            data-testid="movable-mini-resize-handle"
            onPointerDown={handleResizeStart}
            title="Drag corner to resize mini screen"
            aria-label="Resize mini screen"
            className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize z-40 flex items-end justify-end p-0.5 group"
          >
            <span className="w-2.5 h-2.5 border-r-2 border-b-2 border-slate-500 group-hover:border-[#38BDF8] rounded-br-sm" />
          </div>
        </div>
      )}
    </div>
  );
};
