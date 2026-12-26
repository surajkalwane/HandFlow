import { Check, ChevronRight, Pause, Play, Power, Settings, Video } from 'lucide-react';
import { useState } from 'react';
import type { AppSection, Profile } from '../types/handflow';

interface TrayMenuPopoverProps {
  open: boolean;
  onClose: () => void;
  paused: boolean;
  startWithWindows: boolean;
  profiles: Profile[];
  activeProfileId: string;
  onTogglePause: () => void;
  onSelectProfile: (id: string) => void;
  onToggleStartup: () => void;
  onNavigate: (section: AppSection) => void;
  onResetState: () => void;
}

export function TrayMenuPopover({
  open,
  onClose,
  paused,
  startWithWindows,
  profiles,
  activeProfileId,
  onTogglePause,
  onSelectProfile,
  onToggleStartup,
  onNavigate,
  onResetState,
}: TrayMenuPopoverProps) {
  const [showProfiles, setShowProfiles] = useState(false);

  if (!open) return null;

  return (
    <div
      className="fixed bottom-14 right-4 z-40 w-64 bg-white dark:bg-[#15181F] border border-[#B8C0CC] dark:border-[#394254] rounded-[4px] py-1.5"
      role="menu"
      aria-label="System tray menu"
    >
      <div className="px-3 py-1.5 border-b border-[#D8DCE3] dark:border-[#282E3B] flex items-center justify-between">
        <span className="text-[12px] font-semibold text-[#111318] dark:text-[#F3F4F6]">HandFlow Tray</span>
        <span className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF]">{paused ? 'Paused' : 'Active'}</span>
      </div>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onTogglePause();
          onClose();
        }}
        className="w-full px-3 py-2 text-left text-[13px] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#EBEEF2] dark:hover:bg-[#1D222B] flex items-center justify-between hf-press"
      >
        <span className="flex items-center gap-2">
          {paused ? <Play className="w-3.5 h-3.5" aria-hidden="true" /> : <Pause className="w-3.5 h-3.5" aria-hidden="true" />}
          {paused ? 'Resume recognition' : 'Pause recognition'}
        </span>
        <span className="text-[11px] font-mono text-[#667080] dark:text-[#828CA0]">Ctrl+Alt+G</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onNavigate('playground');
          onClose();
        }}
        className="w-full px-3 py-2 text-left text-[13px] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#EBEEF2] dark:hover:bg-[#1D222B] flex items-center gap-2 hf-press"
      >
        <Video className="w-3.5 h-3.5" aria-hidden="true" />
        Test camera & gestures
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onNavigate('settings');
          onClose();
        }}
        className="w-full px-3 py-2 text-left text-[13px] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#EBEEF2] dark:hover:bg-[#1D222B] flex items-center gap-2 hf-press"
      >
        <Settings className="w-3.5 h-3.5" aria-hidden="true" />
        Settings
      </button>

      <div className="border-t border-[#D8DCE3] dark:border-[#282E3B] my-1" />

      <button
        type="button"
        role="menuitem"
        aria-expanded={showProfiles}
        onClick={() => setShowProfiles((v) => !v)}
        className="w-full px-3 py-2 text-left text-[13px] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#EBEEF2] dark:hover:bg-[#1D222B] flex items-center justify-between hf-press"
      >
        <span>Gesture profiles</span>
        <ChevronRight
          className={`w-3.5 h-3.5 text-[#4E5663] dark:text-[#A6AFBF] transition-transform ${showProfiles ? 'rotate-90' : ''}`}
          aria-hidden="true"
        />
      </button>

      {showProfiles && (
        <div className="bg-[#F5F6F8] dark:bg-[#0D0F13] border-y border-[#D8DCE3] dark:border-[#282E3B] py-1">
          {profiles.map((profile) => {
            const selected = profile.id === activeProfileId;
            return (
              <button
                key={profile.id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => {
                  onSelectProfile(profile.id);
                  onClose();
                }}
                className={`w-full px-4 py-1.5 text-left text-[12px] flex items-center justify-between hf-press ${
                  selected
                    ? 'bg-[#EDF2FE] dark:bg-[#152238] text-[#1849C6] dark:text-[#60A5FA] font-medium border-y border-[#1849C6] dark:border-[#3B82F6]'
                    : 'text-[#111318] dark:text-[#F3F4F6] hover:bg-[#EBEEF2] dark:hover:bg-[#1D222B]'
                }`}
              >
                <span>{profile.name}</span>
                {selected && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}

      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={startWithWindows}
        onClick={onToggleStartup}
        className="w-full px-3 py-2 text-left text-[13px] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#EBEEF2] dark:hover:bg-[#1D222B] flex items-center justify-between hf-press"
      >
        <span>Start with Windows</span>
        {startWithWindows ? (
          <Check className="w-3.5 h-3.5 text-[#1849C6] dark:text-[#60A5FA]" aria-hidden="true" />
        ) : (
          <span className="text-[11px] text-[#667080] dark:text-[#828CA0]">Off</span>
        )}
      </button>

      <div className="border-t border-[#D8DCE3] dark:border-[#282E3B] my-1" />

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onResetState();
          onClose();
        }}
        className="w-full px-3 py-2 text-left text-[13px] text-[#991B1B] dark:text-[#F87171] hover:bg-[#FCEBEB] dark:hover:bg-[#2C1416] flex items-center gap-2 hf-press"
      >
        <Power className="w-3.5 h-3.5" aria-hidden="true" />
        Quit (reset session)
      </button>
    </div>
  );
}
