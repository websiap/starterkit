declare global {
  interface Window {
    checkout?: {
      process: (
        reference: string,
        options?: {
          defaultLanguage?: string;
          successEvent?: (() => void) | undefined;
          pendingEvent?: (() => void) | undefined;
          errorEvent?: (() => void) | undefined;
          closeEvent?: (() => void) | undefined;
        }
      ) => void;
    };
  }
}

let loadPromise: Promise<void> | null = null;

export function loadDuitkuPopScript(scriptUrl: string): Promise<void> {
  if (window.checkout) return Promise.resolve();
  if (loadPromise) return loadPromise;

  const existing = document.querySelector<HTMLScriptElement>(
    `script[src="${scriptUrl}"]`
  );
  if (existing) {
    loadPromise = new Promise((resolve, reject) => {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Duitku Pop script failed to load")));
    });
    return loadPromise;
  }

  loadPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = scriptUrl;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loadPromise = null;
      reject(new Error("Duitku Pop script failed to load"));
    };
    document.head.appendChild(script);
  });

  return loadPromise;
}

export function openDuitkuPopup(
  reference: string,
  options?: {
    onSuccess?: () => void;
    onPending?: () => void;
    onError?: () => void;
    onClose?: () => void;
  }
): boolean {
  if (!window.checkout) return false;
  window.checkout.process(reference, {
    defaultLanguage: "id",
    successEvent: options?.onSuccess,
    pendingEvent: options?.onPending,
    errorEvent: options?.onError,
    closeEvent: options?.onClose,
  });
  return true;
}
