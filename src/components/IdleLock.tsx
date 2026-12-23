import { FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { explainError } from "../utils/errors";

/** Student records are hidden after this long without mouse or keyboard use. */
export const IDLE_LIMIT_MS = 10 * 60_000;
const ACTIVITY_EVENTS = ["mousemove", "mousedown", "keydown", "wheel", "touchstart"];

/**
 * Asks for the PIN again after the computer is left alone. The open page stays in memory
 * behind the lock, so a half-written case is still there afterwards.
 */
export default function IdleLock() {
  const [isLocked, setIsLocked] = useState(false);
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState("");
  const [isChecking, setIsChecking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isLocked) return;
    let lastActivity = Date.now();
    const lockWhenIdle = () => {
      if (Date.now() - lastActivity < IDLE_LIMIT_MS) return false;
      setPin("");
      setMessage("");
      setIsLocked(true);
      // Also ends the session in the backend, so nothing can be read while locked.
      invoke("sign_out").catch(() => undefined);
      return true;
    };
    // Checked before recording activity: the first movement after sleep must not unlock.
    const onActivity = () => { if (!lockWhenIdle()) lastActivity = Date.now(); };
    ACTIVITY_EVENTS.forEach((name) => window.addEventListener(name, onActivity, { capture: true, passive: true }));
    const timer = window.setInterval(lockWhenIdle, 5_000);
    return () => {
      ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, onActivity, true));
      window.clearInterval(timer);
    };
  }, [isLocked]);

  useEffect(() => {
    if (isLocked && !isChecking) inputRef.current?.focus();
  }, [isLocked, isChecking]);

  if (!isLocked) return null;

  const unlock = async (event: FormEvent) => {
    event.preventDefault();
    if (pin.length !== 6 || isChecking) return;
    setIsChecking(true);
    try {
      if (await invoke<boolean>("verify_pin", { pin })) setIsLocked(false);
      else setMessage("Incorrect PIN. Try again.");
    } catch (error) {
      setMessage(explainError(error, "Your PIN could not be checked."));
    } finally {
      setPin("");
      setIsChecking(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[2147483000] flex items-center justify-center bg-background p-4">
      <form role="dialog" aria-modal="true" aria-label="Screen locked" onSubmit={unlock} className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl border border-outline-variant bg-surface p-8 text-center text-on-surface shadow-xl">
        <span className="material-symbols-outlined text-[36px] text-primary" aria-hidden="true">lock</span>
        <h1 className="text-lg font-bold">Locked</h1>
        <p className="text-sm text-secondary">The app was not used for {IDLE_LIMIT_MS / 60_000} minutes. Enter your PIN to continue where you left off.</p>
        <input
          ref={inputRef}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          aria-label="6-digit PIN"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
          className="w-full rounded-md border border-outline-variant bg-surface-container px-3 py-2.5 text-center font-data-mono tracking-[0.35em] focus:outline-none focus:ring-2 focus:ring-primary"
          placeholder="000000"
        />
        <p role="alert" className="min-h-5 text-xs font-bold text-error">{message}</p>
        <button type="submit" className="btn-primary w-full" disabled={pin.length !== 6 || isChecking}>
          <span>{isChecking ? "Checking..." : "Unlock"}</span>
        </button>
        <button type="button" className="text-xs font-bold text-secondary hover:text-primary" onClick={() => window.location.reload()}>
          Go to the sign-in screen (unsaved work is lost)
        </button>
      </form>
    </div>,
    document.body,
  );
}
