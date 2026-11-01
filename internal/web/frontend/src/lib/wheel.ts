// Steering wheel + pedal support. Wheels almost never report the "standard"
// Gamepad mapping, and axis layout, direction and pedal rest values differ per
// vendor, browser and OS. Rather than ship a device table, each control is
// calibrated once by moving it through its range (see WheelAxisCapture).

export type WheelAxisCalibration = {
  axis: number;
  // Raw axis value with the control released (pedal up / wheel centered).
  rest: number;
  // Raw axis value at full deflection (pedal floored / wheel at right lock).
  full: number;
};

export type WheelControl = "steering" | "throttle" | "brake";

export type WheelSettings = {
  enabled: boolean;
  // Gamepad.id of the wheel. Null until the user picks one.
  deviceId: string | null;
  steering: WheelAxisCalibration | null;
  throttle: WheelAxisCalibration | null;
  brake: WheelAxisCalibration | null;
  steeringPower: number;
  throttlePower: number;
};

export type WheelDriveState = {
  steer: number;
  throttle: number;
};

// Pedals that have not reported their rest position yet. Chrome reports 0 for
// an axis until it first moves, which reads as a half-pressed pedal on most
// wheels, so a pedal only counts once it has been seen at rest.
export type WheelPedalState = {
  throttleLive: boolean;
  brakeLive: boolean;
};

export const DEFAULT_WHEEL_SETTINGS: WheelSettings = {
  enabled: false,
  deviceId: null,
  steering: null,
  throttle: null,
  brake: null,
  steeringPower: 1,
  throttlePower: 1,
};

const STEERING_DEADZONE = 0.02;
const PEDAL_DEADZONE = 0.05;
const PEDAL_REST_TOLERANCE = 0.1;
const MIN_CALIBRATION_RANGE = 0.1;
const MIN_CURVE_POWER = 0.5;
const MAX_CURVE_POWER = 3;

export function readStoredWheelSettings(rawValue: string | null): WheelSettings {
  if (!rawValue) return DEFAULT_WHEEL_SETTINGS;
  try {
    const parsedValue = JSON.parse(rawValue) as Partial<WheelSettings>;
    return {
      enabled: Boolean(parsedValue.enabled),
      deviceId: typeof parsedValue.deviceId === "string" && parsedValue.deviceId ? parsedValue.deviceId : null,
      steering: sanitizeCalibration(parsedValue.steering),
      throttle: sanitizeCalibration(parsedValue.throttle),
      brake: sanitizeCalibration(parsedValue.brake),
      steeringPower: sanitizeCurvePower(parsedValue.steeringPower),
      throttlePower: sanitizeCurvePower(parsedValue.throttlePower),
    };
  } catch {
    return DEFAULT_WHEEL_SETTINGS;
  }
}

export function isWheelConfigured(settings: WheelSettings): boolean {
  return settings.enabled && settings.deviceId !== null && settings.steering !== null;
}

export function findWheel(deviceId: string | null): Gamepad | null {
  if (!deviceId || !("getGamepads" in navigator)) return null;
  return Array.from(navigator.getGamepads()).find(
    (candidate): candidate is Gamepad => Boolean(candidate?.connected && candidate.id === deviceId),
  ) ?? null;
}

export function listGamepads(): Gamepad[] {
  if (!("getGamepads" in navigator)) return [];
  return Array.from(navigator.getGamepads()).filter(
    (candidate): candidate is Gamepad => Boolean(candidate?.connected),
  );
}

export function createWheelPedalState(): WheelPedalState {
  return { throttleLive: false, brakeLive: false };
}

export function readWheelDriveState(
  wheel: Gamepad,
  settings: WheelSettings,
  pedals: WheelPedalState,
): WheelDriveState {
  const steerPosition = settings.steering ? readCalibratedAxis(wheel, settings.steering, -1) : 0;
  const steer = applySignedCurve(steerPosition, STEERING_DEADZONE, settings.steeringPower);

  const throttlePosition = settings.throttle ? readCalibratedAxis(wheel, settings.throttle, 0) : 0;
  const brakePosition = settings.brake ? readCalibratedAxis(wheel, settings.brake, 0) : 0;
  if (throttlePosition <= PEDAL_REST_TOLERANCE) pedals.throttleLive = true;
  if (brakePosition <= PEDAL_REST_TOLERANCE) pedals.brakeLive = true;
  const forward = pedals.throttleLive
    ? applyUnsignedCurve(throttlePosition, PEDAL_DEADZONE, settings.throttlePower)
    : 0;
  const reverse = pedals.brakeLive
    ? applyUnsignedCurve(brakePosition, PEDAL_DEADZONE, settings.throttlePower)
    : 0;
  return { steer, throttle: clamp(forward - reverse, -1, 1) };
}

// readCalibratedAxis maps the raw axis onto 0 (rest) .. 1 (full). Steering
// mirrors the calibrated right-hand range to the left, so the result is
// clamped to [minimum, 1].
function readCalibratedAxis(gamepad: Gamepad, calibration: WheelAxisCalibration, minimum: number): number {
  const raw = gamepad.axes[calibration.axis];
  if (raw === undefined || !Number.isFinite(raw)) return 0;
  const span = calibration.full - calibration.rest;
  if (span === 0) return 0;
  return clamp((raw - calibration.rest) / span, minimum, 1);
}

// WheelAxisCapture learns one control. Start it with the control released,
// move the control through its full range and back, then finish: the axis
// that moved the most wins, its final value becomes rest and the extreme
// farthest from rest becomes full.
export class WheelAxisCapture {
  private minimums: number[] = [];
  private maximums: number[] = [];

  sample(gamepad: Gamepad) {
    gamepad.axes.forEach((value, axis) => {
      if (!Number.isFinite(value)) return;
      this.minimums[axis] = Math.min(this.minimums[axis] ?? value, value);
      this.maximums[axis] = Math.max(this.maximums[axis] ?? value, value);
    });
  }

  finish(gamepad: Gamepad): WheelAxisCalibration | null {
    this.sample(gamepad);
    let bestAxis = -1;
    let bestRange = MIN_CALIBRATION_RANGE;
    this.maximums.forEach((maximum, axis) => {
      const range = maximum - (this.minimums[axis] ?? maximum);
      if (range > bestRange) {
        bestAxis = axis;
        bestRange = range;
      }
    });
    if (bestAxis < 0) return null;
    const rest = gamepad.axes[bestAxis] ?? 0;
    const minimum = this.minimums[bestAxis] ?? rest;
    const maximum = this.maximums[bestAxis] ?? rest;
    const full = Math.abs(maximum - rest) >= Math.abs(minimum - rest) ? maximum : minimum;
    if (Math.abs(full - rest) < MIN_CALIBRATION_RANGE / 2) return null;
    return { axis: bestAxis, rest, full };
  }
}

function sanitizeCalibration(value: unknown): WheelAxisCalibration | null {
  if (!value || typeof value !== "object") return null;
  const { axis, rest, full } = value as Partial<WheelAxisCalibration>;
  if (!Number.isInteger(axis) || (axis ?? -1) < 0) return null;
  if (!Number.isFinite(rest) || !Number.isFinite(full) || rest === full) return null;
  return { axis: axis as number, rest: rest as number, full: full as number };
}

function sanitizeCurvePower(value: number | undefined): number {
  if (!Number.isFinite(value)) return 1;
  return clamp(value ?? 1, MIN_CURVE_POWER, MAX_CURVE_POWER);
}

function applySignedCurve(value: number, deadzone: number, power: number): number {
  return Math.sign(value) * applyUnsignedCurve(Math.abs(value), deadzone, power);
}

function applyUnsignedCurve(value: number, deadzone: number, power: number): number {
  const normalizedValue = clamp((value - deadzone) / (1 - deadzone), 0, 1);
  return normalizedValue === 0 ? 0 : normalizedValue ** power;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
