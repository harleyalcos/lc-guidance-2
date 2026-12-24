import { useState } from "react";

/** Shows a new recovery code once, to be written down and kept away from the computer. */
export default function RecoveryCodeCard({ code, onDone }: { code: string; onDone: () => void }) {
  const [isWritten, setIsWritten] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-on-surface leading-relaxed">
        Write this code on paper and keep it somewhere safe, away from this computer. If you forget your PIN, this code lets you set a new one, even without internet.
      </p>
      <p className="select-all rounded-lg border border-outline-variant bg-surface-container-low px-3 py-4 text-center font-data-mono text-lg font-bold tracking-wider text-on-surface" aria-label="Recovery code">
        {code}
      </p>
      <p className="text-xs text-secondary">It is shown only once. You can make a new one later in Settings.</p>
      <label className="flex items-center gap-2 text-sm text-on-surface">
        <input type="checkbox" checked={isWritten} onChange={(e) => setIsWritten(e.target.checked)} />
        I wrote the code down.
      </label>
      <button type="button" className="btn-primary w-full" disabled={!isWritten} onClick={onDone}>
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">check_circle</span>
        <span>Done</span>
      </button>
    </div>
  );
}
