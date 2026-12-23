import { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { showError } from "../components/AppDialogs";
import { explainError } from "../utils/errors";
import { clearCachedCaseData } from "../utils/appStorage";

interface BackupRecord {
  date_time: string;
  backup_type: string;
  file_size: string;
  filename: string;
}

const MODAL_EXIT_MS = 200;

export default function Backup() {
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Operation states
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [restoringFilename, setRestoringFilename] = useState<string | null>(null);
  const [deletingFilename, setDeletingFilename] = useState<string | null>(null);
  const [confirmRestoreFilename, setConfirmRestoreFilename] = useState<string | null>(null);
  const [confirmDeleteFilename, setConfirmDeleteFilename] = useState<string | null>(null);
  const [isRestoreConfirmClosing, setIsRestoreConfirmClosing] = useState(false);
  const [isDeleteConfirmClosing, setIsDeleteConfirmClosing] = useState(false);
  const [notification, setNotification] = useState<{ message: string; type: "success" | "error" } | null>(null);
  const [isNotificationVisible, setIsNotificationVisible] = useState(false);
  const notificationTimerRef = useRef<number | null>(null);

  const [autoBackup, setAutoBackup] = useState(true);
  const [frequency, setFrequency] = useState("Daily");
  const [retention, setRetention] = useState("7");
  const [copyFolder, setCopyFolder] = useState<string | null>(null);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [settingsBusy, setSettingsBusy] = useState(false);
  type Policy = { enabled: boolean; frequency: string; retention: number; copyFolder?: string | null; lastError?: string | null };
  const savedRetentionRef = useRef("7");
  const applyPolicy = (policy: Policy) => {
    savedRetentionRef.current = String(policy.retention);
    setAutoBackup(policy.enabled); setFrequency(policy.frequency); setRetention(String(policy.retention)); setCopyFolder(policy.copyFolder ?? null); setPolicyError(policy.lastError || null);
  };

  // Load backups list
  const loadBackups = useCallback(async () => {
    try {
      setIsLoading(true);
      const [data, policy] = await Promise.all([invoke<BackupRecord[]>("get_backups"), invoke<Policy>("get_backup_policy")]);
      setBackups(Array.isArray(data) ? data : []);
      applyPolicy(policy);
      setError(null);
    } catch (err) {
      setError(explainError(err, "The backup list could not be read."));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBackups();
  }, [loadBackups]);

  const savePolicy = async (changes: Partial<Policy>) => {
    if (changes.retention !== undefined) {
      if (String(changes.retention) === savedRetentionRef.current) return;
      if (!Number.isInteger(changes.retention) || changes.retention < 1 || changes.retention > 50) {
        setRetention(savedRetentionRef.current);
        showNotification("Keep between 1 and 50 automatic backups.", "error");
        return;
      }
    }
    setSettingsBusy(true);
    try {
      await invoke("set_backup_policy", { policy: { enabled: autoBackup, frequency, retention: Number(retention), copyFolder, ...changes } });
      applyPolicy(await invoke<Policy>("get_backup_policy"));
      showNotification("Backup settings saved", "success");
      await loadBackups();
    } catch (error) {
      showError(error, { title: "Couldn't save backup settings", message: "The backup schedule was not changed." });
      // Show what is actually stored instead of the unsaved edit.
      try { applyPolicy(await invoke<Policy>("get_backup_policy")); } catch { setRetention(savedRetentionRef.current); }
    }
    finally { setSettingsBusy(false); }
  };
  const handleChooseCopyFolder = async () => {
    try {
      const folder = await open({ directory: true, title: "Choose where to keep a second copy of each backup" });
      if (typeof folder === "string") await savePolicy({ copyFolder: folder });
    } catch (err) {
      showError(err, { title: "Couldn't open the folder picker", message: "The second backup folder was not changed." });
    }
  };
  const handleToggleAuto = () => void savePolicy({ enabled: !autoBackup });
  const handleFrequencyChange = (event: React.ChangeEvent<HTMLSelectElement>) => void savePolicy({ frequency: event.target.value });
  const handleRetentionChange = (event: React.ChangeEvent<HTMLInputElement>) => setRetention(event.target.value);

  // Notification helper
  const showNotification = (message: string, type: "success" | "error") => {
    setNotification({ message, type });
    setIsNotificationVisible(false);
    if (notificationTimerRef.current) window.clearTimeout(notificationTimerRef.current);
    window.requestAnimationFrame(() => setIsNotificationVisible(true));
    notificationTimerRef.current = window.setTimeout(() => {
      setIsNotificationVisible(false);
      window.setTimeout(() => setNotification(null), 1000);
    }, 2800);
  };

  useEffect(() => {
    return () => {
      if (notificationTimerRef.current) window.clearTimeout(notificationTimerRef.current);
    };
  }, []);

  // Run manual backup
  const handleBackupNow = async () => {
    if (isBackingUp) return;
    setIsBackingUp(true);
    try {
      await invoke("create_backup");
      showNotification("Manual backup created successfully!", "success");
      loadBackups();
    } catch (err) {
      showError(err, {
        title: "Couldn't create the backup",
        message: "The manual backup was not completed.",
        guidance: "Make sure there is free disk space and the second backup folder is connected, then try again.",
        onRetry: () => { void handleBackupNow(); },
      });
      // The copy on this computer may have worked even if the second folder did not.
      void loadBackups();
    } finally {
      setIsBackingUp(false);
    }
  };

  // Restore backup
  const closeRestoreConfirm = (afterClose?: () => void) => {
    setIsRestoreConfirmClosing(true);
    window.setTimeout(() => {
      setConfirmRestoreFilename(null);
      setIsRestoreConfirmClosing(false);
      afterClose?.();
    }, MODAL_EXIT_MS);
  };

  const handleRestore = async (filename: string) => {
    setConfirmRestoreFilename(null);
    setRestoringFilename(filename);
    try {
      await invoke("restore_backup", { filename });
      showNotification("Database restored successfully! The app will reload — sign in again.", "success");
      clearCachedCaseData();

      // Reload window after short delay to fully refresh application state
      setTimeout(() => {
        window.location.reload();
      }, 1500);
    } catch (err) {
      showError(err, {
        title: "Couldn't restore the backup",
        message: "The backup could not be restored. Your current data has not changed.",
        guidance: "Try a different backup. If every restore fails, contact school IT support.",
      });
    } finally {
      setRestoringFilename(null);
    }
  };

  const closeDeleteConfirm = (afterClose?: () => void) => {
    setIsDeleteConfirmClosing(true);
    window.setTimeout(() => {
      setConfirmDeleteFilename(null);
      setIsDeleteConfirmClosing(false);
      afterClose?.();
    }, MODAL_EXIT_MS);
  };

  const handleDelete = async (filename: string) => {
    setConfirmDeleteFilename(null);
    setDeletingFilename(filename);
    try {
      await invoke("delete_backup", { filename });
      showNotification("Backup deleted successfully!", "success");
      loadBackups();
    } catch (err) {
      showError(err, { title: "Couldn't delete the backup", message: "The backup could not be deleted." });
      loadBackups();
    } finally {
      setDeletingFilename(null);
    }
  };

  // Get date of the last backup
  const getLastBackupText = () => {
    if (backups.length === 0) return "No backups created yet";
    const latest = backups[0];
    // Simple format: e.g. "Today, 8:03 AM"
    return `Last backup: ${latest.date_time}`;
  };

  return (
    <div className="flex flex-col gap-6 animate-fade-in relative pb-12">
      {/* Toast Notification */}
      {notification && createPortal(
        <div role="status" aria-live="polite" className={`app-toast fixed bottom-5 right-5 z-[99999999] flex items-start gap-2 rounded-xl px-4 py-3 shadow-xl text-xs font-bold ${
          notification.type === "success"
            ? "border border-primary/30 bg-[#EEF2FC] dark:bg-[#1A233D] text-[#002F87] dark:text-[#b4c5ff]"
            : "border border-error/30 bg-error-container text-on-error-container"
        } ${isNotificationVisible ? "case-toast-x-enter" : "case-toast-x-exit"}`}>
          <span className={`material-symbols-outlined ${notification.type === "success" ? "text-primary dark:text-[#b4c5ff]" : "text-error"}`} style={{ fontSize: 18 }}>
            {notification.type === "success" ? "info" : "error"}
          </span>
          <p className="text-xs font-bold">{notification.message}</p>
        </div>,
        document.body
      )}

      {/* Top Status Card */}
      <div className="bg-surface dark:bg-surface-container border border-outline-variant rounded-xl p-5 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-primary/10 dark:bg-primary/20 flex items-center justify-center text-primary dark:text-[#7f9cf8] shrink-0">
            <span className="material-symbols-outlined text-2xl font-bold">check_circle</span>
          </div>
          <div>
            <h3 className="font-bold text-on-surface text-base leading-snug">
              {getLastBackupText()}
            </h3>
            <p className="text-secondary dark:text-secondary-fixed-dim text-xs font-medium mt-0.5">
              {policyError ? `Backup needs attention: ${policyError}` : autoBackup ? `Automatic backups: ${frequency}. Scheduled backups run while the app is open.` : "Automatic backups are disabled. Mandatory import/restore safety snapshots remain enabled."}
            </p>
          </div>
        </div>
        <div>
          <button
            onClick={handleBackupNow}
            disabled={isBackingUp}
            className="btn-primary"
          >
            <span 
              className={`material-symbols-outlined text-[18px] ${
                isBackingUp ? "animate-spin" : ""
              }`}
            >
              {isBackingUp ? "sync" : "backup"}
            </span>
            <span>{isBackingUp ? "Backing up..." : "Backup Now"}</span>
          </button>
        </div>
      </div>

      {/* Backup History Card */}
      <div className="bg-surface dark:bg-surface-container border border-outline-variant rounded-xl shadow-sm flex flex-col overflow-hidden">
        <div className="p-5 border-b border-outline-variant flex justify-between items-center bg-surface-container-low dark:bg-surface-container-high/40">
          <h3 className="section-header-h2 mb-0">
            Backup History
          </h3>
        </div>

        <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
          <table className="w-full text-left border-collapse relative">
            <thead>
              <tr className="sticky top-0 z-10 bg-surface-container-low dark:bg-surface-container-low border-b border-outline-variant text-secondary dark:text-on-surface-variant font-section-header text-xs uppercase tracking-wider">
                <th className="px-6 py-3.5 font-semibold bg-surface-container-low dark:bg-surface-container-low">Date & Time</th>
                <th className="px-6 py-3.5 font-semibold bg-surface-container-low dark:bg-surface-container-low">Type</th>
                <th className="px-6 py-3.5 font-semibold bg-surface-container-low dark:bg-surface-container-low">File Size</th>
                <th className="px-6 py-3.5 font-semibold text-right bg-surface-container-low dark:bg-surface-container-low">Action</th>
              </tr>
            </thead>
            <tbody className="font-body-md text-sm text-on-surface">
              {isLoading ? (
                <tr>
                  <td colSpan={4} className="px-6 py-10 text-center text-secondary">
                    <div className="flex flex-col items-center gap-2">
                      <span className="material-symbols-outlined text-3xl animate-spin">sync</span>
                      <span className="text-xs font-bold">Loading backup history...</span>
                    </div>
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={4} className="px-6 py-8 text-center text-[#ba1a1a]">
                    <span className="material-symbols-outlined text-3xl">error</span>
                    <p className="text-xs font-bold mt-1">Failed to load backups: {error}</p>
                    <button type="button" onClick={() => void loadBackups()} className="btn-secondary mt-3 py-1.5 px-4 text-xs mx-auto">
                      <span className="material-symbols-outlined text-sm" aria-hidden="true">refresh</span>
                      <span>Try Again</span>
                    </button>
                  </td>
                </tr>
              ) : backups.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-10 text-center text-secondary">
                    <div className="flex flex-col items-center gap-1.5">
                      <span className="material-symbols-outlined text-4xl text-outline-variant">backup</span>
                      <span className="text-xs font-bold">No backups found</span>
                      <span className="text-[10px]">Click "Backup Now" to create your first database backup.</span>
                    </div>
                  </td>
                </tr>
              ) : (
                backups.map((backup) => (
                  <tr key={backup.filename} className="border-b border-outline-variant hover:bg-surface-container-low/50 dark:hover:bg-surface-container-high/20 transition-colors">
                    <td className="px-6 py-4 font-medium">
                      <span className="px-2.5 py-1 bg-surface-container border border-outline-variant rounded font-data-mono text-xs inline-block">
                        {backup.date_time}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`px-2 py-0.5 rounded font-bold text-[10px] tracking-wider uppercase border inline-block ${
                        backup.backup_type === "Manual"
                          ? "bg-blue-50 dark:bg-blue-950/20 text-[#0B1E43] dark:text-[#7f9cf8] border-blue-200 dark:border-blue-900/30"
                          : "bg-surface-container text-secondary border-outline-variant"
                      }`}>
                        {backup.backup_type}
                      </span>
                    </td>
                    <td className="px-6 py-4 font-medium text-secondary">{backup.file_size}</td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex gap-2 justify-end">
                        <button
                          onClick={() => {
                            setIsRestoreConfirmClosing(false);
                            setConfirmRestoreFilename(backup.filename);
                          }}
                          disabled={restoringFilename !== null || isBackingUp || deletingFilename !== null}
                          className="btn-secondary py-1.5 px-4 text-xs"
                        >
                          <span className="material-symbols-outlined text-sm">settings_backup_restore</span>
                          <span>{restoringFilename === backup.filename ? "Restoring..." : "Restore"}</span>
                        </button>
                        <button
                          onClick={() => {
                            setIsDeleteConfirmClosing(false);
                            setConfirmDeleteFilename(backup.filename);
                          }}
                          disabled={restoringFilename !== null || isBackingUp || deletingFilename !== null}
                          className="btn-secondary border-red-500/20 text-[#ba1a1a] hover:bg-red-50/50 dark:hover:bg-red-950/10 py-1.5 px-3 text-xs"
                          title="Delete backup"
                        >
                          <span className="material-symbols-outlined text-sm">delete</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Backup Settings Card */}
      <div className="bg-surface dark:bg-surface-container border border-outline-variant rounded-xl shadow-sm flex flex-col overflow-hidden">
        <div className="p-5 border-b border-outline-variant flex items-center gap-2 bg-surface-container-low dark:bg-surface-container-high/40">
          <span className="material-symbols-outlined text-[#002F87] dark:text-[#7f9cf8]" style={{ fontSize: '20px' }}>settings</span>
          <h3 className="section-header-h2 mb-0">
            Backup Settings
          </h3>
        </div>

        <div className="p-6 space-y-6">
          {/* Toggle Block */}
          <div className="flex justify-between items-center">
            <div>
              <h4 className="font-bold text-on-surface text-sm">Automatic Backups</h4>
              <p className="text-secondary text-xs mt-0.5">Run scheduled backups while the app is open. Manual backups are kept until you delete them. The 5 newest safety backups (made before an import, restore or reset) are kept.</p>
            </div>
            <div>
              <button
                aria-label="Automatic backups"
                aria-pressed={autoBackup}
                disabled={settingsBusy || isLoading}
                onClick={handleToggleAuto}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-500 ease-in-out focus:outline-none ${
                  autoBackup ? "bg-primary" : "bg-[#c4c6d4]"
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-500 ease-in-out ${
                    autoBackup ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="h-[2px] bg-outline-variant" />

          {/* Side-by-side Frequency and Retention Policy */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Frequency Block */}
            <div className="flex flex-col gap-2">
              <label className="font-bold text-on-surface text-xs">Frequency</label>
              <div className="relative w-full">
                <select
                  aria-label="Backup frequency"
                  disabled={settingsBusy || isLoading}
                  value={frequency}
                  onChange={handleFrequencyChange}
                  className="w-full appearance-none bg-surface dark:bg-surface-container border border-outline-variant rounded-lg pl-3 pr-10 py-2 font-body-md text-sm text-on-surface cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
                >
                  <option value="On New Record">On New Record</option>
                  <option value="Daily">Daily</option>
                  <option value="Weekly">Weekly</option>
                  <option value="Monthly">Monthly</option>
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-secondary">
                  <span className="material-symbols-outlined text-sm">expand_more</span>
                </div>
              </div>
            </div>

            {/* Retention Block */}
            <div className="flex flex-col gap-2">
              <label className="font-bold text-on-surface text-xs">Retention Policy</label>
              <div className="flex items-center gap-3 h-full">
                <span className="text-secondary text-sm">Keep last</span>
                <input
                  aria-label="Automatic backups to retain"
                  disabled={settingsBusy || isLoading}
                  onBlur={() => void savePolicy({ retention: Number(retention) })}
                  type="number"
                  min="1"
                  max="50"
                  value={retention}
                  onChange={handleRetentionChange}
                  className="w-16 bg-surface dark:bg-surface-container border border-outline-variant rounded-lg px-2.5 py-1.5 text-center text-sm font-bold text-on-surface focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
                />
                <span className="text-secondary text-sm font-medium">automatic backups</span>
              </div>
            </div>
          </div>

          <div className="h-[2px] bg-outline-variant" />

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <h4 className="font-bold text-on-surface text-sm">Second copy</h4>
              <p className="text-secondary text-xs mt-0.5">
                Backups are stored on this computer, so they are lost if it breaks or is stolen. Choose a USB drive or a private cloud folder to keep another copy. The copies contain student records.
              </p>
              <p className="mt-1.5 break-all text-xs font-bold text-on-surface">{copyFolder ?? "No second folder chosen"}</p>
            </div>
            <div className="flex gap-2">
              {copyFolder && <button type="button" className="btn-secondary" disabled={settingsBusy || isLoading} onClick={() => void savePolicy({ copyFolder: null })}>Stop copying</button>}
              <button type="button" className="btn-secondary" disabled={settingsBusy || isLoading} onClick={() => void handleChooseCopyFolder()}>Choose folder</button>
            </div>
          </div>
        </div>
      </div>

      {/* Restore Confirmation Dialog Modal */}
      {confirmRestoreFilename && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div
            className={`absolute inset-0 bg-black/60 backdrop-blur-sm ${
              isRestoreConfirmClosing ? "modal-backdrop-exit" : "modal-backdrop-enter"
            }`}
            onClick={() => closeRestoreConfirm()}
          />
          <div role="dialog" aria-modal="true" tabIndex={-1} className={`bg-surface dark:bg-surface-container border border-outline-variant max-w-md w-full rounded-2xl p-6 shadow-2xl flex flex-col gap-4 text-center z-10 ${
            isRestoreConfirmClosing ? "modal-panel-exit" : "modal-panel-enter"
          }`}>
            <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-950/20 text-[#ba1a1a] flex items-center justify-center mx-auto">
              <span className="material-symbols-outlined text-2xl font-bold">warning</span>
            </div>
            <div>
              <h3 className="text-lg font-bold text-on-surface">Confirm Restore</h3>
              <p className="text-xs text-secondary mt-1.5 leading-relaxed">
                WARNING: Restoring will overwrite the current database with the backup file{" "}
                <strong className="text-on-surface font-semibold">{confirmRestoreFilename}</strong>. 
                A separate safety backup of the current database will be saved before replacement. The restored view will contain records from the selected backup. Do you want to proceed?
              </p>
            </div>
            <div className="flex gap-3 mt-2">
              <button
                type="button"
                onClick={() => closeRestoreConfirm()}
                className="btn-secondary flex-1"
              >
                <span className="material-symbols-outlined text-sm">close</span>
                <span>Cancel</span>
              </button>
              <button
                type="button"
                onClick={() => closeRestoreConfirm(() => handleRestore(confirmRestoreFilename))}
                className="btn-primary bg-error hover:bg-red-700 flex-1"
              >
                <span className="material-symbols-outlined text-sm">settings_backup_restore</span>
                <span>Proceed & Restore</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Delete Confirmation Dialog Modal */}
      {confirmDeleteFilename && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div
            className={`absolute inset-0 bg-black/60 backdrop-blur-sm ${
              isDeleteConfirmClosing ? "modal-backdrop-exit" : "modal-backdrop-enter"
            }`}
            onClick={() => closeDeleteConfirm()}
          />
          <div role="dialog" aria-modal="true" tabIndex={-1} className={`bg-surface dark:bg-surface-container border border-outline-variant max-w-md w-full rounded-2xl p-6 shadow-2xl flex flex-col gap-4 text-center z-10 ${
            isDeleteConfirmClosing ? "modal-panel-exit" : "modal-panel-enter"
          }`}>
            <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-950/20 text-[#ba1a1a] flex items-center justify-center mx-auto">
              <span className="material-symbols-outlined text-2xl font-bold">delete_forever</span>
            </div>
            <div>
              <h3 className="text-lg font-bold text-on-surface">Delete Backup</h3>
              <p className="text-xs text-secondary mt-1.5 leading-relaxed">
                Are you sure you want to delete the backup file{" "}
                <strong className="text-on-surface font-semibold">{confirmDeleteFilename}</strong>? 
                This action is permanent and cannot be undone.
              </p>
            </div>
            <div className="flex gap-3 mt-2">
              <button
                type="button"
                onClick={() => closeDeleteConfirm()}
                className="btn-secondary flex-1"
              >
                <span className="material-symbols-outlined text-sm">close</span>
                <span>Cancel</span>
              </button>
              <button
                type="button"
                onClick={() => closeDeleteConfirm(() => handleDelete(confirmDeleteFilename))}
                className="btn-primary bg-error hover:bg-red-700 flex-1"
              >
                <span className="material-symbols-outlined text-sm">delete</span>
                <span>Delete Backup</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
