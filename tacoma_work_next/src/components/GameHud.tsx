import React from 'react';
import { HudSnapshot, WeatherMode } from '../game/types';
import {
  Building2,
  Clock,
  CloudRain,
  Crosshair,
  Gamepad2,
  Map as MapIcon,
  Moon,
  Pause,
  Star,
  Sun,
  Sunrise,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';

interface GameHudProps {
  hud: HudSnapshot;
  minimapCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  toast: { title: string; subtitle: string } | null;
  touchControlsVisible: boolean;
  onOpenMap: () => void;
  onOpenRoadEditor: () => void;
  onOpenBuildingEditor: () => void;
  onPause: () => void;
  onToggleMute: () => void;
  onCycleWeather: () => void;
  onToggleAutoTime: () => void;
}

const WEATHER_LABEL: Record<WeatherMode, string> = {
  DAYLIGHT_CLEAR: 'Clear Day',
  GOLDEN_DUSK: 'Golden Dusk',
  PNW_RAIN: 'PNW Rain',
  MIDNIGHT_NEON: 'Midnight',
};

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  minimapCanvasRef,
  toast,
  touchControlsVisible,
  onOpenMap,
  onOpenRoadEditor,
  onOpenBuildingEditor,
  onPause,
  onToggleMute,
  onCycleWeather,
  onToggleAutoTime,
}) => {
  const radarSize = touchControlsVisible ? 110 : 164;

  const minimapNode = (
    <div className="pointer-events-auto flex flex-col items-start gap-1.5">
      <button
        onClick={onOpenMap}
        className="group relative rounded-xl overflow-hidden border-2 border-slate-700/90 hover:border-amber-400 shadow-2xl transition-colors cursor-pointer bg-slate-950"
        title="Click to open full Tacoma map (M)"
      >
        <canvas
          ref={minimapCanvasRef}
          width={radarSize}
          height={radarSize}
          className="block"
        />
        <div className="absolute bottom-1 left-1.5 right-1.5 flex items-center justify-between text-[10px] font-medium text-slate-300 pointer-events-none">
          <span>N ↑</span>
          {!touchControlsVisible && (
            <span className="bg-slate-950/90 px-1.5 py-0.5 rounded">M · Atlas</span>
          )}
        </div>
      </button>
    </div>
  );

  const weaponBadge = (
    <div className="bg-slate-950/90 border border-slate-800 rounded-lg px-3 py-1.5 flex items-center justify-between gap-3">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
        <Crosshair className="w-3.5 h-3.5 text-amber-400" />
        <span>{hud.activeWeapon.name}</span>
      </div>
      <span className="font-mono-tabular text-xs font-bold text-amber-400">
        {hud.activeAmmo < 0 ? 'MELEE' : `${hud.activeAmmo}`}
      </span>
    </div>
  );

  const speedometerNode = hud.vehicleName ? (
    <div
      className={`bg-slate-950/90 border border-slate-800 rounded-lg ${
        touchControlsVisible ? 'px-3 py-2 w-40' : 'px-4 py-3 w-56'
      }`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-medium text-slate-400 truncate">
          {hud.vehicleName}
        </span>
        <span className="font-mono-tabular text-xs font-bold text-amber-400 shrink-0">
          G{hud.gear}
        </span>
      </div>
      <div className="flex items-baseline justify-between mt-0.5">
        <span
          className={`font-mono-tabular font-bold text-white leading-none ${
            touchControlsVisible ? 'text-2xl' : 'text-3xl'
          }`}
        >
          {hud.speedMph}
        </span>
        <span className="text-[11px] font-semibold text-slate-400">MPH</span>
      </div>

      <div className="mt-2">
        <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
          <div
            className={`h-full transition-all duration-75 ${
              hud.rpmRatio > 0.85 ? 'bg-red-500' : 'bg-amber-400'
            }`}
            style={{ width: `${Math.min(100, Math.max(6, hud.rpmRatio * 100))}%` }}
          />
        </div>
      </div>

      {!touchControlsVisible && (
        <>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
            <span>Chassis</span>
            <span className="font-mono-tabular">
              {Math.round(hud.vehicleHealth ?? 100)}%
            </span>
          </div>
          <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden mt-1">
            <div
              className={`h-full ${
                (hud.vehicleHealth ?? 100) < 35 ? 'bg-red-500' : 'bg-emerald-400'
              }`}
              style={{ width: `${Math.max(0, hud.vehicleHealth ?? 100)}%` }}
            />
          </div>
        </>
      )}
    </div>
  ) : (
    <div className="bg-slate-950/90 border border-slate-800 rounded-lg px-3.5 py-2 w-44">
      <div className="flex items-center justify-between text-xs text-slate-300">
        <span>On Foot</span>
        <span className="font-mono-tabular">{Math.round(hud.health)} HP</span>
      </div>
      <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden mt-1.5">
        <div
          className="h-full bg-emerald-400"
          style={{ width: `${Math.max(0, hud.health)}%` }}
        />
      </div>
    </div>
  );

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3 sm:p-5">
      {/* Subtle 3D aiming reticle when on foot */}
      {!hud.vehicleName && (
        <div className="fixed inset-0 flex items-center justify-center pointer-events-none">
          <div className="w-2 h-2 rounded-full bg-white/85 ring-2 ring-slate-950/80" />
        </div>
      )}

      {/* Top Row */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 max-w-sm">
          {touchControlsVisible && minimapNode}
          <div className="flex flex-col gap-2">
            {hud.activeMission && (
              <div className="pointer-events-auto bg-slate-950/90 border border-amber-500/40 rounded-lg px-3.5 py-2.5 shadow-lg">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-display text-sm sm:text-base font-bold tracking-wide text-amber-400">
                    {hud.activeMission.title}
                  </span>
                  <span className="font-mono-tabular text-xs sm:text-sm font-bold text-white">
                    {Math.max(0, Math.ceil(hud.activeMission.timeRemaining))}s ·{' '}
                    {hud.activeMission.distanceMiles.toFixed(1)} mi
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs text-slate-200 mt-1">
                  {hud.activeMission.objective}
                </p>
                {hud.activeMission.progressLabel && (
                  <div className="font-mono-tabular text-xs font-semibold text-emerald-400 mt-1">
                    {hud.activeMission.progressLabel}
                  </div>
                )}
              </div>
            )}

            {toast && (
              <div className="bg-slate-950/95 border border-sky-400/40 rounded-lg px-3.5 py-2 shadow-xl">
                <div className="font-display text-base sm:text-lg font-bold text-white leading-tight">
                  {toast.title}
                </div>
                <div className="text-[11px] sm:text-xs text-slate-300 mt-0.5">
                  {toast.subtitle}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Top-Right: Actions, Cash, Wanted Stars, District & Mileage */}
        <div className="flex flex-col items-end gap-2">
          <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 bg-slate-950/90 border border-slate-800 rounded-lg px-2.5 sm:px-3 py-1.5">
            <button
              onClick={onCycleWeather}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-200 hover:text-amber-400 px-1.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap"
              title="Cycle weather & time preset (T / D-Pad Up)"
            >
              {hud.weather === 'DAYLIGHT_CLEAR' && <Sun className="w-3.5 h-3.5 text-yellow-300" />}
              {hud.weather === 'GOLDEN_DUSK' && <Sunrise className="w-3.5 h-3.5 text-amber-400" />}
              {hud.weather === 'PNW_RAIN' && <CloudRain className="w-3.5 h-3.5 text-sky-400" />}
              {hud.weather === 'MIDNIGHT_NEON' && <Moon className="w-3.5 h-3.5 text-indigo-300" />}
              <span className="hidden sm:inline">{WEATHER_LABEL[hud.weather]}</span>
            </button>
            <span className="text-slate-700">|</span>
            <button
              onClick={onToggleAutoTime}
              className="inline-flex items-center gap-1 text-[11px] font-mono-tabular font-medium text-slate-300 hover:text-amber-300 px-1 py-1 rounded transition-colors cursor-pointer whitespace-nowrap"
              title="Toggle live Day/Night cycle"
            >
              <Clock className="w-3 h-3 text-slate-400" />
              <span>{hud.timeOfDayLabel}</span>
            </button>
            <span className="text-slate-700">|</span>
            <button
              onClick={onOpenMap}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-200 hover:text-white px-1.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap"
              title="Open Tacoma Map (M / View)"
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Map</span>
            </button>
            <button
              onClick={onOpenRoadEditor}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-300 hover:text-sky-200 px-1.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap"
              title="Draw & edit custom roads"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Roads</span>
            </button>
            <button
              onClick={onOpenBuildingEditor}
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-300 hover:text-emerald-200 px-1.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap"
              title="Place, move, resize & restyle buildings"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Build</span>
            </button>
            <span className="text-slate-700">|</span>
            <button
              onClick={onToggleMute}
              className="p-1 text-slate-300 hover:text-white transition-colors cursor-pointer"
              title="Toggle audio"
            >
              {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              onClick={onPause}
              className="p-1 text-slate-300 hover:text-white transition-colors cursor-pointer"
              title="Pause (Esc / Menu)"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>

          <div className="bg-slate-950/90 border border-slate-800 rounded-lg px-3.5 py-2 text-right min-w-[175px] sm:min-w-[225px]">
            <div className="flex items-center justify-end gap-2.5">
              {hud.gamepadConnected && (
                <span
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400"
                  title={hud.gamepadName}
                >
                  <Gamepad2 className="w-3.5 h-3.5" />
                  Xbox
                </span>
              )}
              <span className="font-mono-tabular text-xl sm:text-2xl font-bold text-emerald-400 leading-none">
                ${hud.cash.toLocaleString()}
              </span>
            </div>

            <div className="flex items-center justify-end gap-1 mt-1">
              {[1, 2, 3, 4, 5].map((s) => {
                const active = s <= hud.wantedLevel;
                return (
                  <Star
                    key={s}
                    className={`w-3.5 h-3.5 sm:w-4 sm:h-4 transition-opacity ${
                      active
                        ? hud.wantedFlashing
                          ? 'fill-red-500 text-red-400'
                          : 'fill-amber-400 text-amber-300'
                        : 'text-slate-700'
                    }`}
                  />
                );
              })}
            </div>

            <div className="text-[11px] sm:text-xs text-slate-300 font-medium mt-1">
              {hud.district} · <span className="text-slate-400">{hud.street}</span>
            </div>
            <div className="font-mono-tabular text-[11px] text-slate-400 mt-0.5">
              {hud.tripMiles.toFixed(1)} mi driven · {hud.discoveredCount}/{hud.totalLandmarks} spots
            </div>
          </div>

          {touchControlsVisible && (
            <div className="flex flex-col items-end gap-1.5">
              {hud.driftChainPoints > 15 && (
                <div className="bg-amber-500 text-slate-950 rounded-lg px-3 py-1 font-display text-base font-extrabold tracking-wide shadow-lg">
                  DRIFT +{Math.round(hud.driftChainPoints).toLocaleString()}
                </div>
              )}
              {speedometerNode}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Row */}
      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col items-start">
          {!touchControlsVisible && minimapNode}
        </div>

        <div
          className={`flex flex-col items-center gap-2 ${
            touchControlsVisible ? 'mb-28 sm:mb-24' : 'mb-1'
          }`}
        >
          {hud.nearbyPrompt && (
            <div className="bg-slate-950/92 border border-amber-400/50 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-medium text-white shadow-lg text-center max-w-xs sm:max-w-md">
              {hud.nearbyPrompt}
            </div>
          )}
        </div>

        <div className="min-w-[1px] flex flex-col items-end gap-2">
          {!touchControlsVisible && hud.driftChainPoints > 15 && (
            <div className="bg-amber-500 text-slate-950 rounded-lg px-3.5 py-1.5 font-display text-lg font-extrabold tracking-wide shadow-lg">
              DRIFT +{Math.round(hud.driftChainPoints).toLocaleString()}
            </div>
          )}
          {!touchControlsVisible && weaponBadge}
          {!touchControlsVisible && speedometerNode}
        </div>
      </div>
    </div>
  );
};
