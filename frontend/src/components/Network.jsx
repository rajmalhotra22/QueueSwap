import { useState, useEffect } from "react";
export default function Network() {
  const [online, show] = useState(false),
    [offline, set] = useState(!navigator.onLine),
    [prompt, install] = useState(),
    [waiting, update] = useState();
  useEffect(() => {
    let timer,
      registration,
      disposed = false;
    if (sessionStorage.getItem("qs-reconnected")) {
      sessionStorage.removeItem("qs-reconnected");
      show(true);
      timer = setTimeout(() => show(false), 3000);
    }
    const stop = () => set(true),
      refresh = () => {
        sessionStorage.setItem("qs-reconnected", "1");
        location.reload();
      },
      offer = (e) => {
        e.preventDefault();
        install(e);
      };
    const installed = () => install(null);
    const checkUpdate = () => {
      if (!document.hidden && navigator.onLine)
        registration?.update().catch(() => {});
    };
    window.addEventListener("appinstalled", installed);
    document.addEventListener("visibilitychange", checkUpdate);
    window.addEventListener("offline", stop);
    window.addEventListener("online", refresh);
    window.addEventListener("beforeinstallprompt", offer);
    if ("serviceWorker" in navigator)
      navigator.serviceWorker
        .register("/sw.js")
        .then((r) => {
          if (disposed) return;
          registration = r;
          if (r.waiting) update(r.waiting);
          r.onupdatefound = () => {
            const w = r.installing;
            if (w)
              w.onstatechange = () => {
                if (
                  w.state === "installed" &&
                  navigator.serviceWorker.controller
                )
                  update(w);
              };
          };
        })
        .catch(() => {});
    return () => {
      disposed = true;
      clearTimeout(timer);
      if (registration) registration.onupdatefound = null;
      window.removeEventListener("appinstalled", installed);
      document.removeEventListener("visibilitychange", checkUpdate);
      window.removeEventListener("offline", stop);
      window.removeEventListener("online", refresh);
      window.removeEventListener("beforeinstallprompt", offer);
    };
  }, []);
  const hi = document.documentElement.lang === "hi";
  if (!offline && !waiting && !prompt)
    return online ? (
      <div className="network" role="status">
        {hi ? "फिर ऑनलाइन" : "Back online"}
      </div>
    ) : null;
  return (
    <div className="network" role="status">
      {offline ? (
        hi ? (
          "ऑफ़लाइन · जानकारी पुरानी हो सकती है। बदलाव बंद हैं।"
        ) : (
          "Offline · Data may be stale. Changes disabled."
        )
      ) : waiting ? (
        <button
          onClick={() => {
            navigator.serviceWorker.addEventListener(
              "controllerchange",
              () => location.reload(),
              { once: true },
            );
            waiting.postMessage("activate");
          }}
        >
          {hi ? "अपडेट करें" : "Update app"}
        </button>
      ) : (
        <button
          onClick={() => {
            prompt.prompt().catch(() => {});
            install(null);
          }}
        >
          {hi ? "इंस्टॉल करें" : "Install QueueSwap"}
        </button>
      )}
    </div>
  );
}
