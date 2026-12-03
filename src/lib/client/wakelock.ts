let sentinel: WakeLockSentinel | null = null;
let wanted = false;

async function acquire(): Promise<boolean> {
  if (!("wakeLock" in navigator)) return false;
  try {
    sentinel = await navigator.wakeLock.request("screen");
    sentinel.addEventListener("release", () => {
      sentinel = null;
    });
    return true;
  } catch {
    return false;
  }
}

function onVisibility() {
  if (wanted && document.visibilityState === "visible" && !sentinel) void acquire();
}

/** Keeps the screen on while recording. Returns false if the device does not allow it. */
export async function keepAwake(): Promise<boolean> {
  wanted = true;
  document.addEventListener("visibilitychange", onVisibility);
  return acquire();
}

export async function allowSleep(): Promise<void> {
  wanted = false;
  document.removeEventListener("visibilitychange", onVisibility);
  try {
    await sentinel?.release();
  } catch {
    /* ignore */
  }
  sentinel = null;
}
