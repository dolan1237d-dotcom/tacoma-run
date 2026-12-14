import React, { useRef, useState } from 'react';
import {
  Car,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Hand,
  Megaphone,
  Repeat,
} from 'lucide-react';
import { TouchInputValues } from '../game/input';

interface MobileTouchControlsProps {
  inVehicle: boolean;
  hasNearbyAction: boolean;
  activeWeaponShort: string;
  onUpdateTouch: (partial: Partial<TouchInputValues>) => void;
  onTriggerAction: (
    action: 'ENTER_EXIT' | 'INTERACT' | 'SIREN_HORN' | 'WEAPON_CYCLE'
  ) => void;
}

export const MobileTouchControls: React.FC<MobileTouchControlsProps> = ({
  inVehicle,
  hasNearbyAction,
  activeWeaponShort,
  onUpdateTouch,
  onTriggerAction,
}) => {
  const steerZoneRef = useRef<HTMLDivElement | null>(null);
  const steerPointerId = useRef<number | null>(null);
  const [steerVisual, setSteerVisual] = useState(0);

  const joyZoneRef = useRef<HTMLDivElement | null>(null);
  const joyPointerId = useRef<number | null>(null);
  const [joyKnob, setJoyKnob] = useState({ x: 0, y: 0 });

  const lookPointerId = useRef<number | null>(null);
  const lastLookPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const [gasActive, setGasActive] = useState(false);
  const [brakeActive, setBrakeActive] = useState(false);
  const [driftActive, setDriftActive] = useState(false);
  const [sprintActive, setSprintActive] = useState(false);
  const [fireActive, setFireActive] = useState(false);

  const updateSteerFromClientX = (clientX: number) => {
    const el = steerZoneRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const norm = ((clientX - rect.left) / rect.width) * 2 - 1;
    const clamped = Math.max(-1, Math.min(1, norm));
    setSteerVisual(clamped);
    onUpdateTouch({ steer: clamped });
  };

  const updateJoystickFromPoint = (clientX: number, clientY: number) => {
    const el = joyZoneRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.38;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > maxR) {
      dx = (dx / d) * maxR;
      dy = (dy / d) * maxR;
    }
    setJoyKnob({ x: dx, y: dy });
    onUpdateTouch({ moveX: dx / maxR, moveY: dy / maxR });
  };

  return (
    <>
      {/* Subtle 3D Touch Camera Orbit Zone across upper-center screen */}
      <div
        className="fixed inset-x-0 top-20 bottom-44 z-10 touch-none select-none"
        onPointerDown={(e) => {
          lookPointerId.current = e.pointerId;
          lastLookPos.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          if (lookPointerId.current !== e.pointerId) return;
          const dx = e.clientX - lastLookPos.current.x;
          const dy = e.clientY - lastLookPos.current.y;
          lastLookPos.current = { x: e.clientX, y: e.clientY };
          onUpdateTouch({
            camYawDelta: dx * 0.0085,
            camPitchDelta: dy * 0.006,
          });
        }}
        onPointerUp={(e) => {
          if (lookPointerId.current === e.pointerId) lookPointerId.current = null;
        }}
        onPointerCancel={(e) => {
          if (lookPointerId.current === e.pointerId) lookPointerId.current = null;
        }}
        aria-label="Drag to rotate 3D camera"
      />

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex items-end justify-between p-4 sm:p-6 pb-5 touch-none select-none">
        {/* Left Thumb Zone: Analog Steer Pad (in car) or 360 Joystick (on foot) */}
        <div className="pointer-events-auto touch-none">
          {inVehicle ? (
            <div
              ref={steerZoneRef}
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                steerPointerId.current = e.pointerId;
                updateSteerFromClientX(e.clientX);
              }}
              onPointerMove={(e) => {
                if (steerPointerId.current === e.pointerId) {
                  updateSteerFromClientX(e.clientX);
                }
              }}
              onPointerUp={(e) => {
                if (steerPointerId.current === e.pointerId) {
                  steerPointerId.current = null;
                  setSteerVisual(0);
                  onUpdateTouch({ steer: 0 });
                }
              }}
              onPointerCancel={(e) => {
                if (steerPointerId.current === e.pointerId) {
                  steerPointerId.current = null;
                  setSteerVisual(0);
                  onUpdateTouch({ steer: 0 });
                }
              }}
              className="relative w-48 h-20 rounded-2xl bg-slate-950/85 border border-slate-700 flex items-center justify-between px-4 shadow-xl touch-none"
              aria-label="Touch steering slider"
            >
              <ChevronLeft
                className={`w-7 h-7 transition-colors ${
                  steerVisual < -0.15 ? 'text-amber-400' : 'text-slate-400'
                }`}
              />
              <div className="relative flex-1 h-2 mx-2 rounded-full bg-slate-800">
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-9 h-9 rounded-full bg-amber-500 border-2 border-white/80 shadow-md transition-transform duration-75"
                  style={{ left: `${((steerVisual + 1) / 2) * 100}%` }}
                />
              </div>
              <ChevronRight
                className={`w-7 h-7 transition-colors ${
                  steerVisual > 0.15 ? 'text-amber-400' : 'text-slate-400'
                }`}
              />
            </div>
          ) : (
            <div
              ref={joyZoneRef}
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                joyPointerId.current = e.pointerId;
                updateJoystickFromPoint(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (joyPointerId.current === e.pointerId) {
                  updateJoystickFromPoint(e.clientX, e.clientY);
                }
              }}
              onPointerUp={(e) => {
                if (joyPointerId.current === e.pointerId) {
                  joyPointerId.current = null;
                  setJoyKnob({ x: 0, y: 0 });
                  onUpdateTouch({ moveX: 0, moveY: 0 });
                }
              }}
              onPointerCancel={(e) => {
                if (joyPointerId.current === e.pointerId) {
                  joyPointerId.current = null;
                  setJoyKnob({ x: 0, y: 0 });
                  onUpdateTouch({ moveX: 0, moveY: 0 });
                }
              }}
              className="relative w-32 h-32 rounded-full bg-slate-950/85 border border-slate-700 flex items-center justify-center shadow-xl touch-none"
              aria-label="Movement joystick"
            >
              <div
                className="w-12 h-12 rounded-full bg-amber-500 border-2 border-white/80 shadow-md"
                style={{
                  transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)`,
                }}
              />
            </div>
          )}
        </div>

        {/* Right Thumb Zone: Action buttons + Combat / Pedals */}
        <div className="pointer-events-auto flex flex-col items-end gap-2.5 touch-none">
          <div className="flex items-center gap-2">
            {hasNearbyAction && (
              <button
                onPointerDown={(e) => {
                  e.preventDefault();
                  onTriggerAction('INTERACT');
                }}
                className="h-11 px-3.5 rounded-xl bg-amber-500 active:bg-amber-400 text-slate-950 font-display text-sm font-extrabold tracking-wide shadow-lg flex items-center gap-1.5 touch-none cursor-pointer"
              >
                <Hand className="w-4 h-4" />
                <span>Action</span>
              </button>
            )}

            <button
              onPointerDown={(e) => {
                e.preventDefault();
                onTriggerAction('WEAPON_CYCLE');
              }}
              className="h-11 px-3 rounded-xl bg-slate-900/90 active:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold flex items-center gap-1.5 shadow-lg touch-none cursor-pointer"
              aria-label="Cycle weapon"
            >
              <Repeat className="w-3.5 h-3.5 text-amber-400" />
              <span>{activeWeaponShort}</span>
            </button>

            {inVehicle && (
              <button
                onPointerDown={(e) => {
                  e.preventDefault();
                  onTriggerAction('SIREN_HORN');
                }}
                className="w-11 h-11 rounded-xl bg-slate-900/90 active:bg-slate-700 border border-slate-700 text-slate-200 flex items-center justify-center shadow-lg touch-none cursor-pointer"
                aria-label="Horn or Police Siren"
              >
                <Megaphone className="w-5 h-5" />
              </button>
            )}

            <button
              onPointerDown={(e) => {
                e.preventDefault();
                onTriggerAction('ENTER_EXIT');
              }}
              className="h-11 px-3.5 rounded-xl bg-slate-900/90 active:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold flex items-center gap-1.5 shadow-lg touch-none cursor-pointer"
              aria-label={inVehicle ? 'Exit vehicle' : 'Enter vehicle'}
            >
              <Car className="w-4 h-4 text-sky-400" />
              <span>{inVehicle ? 'Exit' : 'Enter'}</span>
            </button>
          </div>

          {inVehicle ? (
            <div className="flex items-end gap-2">
              <button
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setFireActive(true);
                  onUpdateTouch({ fireHeld: true });
                }}
                onPointerUp={() => {
                  setFireActive(false);
                  onUpdateTouch({ fireHeld: false });
                }}
                onPointerCancel={() => {
                  setFireActive(false);
                  onUpdateTouch({ fireHeld: false });
                }}
                className={`w-13 h-14 rounded-xl border flex items-center justify-center shadow-lg transition-colors touch-none cursor-pointer ${
                  fireActive
                    ? 'bg-red-500 border-white text-white'
                    : 'bg-slate-950/90 border-slate-700 text-red-300'
                }`}
                aria-label="Drive-by shoot"
              >
                <Crosshair className="w-5 h-5" />
              </button>

              <button
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setBrakeActive(true);
                  onUpdateTouch({ brake: 1 });
                }}
                onPointerUp={() => {
                  setBrakeActive(false);
                  onUpdateTouch({ brake: 0 });
                }}
                onPointerCancel={() => {
                  setBrakeActive(false);
                  onUpdateTouch({ brake: 0 });
                }}
                className={`w-15 h-16 rounded-xl border font-display text-sm font-bold tracking-wide shadow-lg transition-colors touch-none cursor-pointer ${
                  brakeActive
                    ? 'bg-red-500 border-red-300 text-white'
                    : 'bg-slate-950/90 border-red-500/50 text-red-300'
                }`}
              >
                BRAKE
              </button>

              <button
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDriftActive(true);
                  onUpdateTouch({ handbrake: true });
                }}
                onPointerUp={() => {
                  setDriftActive(false);
                  onUpdateTouch({ handbrake: false });
                }}
                onPointerCancel={() => {
                  setDriftActive(false);
                  onUpdateTouch({ handbrake: false });
                }}
                className={`w-15 h-16 rounded-xl border font-display text-sm font-bold tracking-wide shadow-lg transition-colors touch-none cursor-pointer ${
                  driftActive
                    ? 'bg-amber-400 border-white text-slate-950'
                    : 'bg-slate-950/90 border-amber-500/50 text-amber-300'
                }`}
              >
                DRIFT
              </button>

              <button
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setGasActive(true);
                  onUpdateTouch({ throttle: 1 });
                }}
                onPointerUp={() => {
                  setGasActive(false);
                  onUpdateTouch({ throttle: 0 });
                }}
                onPointerCancel={() => {
                  setGasActive(false);
                  onUpdateTouch({ throttle: 0 });
                }}
                className={`w-19 h-24 rounded-xl border font-display text-base font-extrabold tracking-wide shadow-lg transition-colors touch-none cursor-pointer ${
                  gasActive
                    ? 'bg-emerald-500 border-emerald-200 text-slate-950'
                    : 'bg-slate-950/90 border-emerald-500/60 text-emerald-300'
                }`}
              >
                GAS
              </button>
            </div>
          ) : (
            <div className="flex items-end gap-2.5">
              <button
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setSprintActive(true);
                  onUpdateTouch({ sprint: true });
                }}
                onPointerUp={() => {
                  setSprintActive(false);
                  onUpdateTouch({ sprint: false });
                }}
                onPointerCancel={() => {
                  setSprintActive(false);
                  onUpdateTouch({ sprint: false });
                }}
                className={`w-20 h-14 rounded-xl border font-display text-sm font-bold tracking-wide shadow-lg transition-colors touch-none cursor-pointer ${
                  sprintActive
                    ? 'bg-amber-400 border-white text-slate-950'
                    : 'bg-slate-950/90 border-amber-500/50 text-amber-300'
                }`}
              >
                SPRINT
              </button>

              <button
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setFireActive(true);
                  onUpdateTouch({ fireHeld: true });
                }}
                onPointerUp={() => {
                  setFireActive(false);
                  onUpdateTouch({ fireHeld: false });
                }}
                onPointerCancel={() => {
                  setFireActive(false);
                  onUpdateTouch({ fireHeld: false });
                }}
                className={`w-22 h-22 rounded-xl border font-display text-base font-extrabold tracking-wide shadow-lg flex flex-col items-center justify-center gap-1 transition-colors touch-none cursor-pointer ${
                  fireActive
                    ? 'bg-red-500 border-white text-white'
                    : 'bg-slate-950/90 border-red-500/60 text-red-300'
                }`}
              >
                <Crosshair className="w-6 h-6" />
                <span>FIRE</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
