import React, { useState } from 'react';
import {
  CHARACTER_PRESETS,
  DEFAULT_APPEARANCE,
  FACIAL_HAIR_STYLES,
  HAIR_COLORS,
  HAIR_STYLES,
  OUTFIT_COLORS,
  OUTFIT_STYLES,
  SKIN_TONES,
} from '../game/characterPresets';
import { GEO } from '../game/geoTacoma';
import { LANDMARKS } from '../game/mapData';
import { CharacterAppearance, SaveProgress, VehicleClass } from '../game/types';
import { VEHICLE_SPECS } from '../game/vehicles';
import { Car, Gamepad2, Keyboard, MapPin, Play, User } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

export interface SpawnPreset {
  id: string;
  label: string;
  x: number;
  z: number;
  angle: number;
}

export const SPAWN_PRESETS: SpawnPreset[] = [
  {
    id: 'downtown',
    label: 'Downtown & Union Station',
    x: GEO.unionStation.x - 75,
    z: GEO.unionStation.z,
    angle: -Math.PI / 2,
  },
  {
    id: 'ruston',
    label: 'Ruston Way Waterfront',
    x: GEO.pointRuston.x,
    z: GEO.pointRuston.z + 95,
    angle: -Math.PI * 0.85,
  },
  {
    id: 'point_defiance',
    label: 'Point Defiance Park',
    x: -4100,
    z: -10600,
    angle: -Math.PI / 2,
  },
  {
    id: 'stadium',
    label: 'Stadium High & Proctor',
    x: GEO.stadiumHigh.x - 62,
    z: GEO.stadiumHigh.z,
    angle: -Math.PI * 0.75,
  },
  {
    id: 'narrows_bridge',
    label: 'Tacoma Narrows Bridge',
    x: -5941,
    z: -6997,
    angle: -2.275,
  },
  {
    id: 'university_place',
    label: 'University Place & Steilacoom',
    x: GEO.universityPlace.x,
    z: GEO.universityPlace.z,
    angle: Math.PI / 2,
  },
  {
    id: 'lakewood',
    label: 'Lakewood Towne Center',
    x: GEO.lakewoodTowne.x,
    z: GEO.lakewoodTowne.z,
    angle: -Math.PI / 2,
  },
  {
    id: 'parkland_plu',
    label: 'Parkland & PLU Campus',
    x: GEO.pluCampus.x + 220,
    z: GEO.pluCampus.z + 160,
    angle: -Math.PI / 2,
  },
  {
    id: 'spanaway',
    label: 'Spanaway & Pacific Ave (SR-7)',
    x: GEO.spanaway176thPacific.x - 210,
    z: GEO.spanaway176thPacific.z - 80,
    angle: -Math.PI / 2,
  },
  {
    id: 'port_tacoma',
    label: 'Port of Tacoma Tideflats',
    x: GEO.portTacomaTerminal.x,
    z: GEO.portTacomaTerminal.z + 200,
    angle: 0,
  },
];

const STARTER_VEHICLES: VehicleClass[] = [
  'COUPE_90S',
  'TACOMA_MUSCLE',
  'RUSTON_ROADSTER',
  'RAINIER_4X4',
];

interface TitleScreenProps {
  savedProgress: SaveProgress;
  gamepadConnected: boolean;
  onStartGame: (
    spawn: SpawnPreset,
    vehicle: VehicleClass,
    appearance: CharacterAppearance
  ) => void;
  onResetProgress: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  savedProgress,
  gamepadConnected,
  onStartGame,
  onResetProgress,
}) => {
  const [selectedSpawn, setSelectedSpawn] = useState<SpawnPreset>(SPAWN_PRESETS[0]);
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleClass>('TACOMA_MUSCLE');
  const [appearance, setAppearance] = useState<CharacterAppearance>(
    () => savedProgress.appearance ?? { ...DEFAULT_APPEARANCE }
  );
  const [setupTab, setSetupTab] = useState<'RIDE' | 'CHARACTER'>('RIDE');
  const [imgError, setImgError] = useState(false);

  return (
    <div className="relative min-h-screen w-full bg-slate-950 text-slate-100 flex items-center justify-center overflow-y-auto p-4 sm:p-6 lg:p-10">
      {/* Background Cover Artwork */}
      <div className="fixed inset-0 z-0">
        {!imgError ? (
          <img
            src="/src/assets/images/tacoma_cover_art_1797016802944.jpg"
            alt="Tacoma Run 253 waterfront muscle car drifting with Mount Rainier and Tacoma Dome"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover opacity-45"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-slate-900 via-slate-950 to-amber-950/40" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/75 to-slate-950/55" />
      </div>

      {/* Main Content Container */}
      <div className="relative z-10 max-w-6xl w-full grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
        {/* Left Hero Column */}
        <div className="lg:col-span-7 flex flex-col justify-between bg-slate-950/85 border border-slate-800/90 rounded-xl p-6 sm:p-9">
          <div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-amber-400">
              <span>3D Open-World Tacoma</span>
              <span aria-hidden="true">·</span>
              <span>19.7-Mile Spanaway to Point Defiance</span>
              <span aria-hidden="true">·</span>
              <span>Day/Night & Dynamic Weather</span>
            </div>

            <h1 className="font-display text-5xl sm:text-6xl font-extrabold tracking-tight text-white mt-3 leading-none">
              TACOMA RUN 253
            </h1>
            <p className="text-slate-300 text-base leading-relaxed mt-4 max-w-xl">
              Explore a realistic 3D recreation of Pierce County from Spanaway Lake, Lakewood, and South Tacoma to Downtown skyscrapers, Stadium High, the Tacoma Dome, Narrows Bridge, Ruston Way, and Point Defiance.
            </p>

            {/* Saved Stats */}
            <div className="mt-6 pt-5 border-t border-slate-800/80 grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <div className="text-xs text-slate-400">Banked Cash</div>
                <div className="font-mono-tabular text-xl font-bold text-emerald-400 mt-0.5">
                  ${savedProgress.cash.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Landmarks</div>
                <div className="font-mono-tabular text-xl font-bold text-sky-400 mt-0.5">
                  {savedProgress.discoveredLandmarks.length}/{LANDMARKS.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Best Drift</div>
                <div className="font-mono-tabular text-xl font-bold text-amber-400 mt-0.5">
                  {Math.round(savedProgress.bestDriftChain).toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Miles Driven</div>
                <div className="font-mono-tabular text-xl font-bold text-slate-100 mt-0.5">
                  {savedProgress.tripMiles.toFixed(1)} mi
                </div>
              </div>
            </div>
          </div>

          {/* Controls Summary */}
          <div className="mt-7 pt-5 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs">
            <div>
              <div className="flex items-center gap-2 font-semibold text-slate-200 mb-2">
                <Keyboard className="w-4 h-4 text-amber-400" />
                <span>Keyboard & Mouse</span>
              </div>
              <div className="space-y-1 text-slate-400">
                <div>W A S D — Drive or Walk · Drag Mouse — 3D Look</div>
                <div>Left Click / G — Shoot or Punch · Right Click — Aim</div>
                <div>1–5 or Tab / Scroll — Switch Weapons</div>
                <div>Space — Handbrake Drift / Sprint · F — Enter Car</div>
                <div>R — Contracts / 253 Customs · M — Full Atlas</div>
              </div>
            </div>

            <div>
              <div className="flex items-center gap-2 font-semibold text-slate-200 mb-2">
                <Gamepad2 className="w-4 h-4 text-emerald-400" />
                <span>
                  Xbox Controller {gamepadConnected ? '(Connected)' : '(Plug & Play)'}
                </span>
              </div>
              <div className="space-y-1 text-slate-400">
                <div>Left Stick — Steer / Walk · Right Stick — 3D Camera</div>
                <div>RT / LT — Gas & Brake (Car) / Fire & Aim (Foot)</div>
                <div>LB — Drive-By Shoot · D-Pad L/R — Switch Weapon</div>
                <div>A or RB — Drift / Sprint · Y — Enter/Exit · B — Action</div>
                <div>X — Horn/Siren · View — Atlas · Menu — Pause</div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Setup & Character Studio Column */}
        <div className="lg:col-span-5 flex flex-col justify-between bg-slate-900/95 border border-slate-800 rounded-xl p-6 sm:p-7">
          <div>
            {/* Tabs: Ride & Spawn vs Character Skins */}
            <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-slate-950 border border-slate-800 mb-5">
              <button
                onClick={() => setSetupTab('RIDE')}
                className={`flex items-center justify-center gap-2 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  setupTab === 'RIDE'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Car className="w-4 h-4" />
                <span>Spawn & Ride</span>
              </button>
              <button
                onClick={() => setSetupTab('CHARACTER')}
                className={`flex items-center justify-center gap-2 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  setupTab === 'CHARACTER'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <User className="w-4 h-4" />
                <span>Character Skin</span>
              </button>
            </div>

            {setupTab === 'RIDE' ? (
              <div className="space-y-5">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 mb-2">
                    <MapPin className="w-3.5 h-3.5 text-amber-400" />
                    <span>Starting Location</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {SPAWN_PRESETS.map((sp) => {
                      const active = selectedSpawn.id === sp.id;
                      return (
                        <button
                          key={sp.id}
                          onClick={() => setSelectedSpawn(sp)}
                          className={`px-3 py-2 rounded-lg text-left text-xs font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-amber-500/15 border-amber-400 text-white'
                              : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          <span className="block truncate">{sp.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 mb-2">
                    <Car className="w-3.5 h-3.5 text-amber-400" />
                    <span>Starter Ride</span>
                  </div>
                  <div className="space-y-2">
                    {STARTER_VEHICLES.map((vId) => {
                      const spec = VEHICLE_SPECS[vId];
                      const active = selectedVehicle === vId;
                      return (
                        <button
                          key={vId}
                          onClick={() => setSelectedVehicle(vId)}
                          className={`w-full px-3.5 py-2.5 rounded-lg text-left border transition-colors cursor-pointer ${
                            active
                              ? 'bg-amber-500/15 border-amber-400 text-white'
                              : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-semibold">{spec.name}</span>
                            <span className="font-mono-tabular text-[11px] text-amber-400">
                              {Math.round(spec.topSpeed * 2.23694)} MPH
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                            {spec.subtitle}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3.5 max-h-[420px] overflow-y-auto pr-1">
                {/* Quick Presets */}
                <div>
                  <div className="text-[11px] font-semibold text-slate-400 mb-1.5">
                    Quick Character Presets
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {CHARACTER_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        onClick={() => setAppearance({ ...preset.appearance })}
                        className="px-2.5 py-1.5 rounded-md bg-slate-950/70 hover:bg-slate-800 border border-slate-800 text-xs text-slate-200 text-left cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live Visual Silhouette Badge */}
                <div className="flex items-center gap-3 p-3 rounded-lg bg-slate-950/80 border border-slate-800">
                  <div className="relative w-11 h-14 rounded-md bg-slate-900 flex flex-col items-center justify-center border border-slate-700 shrink-0">
                    <div
                      className="w-4 h-4 rounded-full border border-black/30"
                      style={{ backgroundColor: appearance.skinTone }}
                    />
                    <div
                      className="w-6 h-5 rounded-t-md mt-0.5 border border-black/30"
                      style={{ backgroundColor: appearance.shirtColor }}
                    />
                  </div>
                  <div className="text-xs">
                    <div className="font-semibold text-white">
                      {OUTFIT_STYLES.find((o) => o.id === appearance.outfit)?.label}
                    </div>
                    <div className="text-slate-400">
                      {HAIR_STYLES.find((h) => h.id === appearance.hairStyle)?.label} ·{' '}
                      {FACIAL_HAIR_STYLES.find((f) => f.id === appearance.facialHair)?.label}
                      {appearance.sunglasses ? ' · Shades' : ''}
                    </div>
                  </div>
                </div>

                {/* Skin Tone */}
                <div>
                  <div className="text-[11px] font-semibold text-slate-400 mb-1.5">
                    Skin Tone
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {SKIN_TONES.map((st) => (
                      <button
                        key={st.id}
                        onClick={() => setAppearance((a) => ({ ...a, skinTone: st.hex }))}
                        title={st.label}
                        className={`w-7 h-7 rounded-full border-2 cursor-pointer ${
                          appearance.skinTone === st.hex
                            ? 'border-amber-400 scale-110'
                            : 'border-slate-700'
                        }`}
                        style={{ backgroundColor: st.hex }}
                      />
                    ))}
                  </div>
                </div>

                {/* Hair Style & Color */}
                <div>
                  <div className="text-[11px] font-semibold text-slate-400 mb-1.5">
                    Hairstyle / Headwear
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {HAIR_STYLES.map((hs) => (
                      <button
                        key={hs.id}
                        onClick={() => setAppearance((a) => ({ ...a, hairStyle: hs.id }))}
                        className={`px-2 py-1 rounded text-[11px] border cursor-pointer ${
                          appearance.hairStyle === hs.id
                            ? 'bg-amber-500/20 border-amber-400 text-white'
                            : 'bg-slate-950/60 border-slate-800 text-slate-300'
                        }`}
                      >
                        {hs.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {HAIR_COLORS.map((hc) => (
                      <button
                        key={hc.hex}
                        onClick={() => setAppearance((a) => ({ ...a, hairColor: hc.hex }))}
                        title={hc.label}
                        className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                          appearance.hairColor === hc.hex
                            ? 'border-amber-400 scale-110'
                            : 'border-slate-700'
                        }`}
                        style={{ backgroundColor: hc.hex }}
                      />
                    ))}
                  </div>
                </div>

                {/* Outfit & Jacket Color */}
                <div>
                  <div className="text-[11px] font-semibold text-slate-400 mb-1.5">
                    Outfit Style & Primary Color
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {OUTFIT_STYLES.map((os) => (
                      <button
                        key={os.id}
                        onClick={() => setAppearance((a) => ({ ...a, outfit: os.id }))}
                        className={`px-2 py-1 rounded text-[11px] border text-left cursor-pointer ${
                          appearance.outfit === os.id
                            ? 'bg-amber-500/20 border-amber-400 text-white'
                            : 'bg-slate-950/60 border-slate-800 text-slate-300'
                        }`}
                      >
                        {os.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {OUTFIT_COLORS.map((oc) => (
                      <button
                        key={oc}
                        onClick={() => setAppearance((a) => ({ ...a, shirtColor: oc }))}
                        className={`w-6 h-6 rounded-md border-2 cursor-pointer ${
                          appearance.shirtColor === oc
                            ? 'border-amber-400 scale-110'
                            : 'border-slate-700'
                        }`}
                        style={{ backgroundColor: oc }}
                      />
                    ))}
                  </div>
                </div>

                {/* Facial Hair & Shades */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex gap-1.5">
                    {FACIAL_HAIR_STYLES.map((fh) => (
                      <button
                        key={fh.id}
                        onClick={() => setAppearance((a) => ({ ...a, facialHair: fh.id }))}
                        className={`px-2 py-1 rounded text-[11px] border cursor-pointer ${
                          appearance.facialHair === fh.id
                            ? 'bg-amber-500/20 border-amber-400 text-white'
                            : 'bg-slate-950/60 border-slate-800 text-slate-300'
                        }`}
                      >
                        {fh.label}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() =>
                      setAppearance((a) => ({ ...a, sunglasses: !a.sunglasses }))
                    }
                    className={`px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                      appearance.sunglasses
                        ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                        : 'bg-slate-950/60 border-slate-800 text-slate-400'
                    }`}
                  >
                    Sunglasses
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="mt-6 pt-5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <button
              onClick={onResetProgress}
              className="px-3.5 py-2.5 rounded-lg text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              Reset Save
            </button>

            <PWAInstallButton />

            <button
              onClick={() => onStartGame(selectedSpawn, selectedVehicle, appearance)}
              className="flex-1 inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display text-xl font-extrabold tracking-wide transition-colors cursor-pointer whitespace-nowrap"
            >
              <Play className="w-5 h-5 fill-slate-950" />
              <span>Start Game</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
