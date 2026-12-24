import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { confirmDialog, showError } from "../components/AppDialogs";
import { clearCachedCaseData } from "../utils/appStorage";

export interface StartupStatus {
  problem: { damaged: boolean; detail: string };
  backups: { date_time: string; backup_type: string; file_size: string; filename: string }[];
}

/** Shown instead of the sign-in screen when the database file is damaged. */
export default function DatabaseRecovery({ status, onRecovered }: { status: StartupStatus; onRecovered: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);

  const recover = async (filename: string | null, dateTime?: string) => {
    const confirmed = await confirmDialog(filename ? {
      title: "Restore this backup?",
      message: `The app will use the records saved on ${dateTime}. Anything entered after that is not in this backup.`,
      confirmLabel: "Restore backup",
    } : {
      title: "Start with an empty database?",
      message: "The app will open with no cases, and you will set up a new PIN. The damaged file is kept in case it can be repaired.",
      confirmLabel: "Start empty",
    });
    if (!confirmed) return;
    setBusy(filename ?? "empty");
    try {
      await invoke("recover_database", { filename });
      clearCachedCaseData();
      onRecovered();
    } catch (error) {
      showError(error, { title: "Couldn't recover the database", message: "Nothing was changed.", guidance: "Try another backup. If none of them work, contact school IT support." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-background text-on-surface">
      <main className="max-w-xl w-full bg-surface dark:bg-surface-container border border-outline-variant rounded-2xl p-8 shadow-xl flex flex-col gap-4">
        <span className="material-symbols-outlined text-[36px] text-error" aria-hidden="true">database</span>
        <h1 className="text-xl font-bold">The case records file is damaged</h1>
        <p className="text-sm leading-relaxed">
          This can happen when the computer loses power while saving.{" "}
          {status.backups.length > 0
            ? "Choose a backup to restore. The newest one is first. The damaged file is kept, not deleted."
            : "No backups were found on this computer. If you keep copies on a USB drive or in a cloud folder, start empty, then import the copy in Settings."}
        </p>
        {status.backups.length > 0 && (
          <ul className="max-h-72 overflow-y-auto rounded-xl border border-outline-variant divide-y divide-outline-variant">
            {status.backups.map((backup) => (
              <li key={backup.filename} className="flex items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold">{backup.date_time}</p>
                  <p className="text-xs text-secondary">{backup.backup_type} backup, {backup.file_size}</p>
                </div>
                <button type="button" className="btn-secondary shrink-0" disabled={busy !== null} onClick={() => void recover(backup.filename, backup.date_time)}>
                  {busy === backup.filename ? "Restoring..." : "Restore"}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className={status.backups.length ? "self-start text-xs font-bold text-secondary hover:text-primary" : "btn-primary"} disabled={busy !== null} onClick={() => void recover(null)}>
          Start with an empty database
        </button>
        <details className="rounded-xl border border-outline-variant bg-surface-container-low">
          <summary className="cursor-pointer select-none px-3 py-2 text-xs font-semibold text-secondary">Technical details</summary>
          <pre className="px-3 pb-3 text-[11px] font-mono text-error whitespace-pre-wrap break-all">{status.problem.detail}</pre>
        </details>
      </main>
    </div>
  );
}
