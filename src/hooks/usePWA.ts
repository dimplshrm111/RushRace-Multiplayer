"use client";

import { useSyncExternalStore } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type PWAState =
  | "unavailable"   // browser doesn't support PWA install prompt
  | "installable"   // prompt captured, ready to install
  | "installed"     // already running as installed PWA
  | "dismissed";    // user dismissed the install prompt

type PWAWindow = Window & { __pwaPrompt?: BeforeInstallPromptEvent | null };
let installOutcome: PWAState = "unavailable";
let installing: Promise<boolean> | null = null;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());
const getServerSnapshot = (): PWAState => "unavailable";

function getSnapshot(): PWAState {
  if (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true ||
    installOutcome === "installed"
  ) return "installed";
  return (window as PWAWindow).__pwaPrompt ? "installable" : installOutcome;
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  const displayMode = window.matchMedia("(display-mode: standalone)");
  const onPrompt = (event: Event) => {
    event.preventDefault();
    if (event.type === "beforeinstallprompt") {
      (window as PWAWindow).__pwaPrompt = event as BeforeInstallPromptEvent;
    }
    notify();
  };
  const onInstalled = () => {
    installOutcome = "installed";
    (window as PWAWindow).__pwaPrompt = null;
    notify();
  };
  window.addEventListener("beforeinstallprompt", onPrompt);
  window.addEventListener("pwa-prompt-available", onPrompt);
  window.addEventListener("appinstalled", onInstalled);
  displayMode.addEventListener("change", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("beforeinstallprompt", onPrompt);
    window.removeEventListener("pwa-prompt-available", onPrompt);
    window.removeEventListener("appinstalled", onInstalled);
    displayMode.removeEventListener("change", onChange);
  };
}

async function installPWA(): Promise<boolean> {
  if (installing) return installing;
  const prompt = (window as PWAWindow).__pwaPrompt;
  if (!prompt) return false;
  installing = Promise.resolve().then(async () => {
    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      installOutcome = outcome === "accepted" ? "installed" : "dismissed";
      return outcome === "accepted";
    } catch (error) {
      installOutcome = "unavailable";
      console.warn("[PWA] Prompt call error:", error);
      return false;
    } finally {
      // A prompt is one-use. Clear it for every mounted banner/settings panel.
      if ((window as PWAWindow).__pwaPrompt === prompt) (window as PWAWindow).__pwaPrompt = null;
      installing = null;
      notify();
    }
  });
  return installing;
}

export function usePWA() {
  // React reads captured early prompts and standalone mode before painting,
  // then subscribes to browser events without synchronous effect setState.
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return {
    state,
    isInstalled: state === "installed",
    isInstallable: state === "installable",
    install: installPWA,
  };
}
