(() => {
  if (window.__vsoLoaded) return;
  window.__vsoLoaded = true;

  const MIN = 0.1;
  const MAX = 16; // giới hạn playbackRate của Chromium
  const STEP = 0.1;
  const PRESETS = [0.5, 1, 1.25, 1.5, 2, 3];

  // null = extension không can thiệp, trang tự quyết định tốc độ.
  let desired = null;
  let host = null; // phần tử chứa overlay (shadow host)
  let ui = null; // tham chiếu tới các phần tử trong overlay
  let lastToggle = 0;

  const clamp = (v) => Math.min(MAX, Math.max(MIN, Math.round(v * 100) / 100));

  function send(message) {
    try {
      return chrome.runtime.sendMessage(message);
    } catch {
      // Extension vừa được reload: content script cũ không còn kết nối.
      return Promise.resolve(undefined);
    }
  }

  // ---------- Áp tốc độ lên media ----------

  function collectMedia(root, out) {
    root.querySelectorAll("video, audio").forEach((el) => out.push(el));
    root.querySelectorAll("*").forEach((el) => {
      if (el.shadowRoot) collectMedia(el.shadowRoot, out);
    });
    return out;
  }

  function setRate(el, rate) {
    if (el.playbackRate !== rate) {
      try {
        el.playbackRate = rate;
      } catch {}
    }
  }

  function applyAll(rate) {
    collectMedia(document, []).forEach((el) => setRate(el, rate));
  }

  function currentRate() {
    if (desired != null) return desired;
    const media = collectMedia(document, []);
    const playing = media.find((el) => !el.paused) || media[0];
    return playing ? playing.playbackRate : 1;
  }

  // Video mới xuất hiện hoặc trang tự đổi tốc độ (vd. YouTube chuyển bài) => áp lại.
  // Sự kiện media không bubble nhưng vẫn bắt được ở pha capture.
  for (const type of ["loadstart", "loadedmetadata", "play", "playing", "ratechange"]) {
    document.addEventListener(
      type,
      (e) => {
        const el = e.target;
        if (desired != null && el instanceof HTMLMediaElement) setRate(el, desired);
      },
      true
    );
  }

  function onSpeed(speed) {
    if (speed == null) {
      desired = null;
      applyAll(1);
    } else {
      desired = speed;
      applyAll(speed);
    }
    render();
  }

  // Người dùng đổi tốc độ từ overlay: áp ngay tại frame này rồi báo các frame khác.
  function commit(speed) {
    const value = speed == null ? null : clamp(speed);
    onSpeed(value);
    send({ type: "vso-set", speed: value });
  }

  // ---------- Overlay ----------

  const CSS = `
    :host { all: initial; }
    .card {
      position: fixed; top: 16px; right: 16px; z-index: 2147483647;
      width: 240px; box-sizing: border-box; padding: 12px 14px 14px;
      background: rgba(22, 22, 26, 0.94); color: #f2f2f4;
      border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 12px;
      box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
      font: 13px/1.4 system-ui, "Segoe UI", sans-serif;
      user-select: none;
    }
    .head { display: flex; align-items: center; justify-content: space-between; }
    .title { font-size: 11px; letter-spacing: .06em; text-transform: uppercase; color: #9a9aa6; }
    .close { all: unset; cursor: pointer; padding: 0 4px; font-size: 16px; color: #9a9aa6; }
    .close:hover { color: #fff; }
    .row { display: flex; align-items: center; justify-content: space-between; margin: 6px 0 8px; }
    .value { font-size: 30px; font-weight: 650; font-variant-numeric: tabular-nums; }
    .value small { font-size: 16px; font-weight: 500; color: #9a9aa6; margin-left: 2px; }
    button.step {
      all: unset; cursor: pointer; width: 34px; height: 34px; border-radius: 8px;
      text-align: center; font-size: 20px; background: rgba(255, 255, 255, 0.08);
    }
    button.step:hover { background: rgba(255, 255, 255, 0.16); }
    input[type=range] { width: 100%; margin: 0 0 10px; accent-color: #4f9cff; cursor: pointer; }
    .presets { display: grid; grid-template-columns: repeat(6, 1fr); gap: 4px; }
    .presets button {
      all: unset; cursor: pointer; padding: 5px 0; border-radius: 6px; text-align: center;
      font-size: 12px; background: rgba(255, 255, 255, 0.08);
    }
    .presets button:hover { background: rgba(255, 255, 255, 0.16); }
    .presets button.on { background: #4f9cff; color: #06121f; font-weight: 600; }
    .foot { display: flex; justify-content: space-between; align-items: center; margin-top: 10px; }
    .hint { font-size: 11px; color: #7d7d8a; }
    .reset { all: unset; cursor: pointer; font-size: 12px; color: #4f9cff; }
    .reset:hover { text-decoration: underline; }
  `;

  function buildOverlay() {
    host = document.createElement("div");
    host.id = "vso-host";
    const root = host.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = CSS;

    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <div class="head">
        <span class="title">Tốc độ video</span>
        <button class="close" title="Đóng (Esc)">×</button>
      </div>
      <div class="row">
        <button class="step" data-d="-1" title="Chậm hơn (←/↓)">−</button>
        <span class="value"><span class="num">1.00</span><small>×</small></span>
        <button class="step" data-d="1" title="Nhanh hơn (→/↑)">+</button>
      </div>
      <input type="range" min="0.1" max="4" step="0.05" value="1">
      <div class="presets"></div>
      <div class="foot">
        <span class="hint">←/→ ±0.1 · Esc đóng</span>
        <button class="reset">Đặt lại 1×</button>
      </div>
    `;

    const presets = card.querySelector(".presets");
    for (const p of PRESETS) {
      const b = document.createElement("button");
      b.textContent = String(p);
      b.dataset.v = String(p);
      b.addEventListener("click", () => commit(p));
      presets.appendChild(b);
    }

    card.querySelectorAll("button.step").forEach((b) =>
      b.addEventListener("click", () => nudge(Number(b.dataset.d)))
    );
    const slider = card.querySelector("input[type=range]");
    slider.addEventListener("input", () => commit(Number(slider.value)));
    card.querySelector(".reset").addEventListener("click", () => commit(null));
    card.querySelector(".close").addEventListener("click", closeOverlay);
    card.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        nudge(e.deltaY < 0 ? 1 : -1);
      },
      { passive: false }
    );
    // Click trong overlay không được lọt xuống trang (vd. làm video pause).
    for (const type of ["click", "dblclick", "mousedown", "mouseup", "pointerdown", "pointerup"]) {
      card.addEventListener(type, (e) => e.stopPropagation());
    }

    root.append(style, card);
    ui = {
      num: card.querySelector(".num"),
      slider,
      presetButtons: [...presets.children],
    };
  }

  function nudge(direction) {
    commit(currentRate() + direction * STEP);
  }

  function render() {
    if (!host || !ui) return;
    const rate = currentRate();
    ui.num.textContent = rate.toFixed(2);
    ui.slider.value = String(Math.min(4, rate));
    ui.presetButtons.forEach((b) => b.classList.toggle("on", Number(b.dataset.v) === rate));
  }

  // Khi fullscreen, chỉ phần tử fullscreen được hiển thị => overlay phải nằm bên trong nó.
  function overlayParent() {
    const fs = document.fullscreenElement;
    if (fs && !(fs instanceof HTMLMediaElement) && !(fs instanceof HTMLIFrameElement)) return fs;
    return document.documentElement;
  }

  // Frame nào hiển thị overlay: frame đang giữ phần tử fullscreen thật sự,
  // còn bình thường thì là frame trên cùng.
  function shouldHostOverlay() {
    const fs = document.fullscreenElement;
    if (fs) return !(fs instanceof HTMLIFrameElement);
    return window.top === window;
  }

  function openOverlay() {
    if (!host) buildOverlay();
    overlayParent().appendChild(host);
    render();
  }

  function closeOverlay() {
    if (host) host.remove();
  }

  const isOpen = () => !!host && host.isConnected;

  function toggle() {
    const now = Date.now();
    if (now - lastToggle < 250) return; // chống kích hoạt đúp (command + keydown)
    lastToggle = now;
    if (isOpen()) closeOverlay();
    else if (shouldHostOverlay()) openOverlay();
  }

  document.addEventListener("fullscreenchange", () => {
    if (!isOpen()) return;
    if (shouldHostOverlay()) overlayParent().appendChild(host);
    else closeOverlay();
  });

  // ---------- Bàn phím ----------

  function isEditable(target) {
    if (!(target instanceof Element)) return false;
    return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
  }

  window.addEventListener(
    "keydown",
    (e) => {
      // Dự phòng khi phím tắt của extension chưa được đăng ký (bị trùng với extension khác).
      if (e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && e.code === "KeyS") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) send({ type: "vso-request-toggle" });
        return;
      }

      if (!isOpen() || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target !== host && isEditable(e.target)) return;

      let handled = true;
      if (e.key === "Escape") closeOverlay();
      else if (e.key === "ArrowUp" || e.key === "ArrowRight") nudge(1);
      else if (e.key === "ArrowDown" || e.key === "ArrowLeft") nudge(-1);
      else handled = false;

      if (handled) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true
  );

  // ---------- Liên lạc với service worker ----------

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg) return;
    if (msg.type === "vso-toggle") toggle();
    else if (msg.type === "vso-speed" && msg.speed !== desired) onSpeed(msg.speed);
  });

  // Frame mới nạp (reload, iframe xuất hiện sau) lấy lại tốc độ đang dùng của tab.
  Promise.resolve(send({ type: "vso-get" }))
    .then((res) => {
      if (res && res.speed != null) onSpeed(res.speed);
    })
    .catch(() => {});
})();
