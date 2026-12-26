import { Download, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="h-9 px-3 rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] text-[13px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 hf-press"
      >
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Install app
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="install-guide-title"
                  className="text-[16px] font-semibold text-[#111318] dark:text-[#F3F4F6]"
                >
                  {isIOS ? 'Install HandFlow on iPhone / iPad' : 'Install HandFlow as an app'}
                </h2>
                <p className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF] mt-0.5">
                  Run HandFlow in its own standalone window with offline support.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="w-8 h-8 rounded-[4px] border border-transparent hover:border-[#B8C0CC] dark:hover:border-[#394254] flex items-center justify-center text-[#4E5663] dark:text-[#A6AFBF] hf-press"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-[13px] text-[#111318] dark:text-[#E5E7EB] space-y-2 list-decimal list-inside leading-relaxed">
                <li>Tap the <strong>Share</strong> button in the Safari toolbar.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                <li>Tap <strong>Add</strong> to launch HandFlow like an app.</li>
              </ol>
            ) : (
              <div className="space-y-3 text-[13px] text-[#111318] dark:text-[#E5E7EB] leading-relaxed">
                <ol className="space-y-2 list-decimal list-inside">
                  <li>
                    Open the live app link in <strong>Google Chrome</strong> or <strong>Microsoft Edge</strong> (outside this preview frame).
                  </li>
                  <li>
                    Click the <strong>Install</strong> icon on the right side of the address bar, or open menu (<span className="font-mono">⋮</span>) → <strong>Install HandFlow</strong> / <strong>Apps</strong> → <strong>Install this site as an app</strong>.
                  </li>
                </ol>
                <div className="bg-[#F5F6F8] dark:bg-[#0D0F13] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-3 text-[12px] text-[#4E5663] dark:text-[#A6AFBF]">
                  <strong className="text-[#111318] dark:text-[#F3F4F6]">Note:</strong> Installing from the browser gives you a standalone HandFlow window, but browsers still block websites from sending real Windows <span className="font-mono">Ctrl + Tab</span> / <span className="font-mono">Alt + Tab</span> keys. For real desktop tab and app switching, run the Python desktop version under <strong>Desktop build</strong>.
                </div>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="h-9 px-4 rounded-[4px] bg-[#1849C6] dark:bg-[#3B82F6] text-white text-[13px] font-medium hover:bg-[#133B9F] dark:hover:bg-[#2563EB] hf-press"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
