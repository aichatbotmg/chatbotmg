/*!
 * Mahavir Group chat widget loader (v1).
 *
 * Usage on any website:
 *   <script src="https://chat.mahavirgroupindia.com/widget.js" data-site="mahavir-main" defer></script>
 *
 * Optional attributes: data-position="bottom-right|bottom-left", data-offset-x, data-offset-y,
 * data-label. This file is the stable public contract: keep it backward-compatible.
 * It contains no secrets and never will.
 */
(function () {
  "use strict";

  var GLOBAL_KEY = "__MAHAVIR_CHAT_WIDGET__";
  var MESSAGE_SOURCE = "mahavir-chat";
  var PROTOCOL_VERSION = 1;
  var READY_TIMEOUT_MS = 15000;
  var MOBILE_BREAKPOINT = 640;

  if (window[GLOBAL_KEY]) return; // prevent duplicate initialisation

  var script =
    document.currentScript || document.querySelector('script[src*="/widget.js"][data-site]');
  if (!script || !script.src) return;

  var appOrigin;
  try {
    appOrigin = new URL(script.src).origin;
  } catch {
    return;
  }

  var siteKey = (script.getAttribute("data-site") || "").trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(siteKey)) {
    console.warn("[Mahavir chat] Missing or invalid data-site attribute; widget not loaded.");
    return;
  }

  function intAttr(name, fallback) {
    var n = parseInt(script.getAttribute(name) || "", 10);
    return isNaN(n) || n < 0 || n > 400 ? fallback : n;
  }

  var options = {
    position:
      script.getAttribute("data-position") === "bottom-left" ? "bottom-left" : "bottom-right",
    offsetX: intAttr("data-offset-x", 20),
    offsetY: intAttr("data-offset-y", 20),
    label: (script.getAttribute("data-label") || "Chat with us").slice(0, 40),
    color: "#1F2937",
    textColor: "#FFFFFF",
  };

  var state = {
    open: false,
    ready: false,
    iframe: null,
    readyTimer: null,
    lastFocus: null,
  };
  var host, root, launcher, panel, statusBox;

  var CSS =
    ":host{all:initial}" +
    "*{box-sizing:border-box;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif}" +
    ".launcher{position:fixed;z-index:2147483000;display:flex;align-items:center;justify-content:center;border:0;border-radius:9999px;" +
    "width:56px;height:56px;padding:0;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.22);transition:transform .16s ease,box-shadow .16s ease}" +
    ".launcher:hover{transform:translateY(-2px);box-shadow:0 12px 28px rgba(0,0,0,.28)}" +
    ".launcher:active{transform:translateY(0)}" +
    ".launcher:focus-visible{outline:3px solid #2563eb;outline-offset:2px}" +
    ".panel{position:fixed;z-index:2147483001;width:380px;height:640px;" +
    "border-radius:16px;overflow:hidden;background:#fff;box-shadow:0 12px 40px rgba(0,0,0,.22);display:none}" +
    ".panel.open{display:block}" +
    "iframe{border:0;width:100%;height:100%;display:block;background:#fff}" +
    ".status{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;" +
    "gap:12px;padding:24px;text-align:center;font-size:14px;color:#374151;background:#fff}" +
    ".status.show{display:flex}" +
    ".status button{border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:8px 14px;cursor:pointer;font-size:14px}" +
    "@media (max-width:" +
    MOBILE_BREAKPOINT +
    "px){.panel{inset:0 !important;width:100%;height:100%;max-height:none !important;border-radius:0}}" +
    "@media (prefers-reduced-motion:no-preference){.panel.open{animation:in .18s ease-out}}" +
    "@keyframes in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}";

  function place(el, extraY) {
    var side = options.position === "bottom-left" ? "left" : "right";
    var bottom = options.offsetY + (extraY || 0);
    el.style.bottom = bottom + "px";
    el.style[side] = options.offsetX + "px";
    // Keep the whole panel (including its header and close button) inside the viewport.
    if (extraY) el.style.maxHeight = "calc(100vh - " + (bottom + 16) + "px)";
  }

  function applyColors() {
    launcher.style.background = options.color;
    launcher.style.color = options.textColor;
  }

  function createLauncherIcon() {
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "26");
    svg.setAttribute("height", "26");
    svg.setAttribute("aria-hidden", "true");

    var bubble = document.createElementNS(ns, "path");
    bubble.setAttribute("d", "M7.9 20A9 9 0 1 0 4 16.1L2 22Z");
    bubble.setAttribute("fill", "none");
    bubble.setAttribute("stroke", "currentColor");
    bubble.setAttribute("stroke-width", "2");
    bubble.setAttribute("stroke-linecap", "round");
    bubble.setAttribute("stroke-linejoin", "round");
    svg.appendChild(bubble);

    [8, 12, 16].forEach(function (cx) {
      var dot = document.createElementNS(ns, "circle");
      dot.setAttribute("cx", String(cx));
      dot.setAttribute("cy", "12");
      dot.setAttribute("r", "1.1");
      dot.setAttribute("fill", "currentColor");
      svg.appendChild(dot);
    });
    return svg;
  }

  function setLauncherLabel(label) {
    launcher.setAttribute("aria-label", label);
    launcher.title = label;
  }

  function build() {
    host = document.createElement("div");
    host.setAttribute("data-mahavir-chat", "");
    root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;

    var style = document.createElement("style");
    style.textContent = CSS;
    root.appendChild(style);

    launcher = document.createElement("button");
    launcher.type = "button";
    launcher.className = "launcher";
    launcher.setAttribute("aria-haspopup", "dialog");
    launcher.setAttribute("aria-expanded", "false");
    setLauncherLabel(options.label);
    launcher.appendChild(createLauncherIcon());
    launcher.addEventListener("click", function () {
      if (state.open) close();
      else open();
    });
    place(launcher);
    applyColors();

    panel = document.createElement("div");
    panel.className = "panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", options.label);
    place(panel, 64);

    statusBox = document.createElement("div");
    statusBox.className = "status";
    statusBox.setAttribute("role", "alert");
    panel.appendChild(statusBox);

    root.appendChild(launcher);
    root.appendChild(panel);
    attach();
  }

  function attach() {
    if (!host.isConnected) document.body.appendChild(host);
  }

  function showStatus(text, withRetry) {
    statusBox.textContent = "";
    var p = document.createElement("p");
    p.textContent = text;
    statusBox.appendChild(p);
    if (withRetry) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = "Try again";
      b.addEventListener("click", function () {
        destroyFrame();
        createFrame();
      });
      statusBox.appendChild(b);
    }
    statusBox.className = "status show";
  }

  function hideStatus() {
    statusBox.className = "status";
  }

  function createFrame() {
    var iframe = document.createElement("iframe");
    var src = new URL("/embed/" + encodeURIComponent(siteKey), appOrigin);
    src.searchParams.set("host", window.location.origin);
    iframe.src = src.toString();
    iframe.title = options.label;
    iframe.setAttribute("allow", "clipboard-write");
    iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    state.iframe = iframe;
    state.ready = false;
    panel.insertBefore(iframe, statusBox);
    showStatus("Loading…", false);
    state.readyTimer = setTimeout(function () {
      if (!state.ready)
        showStatus("The chat could not be loaded. Please check your connection.", true);
    }, READY_TIMEOUT_MS);
  }

  function destroyFrame() {
    clearTimeout(state.readyTimer);
    if (state.iframe && state.iframe.parentNode) state.iframe.parentNode.removeChild(state.iframe);
    state.iframe = null;
    state.ready = false;
  }

  function open() {
    if (state.open) return;
    attach();
    state.lastFocus = document.activeElement;
    if (!state.iframe) createFrame(); // lazy-load on first open
    state.open = true;
    panel.className = "panel open";
    launcher.setAttribute("aria-expanded", "true");
    if (window.innerWidth <= MOBILE_BREAKPOINT) launcher.style.display = "none";
    if (state.ready && state.iframe) state.iframe.focus();
  }

  function close() {
    if (!state.open) return;
    state.open = false;
    panel.className = "panel";
    launcher.style.display = "";
    launcher.setAttribute("aria-expanded", "false");
    // Inside a shadow root document.activeElement is our host node; return focus to the launcher then.
    var last = state.lastFocus;
    var target =
      last && last !== host && last !== document.body && last.focus && last.isConnected
        ? last
        : launcher;
    try {
      target.focus();
    } catch {
      launcher.focus();
    }
  }

  function onMessage(event) {
    if (event.origin !== appOrigin || !state.iframe || event.source !== state.iframe.contentWindow)
      return;
    var data = event.data;
    if (!data || data.source !== MESSAGE_SOURCE || data.version !== PROTOCOL_VERSION) return;
    if (data.type === "ready") {
      state.ready = true;
      clearTimeout(state.readyTimer);
      hideStatus();
      state.iframe.contentWindow.postMessage(
        {
          source: MESSAGE_SOURCE,
          version: PROTOCOL_VERSION,
          type: "host-context",
          pageUrl: window.location.href,
        },
        appOrigin,
      );
      if (state.open) state.iframe.focus();
    } else if (data.type === "close" || data.type === "minimise") {
      // Both keep the conversation; the iframe stays loaded in the background.
      close();
    }
  }

  function loadConfig() {
    if (!window.fetch) return;
    fetch(new URL("/api/widget-config/" + encodeURIComponent(siteKey), appOrigin).toString(), {
      credentials: "omit",
    })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (body) {
        var c = body && body.config;
        if (!c) return;
        if (!script.hasAttribute("data-label") && c.launcher && c.launcher.label) {
          options.label = String(c.launcher.label).slice(0, 40);
          setLauncherLabel(options.label);
          panel.setAttribute("aria-label", options.label);
        }
        if (c.branding && /^#[0-9a-fA-F]{6}$/.test(c.branding.primaryColor || "")) {
          options.color = c.branding.primaryColor;
          if (/^#[0-9a-fA-F]{6}$/.test(c.branding.primaryTextColor || ""))
            options.textColor = c.branding.primaryTextColor;
          applyColors();
        }
      })
      .catch(function () {
        /* Launcher keeps its default styling; never break the host page. */
      });
  }

  function init() {
    build();
    window.addEventListener("message", onMessage);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && state.open) close();
    });
    // Single-page apps sometimes replace <body> content; re-attach if our node is removed.
    if (window.MutationObserver) {
      new MutationObserver(function () {
        if (!host.isConnected) attach();
      }).observe(document.body, { childList: true });
    }
    var idle =
      window.requestIdleCallback ||
      function (fn) {
        return setTimeout(fn, 1);
      };
    idle(loadConfig);
  }

  window[GLOBAL_KEY] = {
    version: PROTOCOL_VERSION,
    open: function () {
      open();
    },
    close: function () {
      close();
    },
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
