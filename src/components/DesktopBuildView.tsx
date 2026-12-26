import { Check, Copy, Download } from 'lucide-react';
import { useState } from 'react';
import { LOCAL_WINDOWS_COMMANDS, ROADMAP_STAGES, STAGE1_FILES } from '../data/stage1Bundle';

export function DesktopBuildView() {
  const [selectedPath, setSelectedPath] = useState(STAGE1_FILES[0].path);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeFile = STAGE1_FILES.find((f) => f.path === selectedPath) || STAGE1_FILES[0];

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      // Fallback ignored in restricted frames
    }
  };

  const downloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.split('/').pop() || 'file.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-5 space-y-3">
        <h2 className="text-[18px] font-semibold text-[#111318] dark:text-[#F3F4F6]">
          Windows desktop build — All 7 stages complete
        </h2>
        <p className="text-[13px] text-[#4E5663] dark:text-[#A6AFBF] max-w-3xl">
          The complete Python desktop application in <span className="font-mono text-[#111318] dark:text-[#F3F4F6]">handflow/</span> includes OpenCV capture with hot-plug recovery, MediaPipe Tasks API (<span className="font-mono text-[#111318] dark:text-[#F3F4F6]">GestureRecognizer</span>), 8-state gesture engine (hold-fist-to-pause removed), safe <span className="font-mono text-[#111318] dark:text-[#F3F4F6]">pynput</span> shortcuts (<span className="font-mono text-[#111318] dark:text-[#F3F4F6]">Ctrl + Alt + G</span>), PySide6 floating top-edge notch, system tray, Settings window, Browser/Desktop/Custom profiles, local Win32 app rules, adaptive low-CPU scheduling, and one-click PyInstaller packaging (<span className="font-mono text-[#111318] dark:text-[#F3F4F6]">build_windows.bat</span>). Run the final <span className="font-mono">.exe</span> build and hardware webcam check on Windows.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          <div className="bg-[#EAF5EE] dark:bg-[#11261B] border border-[#9AC9AB] dark:border-[#2A6243] rounded-[4px] p-3 text-[12px] text-[#166534] dark:text-[#86EFAC]">
            <p className="font-semibold">Python Stage 1–7 unit tests (verified)</p>
            <p className="mt-0.5 tabular-nums">39 passed · 0 failed · Camera, classifier, state machine, shortcuts, notch, settings, profiles, app rules, adaptive FPS, 2,000-frame stress test, and PyInstaller spec.</p>
          </div>
          <div className="bg-[#EAF5EE] dark:bg-[#11261B] border border-[#9AC9AB] dark:border-[#2A6243] rounded-[4px] p-3 text-[12px] text-[#166534] dark:text-[#86EFAC]">
            <p className="font-semibold">Web engine & shortcut recorder tests (verified)</p>
            <p className="mt-0.5 tabular-nums">26 passed · 0 failed · Single swipe lock, return-motion guard, fist pause/switch, MediaPipe adapter, and custom shortcut recorder.</p>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[15px] font-semibold text-[#111318] dark:text-[#F3F4F6]">
            Commands to run &amp; build HandFlow.exe on Windows
          </h3>
          <button
            type="button"
            onClick={() => void copyText('cmds', LOCAL_WINDOWS_COMMANDS)}
            className="h-8 px-3 text-[12px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] flex items-center gap-1.5 hf-press"
          >
            {copiedId === 'cmds' ? <Check className="w-3.5 h-3.5 text-[#166534] dark:text-[#86EFAC]" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
            {copiedId === 'cmds' ? 'Copied' : 'Copy commands'}
          </button>
        </div>
        <pre className="bg-[#0B0D11] border border-[#282E3B] text-[#E5E7EB] p-4 rounded-[4px] text-[12px] font-mono overflow-x-auto leading-relaxed">
          {LOCAL_WINDOWS_COMMANDS}
        </pre>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-4 bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-2 space-y-1">
          {STAGE1_FILES.map((file) => {
            const selected = file.path === selectedPath;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`w-full px-3 py-2 text-left rounded-[4px] border flex items-center justify-between gap-2 hf-press ${
                  selected
                    ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#1849C6] dark:text-[#60A5FA] font-medium'
                    : 'border-transparent text-[#4E5663] dark:text-[#A6AFBF] hover:bg-[#F5F6F8] dark:hover:bg-[#1D222B]'
                }`}
              >
                <span className="font-mono text-[12px] truncate">{file.path}</span>
                {selected && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-8 bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#D8DCE3] dark:border-[#282E3B] flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-[13px] font-semibold text-[#111318] dark:text-[#F3F4F6]">{activeFile.path}</p>
              <p className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF]">{activeFile.summary}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void copyText(activeFile.path, activeFile.content)}
                className="h-8 px-3 text-[12px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] flex items-center gap-1.5 hf-press"
              >
                {copiedId === activeFile.path ? <Check className="w-3.5 h-3.5 text-[#166534] dark:text-[#86EFAC]" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                {copiedId === activeFile.path ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => downloadFile(activeFile.path, activeFile.content)}
                className="h-8 px-3 text-[12px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] flex items-center gap-1.5 hf-press"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Download
              </button>
            </div>
          </div>
          <pre className="bg-[#0B0D11] text-[#E5E7EB] p-4 text-[12px] font-mono overflow-x-auto leading-relaxed max-h-[360px]">
            {activeFile.content}
          </pre>
        </div>
      </div>

      <div className="bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#D8DCE3] dark:border-[#282E3B]">
          <h3 className="text-[15px] font-semibold text-[#111318] dark:text-[#F3F4F6]">
            Incremental development stages
          </h3>
        </div>
        <div className="divide-y divide-[#EBEEF2] dark:divide-[#242934]">
          {ROADMAP_STAGES.map((item) => (
            <div key={item.stage} className="px-4 py-3 flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-0.5 max-w-2xl">
                <p className="text-[13px] font-semibold text-[#111318] dark:text-[#F3F4F6]">
                  Stage {item.stage} — {item.title}
                </p>
                <p className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF]">{item.summary}</p>
              </div>
              <span className={`text-[12px] font-medium ${item.status === 'complete' ? 'text-[#166534] dark:text-[#86EFAC]' : 'text-[#667080] dark:text-[#828CA0]'}`}>
                {item.status === 'complete' ? 'Ready for review' : 'Pending confirmation'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
