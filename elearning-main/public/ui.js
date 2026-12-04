/* Shared UI layer, loaded (deferred) on every page.
   - theme switcher (built here, so pages no longer copy-paste it)
   - toast notifications (window.UI.toast) to replace alert()
   - service worker registration                                       */
(function () {
  "use strict";

  const THEME_KEY = "site-theme";
  const THEMES = [
    { id: "", label: "Classic Teal", color: "#0f766e" },
    { id: "theme-ocean", label: "Ocean Blue", color: "#1d6fd6" },
    { id: "theme-dark", label: "Midnight Dark", color: "#8b7cf6" },
    { id: "theme-sunset", label: "Sunset Glow", color: "#dc641e" },
    { id: "theme-forest", label: "Forest Green", color: "#16835d" },
    { id: "theme-royal", label: "Royal Purple", color: "#5b55c9" },
    { id: "theme-rose", label: "Rose Gold", color: "#c83d61" }
  ];

  function readSavedTheme() {
    try { return localStorage.getItem(THEME_KEY); } catch { return null; }
  }

  function saveTheme(id) {
    try { localStorage.setItem(THEME_KEY, id); } catch { /* storage may be blocked */ }
  }

  function applyTheme(id) {
    document.body.classList.forEach((name) => {
      if (name.startsWith("theme-")) document.body.classList.remove(name);
    });
    if (id) document.body.classList.add(id);
    document.querySelectorAll(".theme-option").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.theme === id));
    });
  }

  // ---- text size (-2 .. +3 steps of 6%) ----
  const FONT_KEY = "site-font-step";
  function readFontStep() {
    try { return Number(localStorage.getItem(FONT_KEY)) || 0; } catch { return 0; }
  }
  function setFontStep(step) {
    const clamped = Math.max(-2, Math.min(3, step));
    document.documentElement.style.fontSize = `${100 + clamped * 6}%`;
    try { localStorage.setItem(FONT_KEY, String(clamped)); } catch { /* ignore */ }
  }
  setFontStep(readFontStep());

  // First visit: follow the operating system preference.
  const saved = readSavedTheme();
  const initialTheme = saved !== null
    ? saved
    : (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "theme-dark" : "");

  function buildThemeSwitcher() {
    const wrap = document.createElement("div");
    wrap.className = "theme-switch-container";
    wrap.innerHTML = `
      <button type="button" class="theme-btn" id="themeToggle" aria-label="Theme and display settings"
              title="Theme & display settings" aria-haspopup="true" aria-expanded="false"><i class="bi bi-palette2" aria-hidden="true"></i></button>
      <div class="theme-menu" id="themeMenu" role="group" aria-label="Colour themes">
        ${THEMES.map((theme) => `
          <button type="button" class="theme-option" data-theme="${theme.id}" aria-pressed="false">
            <span class="theme-swatch" style="background:${theme.color}"></span>${theme.label}
          </button>`).join("")}
        <div class="font-controls">
          <span>Text size</span>
          <span>
            <button type="button" class="btn btn-outline-secondary" data-font="-1" aria-label="Smaller text">A-</button>
            <button type="button" class="btn btn-outline-secondary" data-font="1" aria-label="Larger text">A+</button>
          </span>
        </div>
      </div>`;
    const navActions = document.querySelector(".navbar .d-flex");
    if (navActions) {
      wrap.classList.add("theme-switch-inline");
      const logoutBtn = navActions.querySelector("#logoutBtn");
      if (logoutBtn) navActions.insertBefore(wrap, logoutBtn);
      else navActions.append(wrap);
    } else {
      document.body.append(wrap);
    }

    const toggle = wrap.querySelector("#themeToggle");
    const menu = wrap.querySelector("#themeMenu");
    const setOpen = (open) => {
      menu.classList.toggle("show", open);
      toggle.setAttribute("aria-expanded", String(open));
    };

    toggle.addEventListener("click", () => setOpen(!menu.classList.contains("show")));
    menu.addEventListener("click", (event) => {
      const fontButton = event.target.closest("[data-font]");
      if (fontButton) {
        setFontStep(readFontStep() + Number(fontButton.dataset.font));
        return;
      }
      const option = event.target.closest(".theme-option");
      if (!option) return;
      applyTheme(option.dataset.theme);
      saveTheme(option.dataset.theme);
      setOpen(false);
      toggle.focus();
    });
    document.addEventListener("click", (event) => {
      if (!wrap.contains(event.target)) setOpen(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && menu.classList.contains("show")) {
        setOpen(false);
        toggle.focus();
      }
    });
  }

  // ---- toasts ------------------------------------------------------
  let stack;
  function toast(message, type = "info", duration = 4500) {
    if (!stack) {
      stack = document.createElement("div");
      stack.className = "toast-stack";
      stack.setAttribute("role", "status");
      stack.setAttribute("aria-live", "polite");
      document.body.append(stack);
    }
    const icons = { success: "bi-check-circle-fill", danger: "bi-exclamation-octagon-fill", info: "bi-info-circle-fill", warning: "bi-exclamation-triangle-fill" };
    const item = document.createElement("div");
    item.className = `app-toast app-toast-${type}`;
    const icon = document.createElement("i");
    icon.className = `bi ${icons[type] || icons.info}`;
    icon.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.textContent = message; // textContent: never interpreted as HTML
    const close = document.createElement("button");
    close.type = "button";
    close.className = "app-toast-close";
    close.setAttribute("aria-label", "Dismiss");
    close.innerHTML = "&times;";
    item.append(icon, text, close);
    stack.append(item);

    const remove = () => {
      item.classList.add("leaving");
      setTimeout(() => item.remove(), 200);
    };
    close.addEventListener("click", remove);
    if (duration > 0) setTimeout(remove, duration);
  }

  window.UI = { toast };

  // ---- init ----------------------------------------------------------
  buildThemeSwitcher();
  applyTheme(initialTheme);

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").then((reg) => reg.update()).catch((error) => {
        console.warn("Service worker registration failed:", error);
      });
    });
  }
})();
