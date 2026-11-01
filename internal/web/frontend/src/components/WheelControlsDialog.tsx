import { useEffect, useRef, useState } from "react";
import { CarFront, CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CurveField } from "@/components/GamepadControlsDialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  createWheelPedalState,
  findWheel,
  listGamepads,
  readWheelDriveState,
  WheelAxisCapture,
  type WheelControl,
  type WheelSettings,
} from "@/lib/wheel";

type WheelControlsDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  connected: boolean;
  settings: WheelSettings;
  onSettingsChange: (settings: WheelSettings) => void;
};

type LiveState = {
  devices: string[];
  steer: number;
  throttle: number;
};

const LIVE_REFRESH_MILLISECONDS = 50;
const WHEEL_CONTROLS: WheelControl[] = ["steering", "throttle", "brake"];

export function WheelControlsDialog({
  open,
  onOpenChange,
  connected,
  settings,
  onSettingsChange,
}: WheelControlsDialogProps) {
  const { t } = useTranslation();
  const [live, setLive] = useState<LiveState>({ devices: [], steer: 0, throttle: 0 });
  const [capturing, setCapturing] = useState<WheelControl | null>(null);
  const [captureFailed, setCaptureFailed] = useState<WheelControl | null>(null);
  const captureRef = useRef<WheelAxisCapture | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    if (!open) {
      setCapturing(null);
      captureRef.current = null;
      return;
    }
    const pedals = createWheelPedalState();
    const refresh = () => {
      const currentSettings = settingsRef.current;
      const wheel = findWheel(currentSettings.deviceId);
      if (wheel) captureRef.current?.sample(wheel);
      const preview = wheel ? readWheelDriveState(wheel, currentSettings, pedals) : { steer: 0, throttle: 0 };
      const devices = Array.from(new Set(listGamepads().map((gamepad) => gamepad.id)));
      setLive({ devices, steer: preview.steer, throttle: preview.throttle });
    };
    refresh();
    const interval = window.setInterval(refresh, LIVE_REFRESH_MILLISECONDS);
    return () => window.clearInterval(interval);
  }, [open]);

  const startCapture = (control: WheelControl) => {
    captureRef.current = new WheelAxisCapture();
    setCaptureFailed(null);
    setCapturing(control);
  };

  const finishCapture = () => {
    const wheel = findWheel(settings.deviceId);
    const calibration = wheel && capturing ? captureRef.current?.finish(wheel) ?? null : null;
    captureRef.current = null;
    if (capturing && calibration) {
      onSettingsChange({ ...settings, [capturing]: calibration });
    } else {
      setCaptureFailed(capturing);
    }
    setCapturing(null);
  };

  const cancelCapture = () => {
    captureRef.current = null;
    setCapturing(null);
  };

  const deviceOptions = settings.deviceId && !live.devices.includes(settings.deviceId)
    ? [settings.deviceId, ...live.devices]
    : live.devices;
  const deviceAvailable = Boolean(settings.deviceId && live.devices.includes(settings.deviceId));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("wheelInput.title")}</DialogTitle>
          <DialogDescription>{t("wheelInput.description")}</DialogDescription>
        </DialogHeader>
        <Alert>
          {connected ? <CarFront /> : <CircleAlert />}
          <AlertTitle>{connected ? t("wheelInput.connected") : t("wheelInput.notConnected")}</AlertTitle>
          <AlertDescription>
            {connected ? t("wheelInput.connectedDescription") : t("wheelInput.notConnectedDescription")}
          </AlertDescription>
        </Alert>
        <Field orientation="horizontal" className="rounded-lg border p-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <FieldLabel htmlFor="wheel-enabled">{t("wheelInput.enable")}</FieldLabel>
            <FieldDescription>{t("wheelInput.enableDescription")}</FieldDescription>
          </div>
          <Switch
            id="wheel-enabled"
            checked={settings.enabled}
            onCheckedChange={(enabled) => onSettingsChange({ ...settings, enabled })}
            aria-label={t("wheelInput.enable")}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="wheel-device">{t("wheelInput.device")}</FieldLabel>
          <Select
            value={settings.deviceId ?? ""}
            onValueChange={(deviceId) => {
              if (deviceId === settings.deviceId) return;
              // Axis layout is device specific; a new wheel needs a fresh calibration.
              onSettingsChange({ ...settings, deviceId, steering: null, throttle: null, brake: null });
            }}
          >
            <SelectTrigger id="wheel-device" className="w-full min-w-0">
              <SelectValue placeholder={t("wheelInput.devicePlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {deviceOptions.map((deviceId) => (
                  <SelectItem key={deviceId} value={deviceId}>
                    <span className="truncate">{deviceId}</span>
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <FieldDescription>
            {deviceOptions.length === 0 ? t("wheelInput.noDevices") : t("wheelInput.deviceDescription")}
          </FieldDescription>
        </Field>
        <Separator />
        <div className="flex flex-col gap-3">
          {WHEEL_CONTROLS.map((control) => {
            const calibration = settings[control];
            const isCapturing = capturing === control;
            return (
              <div key={control} className="flex flex-col gap-2 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-col">
                    <span className="text-sm font-medium">{t(`wheelInput.${control}`)}</span>
                    <span className="text-xs text-muted-foreground">
                      {calibration
                        ? t("wheelInput.calibratedAxis", { axis: calibration.axis })
                        : t("wheelInput.notCalibrated")}
                    </span>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {isCapturing ? (
                      <>
                        <Button size="sm" variant="outline" onClick={cancelCapture}>{t("common.cancel")}</Button>
                        <Button size="sm" onClick={finishCapture}>{t("wheelInput.done")}</Button>
                      </>
                    ) : (
                      <>
                        {calibration && control !== "steering" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onSettingsChange({ ...settings, [control]: null })}
                          >
                            {t("wheelInput.clear")}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!deviceAvailable || capturing !== null}
                          onClick={() => startCapture(control)}
                        >
                          {t("wheelInput.calibrate")}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                {isCapturing && (
                  <p className="text-sm text-muted-foreground">{t(`wheelInput.${control}Instructions`)}</p>
                )}
                {captureFailed === control && !isCapturing && (
                  <p className="text-sm text-destructive">{t("wheelInput.calibrationFailed")}</p>
                )}
              </div>
            );
          })}
        </div>
        <div className="flex flex-col gap-2 rounded-lg border p-3">
          <span className="text-sm font-medium">{t("wheelInput.preview")}</span>
          <PreviewBar label={t("metrics.steer")} value={live.steer} />
          <PreviewBar label={t("metrics.throttle")} value={live.throttle} />
          <p className="text-xs text-muted-foreground">{t("wheelInput.mapping")}</p>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <CurveField
            id="wheel-steering-power"
            label={t("wheelInput.steeringCurve")}
            description={t("wheelInput.steeringCurveDescription")}
            value={settings.steeringPower}
            onChange={(steeringPower) => onSettingsChange({ ...settings, steeringPower })}
          />
          <CurveField
            id="wheel-throttle-power"
            label={t("wheelInput.pedalCurve")}
            description={t("wheelInput.pedalCurveDescription")}
            value={settings.throttlePower}
            onChange={(throttlePower) => onSettingsChange({ ...settings, throttlePower })}
          />
        </div>
        <p className="text-xs text-muted-foreground">{t("gamepadInput.curveHint")}</p>
        <DialogFooter>
          <DialogClose asChild><Button variant="outline">{t("common.close")}</Button></DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PreviewBar({ label, value }: { label: string; value: number }) {
  const magnitude = Math.min(1, Math.abs(value)) * 50;
  return (
    <div className="flex items-center gap-3">
      <span className="w-20 shrink-0 text-xs text-muted-foreground">{label}</span>
      <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-muted">
        <div className="absolute inset-y-0 left-1/2 w-px bg-border" />
        <div
          className={cn("absolute inset-y-0 bg-primary", value < 0 ? "right-1/2" : "left-1/2")}
          style={{ width: `${magnitude}%` }}
        />
      </div>
      <span className="w-12 shrink-0 text-right font-mono text-xs text-muted-foreground">{value.toFixed(2)}</span>
    </div>
  );
}
