import { useEffect, useRef } from "react";
import {
  createWheelPedalState,
  findWheel,
  isWheelConfigured,
  readWheelDriveState,
  type WheelSettings,
} from "@/lib/wheel";

type WheelDriveProps = {
  enabled: boolean;
  settings: WheelSettings;
  onChange: (steer: number, throttle: number) => void;
  onConnectionChange: (connected: boolean) => void;
};

const AXIS_CHANGE_THRESHOLD = 0.002;

export function WheelDrive({ enabled, settings, onChange, onConnectionChange }: WheelDriveProps) {
  const onChangeRef = useRef(onChange);
  const onConnectionChangeRef = useRef(onConnectionChange);
  const enabledRef = useRef(enabled);
  const settingsRef = useRef(settings);
  onChangeRef.current = onChange;
  onConnectionChangeRef.current = onConnectionChange;
  enabledRef.current = enabled;
  settingsRef.current = settings;

  useEffect(() => {
    let animationFrame = 0;
    let connected = false;
    let lastSteer = 0;
    let lastThrottle = 0;
    let pedals = createWheelPedalState();

    const publishConnection = (nextConnected: boolean) => {
      if (connected === nextConnected) return;
      connected = nextConnected;
      onConnectionChangeRef.current(nextConnected);
    };
    const publishDrive = (steer: number, throttle: number) => {
      const steerChanged = Math.abs(steer - lastSteer) >= AXIS_CHANGE_THRESHOLD;
      const throttleChanged = Math.abs(throttle - lastThrottle) >= AXIS_CHANGE_THRESHOLD;
      if (!steerChanged && !throttleChanged) return;
      lastSteer = steer;
      lastThrottle = throttle;
      onChangeRef.current(steer, throttle);
    };
    const poll = () => {
      const currentSettings = settingsRef.current;
      const wheel = isWheelConfigured(currentSettings) ? findWheel(currentSettings.deviceId) : null;
      publishConnection(Boolean(wheel));
      if (!wheel) pedals = createWheelPedalState();
      if (wheel && enabledRef.current) {
        const driveState = readWheelDriveState(wheel, currentSettings, pedals);
        publishDrive(driveState.steer, driveState.throttle);
      } else {
        publishDrive(0, 0);
      }
      animationFrame = requestAnimationFrame(poll);
    };

    if (!("getGamepads" in navigator)) {
      onConnectionChangeRef.current(false);
      return;
    }
    animationFrame = requestAnimationFrame(poll);
    return () => {
      cancelAnimationFrame(animationFrame);
      if (lastSteer !== 0 || lastThrottle !== 0) onChangeRef.current(0, 0);
      onConnectionChangeRef.current(false);
    };
  }, []);

  return null;
}
