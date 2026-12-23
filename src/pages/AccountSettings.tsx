import { FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { save, open } from "@tauri-apps/plugin-dialog";
import { useDarkMode } from "../hooks/useDarkMode";
import Backup from "./Backup";
import RecoveryCodeCard from "../components/RecoveryCodeCard";
import { useAppUpdate } from "../context/UpdateContext";
import { showError, showFriendlyError, confirmDialog } from "../components/AppDialogs";
import { clearCachedCaseData } from "../utils/appStorage";
import { describeGeminiFailure, geminiEndpoint, geminiHttpError } from "../utils/gemini";

const SMTP_GUIDANCE = "Check the Gmail address, use the 16-character Gmail App Password (not the normal Gmail password), confirm the computer is online, then try again.";

const cleanPin = (value: string) => value.replace(/\D/g, "").slice(0, 6);
const validatePin = (value: string) => /^\d{6}$/.test(value);
type ToastType = "success" | "error";
const RECOVERY_EMAIL_UNLOCK_KEY = "recovery_email_unlocked";

const maskEmail = (value: string) => {
  if (!value.trim()) return "Not configured";
  const [, domain = "gmail.com"] = value.split("@");
  return `*****@${domain || "gmail.com"}`;
};

export default function AccountSettings() {
  const { isDark, toggleDarkMode } = useDarkMode();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentTabParam = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState<"profile" | "backup">(
    currentTabParam === "backup" ? "backup" : "profile"
  );

  useEffect(() => {
    if (currentTabParam === "backup") {
      setActiveTab("backup");
    } else {
      setActiveTab("profile");
    }
  }, [currentTabParam]);

  const handleTabChange = (tab: "profile" | "backup") => {
    setActiveTab(tab);
    if (tab === "backup") {
      setSearchParams({ tab: "backup" });
    } else {
      setSearchParams({});
    }
  };
  const [smtpSender, setSmtpSender] = useState("");
  const [smtpSecret, setSmtpSecret] = useState("");
  const [smtpRecipient, setSmtpRecipient] = useState("");
  const [smtpPin, setSmtpPin] = useState("");
  const [smtpTested, setSmtpTested] = useState("");
  const [smtpReceived, setSmtpReceived] = useState(false);
  const [smtpBusy, setSmtpBusy] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [recoveryEmailBeforeEdit, setRecoveryEmailBeforeEdit] = useState("");
  const [showCurrentPin, setShowCurrentPin] = useState(false);
  const [showNewPin, setShowNewPin] = useState(false);
  const [showConfirmPin, setShowConfirmPin] = useState(false);
  const [isPinEditing, setIsPinEditing] = useState(false);
  const [isPinChangeOtpOpen, setIsPinChangeOtpOpen] = useState(false);
  const [pinChangeOtp, setPinChangeOtp] = useState("");
  const pinChangeOtpSending = false;
  const [pinChangeOtpVerifying, setPinChangeOtpVerifying] = useState(false);
  const [showRecoveryEmail, setShowRecoveryEmail] = useState(false);
  const [isRecoveryEditing, setIsRecoveryEditing] = useState(false);
  const [isRecoveryUnlocked, setIsRecoveryUnlocked] = useState(
    () => false
  );
  const [isRecoveryOtpOpen, setIsRecoveryOtpOpen] = useState(false);
  const [recoveryOtp, setRecoveryOtp] = useState("");
  const [recoveryOtpSending, setRecoveryOtpSending] = useState(false);
  const [recoveryOtpVerifying, setRecoveryOtpVerifying] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [toast, setToast] = useState<{ type: ToastType; message: string } | null>(null);
  const [isToastVisible, setIsToastVisible] = useState(false);
  const toastTimerRef = useRef<number | null>(null);

  const { currentVersion, checkForUpdates, isChecking: isCheckingUpdates, hasUpdate, updateInfo, lastChecked } = useAppUpdate();

  const [pinVerificationAction, setPinVerificationAction] = useState<"export" | "import" | null>(null);
  const [verificationPin, setVerificationPin] = useState("");
  const [showVerificationPin, setShowVerificationPin] = useState(false);
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [isVerificationModalClosing, setIsVerificationModalClosing] = useState(false);

  // Reset Application Data State
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [isResetModalClosing, setIsResetModalClosing] = useState(false);
  const [resetPin, setResetPin] = useState("");
  const [showResetPin, setShowResetPin] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [isResetting, setIsResetting] = useState(false);

  // Gemini AI State
  const [aiPrivateDetails, setAiPrivateDetails] = useState(false);
  const [recoveryCodeDate, setRecoveryCodeDate] = useState<string | null>(null);
  const [recoveryCodePin, setRecoveryCodePin] = useState("");
  const [recoveryCodeBusy, setRecoveryCodeBusy] = useState(false);
  const [newRecoveryCode, setNewRecoveryCode] = useState<string | null>(null);
  const [geminiKey, setGeminiKey] = useState("");
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [isSavingGeminiKey, setIsSavingGeminiKey] = useState(false);
  const [isTestingGemini, setIsTestingGemini] = useState(false);
  const [geminiStatus, setGeminiStatus] = useState<"not_configured" | "connected" | "invalid">("not_configured");

  const handleOpenVerification = (action: "export" | "import") => {
    setPinVerificationAction(action);
    setVerificationPin("");
    setIsVerificationModalClosing(false);
  };

  const handleCloseVerification = () => {
    setIsVerificationModalClosing(true);
    window.setTimeout(() => {
      setPinVerificationAction(null);
      setIsVerificationModalClosing(false);
    }, 200);
  };

  const handleOpenResetModal = () => {
    setResetPin("");
    setShowResetPin(false);
    setResetConfirmText("");
    setIsResetModalClosing(false);
    setIsResetModalOpen(true);
  };

  const handleCloseResetModal = () => {
    setIsResetModalClosing(true);
    window.setTimeout(() => {
      setIsResetModalOpen(false);
      setIsResetModalClosing(false);
      setResetPin("");
      setResetConfirmText("");
    }, 200);
  };

  const handleExecuteReset = async (e: FormEvent) => {
    e.preventDefault();
    if (!validatePin(resetPin)) {
      showToast("error", "PIN must be exactly 6 digits.");
      return;
    }
    if (resetConfirmText.trim().toUpperCase() !== "RESET") {
      showToast("error", "Please type RESET to confirm data deletion.");
      return;
    }

    setIsResetting(true);
    try {
      await invoke("reset_application_data", { pin: resetPin });
      clearCachedCaseData();
      handleCloseResetModal();
      showToast("success", "Case records and AI history cleared. A safety backup is retained; emails and PIN are preserved.");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/incorrect pin/i.test(message)) {
        showToast("error", "Incorrect PIN. No data was deleted.");
      } else {
        showError(err, {
          title: "Couldn't reset application data",
          message: "The reset did not complete. Your records were not deleted.",
          guidance: "Try again. If it keeps failing, create a manual backup first and contact school IT support.",
        });
      }
    } finally {
      setIsResetting(false);
    }
  };



  const handleVerifyAndExecute = async (e: FormEvent) => {
    e.preventDefault();
    if (!validatePin(verificationPin)) {
      showToast("error", "PIN must be exactly 6 digits.");
      return;
    }

    setVerificationBusy(true);
    try {
      const isValid = await invoke<boolean>("verify_pin", { pin: verificationPin });
      if (!isValid) {
        showToast("error", "Incorrect PIN.");
        setVerificationPin("");
        return;
      }

      handleCloseVerification();

      if (pinVerificationAction === "export") {
        await executeExport();
      } else if (pinVerificationAction === "import") {
        await executeImport();
      }
    } catch (err) {
      showError(err, { title: "Couldn't verify your PIN", message: "Your PIN could not be checked." });
    } finally {
      setVerificationBusy(false);
    }
  };

  const executeExport = async () => {
    try {
      const targetPath = await save({
        filters: [{ name: "Database", extensions: ["db"] }],
        defaultPath: "guidance_backup.db"
      });
      if (!targetPath) return;

      await invoke("export_db_file", { destPath: targetPath });
      showToast("success", "Database exported successfully for migration.");
    } catch (err) {
      showError(err, {
        title: "Couldn't export the database",
        message: "The database copy could not be written to the selected location.",
        guidance: "Choose a different folder (for example Documents) and try again. Your current data is unchanged.",
      });
    }
  };

  const executeImport = async () => {
    try {
      const selectedPath = await open({
        multiple: false,
        filters: [{ name: "Database", extensions: ["db"] }]
      });
      if (!selectedPath) return;

      const confirmImport = await confirmDialog({
        title: "Replace the current database?",
        message: "Importing this file will replace every case record and setting in the app with the contents of the selected database. A safety backup of the current database is created first so it can be restored from Settings → Backup.",
        detail: "You will be signed out and must sign in with the PIN from the imported database.",
        confirmLabel: "Import and Replace",
        tone: "danger",
        icon: "upload_file",
      });
      if (!confirmImport) return;

      await invoke("import_db_file", { srcPath: selectedPath });
      clearCachedCaseData();
      showToast("success", "Database imported successfully! The app will now reload.");
      window.setTimeout(() => {
        window.location.reload();
      }, 1500);
    } catch (err) {
      showError(err, {
        title: "Couldn't import the database",
        message: "The selected file could not be imported. Your current data has not changed.",
        guidance: "Choose a database file exported from this app (.db) or a backup snapshot, and make sure it is not damaged.",
      });
    }
  };

  const showToast = (type: ToastType, message: string) => {
    setToast({ type, message });
    setIsToastVisible(false);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    window.requestAnimationFrame(() => setIsToastVisible(true));
    toastTimerRef.current = window.setTimeout(() => {
      setIsToastVisible(false);
      window.setTimeout(() => setToast(null), 1000);
    }, 2800);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    invoke<string>("get_recovery_email")
      .then((email) => {
        setRecoveryEmail(email);
        setRecoveryEmailBeforeEdit(email);
      })
      .catch((err) => showError(err, { title: "Couldn't load the recovery email", message: "The saved recovery email could not be read." }));

    invoke<string>("get_gemini_api_key")
      .then((key) => {
        setGeminiKey(key || "");
        if (key) {
          setGeminiStatus("connected"); // A saved key was verified when it was saved.
        }
      })
      .catch((err) => showError(err, { title: "Couldn't load the Gemini API key", message: "The saved Guidance AI key could not be read." }));
  }, []);

  const handleSaveGeminiKey = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedKey = geminiKey.trim();
    setIsSavingGeminiKey(true);

    if (!trimmedKey) {
      try {
        await invoke("set_gemini_api_key", { apiKey: "" });
        setGeminiStatus("not_configured");
        showToast("success", "Gemini API key cleared.");
      } catch (err) {
        showError(err, { title: "Couldn't clear the API key", message: "The Gemini API key could not be removed." });
      } finally {
        setIsSavingGeminiKey(false);
      }
      return;
    }

    try {
      const response = await fetch(
        geminiEndpoint(trimmedKey, "generateContent"),
        {
          signal: AbortSignal.timeout(20_000),
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "Ping" }] }],
          }),
        }
      );

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        const failure = geminiHttpError(response.status, errText, "Couldn't verify the API key");
        if (failure.isKeyProblem) setGeminiStatus("invalid");
        showFriendlyError({
          ...failure.friendly,
          guidance: failure.isKeyProblem
            ? "Copy the full key again from Google AI Studio (aistudio.google.com → API keys) and paste it here. The key was not saved."
            : `${failure.friendly.guidance} The key was not saved.`,
        });
        setIsSavingGeminiKey(false);
        return;
      }
    } catch (err) {
      // Offline/timeouts say nothing about the key itself, so keep the current status.
      showFriendlyError({ ...describeGeminiFailure(err, "Couldn't verify the API key"), guidance: "Check the internet connection and try again. The key was not saved." });
      setIsSavingGeminiKey(false);
      return;
    }

    try {
      await invoke("set_gemini_api_key", { apiKey: trimmedKey });
      setGeminiStatus("connected");
      showToast("success", "Gemini API key verified and saved successfully!");
    } catch (err) {
      showError(err, { title: "Couldn't save the API key", message: "The key was verified but could not be saved to the database." });
    } finally {
      setIsSavingGeminiKey(false);
    }
  };

  const handleTestGeminiConnection = async () => {
    if (!geminiKey.trim()) return;
    setIsTestingGemini(true);
    try {
      const response = await fetch(
        geminiEndpoint(geminiKey, "generateContent"),
        {
          signal: AbortSignal.timeout(20_000),
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "Hello" }] }],
          }),
        }
      );

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        const failure = geminiHttpError(response.status, errText, "Gemini connection test failed");
        if (failure.isKeyProblem) setGeminiStatus("invalid");
        showFriendlyError(failure.friendly, { onRetry: () => { void handleTestGeminiConnection(); } });
        return;
      }

      setGeminiStatus("connected");
      showToast("success", "Connection to Gemini API successful!");
    } catch (err) {
      showFriendlyError(describeGeminiFailure(err, "Gemini connection test failed"), { onRetry: () => { void handleTestGeminiConnection(); } });
    } finally {
      setIsTestingGemini(false);
    }
  };

  const handleChangePin = async (e: FormEvent) => {
    e.preventDefault();
    if (!validatePin(currentPin) || !validatePin(newPin)) {
      showToast("error", "PINs must be exactly 6 digits.");
      return;
    }
    if (newPin !== confirmPin) {
      showToast("error", "The new PINs do not match.");
      return;
    }

    setPinBusy(true);
    try {
      await invoke("change_pin", { currentPin, newPin });
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      setIsPinEditing(false);
      showToast("success", "PIN changed successfully.");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/current pin is incorrect/i.test(message)) showToast("error", "Current PIN is incorrect.");
      else showError(err, { title: "Couldn't change the PIN", message: "Your PIN was not changed." });
    } finally {
      setPinBusy(false);
    }
  };

  useEffect(() => {
    invoke<string | null>("get_recovery_code_date").then(setRecoveryCodeDate)
      .catch((err) => showError(err, { title: "Couldn't check the recovery code", message: "The recovery code status could not be read." }));
    invoke<boolean>("get_ai_private_details").then(setAiPrivateDetails)
      .catch((err) => showError(err, { title: "Couldn't load the AI privacy setting", message: "The Guidance AI privacy setting could not be read." }));
  }, []);

  const handleCreateRecoveryCode = async (e: FormEvent) => {
    e.preventDefault();
    setRecoveryCodeBusy(true);
    try {
      setNewRecoveryCode(await invoke<string>("create_recovery_code", { pin: recoveryCodePin }));
      setRecoveryCodeDate(new Date().toISOString());
    } catch (err) {
      if (/current pin is incorrect/i.test(String(err))) showToast("error", "Current PIN is incorrect.");
      else showError(err, { title: "Couldn't create a recovery code", message: "Your previous recovery code still works." });
    } finally {
      setRecoveryCodePin("");
      setRecoveryCodeBusy(false);
    }
  };

  const handleAiPrivateDetails = async (allowed: boolean) => {
    if (allowed && !(await confirmDialog({
      title: "Share names and notes with Google?",
      message: "Guidance AI will be able to send student names, advisers, case descriptions and update history to Google Gemini when you ask a question.",
      detail: "Follow the school's data privacy rules before turning this on.",
      confirmLabel: "Allow",
    }))) return;
    try {
      await invoke("set_ai_private_details", { allowed });
      setAiPrivateDetails(allowed);
      showToast("success", allowed ? "Guidance AI can now read names and notes." : "Guidance AI can no longer read names and notes.");
    } catch (err) {
      showError(err, { title: "Couldn't change the AI privacy setting", message: "The setting was not changed." });
    }
  };

  const handlePinEdit = async () => { setIsPinEditing(true); };

  const handleVerifyPinChangeOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!validatePin(pinChangeOtp)) {
      showToast("error", "Enter the 6-digit verification code.");
      return;
    }

    setPinChangeOtpVerifying(true);
    try {
      const isValid = await invoke<boolean>("verify_pin_change_otp", { code: pinChangeOtp });
      if (!isValid) {
        showToast("error", "Incorrect verification code.");
        return;
      }

      setIsPinEditing(true);
      setIsPinChangeOtpOpen(false);
      setPinChangeOtp("");
      showToast("success", "Email verified. You can now change the PIN.");
    } catch (err) {
      showError(err, { title: "Couldn't verify the code", message: "The verification code could not be checked.", guidance: "Request a new code and enter it within 10 minutes." });
    } finally {
      setPinChangeOtpVerifying(false);
    }
  };

  const handleUpdateRecoveryEmail = async (e: FormEvent) => {
    e.preventDefault();
    if (!recoveryEmail.trim()) {
      showToast("error", "Recovery email cannot be empty.");
      return;
    }

    setEmailBusy(true);
    try {
      await invoke("update_recovery_email", {
        recoveryEmail: recoveryEmail.trim(),
      });
      setRecoveryEmail(recoveryEmail.trim());
      setRecoveryEmailBeforeEdit(recoveryEmail.trim());
      setIsRecoveryEditing(false);
      setShowRecoveryEmail(false);
      setIsRecoveryUnlocked(false);
      sessionStorage.removeItem(RECOVERY_EMAIL_UNLOCK_KEY);
      showToast("success", "Recovery email settings updated.");
    } catch (err) {
      showError(err, { title: "Couldn't update the recovery email", message: "The recovery email was not changed.", guidance: "Check the address. If your verification expired, verify a new code and try again." });
    } finally {
      setEmailBusy(false);
    }
  };

  const handleRecoveryVisibility = async (forceNewCode = false) => {
    if (isRecoveryUnlocked && !forceNewCode) {
      setShowRecoveryEmail((value) => !value);
      return;
    }

    setRecoveryOtpSending(true);
    try {
      await invoke("request_recovery_email_otp");
      setRecoveryOtp("");
      setIsRecoveryOtpOpen(true);
      showToast("success", "A verification code was sent to the recovery email.");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("Please wait")) {
        // A code was sent less than a minute ago; let the user enter it.
        setRecoveryOtp("");
        setIsRecoveryOtpOpen(true);
        showToast("error", "A code was sent recently. Enter it, or wait a minute before requesting another.");
      } else {
        showError(err, { title: "Couldn't send the verification code", message: "The verification email could not be sent.", guidance: SMTP_GUIDANCE });
      }
    } finally {
      setRecoveryOtpSending(false);
    }
  };

  const handleVerifyRecoveryOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!validatePin(recoveryOtp)) {
      showToast("error", "Enter the 6-digit verification code.");
      return;
    }

    setRecoveryOtpVerifying(true);
    try {
      const isValid = await invoke<boolean>("verify_recovery_email_otp", { code: recoveryOtp });
      if (!isValid) {
        showToast("error", "Incorrect verification code.");
        return;
      }

      sessionStorage.setItem(RECOVERY_EMAIL_UNLOCK_KEY, "true");
      setIsRecoveryUnlocked(true);
      setShowRecoveryEmail(true);
      setIsRecoveryOtpOpen(false);
      setRecoveryOtp("");
      showToast("success", "Recovery email verified. Complete any changes before the code expires.");
    } catch (err) {
      showError(err, { title: "Couldn't verify the code", message: "The verification code could not be checked.", guidance: "Request a new code and enter it within 10 minutes." });
    } finally {
      setRecoveryOtpVerifying(false);
    }
  };

  const smtpSignature = JSON.stringify([smtpSender.trim(), smtpSecret.replace(/\s/g, ""), smtpRecipient.trim()]);
  const testRecoveryDelivery = async () => {
    setSmtpBusy(true); setSmtpReceived(false);
    try { await invoke("test_smtp", { smtpEmail: smtpSender.trim(), smtpPassword: smtpSecret.replace(/\s/g, ""), recoveryEmail: smtpRecipient.trim() }); setSmtpTested(smtpSignature); showToast("success", "Test sent. Check the recovery inbox before saving."); }
    catch (error) { setSmtpTested(""); showError(error, { title: "Couldn't send the test email", message: "The test email could not be sent with these settings.", guidance: SMTP_GUIDANCE }); }
    finally { setSmtpBusy(false); }
  };
  const saveRecoveryDelivery = async (event: FormEvent) => {
    event.preventDefault();
    if (smtpTested !== smtpSignature || !smtpReceived) { showToast("error", "Send a test and confirm receipt at the current recovery address first."); return; }
    setSmtpBusy(true);
    try { await invoke("update_smtp_config", { smtpEmail: smtpSender.trim(), smtpPassword: smtpSecret.replace(/\s/g, ""), recoveryEmail: smtpRecipient.trim(), pin: smtpPin }); setRecoveryEmail(smtpRecipient.trim()); setRecoveryEmailBeforeEdit(smtpRecipient.trim()); setSmtpPin(""); setSmtpSecret(""); setSmtpTested(""); setSmtpReceived(false); showToast("success", "Recovery email delivery settings saved."); }
    catch (error) {
      const message = String(error);
      if (/current pin|recovery-email code/i.test(message)) showToast("error", "Enter your current PIN to save these settings.");
      else showError(error, { title: "Couldn't save email delivery settings", message: "The recovery email delivery settings were not saved.", guidance: SMTP_GUIDANCE });
    }
    finally { setSmtpBusy(false); }
  };
  const inputClass = "w-full h-10 bg-surface dark:bg-surface-container border border-outline-variant rounded-lg px-3 py-0 text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent";
  const pinClass = `${inputClass} font-data-mono tracking-[0.35em] text-center`;
  const secretInputClass = `${inputClass} pr-11`;
  const secretPinClass = `${pinClass} pl-11 pr-11`;

  const renderSecretInput = (
    value: string,
    onChange: (value: string) => void,
    isVisible: boolean,
    onToggle: () => void,
    options: {
      className?: string;
      inputMode?: "numeric" | "text";
      placeholder?: string;
      cleanValue?: (value: string) => string;
    } = {}
  ) => (
    <div className="relative">
      <input
        type={isVisible ? "text" : "password"}
        inputMode={options.inputMode}
        value={value}
        onChange={(e) => onChange(options.cleanValue ? options.cleanValue(e.target.value) : e.target.value)}
        className={options.className ?? secretInputClass}
        placeholder={options.placeholder}
      />
      <button
        type="button"
        onClick={onToggle}
        aria-label={isVisible ? "Hide value" : "Show value"}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-secondary hover:text-primary transition-colors"
      >
        <span className="material-symbols-outlined text-[20px]">
          {isVisible ? "visibility" : "visibility_off"}
        </span>
      </button>
    </div>
  );

  return (
    <div className="flex flex-col gap-6 animate-fade-in pb-12">
      {toast && createPortal(
        <div role="status" aria-live="polite" className={`app-toast fixed bottom-5 right-5 z-[99999999] flex items-start gap-2 rounded-xl px-4 py-3 shadow-xl transition-[transform,opacity] duration-1000 ease-out ${
          toast.type === "success"
            ? "border border-primary/30 bg-[#EEF2FC] dark:bg-[#1A233D] text-[#002F87] dark:text-[#b4c5ff]"
            : "border border-error/30 bg-error-container text-on-error-container"
        } ${isToastVisible ? "case-toast-x-enter" : "case-toast-x-exit"}`}>
          <span className={`material-symbols-outlined ${toast.type === "success" ? "text-primary dark:text-[#b4c5ff]" : "text-error"}`} style={{ fontSize: 18 }}>
            {toast.type === "success" ? "info" : "error"}
          </span>
          <p className="text-xs font-bold">{toast.message}</p>
        </div>,
        document.body
      )}

      <h1 className="page-header-h1 m-0 mb-4 shrink-0">Settings</h1>

      {/* Sub-tabs inside Settings */}
      <div className="flex items-center gap-2 border-b border-outline-variant pb-3 mb-1">
        <button
          type="button"
          onClick={() => handleTabChange("profile")}
          className={`flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-sm font-bold transition-all duration-200 cursor-pointer ${
            activeTab === "profile"
              ? "bg-primary text-on-primary shadow-sm"
              : "text-secondary hover:text-on-surface hover:bg-surface-container-high"
          }`}
        >
          <span className="material-symbols-outlined text-[20px]">tune</span>
          <span>General Settings</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange("backup")}
          className={`flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-sm font-bold transition-all duration-200 cursor-pointer ${
            activeTab === "backup"
              ? "bg-primary text-on-primary shadow-sm"
              : "text-secondary hover:text-on-surface hover:bg-surface-container-high"
          }`}
        >
          <span className="material-symbols-outlined text-[20px]">backup</span>
          <span>Backup & Recovery</span>
        </button>
      </div>

      {activeTab === "backup" ? (
        <Backup />
      ) : (
        <>
      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <h2 className="micro-label">Account</h2>
          <div className="h-px flex-1 bg-outline-variant" />
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
      <div className="h-full bg-surface dark:bg-surface-container border border-outline-variant rounded-xl shadow-sm overflow-hidden">
        <div className="p-5 border-b border-outline-variant bg-surface-container-low dark:bg-surface-container-high/40">
          <h3 className="section-header-h2 mb-0">
            Change PIN
          </h3>
          <p className="text-xs text-secondary mt-1">Use this for normal PIN changes when you still know the current PIN.</p>
        </div>
        <form onSubmit={handleChangePin} className="p-6 grid grid-cols-1 gap-4">
          {!isPinEditing ? (
            <button
              type="button"
              onClick={() => void handlePinEdit()}
              disabled={pinChangeOtpSending}
              className="btn-primary w-fit justify-self-center animate-none"
            >
              {pinChangeOtpSending ? (
                <span className="material-symbols-outlined animate-spin text-[20px]">progress_activity</span>
              ) : (
                <span className="material-symbols-outlined text-[20px]">lock_reset</span>
              )}
              <span>{pinChangeOtpSending ? "Sending code..." : "Change PIN"}</span>
            </button>
          ) : (
            <>
              <div>
                <label className="block text-[10px] font-bold text-secondary uppercase tracking-wider mb-1.5">Current PIN</label>
                {renderSecretInput(currentPin, setCurrentPin, showCurrentPin, () => setShowCurrentPin((value) => !value), {
                  className: secretPinClass,
                  inputMode: "numeric",
                  placeholder: "000000",
                  cleanValue: cleanPin,
                })}
              </div>
              <div>
                <label className="block text-[10px] font-bold text-secondary uppercase tracking-wider mb-1.5">New PIN</label>
                {renderSecretInput(newPin, setNewPin, showNewPin, () => setShowNewPin((value) => !value), {
                  className: secretPinClass,
                  inputMode: "numeric",
                  placeholder: "000000",
                  cleanValue: cleanPin,
                })}
              </div>
              <div>
                <label className="block text-[10px] font-bold text-secondary uppercase tracking-wider mb-1.5">Confirm New PIN</label>
                {renderSecretInput(confirmPin, setConfirmPin, showConfirmPin, () => setShowConfirmPin((value) => !value), {
                  className: secretPinClass,
                  inputMode: "numeric",
                  placeholder: "000000",
                  cleanValue: cleanPin,
                })}
              </div>
              <div className="flex justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsPinEditing(false);
                    setCurrentPin("");
                    setNewPin("");
                    setConfirmPin("");
                  }}
                  className="btn-secondary"
                >
                  <span className="material-symbols-outlined text-sm">close</span>
                  <span>Cancel</span>
                </button>
                <button
                  type="submit"
                  disabled={pinBusy}
                  className="btn-primary"
                >
                  {pinBusy ? (
                    <span className="material-symbols-outlined animate-spin text-[20px]">progress_activity</span>
                  ) : (
                    <span className="material-symbols-outlined text-[20px]">save</span>
                  )}
                  <span>{pinBusy ? "Saving..." : "Save New PIN"}</span>
                </button>
              </div>
            </>
          )}
        </form>
      </div>

      <div className="h-full bg-surface dark:bg-surface-container border border-outline-variant rounded-xl shadow-sm overflow-hidden">
        <div className="p-5 border-b border-outline-variant bg-surface-container-low dark:bg-surface-container-high/40">
          <h3 className="section-header-h2 mb-0">
            Recovery Email
          </h3>
          <p className="text-xs text-secondary mt-1">This is where PIN reset codes are sent.</p>
        </div>
        <form onSubmit={handleUpdateRecoveryEmail} className="p-6 grid grid-cols-1 gap-4">
          <div className="max-w-xl">
            <label className="block text-[10px] font-bold text-secondary uppercase tracking-wider mb-1.5">Recovery Email</label>
            <div className="grid grid-cols-[minmax(0,1fr)_2.5rem_2.5rem] gap-2">
              <div className="relative min-w-0">
                <input
                  type={isRecoveryEditing && !showRecoveryEmail ? "password" : isRecoveryEditing ? "email" : "text"}
                  value={isRecoveryEditing ? recoveryEmail : showRecoveryEmail ? recoveryEmail : maskEmail(recoveryEmail)}
                  onChange={(e) => setRecoveryEmail(e.target.value)}
                  disabled={!isRecoveryEditing}
                  className={`${inputClass} pr-11 disabled:opacity-100 disabled:cursor-default`}
                  placeholder="Where reset codes are sent"
                />
                <button
                  type="button"
                  onClick={() => handleRecoveryVisibility()}
                  disabled={recoveryOtpSending || !recoveryEmail}
                  aria-label={isRecoveryUnlocked && showRecoveryEmail ? "Hide recovery email" : "Show recovery email"}
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-secondary hover:text-primary transition-colors duration-500 disabled:opacity-60"
                >
                  <span className={`material-symbols-outlined text-[20px] ${recoveryOtpSending ? "animate-spin" : ""}`}>
                    {recoveryOtpSending ? "progress_activity" : showRecoveryEmail ? "visibility" : "visibility_off"}
                  </span>
                </button>
              </div>
              {isRecoveryUnlocked ? (
                <button
                  type={isRecoveryEditing ? "submit" : "button"}
                  onClick={isRecoveryEditing ? undefined : (event) => {
                    event.preventDefault();
                    setRecoveryEmailBeforeEdit(recoveryEmail);
                    setIsRecoveryEditing(true);
                  }}
                  disabled={emailBusy}
                  aria-label={isRecoveryEditing ? "Save recovery email" : "Edit recovery email"}
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-outline-variant transition-colors duration-500 disabled:opacity-60 ${
                    isRecoveryEditing ? "bg-primary text-on-primary" : "text-secondary hover:text-primary"
                  }`}
                >
                  <span className={`material-symbols-outlined text-[20px] ${emailBusy ? "animate-spin" : ""}`}>
                    {emailBusy ? "progress_activity" : isRecoveryEditing ? "save" : "edit"}
                  </span>
                </button>
              ) : (
                <span aria-hidden="true" className="h-10 w-10" />
              )}
              {isRecoveryEditing ? (
                <button
                  type="button"
                  onClick={() => {
                    setRecoveryEmail(recoveryEmailBeforeEdit);
                    setIsRecoveryEditing(false);
                  }}
                  aria-label="Cancel recovery email edit"
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-outline-variant text-secondary hover:text-error transition-colors duration-500"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              ) : (
                <span aria-hidden="true" className="h-10 w-10" />
              )}
            </div>
          </div>
          {isRecoveryUnlocked && <button type="button" onClick={() => handleRecoveryVisibility(true)} disabled={recoveryOtpSending} className="text-sm text-primary underline justify-self-start">Request a new verification code</button>}
        </form>
      </div>
        </div>
      </section>



      <section className="card-standard p-6">
        <h2 className="text-lg font-bold text-on-surface">Recovery code</h2>
        <p className="text-sm text-secondary my-3">
          A code on paper that lets you set a new PIN if you forget it, even without internet.{" "}
          {recoveryCodeDate
            ? `Your current code was made on ${new Date(recoveryCodeDate).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}. Making a new one replaces it.`
            : "You do not have one yet."}
        </p>
        {newRecoveryCode ? (
          <div className="max-w-md"><RecoveryCodeCard code={newRecoveryCode} onDone={() => setNewRecoveryCode(null)} /></div>
        ) : (
          <form onSubmit={handleCreateRecoveryCode} className="flex flex-wrap items-end gap-3">
            <label className="text-sm">Current 6-digit PIN<input type="password" inputMode="numeric" value={recoveryCodePin} onChange={(e) => setRecoveryCodePin(cleanPin(e.target.value))} className={inputClass} /></label>
            <button type="submit" className="btn-primary" disabled={recoveryCodeBusy || !validatePin(recoveryCodePin)}>{recoveryCodeBusy ? "Creating..." : "Make a new code"}</button>
          </form>
        )}
      </section>

      <section className="card-standard p-6">
        <h2 className="text-lg font-bold text-on-surface">Recovery email delivery</h2>
        <p className="text-sm text-secondary my-3">Configure or replace the Gmail account used to send reset codes. Enable Google 2-Step Verification and create a 16-character App Password. Use the test to verify delivery to the recovery inbox before saving.</p>
        <form onSubmit={saveRecoveryDelivery} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="text-sm">Gmail sender address<input type="email" required value={smtpSender} onChange={e => setSmtpSender(e.target.value)} className={inputClass} /></label>
          <label className="text-sm">Gmail App Password<input type="password" required autoComplete="new-password" value={smtpSecret} onChange={e => setSmtpSecret(e.target.value)} className={inputClass} /></label>
          <label className="text-sm">Recovery address<input type="email" required value={smtpRecipient} onChange={e => setSmtpRecipient(e.target.value)} className={inputClass} /></label>
          <label className="text-sm">Current 6-digit PIN<input type="password" inputMode="numeric" required value={smtpPin} onChange={e => setSmtpPin(cleanPin(e.target.value))} className={inputClass} /></label>
          <button type="button" className="btn-secondary" disabled={smtpBusy} onClick={() => void testRecoveryDelivery()}>Send test email</button>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={smtpReceived && smtpTested === smtpSignature} disabled={smtpTested !== smtpSignature || smtpBusy} onChange={e => setSmtpReceived(e.target.checked)} />I received the test email at this recovery address.</label>
          <button className="btn-primary" disabled={smtpBusy || !smtpReceived || smtpTested !== smtpSignature}>Save delivery settings</button>
        </form>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <h2 className="micro-label">Preference</h2>
          <div className="h-px flex-1 bg-outline-variant" />
        </div>
        <div className="bg-surface dark:bg-surface-container border border-outline-variant rounded-xl shadow-sm overflow-hidden">
          <div className="p-5 border-b border-outline-variant bg-surface-container-low dark:bg-surface-container-high/40">
            <h3 className="section-header-h2 mb-0">
              Appearance
            </h3>
            <p className="text-xs text-secondary mt-1">Choose the display mode used throughout the application.</p>
          </div>
          <div className="p-6 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-bold text-on-surface">Dark Mode</p>
              <p className="mt-1 text-xs text-secondary">
                {isDark ? "Dark mode is currently enabled." : "Use a darker color scheme."}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Dark mode"
              aria-checked={isDark}
              onClick={toggleDarkMode}
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-300 ${
                isDark ? "bg-primary" : "bg-outline-variant"
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute left-0 top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-300 ${
                  isDark ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <h2 className="micro-label">AI Settings</h2>
          <div className="h-px flex-1 bg-outline-variant" />
        </div>
        <div className="bg-surface dark:bg-surface-container border border-outline-variant rounded-xl shadow-sm overflow-hidden">
          <div className="p-5 border-b border-outline-variant bg-surface-container-low dark:bg-surface-container-high/40">
            <h3 className="section-header-h2 mb-0">
              Guidance AI Assistant
            </h3>
            <p className="text-xs text-secondary mt-1">
              Guidance AI uses Google Gemini, an online service. Your questions and the case data needed to answer them are sent to Google. The rest of the app works without it.
            </p>
          </div>
          <label className="flex items-start gap-3 border-b border-outline-variant p-6 text-sm text-on-surface">
            <input type="checkbox" className="mt-0.5" checked={aiPrivateDetails} onChange={(e) => void handleAiPrivateDetails(e.target.checked)} />
            <span>
              <span className="block font-bold">Let Guidance AI read student names and case notes</span>
              <span className="mt-1 block text-xs text-secondary">When this is off, only case types, statuses, sanctions, dates, grade levels and sections are shared. Anything you type in a question is always sent.</span>
            </span>
          </label>
          <form onSubmit={handleSaveGeminiKey} className="p-6 grid grid-cols-1 xl:grid-cols-2 gap-8">
            <div className="flex flex-col gap-4">
              <div>
                <label className="block text-[10px] font-bold text-secondary uppercase tracking-wider mb-1.5">Model</label>
                <input
                  type="text"
                  value="Gemini 3.1 Flash Lite"
                  disabled
                  className={`${inputClass} bg-surface-container-low dark:bg-surface-container-high/40 text-secondary cursor-not-allowed`}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-secondary uppercase tracking-wider mb-1.5">Gemini API Key</label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type={showGeminiKey ? "text" : "password"}
                      value={geminiKey}
                      onChange={(e) => setGeminiKey(e.target.value)}
                      className={secretInputClass}
                      placeholder="AIza..."
                    />
                    <button
                      type="button"
                      onClick={() => setShowGeminiKey((value) => !value)}
                      className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-secondary hover:text-primary transition-colors"
                    >
                      <span className="material-symbols-outlined text-[20px]">
                        {showGeminiKey ? "visibility" : "visibility_off"}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
              <div className="flex gap-3">
                <button
                  type="submit"
                  disabled={isSavingGeminiKey}
                  className="btn-primary"
                >
                  {isSavingGeminiKey ? (
                    <span className="material-symbols-outlined animate-spin text-[20px]">progress_activity</span>
                  ) : (
                    <span className="material-symbols-outlined text-[20px]">save</span>
                  )}
                  <span>Save Key</span>
                </button>
                <button
                  type="button"
                  onClick={handleTestGeminiConnection}
                  disabled={isTestingGemini || !geminiKey.trim()}
                  className="btn-secondary"
                >
                  {isTestingGemini ? (
                    <span className="material-symbols-outlined animate-spin text-[20px]">progress_activity</span>
                  ) : (
                    <span className="material-symbols-outlined text-[20px]">network_check</span>
                  )}
                  <span>Test Connection</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <label className="block text-[10px] font-bold text-secondary uppercase tracking-wider mb-1.5">Connection Status</label>
              <div className="flex items-center gap-3 p-4 rounded-lg border border-outline-variant bg-surface-container-lowest">
                {geminiStatus === "connected" ? (
                  <>
                    <div className="w-10 h-10 rounded-full bg-green-500/10 flex items-center justify-center text-green-600 shrink-0">
                      <span className="material-symbols-outlined">check_circle</span>
                    </div>
                    <div>
                      <p className="text-sm font-bold text-on-surface">Connected</p>
                      <p className="text-xs text-secondary mt-0.5">Ready to answer questions</p>
                    </div>
                  </>
                ) : geminiStatus === "invalid" ? (
                  <>
                    <div className="w-10 h-10 rounded-full bg-error/10 flex items-center justify-center text-error shrink-0">
                      <span className="material-symbols-outlined">error</span>
                    </div>
                    <div>
                      <p className="text-sm font-bold text-on-surface">Invalid API Key</p>
                      <p className="text-xs text-secondary mt-0.5">Please check your key and try again</p>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="w-10 h-10 rounded-full bg-secondary/10 flex items-center justify-center text-secondary shrink-0">
                      <span className="material-symbols-outlined">help</span>
                    </div>
                    <div>
                      <p className="text-sm font-bold text-on-surface">Not Configured</p>
                      <p className="text-xs text-secondary mt-0.5">Enter an API key to enable AI features</p>
                    </div>
                  </>
                )}
              </div>
            </div>
          </form>
        </div>
      </section>


      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <h2 className="micro-label">Data Management</h2>
          <div className="h-px flex-1 bg-outline-variant" />
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-stretch">
          <div className="flex flex-col h-full bg-surface dark:bg-surface-container border border-outline-variant rounded-xl shadow-sm overflow-hidden">
            <div className="p-5 border-b border-outline-variant bg-surface-container-low dark:bg-surface-container-high/40">
              <h3 className="section-header-h2 mb-0">
                System Backup & Recovery
              </h3>
              <p className="text-xs text-secondary mt-1">Access automatic backup configurations, manual backups, and restore points.</p>
            </div>
            <div className="p-6 flex-1 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-on-surface">Database Backups</p>
                <p className="text-xs text-secondary mt-0.5">Manage automated schedules, create manual backups, or restore data.</p>
              </div>
              <button
                type="button"
                onClick={() => handleTabChange("backup")}
                className="btn-primary shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]">backup</span>
                <span>Access Backup Tab</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col h-full bg-surface dark:bg-surface-container border border-outline-variant rounded-xl shadow-sm overflow-hidden">
            <div className="p-5 border-b border-outline-variant bg-surface-container-low dark:bg-surface-container-high/40">
              <h3 className="section-header-h2 mb-0">
                Database Migration
              </h3>
              <p className="text-xs text-secondary mt-1">Export or import the full database for migration.</p>
            </div>
            <div className="p-6 flex-1 flex items-center justify-end sm:flex-row gap-4">
              <button
                type="button"
                onClick={() => handleOpenVerification("export")}
                className="btn-primary flex-1"
              >
                <span className="material-symbols-outlined text-[18px]">upload</span>
                <span>Export Database</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenVerification("import")}
                className="btn-secondary flex-1"
              >
                <span className="material-symbols-outlined text-[18px]">download</span>
                <span>Import Database</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Danger Zone Section */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <h2 className="micro-label !text-error font-bold flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px] text-error">warning</span>
            <span>Danger Zone</span>
          </h2>
          <div className="h-px flex-1 bg-outline-variant" />
        </div>
        <div className="bg-surface dark:bg-surface-container border border-outline-variant rounded-xl shadow-sm overflow-hidden">
          <div className="p-5 border-b border-outline-variant bg-surface-container-low dark:bg-surface-container-high/40">
            <h3 className="section-header-h2 !text-error mb-0 flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px]">delete_forever</span>
              <span>Reset Application Data</span>
            </h3>
            <p className="text-xs text-secondary mt-1">
              Permanently delete all incident records, student profiles, case histories, and attached proofs from the database.
            </p>
          </div>
          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-bold text-on-surface">Delete All Records</p>
              <p className="text-xs text-secondary">
                Clears all case records, incident history, AI conversations and generated AI reports from the database. Existing backups remain and may contain prior student data. Counselor credentials, configured emails, and security PINs will be safely preserved.
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenResetModal}
              className="px-4 py-2.5 bg-error/10 hover:bg-error hover:text-white text-error border border-error/30 hover:border-error rounded-lg text-sm font-bold transition-all duration-300 flex items-center justify-center gap-2 shrink-0 cursor-pointer shadow-xs"
            >
              <span className="material-symbols-outlined text-[18px]">delete_forever</span>
              <span>Delete All Records</span>
            </button>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <h2 className="micro-label">System & Updates</h2>
          <div className="h-px flex-1 bg-outline-variant" />
        </div>
        <div className="bg-surface dark:bg-surface-container border border-outline-variant rounded-xl shadow-sm overflow-hidden">
          <div className="p-5 border-b border-outline-variant bg-surface-container-low dark:bg-surface-container-high/40">
            <h3 className="section-header-h2 mb-0">
              About & Software Updates
            </h3>
            <p className="text-xs text-secondary mt-1">Check for system updates, bug fixes, and feature enhancements.</p>
          </div>
          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-primary/10 dark:bg-primary/20 text-primary dark:text-[#b4c5ff] flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[28px]">rocket_launch</span>
              </div>
              <div>
                <p className="text-sm font-bold text-on-surface">Laguna College Guidance Information System</p>
                <div className="flex items-center gap-2 mt-1">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-surface-container-highest text-secondary border border-outline-variant">
                    Version {currentVersion}
                  </span>
                  {hasUpdate && updateInfo ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-primary/10 text-primary border border-primary/20">
                      <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                      Update v{updateInfo.version} Available
                    </span>
                  ) : lastChecked ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium text-secondary">
                      Up to date
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void checkForUpdates(true)}
              disabled={isCheckingUpdates}
              className="btn-primary shrink-0 cursor-pointer"
            >
              {isCheckingUpdates ? (
                <span className="material-symbols-outlined animate-spin text-[18px]">progress_activity</span>
              ) : (
                <span className="material-symbols-outlined text-[18px]">sync</span>
              )}
              <span>{isCheckingUpdates ? "Checking..." : "Check for Updates"}</span>
            </button>
          </div>
        </div>
      </section>
        </>
      )}

      {pinVerificationAction !== null && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" tabIndex={-1}
            className={`absolute inset-0 bg-black/45 ${
              isVerificationModalClosing ? "modal-backdrop-exit" : "modal-backdrop-enter"
            }`}
            style={{ backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)" }}
            onClick={handleCloseVerification}
          />
          <form role="dialog" aria-modal="true" tabIndex={-1}
            onSubmit={handleVerifyAndExecute}
            className={`relative bg-surface p-6 rounded-2xl shadow-xl max-w-sm w-full border border-outline-variant ${
              isVerificationModalClosing ? "modal-panel-exit" : "modal-panel-enter"
            }`}
          >
            <div className="flex items-center gap-3 text-primary dark:text-[#7f9cf8] mb-3">
              <span className="material-symbols-outlined text-[28px]">lock</span>
              <h3 className="text-xl font-bold">Verify PIN</h3>
            </div>
            <p className="text-secondary text-sm mb-6 leading-relaxed">
              Please enter your 6-digit counselor PIN to authorize this database action.
            </p>
            <div className="mb-6">
              {renderSecretInput(verificationPin, setVerificationPin, showVerificationPin, () => setShowVerificationPin((value) => !value), {
                className: secretPinClass,
                inputMode: "numeric",
                placeholder: "000000",
                cleanValue: cleanPin,
              })}
            </div>
            <div className="flex gap-3 justify-end">
              <button
                type="button"
                onClick={handleCloseVerification}
                className="btn-secondary"
              >
                <span className="material-symbols-outlined text-sm">close</span>
                <span>Cancel</span>
              </button>
              <button
                type="submit"
                disabled={verificationBusy}
                className="btn-primary"
              >
                {verificationBusy ? (
                  <span className="material-symbols-outlined animate-spin text-[18px]">progress_activity</span>
                ) : (
                  <span className="material-symbols-outlined text-[18px]">lock_open</span>
                )}
                <span>Verify & Proceed</span>
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {isRecoveryOtpOpen && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/45 modal-backdrop-enter"
            style={{ backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)" }}
            onClick={() => setIsRecoveryOtpOpen(false)}
          />
          <form role="dialog" aria-modal="true" tabIndex={-1}
            onSubmit={handleVerifyRecoveryOtp}
            className="relative bg-surface p-6 rounded-2xl shadow-xl max-w-sm w-full border border-outline-variant modal-panel-enter"
          >
            <div className="flex items-center gap-3 text-primary dark:text-[#7f9cf8] mb-3">
              <span className="material-symbols-outlined text-[28px]">mark_email_read</span>
              <h3 className="text-xl font-bold">Verify Recovery Email</h3>
            </div>
            <p className="text-secondary text-sm mb-6 leading-relaxed">
              Enter the 6-digit code sent to {maskEmail(recoveryEmail)}. This unlocks visibility and editing for a short verification window. Request a new code if it expires.
            </p>
            <input
              type="text"
              inputMode="numeric"
              value={recoveryOtp}
              onChange={(e) => setRecoveryOtp(cleanPin(e.target.value))}
              aria-label="Recovery email verification code"
              className={`${pinClass} mb-6`}
              placeholder="000000"
              autoFocus
              autoComplete="one-time-code"
            />
            <button type="button" onClick={() => handleRecoveryVisibility(true)} disabled={recoveryOtpSending || recoveryOtpVerifying} className="text-sm text-primary underline mb-4">Resend verification code</button>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setIsRecoveryOtpOpen(false)}
                className="btn-secondary flex-1"
              >
                <span className="material-symbols-outlined text-sm">close</span>
                <span>Cancel</span>
              </button>
              <button
                type="submit"
                disabled={recoveryOtpVerifying || !validatePin(recoveryOtp)}
                className="btn-primary flex-1"
              >
                {recoveryOtpVerifying ? (
                  <span className="material-symbols-outlined animate-spin text-[18px]">progress_activity</span>
                ) : (
                  <span className="material-symbols-outlined text-[18px]">verified</span>
                )}
                <span>Verify</span>
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {isPinChangeOtpOpen && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/45 modal-backdrop-enter"
            style={{ backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)" }}
            onClick={() => setIsPinChangeOtpOpen(false)}
          />
          <form role="dialog" aria-modal="true" tabIndex={-1}
            onSubmit={handleVerifyPinChangeOtp}
            className="relative bg-surface p-6 rounded-2xl shadow-xl max-w-sm w-full border border-outline-variant modal-panel-enter"
          >
            <div className="flex items-center gap-3 text-primary dark:text-[#7f9cf8] mb-3">
              <span className="material-symbols-outlined text-[28px]">password</span>
              <h3 className="text-xl font-bold">Verify PIN Change</h3>
            </div>
            <p className="text-secondary text-sm mb-6 leading-relaxed">
              Enter the 6-digit code sent to {maskEmail(recoveryEmail)}. The PIN fields will appear after verification.
            </p>
            <input
              type="text"
              inputMode="numeric"
              value={pinChangeOtp}
              onChange={(e) => setPinChangeOtp(cleanPin(e.target.value))}
              className={`${pinClass} mb-6`}
              placeholder="000000"
              autoFocus
              autoComplete="one-time-code"
            />
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setIsPinChangeOtpOpen(false)}
                className="btn-secondary flex-1"
              >
                <span className="material-symbols-outlined text-sm">close</span>
                <span>Cancel</span>
              </button>
              <button
                type="submit"
                disabled={pinChangeOtpVerifying || !validatePin(pinChangeOtp)}
                className="btn-primary flex-1"
              >
                {pinChangeOtpVerifying ? (
                  <span className="material-symbols-outlined animate-spin text-[18px]">progress_activity</span>
                ) : (
                  <span className="material-symbols-outlined text-[18px]">verified</span>
                )}
                <span>Verify</span>
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}


      {isResetModalOpen && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className={`absolute inset-0 bg-black/60 backdrop-blur-sm ${
              isResetModalClosing ? "modal-backdrop-exit" : "modal-backdrop-enter"
            }`}
            onClick={handleCloseResetModal}
          />
          <div role="dialog" aria-modal="true" tabIndex={-1}
            className={`relative bg-surface dark:bg-surface-container p-6 sm:p-7 rounded-2xl shadow-2xl max-w-md w-full border border-outline-variant ${
              isResetModalClosing ? "modal-panel-exit" : "modal-panel-enter"
            }`}
          >
            <div className="flex items-center gap-3 text-error mb-3">
              <div className="w-11 h-11 rounded-full bg-error/10 flex items-center justify-center text-error shrink-0">
                <span className="material-symbols-outlined text-[26px]">warning</span>
              </div>
              <div>
                <h3 className="text-lg font-bold text-on-surface">Reset Application Data</h3>
                <span className="text-[11px] font-bold text-error uppercase tracking-wider">Irreversible Action</span>
              </div>
            </div>

            <p className="text-secondary text-xs sm:text-sm mb-4 leading-relaxed">
              This action will <strong className="text-error font-semibold">delete all incident records and AI history from the active database</strong> from the system database.
            </p>

            <div className="rounded-xl border border-outline-variant bg-surface-container-low p-3.5 mb-4 text-xs space-y-2">
              <div className="flex items-start gap-2 text-error">
                <span className="material-symbols-outlined text-[16px] shrink-0 mt-0.5">close</span>
                <span>All student incident cases, history logs, and proofs will be wiped.</span>
              </div>
              <div className="flex items-start gap-2 text-green-600 dark:text-green-400">
                <span className="material-symbols-outlined text-[16px] shrink-0 mt-0.5">check</span>
                <span>Counselor Login PIN & Configured Emails will NOT be removed.</span>
              </div>
            </div>

            <form onSubmit={handleExecuteReset} className="space-y-3.5">
              <div>
                <label className="text-[11px] font-bold text-secondary uppercase tracking-wider block mb-1.5">
                  1. Enter 6-Digit Counselor PIN
                </label>
                {renderSecretInput(resetPin, setResetPin, showResetPin, () => setShowResetPin((value) => !value), {
                  className: secretPinClass,
                  inputMode: "numeric",
                  placeholder: "000000",
                  cleanValue: cleanPin,
                })}
              </div>

              <div>
                <label className="text-[11px] font-bold text-secondary uppercase tracking-wider block mb-1.5">
                  2. Type <span className="text-error font-bold">RESET</span> to confirm
                </label>
                <input
                  type="text"
                  value={resetConfirmText}
                  onChange={(e) => setResetConfirmText(e.target.value)}
                  placeholder="RESET"
                  className="w-full h-10 bg-surface dark:bg-surface-container-high border border-outline-variant rounded-lg px-3 text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-error focus:border-transparent font-medium"
                />
              </div>

              <div className="flex gap-3 justify-end pt-2">
                <button
                  type="button"
                  onClick={handleCloseResetModal}
                  disabled={isResetting}
                  className="btn-secondary"
                >
                  <span className="material-symbols-outlined text-sm">close</span>
                  <span>Cancel</span>
                </button>
                <button
                  type="submit"
                  disabled={isResetting || resetPin.length !== 6 || resetConfirmText.trim().toUpperCase() !== "RESET"}
                  className="px-4 py-2 bg-error hover:bg-red-700 text-white rounded-lg text-sm font-bold transition-all duration-300 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
                >
                  {isResetting ? (
                    <span className="material-symbols-outlined animate-spin text-[18px]">progress_activity</span>
                  ) : (
                    <span className="material-symbols-outlined text-[18px]">delete_forever</span>
                  )}
                  <span>Delete All Records</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
