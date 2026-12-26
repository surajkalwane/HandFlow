import { AlertCircle, ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { useState } from 'react';
import type { HandFlowSettings } from '../types/handflow';

interface SetupWizardProps {
  settings: HandFlowSettings;
  onUpdateSettings: (updater: (prev: HandFlowSettings) => HandFlowSettings) => void;
  onComplete: () => void;
}

const PRACTICE_ITEMS = [
  { id: 'arm', label: 'Hold an open palm still to activate Ready' },
  { id: 'swipe_lr', label: 'Swipe left and right for previous/next tab' },
  { id: 'swipe_up', label: 'Swipe open palm upwards for tab search' },
  { id: 'fist_swipe', label: 'Quick closed-fist swipe for Alt + Tab switching' },
];

export function SetupWizard({ settings, onUpdateSettings, onComplete }: SetupWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [cameraConfirmed, setCameraConfirmed] = useState(true);
  const [practicedIds, setPracticedIds] = useState<string[]>(['arm']);

  const togglePracticed = (id: string) => {
    setPracticedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const canContinueStep1 = cameraConfirmed;
  const activeProfile = settings.profiles.find((p) => p.id === settings.general.activeProfileId) || settings.profiles[0];

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-5">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div>
            <p className="text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF]">
              Step {step} of 3
            </p>
            <h1 className="text-[22px] font-semibold text-[#111318] dark:text-[#F3F4F6] mt-0.5">
              {step === 1
                ? 'Camera setup'
                : step === 2
                  ? 'Gesture practice'
                  : 'Preferences'}
            </h1>
          </div>
          <div className="flex items-center gap-2" aria-hidden="true">
            {[1, 2, 3].map((num) => (
              <div
                key={num}
                className={`w-12 h-1.5 rounded-[2px] ${
                  num <= step ? 'bg-[#1849C6] dark:bg-[#3B82F6]' : 'bg-[#D8DCE3] dark:bg-[#282E3B]'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Step 1: Camera Setup */}
        {step === 1 && (
          <div className="space-y-5 pt-2 border-t border-[#D8DCE3] dark:border-[#282E3B]">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="wiz-camera" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1">
                  Camera device
                </label>
                <select
                  id="wiz-camera"
                  value={settings.camera.selectedDeviceId}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      camera: { ...prev.camera, selectedDeviceId: e.target.value },
                    }))
                  }
                  className="w-full h-9 px-2.5 text-[13px] bg-white dark:bg-[#0D0F13] border border-[#B8C0CC] dark:border-[#394254] text-[#111318] dark:text-[#F3F4F6] rounded-[4px]"
                >
                  <option value="default-webcam">Integrated Laptop Webcam (Index 0)</option>
                  <option value="usb-webcam">External USB Camera (Index 1)</option>
                </select>
              </div>
              <div>
                <label htmlFor="wiz-res" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1">
                  Processing resolution
                </label>
                <select
                  id="wiz-res"
                  value={settings.camera.resolution}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      camera: {
                        ...prev.camera,
                        resolution: e.target.value as HandFlowSettings['camera']['resolution'],
                      },
                    }))
                  }
                  className="w-full h-9 px-2.5 text-[13px] bg-white dark:bg-[#0D0F13] border border-[#B8C0CC] dark:border-[#394254] text-[#111318] dark:text-[#F3F4F6] rounded-[4px]"
                >
                  <option value="480x270">480 × 270 (lowest CPU)</option>
                  <option value="640x360">640 × 360 (recommended)</option>
                  <option value="960x540">960 × 540 (high detail)</option>
                </select>
              </div>
            </div>

            <div className="bg-[#F5F6F8] dark:bg-[#1D222B] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-4 space-y-2 text-[13px] text-[#4E5663] dark:text-[#A6AFBF]">
              <p className="font-semibold text-[#111318] dark:text-[#F3F4F6]">Privacy and camera troubleshooting</p>
              <p>
                HandFlow processes webcam frames locally in memory using MediaPipe Tasks. No images or videos are saved, uploaded, or streamed.
              </p>
              <p>
                If Windows blocks access, open Settings → Privacy & security → Camera, enable desktop apps, and close Zoom or Teams before clicking Retry.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setCameraConfirmed((v) => !v)}
              aria-pressed={cameraConfirmed}
              className={`w-full p-3.5 text-left rounded-[4px] border flex items-center justify-between gap-3 hf-press ${
                cameraConfirmed
                  ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#111318] dark:text-[#F3F4F6]'
                  : 'bg-white dark:bg-[#0D0F13] border-[#B8C0CC] dark:border-[#394254] text-[#4E5663] dark:text-[#A6AFBF]'
              }`}
            >
              <div>
                <p className="text-[13px] font-medium">Confirm hand detection ready</p>
                <p className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF]">
                  Check this once your webcam or simulator displays clear hand landmarks.
                </p>
              </div>
              {cameraConfirmed && <Check className="w-4 h-4 text-[#1849C6] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />}
            </button>

            {!canContinueStep1 && (
              <div className="flex items-start gap-2 text-[12px] text-[#92400E] dark:text-[#FCD34D] bg-[#FEF3E2] dark:bg-[#2A1F10] border border-[#D9B675] dark:border-[#8C6223] rounded-[4px] p-3">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>Continue is disabled until hand detection is confirmed above.</span>
              </div>
            )}
          </div>
        )}

        {/* Step 2: Gesture Practice */}
        {step === 2 && (
          <div className="space-y-4 pt-2 border-t border-[#D8DCE3] dark:border-[#282E3B]">
            <p className="text-[13px] text-[#4E5663] dark:text-[#A6AFBF]">
              Mark each gesture you have practised. You can return to the Gesture Playground anytime without losing these choices.
            </p>
            <div className="space-y-2">
              {PRACTICE_ITEMS.map((item) => {
                const done = practicedIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => togglePracticed(item.id)}
                    aria-pressed={done}
                    className={`w-full px-3.5 py-3 text-left rounded-[4px] border flex items-center justify-between gap-3 hf-press ${
                      done
                        ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#111318] dark:text-[#F3F4F6] font-medium'
                        : 'bg-white dark:bg-[#0D0F13] border-[#D8DCE3] dark:border-[#282E3B] text-[#4E5663] dark:text-[#A6AFBF] hover:bg-[#F5F6F8] dark:hover:bg-[#1D222B]'
                    }`}
                  >
                    <span className="text-[13px]">{item.label}</span>
                    {done && <Check className="w-4 h-4 text-[#1849C6] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            <p className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF] tabular-nums">
              Completed {practicedIds.length} of {PRACTICE_ITEMS.length} gestures.
            </p>
          </div>
        )}

        {/* Step 3: Preferences */}
        {step === 3 && (
          <div className="space-y-5 pt-2 border-t border-[#D8DCE3] dark:border-[#282E3B]">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="wiz-hand" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1">
                  Preferred hand
                </label>
                <select
                  id="wiz-hand"
                  value={settings.general.preferredHand}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      general: {
                        ...prev.general,
                        preferredHand: e.target.value as HandFlowSettings['general']['preferredHand'],
                      },
                    }))
                  }
                  className="w-full h-9 px-2.5 text-[13px] bg-white dark:bg-[#0D0F13] border border-[#B8C0CC] dark:border-[#394254] text-[#111318] dark:text-[#F3F4F6] rounded-[4px]"
                >
                  <option value="Right">Right hand</option>
                  <option value="Left">Left hand</option>
                  <option value="Either">Either hand</option>
                </select>
              </div>
              <div>
                <label htmlFor="wiz-profile" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1">
                  Default gesture profile
                </label>
                <select
                  id="wiz-profile"
                  value={settings.general.activeProfileId}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      general: { ...prev.general, activeProfileId: e.target.value },
                    }))
                  }
                  className="w-full h-9 px-2.5 text-[13px] bg-white dark:bg-[#0D0F13] border border-[#B8C0CC] dark:border-[#394254] text-[#111318] dark:text-[#F3F4F6] rounded-[4px]"
                >
                  {settings.profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="wiz-sens" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1 tabular-nums">
                Active profile sensitivity ({activeProfile.sensitivity.toFixed(1)}×)
              </label>
              <input
                id="wiz-sens"
                type="range"
                min={0.6}
                max={1.8}
                step={0.1}
                value={activeProfile.sensitivity}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onUpdateSettings((prev) => ({
                    ...prev,
                    profiles: prev.profiles.map((p) =>
                      p.id === activeProfile.id ? { ...p, sensitivity: val } : p,
                    ),
                  }));
                }}
                className="w-full accent-[#1849C6] dark:accent-[#3B82F6]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    general: {
                      ...prev.general,
                      startWithWindows: !prev.general.startWithWindows,
                    },
                  }))
                }
                aria-pressed={settings.general.startWithWindows}
                className={`p-3 rounded-[4px] border text-left flex items-center justify-between gap-2 hf-press ${
                  settings.general.startWithWindows
                    ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#111318] dark:text-[#F3F4F6] font-medium'
                    : 'bg-white dark:bg-[#0D0F13] border-[#D8DCE3] dark:border-[#282E3B] text-[#4E5663] dark:text-[#A6AFBF]'
                }`}
              >
                <span className="text-[13px]">Start with Windows</span>
                {settings.general.startWithWindows && <Check className="w-4 h-4 text-[#1849C6] dark:text-[#60A5FA]" aria-hidden="true" />}
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    general: {
                      ...prev.general,
                      launchMinimized: !prev.general.launchMinimized,
                    },
                  }))
                }
                aria-pressed={settings.general.launchMinimized}
                className={`p-3 rounded-[4px] border text-left flex items-center justify-between gap-2 hf-press ${
                  settings.general.launchMinimized
                    ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#111318] dark:text-[#F3F4F6] font-medium'
                    : 'bg-white dark:bg-[#0D0F13] border-[#D8DCE3] dark:border-[#282E3B] text-[#4E5663] dark:text-[#A6AFBF]'
                }`}
              >
                <span className="text-[13px]">Launch minimised to tray</span>
                {settings.general.launchMinimized && <Check className="w-4 h-4 text-[#1849C6] dark:text-[#60A5FA]" aria-hidden="true" />}
              </button>
            </div>
          </div>
        )}

        <div className="mt-6 pt-4 border-t border-[#D8DCE3] dark:border-[#282E3B] flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))}
            disabled={step === 1}
            className="h-9 px-4 text-[13px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-2 hf-press"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back
          </button>

          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3)}
              disabled={step === 1 && !canContinueStep1}
              className="h-9 px-5 text-[13px] font-medium rounded-[4px] bg-[#1849C6] dark:bg-[#3B82F6] text-white hover:bg-[#133B9F] dark:hover:bg-[#2563EB] disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-2 hf-press"
            >
              Continue
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onUpdateSettings((prev) => ({
                  ...prev,
                  general: { ...prev.general, onboardingComplete: true },
                }));
                onComplete();
              }}
              className="h-9 px-5 text-[13px] font-medium rounded-[4px] bg-[#1849C6] dark:bg-[#3B82F6] text-white hover:bg-[#133B9F] dark:hover:bg-[#2563EB] flex items-center gap-2 hf-press"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              Finish setup
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
