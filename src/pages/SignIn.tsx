import { useEffect, useRef, useState, FormEvent } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import lcLogo from "../assets/lc-logo.png";
import { showError } from "../components/AppDialogs";
import RecoveryCodeCard from "../components/RecoveryCodeCard";

interface SignInProps {
  isSetupComplete: boolean;
  onSetupComplete: () => void;
  onSignIn: () => void;
}

type ResetStep = "request" | "verify" | "new-pin";
type ToastType = "success" | "error";

const cleanPin = (value: string) => value.replace(/\D/g, "").slice(0, 6);
const cleanAppPassword = (value: string) => value.replace(/\s/g, "");

export default function SignIn({ isSetupComplete, onSetupComplete, onSignIn }: SignInProps) {
  const [pin, setPin] = useState("");
  const [setupPin, setSetupPin] = useState("");
  const [confirmSetupPin, setConfirmSetupPin] = useState("");
  const [configureEmail, setConfigureEmail] = useState(false);
  const [testEmailSent, setTestEmailSent] = useState(false);
  const [emailReceived, setEmailReceived] = useState(false);
  const [smtpEmail, setSmtpEmail] = useState("");
  const [smtpPassword, setSmtpPassword] = useState("");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [resetStep, setResetStep] = useState<ResetStep>("request");
  const [newRecoveryCode, setNewRecoveryCode] = useState<string | null>(null);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [otp, setOtp] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmNewPin, setConfirmNewPin] = useState("");
  const [showReset, setShowReset] = useState(false);
  const [showLoginPin, setShowLoginPin] = useState(false);
  const [showSetupPin, setShowSetupPin] = useState(false);
  const [showConfirmSetupPin, setShowConfirmSetupPin] = useState(false);
  const [showSmtpPassword, setShowSmtpPassword] = useState(false);
  const [showNewPin, setShowNewPin] = useState(false);
  const [showConfirmNewPin, setShowConfirmNewPin] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [toast, setToast] = useState<{ type: ToastType; message: string } | null>(null);
  const [isToastVisible, setIsToastVisible] = useState(false);
  const toastTimerRef = useRef<number | null>(null);

  const validatePin = (value: string) => /^\d{6}$/.test(value);
  const isLoginPinComplete = validatePin(pin);

  const clearToast = () => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setIsToastVisible(false);
    setToast(null);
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

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    clearToast();
    if (!validatePin(pin)) {
      showToast("error", "Enter your 6-digit PIN.");
      return;
    }

    setIsBusy(true);
    try {
      const isValid = await invoke<boolean>("verify_pin", { pin });
      if (isValid) {
        onSignIn();
      } else {
        showToast("error", "Incorrect PIN. Try again.");
        setPin("");
      }
    } catch (err) {
      showError(err, {
        title: "Couldn't sign in",
        message: "Your PIN could not be checked.",
        guidance: "Wait a moment and try again. If the problem continues, restart the app.",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleSetup = async (e: FormEvent) => {
    e.preventDefault();
    clearToast();
    if (!validatePin(setupPin)) {
      showToast("error", "Create a 6-digit login PIN.");
      return;
    }
    if (setupPin !== confirmSetupPin) {
      showToast("error", "The setup PINs do not match.");
      return;
    }
    if (configureEmail && (!smtpEmail.trim() || !smtpPassword.trim() || !recoveryEmail.trim())) {
      showToast("error", "Fill in the Gmail and recovery email fields.");
      return;
    }

    setIsBusy(true);
    try {
      if (configureEmail && !testEmailSent) {
        await invoke("test_smtp", { smtpEmail: smtpEmail.trim(), smtpPassword: cleanAppPassword(smtpPassword), recoveryEmail: recoveryEmail.trim() });
        setTestEmailSent(true);
        showToast("success", "Test sent to your recovery email. Check the inbox, then confirm receipt to finish setup.");
        return;
      }
      if (configureEmail && !emailReceived) { showToast("error", "Confirm that you received the test email first."); return; }
      const code = await invoke<string>("complete_setup", {
        pin: setupPin,
        smtpEmail: configureEmail ? smtpEmail.trim() : "",
        smtpPassword: configureEmail ? cleanAppPassword(smtpPassword) : "",
        recoveryEmail: configureEmail ? recoveryEmail.trim() : "",
      });
      setNewRecoveryCode(code);
    } catch (err) {
      const sendingTest = configureEmail && !testEmailSent;
      showError(err, sendingTest ? {
        title: "Couldn't send the test email",
        message: "The test email could not be sent with these Gmail settings.",
        guidance: "Check the Gmail address, use a 16-character Gmail App Password (not the normal Gmail password), confirm the computer is online, then try again. You can also finish setup without email recovery.",
      } : {
        title: "Couldn't finish setup",
        message: "Your PIN and settings could not be saved.",
        guidance: "Try again. If it keeps failing, restart the app.",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleRequestOtp = async () => {
    clearToast();
    setIsBusy(true);
    try {
      await invoke("request_otp");
      setResetStep("verify");
      showToast("success", "A reset code was sent to the recovery email.");
    } catch (err) {
      showError(err, {
        title: "Couldn't send the reset code",
        message: "The reset code email could not be sent.",
        guidance: "Check the internet connection and try again in a minute, or use the recovery code you wrote down during setup.",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleVerifyRecoveryCode = async (e: FormEvent) => {
    e.preventDefault();
    clearToast();
    setIsBusy(true);
    try {
      if (await invoke<boolean>("verify_recovery_code", { code: recoveryCode })) {
        setRecoveryCode("");
        setResetStep("new-pin");
        showToast("success", "Code accepted. Set a new PIN.");
      } else {
        showToast("error", "That recovery code is not correct. Check each letter and number.");
      }
    } catch (err) {
      showError(err, { title: "Couldn't use the recovery code", message: "The recovery code could not be checked.", guidance: "Use the reset code sent by email instead, or contact the school IT administrator." });
    } finally {
      setIsBusy(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    clearToast();
    if (!validatePin(otp)) {
      showToast("error", "Enter the 6-digit reset code.");
      return;
    }

    setIsBusy(true);
    try {
      const isValid = await invoke<boolean>("verify_otp", { code: otp });
      if (isValid) {
        setResetStep("new-pin");
        showToast("success", "Code verified. Set a new PIN.");
      } else {
        showToast("error", "Incorrect reset code.");
      }
    } catch (err) {
      showError(err, {
        title: "Couldn't verify the code",
        message: "The reset code could not be verified.",
        guidance: "Request a new code and enter it within 10 minutes.",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleResetPin = async (e: FormEvent) => {
    e.preventDefault();
    clearToast();
    if (!validatePin(newPin)) {
      showToast("error", "New PIN must be exactly 6 digits.");
      return;
    }
    if (newPin !== confirmNewPin) {
      showToast("error", "The new PINs do not match.");
      return;
    }

    setIsBusy(true);
    try {
      await invoke("reset_pin", { newPin });
      setShowReset(false);
      setResetStep("request");
      setPin("");
      setOtp("");
      setNewPin("");
      setConfirmNewPin("");
      showToast("success", "PIN reset complete. Sign in with the new PIN.");
    } catch (err) {
      showError(err, {
        title: "Couldn't reset the PIN",
        message: "The new PIN could not be saved.",
        guidance: "If the verification expired, start over and enter your code again.",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const renderToast = () => toast && createPortal(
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
  );

  const inputClass = "rounded-md w-full bg-surface-container border border-outline-variant px-3 py-2.5 font-body-md text-on-surface caret-primary dark:caret-white focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all";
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
      autoFocus?: boolean;
      label?: string;
      cleanValue?: (value: string) => string;
    } = {}
  ) => (
    <div className="relative">
      <input
        aria-label={options.label || options.placeholder || "Security code"}
        type={isVisible ? "text" : "password"}
        inputMode={options.inputMode}
        value={value}
        onChange={(e) => onChange(options.cleanValue ? options.cleanValue(e.target.value) : e.target.value)}
        className={options.className ?? secretInputClass}
        placeholder={options.placeholder}
        autoFocus={options.autoFocus}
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
    <div className="min-h-screen w-full relative isolate flex items-center justify-center overflow-hidden bg-background text-on-surface">
      <div
        className="fixed inset-0 z-0 bg-cover bg-center bg-no-repeat blur-[6px] scale-105"
        style={{ backgroundImage: `url('/lcbuildingbg.jpg')` }}
      />
      <div className="fixed inset-0 z-0 bg-black/40 dark:bg-black/60" />

      <div className="relative z-10 w-full max-w-[470px] px-4">
        <div className="bg-surface border border-border-subtle rounded-lg shadow-2xl overflow-hidden">
          <div className="p-8 pb-6 text-center border-b border-border-subtle relative flex flex-col items-center">
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-24 h-1 bg-primary rounded-b-md opacity-80" />
            <img src={lcLogo} alt="Laguna College Logo" className="w-20 h-20 object-contain mb-3 mt-2" />
            <h1 className="font-display-title text-primary text-3xl mb-2">Laguna College</h1>
            <p className="font-label-caps text-label-caps text-secondary tracking-widest text-[10px]">
              GUIDANCE OFFICE - CASE FILING SYSTEM
            </p>
          </div>

          {newRecoveryCode ? (
            <div className="p-8 pt-6">
              <h2 className="text-base font-bold text-on-surface mb-3">Your recovery code</h2>
              <RecoveryCodeCard
                code={newRecoveryCode}
                onDone={() => {
                  setNewRecoveryCode(null);
                  onSetupComplete();
                  showToast("success", "Setup complete. Sign in with your new PIN.");
                }}
              />
            </div>
          ) : !isSetupComplete ? (
            <form onSubmit={handleSetup} className="p-8 pt-6">
              <div className="mb-5">
                <h2 className="text-base font-bold text-on-surface">First Launch Setup</h2>
                <p className="text-xs text-secondary mt-1">
                  Create a 6-digit PIN to start. Next, you will get a recovery code to write down in case the PIN is forgotten. Email recovery is optional and can be set up later in Settings.
                </p>
              </div>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-label-caps text-label-caps text-secondary block mb-1.5">6-Digit PIN</label>
                    {renderSecretInput(setupPin, setSetupPin, showSetupPin, () => setShowSetupPin((value) => !value), {
                      className: secretPinClass,
                      inputMode: "numeric",
                      placeholder: "000000",
                      label: "Create 6-digit PIN",
                      cleanValue: cleanPin,
                    })}
                  </div>
                  <div>
                    <label className="font-label-caps text-label-caps text-secondary block mb-1.5">Confirm PIN</label>
                    {renderSecretInput(confirmSetupPin, setConfirmSetupPin, showConfirmSetupPin, () => setShowConfirmSetupPin((value) => !value), {
                      className: secretPinClass,
                      inputMode: "numeric",
                      placeholder: "000000",
                      label: "Confirm setup PIN",
                      cleanValue: cleanPin,
                    })}
                  </div>
                </div>
                <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={configureEmail} onChange={(e) => setConfigureEmail(e.target.checked)} />Configure email recovery now</label>
                {configureEmail && <><p className="text-xs text-secondary">Use a Gmail App Password created after enabling Google 2-Step Verification. Your normal Gmail password will not work. The test message goes to the recovery address.</p>
                <div>
                  <label className="font-label-caps text-label-caps text-secondary block mb-1.5">Gmail sender address</label>
                  <input type="email" value={smtpEmail} onChange={(e) => { setSmtpEmail(e.target.value); setTestEmailSent(false); setEmailReceived(false); }} className={inputClass} placeholder="lc.guidanceoffice@gmail.com" />
                </div>
                <div>
                  <label className="font-label-caps text-label-caps text-secondary block mb-1.5">Gmail App Password (16 characters)</label>
                  {renderSecretInput(smtpPassword, (value) => { setSmtpPassword(value); setTestEmailSent(false); setEmailReceived(false); }, showSmtpPassword, () => setShowSmtpPassword((value) => !value), {
                    placeholder: "16-character App Password",
                  })}
                </div>
                <div>
                  <label className="font-label-caps text-label-caps text-secondary block mb-1.5">Recovery Email</label>
                  <input type="email" value={recoveryEmail} onChange={(e) => { setRecoveryEmail(e.target.value); setTestEmailSent(false); setEmailReceived(false); }} className={inputClass} placeholder="Where reset codes are sent" />
                </div>
                {testEmailSent && <label className="flex gap-2 text-sm"><input type="checkbox" checked={emailReceived} onChange={(e) => setEmailReceived(e.target.checked)} />I received the test email in my recovery inbox.</label>}
                </>}

              </div>
              <button type="submit" disabled={isBusy} className="btn-primary w-full mt-7">
                <span className="material-symbols-outlined text-[18px]">check_circle</span>
                <span>{isBusy ? "Please wait…" : configureEmail && !testEmailSent ? "Send Test Email" : "Complete Setup"}</span>
              </button>
            </form>
          ) : showReset ? (
            <div className="p-8 pt-6">
              <div className="mb-5">
                <h2 className="text-base font-bold text-on-surface">Reset PIN</h2>
                <p className="text-xs text-secondary mt-1">{resetStep === "request" ? "Use the recovery code you wrote down during setup, or get a code by email." : resetStep === "verify" ? "Enter the 6-digit code sent to the recovery email." : "Choose a new 6-digit PIN."}</p>
              </div>
              {resetStep === "request" && (
                <div className="space-y-4">
                  <form onSubmit={handleVerifyRecoveryCode} className="space-y-3">
                    <label className="font-label-caps text-label-caps text-secondary block" htmlFor="recovery-code">Recovery Code</label>
                    <input id="recovery-code" type="text" autoFocus autoComplete="off" spellCheck={false} value={recoveryCode} onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())} className={`${inputClass} font-data-mono text-center tracking-wider`} placeholder="XXXX-XXXX-XXXX-XXXX" />
                    <button type="submit" disabled={isBusy || recoveryCode.replace(/[^A-Z0-9]/g, "").length !== 16} className="btn-primary w-full">
                      <span className="material-symbols-outlined text-[18px]">key</span>
                      <span>{isBusy ? "Please wait..." : "Use Recovery Code"}</span>
                    </button>
                  </form>
                  <button type="button" disabled={isBusy} onClick={handleRequestOtp} className="btn-secondary w-full">
                    <span className="material-symbols-outlined text-[18px]">send</span>
                    <span>{isBusy ? "Please wait..." : "Email a Reset Code"}</span>
                  </button>
                  <button type="button" onClick={() => setShowReset(false)} className="w-full text-xs font-bold text-secondary hover:text-primary">
                    Back to sign in
                  </button>
                </div>
              )}
              {resetStep === "verify" && (
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <div>
                    <label className="font-label-caps text-label-caps text-secondary block mb-1.5">Reset Code</label>
                    <input type="text" inputMode="numeric" value={otp} onChange={(e) => setOtp(cleanPin(e.target.value))} className={pinClass} placeholder="000000" />
                  </div>
                  <button type="submit" disabled={isBusy} className="btn-primary w-full">
                    <span className="material-symbols-outlined text-[18px]">verified</span>
                    <span>{isBusy ? "Checking..." : "Verify Code"}</span>
                  </button>
                  <button type="button" disabled={isBusy} onClick={() => { setOtp(""); void handleRequestOtp(); }} className="btn-secondary w-full">Resend code</button>
                  <button type="button" disabled={isBusy} onClick={() => { setOtp(""); setResetStep("request"); }} className="btn-secondary w-full">Back</button>
                </form>
              )}
              {resetStep === "new-pin" && (
                <form onSubmit={handleResetPin} className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="font-label-caps text-label-caps text-secondary block mb-1.5">New PIN</label>
                      {renderSecretInput(newPin, setNewPin, showNewPin, () => setShowNewPin((value) => !value), {
                        className: secretPinClass,
                        inputMode: "numeric",
                        placeholder: "000000",
                      label: "New 6-digit PIN",
                        cleanValue: cleanPin,
                      })}
                    </div>
                    <div>
                      <label className="font-label-caps text-label-caps text-secondary block mb-1.5">Confirm</label>
                      {renderSecretInput(confirmNewPin, setConfirmNewPin, showConfirmNewPin, () => setShowConfirmNewPin((value) => !value), {
                        className: secretPinClass,
                        inputMode: "numeric",
                        placeholder: "000000",
                      label: "Confirm new PIN",
                        cleanValue: cleanPin,
                      })}
                    </div>
                  </div>
                  <button type="submit" disabled={isBusy} className="btn-primary w-full">
                    <span className="material-symbols-outlined text-[18px]">lock</span>
                    <span>{isBusy ? "Saving..." : "Save New PIN"}</span>
                  </button>
                  <button type="button" disabled={isBusy} onClick={() => { setOtp(""); setNewPin(""); setConfirmNewPin(""); setResetStep("request"); }} className="btn-secondary w-full">Start over</button>
                </form>
              )}
            </div>
          ) : (
            <form onSubmit={handleLogin} className="p-8 pt-6">
              <div>
                <label className="font-label-caps text-label-caps text-secondary block mb-1.5">6-Digit PIN</label>
                {renderSecretInput(pin, setPin, showLoginPin, () => setShowLoginPin((value) => !value), {
                  className: secretPinClass,
                  inputMode: "numeric",
                  placeholder: "000000",
                      label: "6-digit login PIN",
                  autoFocus: true,
                  cleanValue: cleanPin,
                })}
              </div>
              <button type="submit" disabled={isBusy || !isLoginPinComplete} className="btn-primary w-full mt-7">
                <span className="material-symbols-outlined text-[18px]">login</span>
                <span>{isBusy ? "Signing In..." : "Sign In"}</span>
              </button>
              <button type="button" onClick={() => { setShowReset(true); clearToast(); }} className="mt-5 w-full text-center font-body-md text-xs text-secondary hover:text-primary font-bold">
                Forgot PIN?
              </button>
            </form>
          )}
        </div>
      </div>
      {renderToast()}
    </div>
  );
}
