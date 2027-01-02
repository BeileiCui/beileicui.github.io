(() => {
  const root = document.querySelector(".visitor-globe[data-site]");
  if (!root) return;

  const site = root.dataset.site;
  const api = "https://feed-pulse.com/api/";
  const id = encodeURIComponent(site);
  const summary = root.querySelector("summary");
  const key = root.querySelector(".globe-key");
  const view = root.querySelector(".globe-view");
  const canvas = view.querySelector("canvas");
  const tip = view.querySelector(".globe-tip");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const rad = Math.PI / 180;
  const refreshMs = 30000;
  let longitude = 110;
  let pins = [];
  let selected;
  let drag;
  let hovering = false;
  let renderMap;
  let lastUpdate = 0;
  let updating = false;

  // A settings visit never counts, even if this browser blocks local storage.
  function excludeVisit() {
    const preference = "_fp_ignore_" + site;
    const url = new URL(location.href);
    const setting = url.searchParams.get("ignore_me");
    if (setting !== "true" && setting !== "false") {
      try {
        return localStorage.getItem(preference) === "1";
      } catch {
        return false;
      }
    }

    url.searchParams.delete("ignore_me");
    history.replaceState(history.state, "", url);
    const notice = document.createElement("div");
    notice.className = "alert alert-info text-center";
    notice.setAttribute("role", "status");
    document.querySelector('[role="main"]').prepend(notice);

    function save(exclude) {
      try {
        if (exclude) localStorage.setItem(preference, "1");
        else localStorage.removeItem(preference);
      } catch {
        notice.className = "alert alert-warning text-center";
        notice.textContent = "Could not save this setting. Allow site storage and reopen the settings link. This visit was not counted.";
        return;
      }
      document.title = (exclude ? "Visits excluded" : "Visit counting restored") + " | " + document.title.trim();
      notice.textContent = exclude
        ? "Visits from this browser are now excluded from the globe."
        : "Visits from this browser will count again starting with your next visit.";
    }

    if (setting === "true") {
      save(true);
    } else {
      // Opening a shared link alone should never undo an existing opt-out.
      const restore = document.createElement("button");
      restore.type = "button";
      restore.className = "btn btn-sm btn-primary";
      restore.textContent = "Resume counting";
      restore.addEventListener("click", () => save(false));
      notice.append("Count future visits from this browser? ", restore);
    }
    return true;
  }

  // Keep FeedPulse's per-page deduplication and session handling.
  async function registerVisit() {
    const claimed = "__fpTracked_" + site;
    if (window[claimed]) return;
    window[claimed] = true;
    if (excludeVisit()) return;
    let session = Math.random().toString(36).slice(2);
    try {
      session = sessionStorage.getItem("_ltf_sid") || session;
      sessionStorage.setItem("_ltf_sid", session);
    } catch {
      // Storage may be disabled. Keep the session identifier in memory only.
    }
    await fetch(api + "track/" + id, {
      method: "POST",
      credentials: "omit",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        host: location.host,
        landing_page: location.pathname,
        referrer: document.referrer || "direct",
        title: document.title.slice(0, 160),
        session_id: session,
      }),
    });
  }

  async function loadJSON(url) {
    const response = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("Unavailable visitor data");
    return response.json();
  }

  const registered = Promise.race([registerVisit().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 2000))]);
  let coordinates;
  const counts = (n, one, many) => n.toLocaleString("en-US") + " " + (n === 1 ? one : many);
  const visits = (n) => counts(n, "Visit", "Visits");

  // Use the cumulative snapshot for both totals and pin sizes. The rolling window only controls highlighting.
  async function refresh() {
    if (updating || Date.now() - lastUpdate < refreshMs - 1000) return;
    updating = true;
    const started = Date.now();
    try {
      await registered;
      const [history, recent, locations] = await Promise.all([
        loadJSON(api + "widget/flags/" + id + "?include_bots=0"),
        loadJSON(api + "visitor-map/" + id + "?hours=24&limit=400").catch(() => null),
        coordinates || loadJSON(root.dataset.locations).catch(() => null),
      ]);
      if (!Number.isSafeInteger(history.all_time) || !Array.isArray(history.countries)) throw new Error("Missing cumulative totals");
      coordinates = locations;
      const active = new Set(recent?.countries?.map((country) => country.country_code));
      const countries = history.countries.filter(({ country_code, count }) => /^[A-Z]{2}$/.test(country_code) && country_code !== "XX" && count > 0);
      const list = document.createDocumentFragment();
      const next = [];
      for (const country of countries) {
        const { country_code: code, count } = country;
        const name = country.country_name || code;
        const hot = active.has(code);
        const row = document.createElement("li");
        const number = document.createElement("strong");
        number.textContent = count.toLocaleString("en-US");
        row.toggleAttribute("data-recent", hot);
        row.append(name, number);
        list.append(row);
        if (locations?.[code]) {
          const [lon, lat] = locations[code];
          next.push({ code, name, count, hot, lon, lat: lat * rad });
        }
      }
      summary.textContent = visits(history.all_time) + " · " + counts(countries.length, "Country/Region", "Countries/Regions");
      root.querySelector("ul").replaceChildren(list);
      pins = next.sort((a, b) => a.count - b.count);
      key.hidden = !recent?.countries || !pins.length;
      draw(performance.now());
    } catch {
      // Don't show zeroes or lose a good snapshot when the provider is offline.
      if (!lastUpdate) summary.textContent = "Visit statistics unavailable";
    } finally {
      lastUpdate = started;
      updating = false;
    }
  }

  // The map and ISO label points come from public-domain Natural Earth 1:50m data.
  // Precompute an inverse orthographic projection. Spinning then only shifts the texture longitude.
  const ctx = canvas.getContext("2d");
  const size = canvas.width;
  const radius = size / 2;
  const tilt = 10 * rad;
  const sinTilt = Math.sin(tilt);
  const cosTilt = Math.cos(tilt);

  async function prepareMap() {
    const image = new Image();
    image.src = root.dataset.map;
    await image.decode();
    const { width, height } = image;
    const source = document.createElement("canvas");
    source.width = width;
    source.height = height;
    const sourceContext = source.getContext("2d");
    sourceContext.drawImage(image, 0, 0);
    const texture = new Uint32Array(sourceContext.getImageData(0, 0, width, height).data.buffer);
    const frame = ctx.createImageData(size, size);
    const pixels = new Uint32Array(frame.data.buffer);
    const lookup = new Uint32Array(pixels.length);
    for (let i = 0; i < pixels.length; i++) {
      const x = ((i % size) + 0.5) / radius - 1;
      const y = 1 - (Math.floor(i / size) + 0.5) / radius;
      const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
      const lon = Math.atan2(x, z * cosTilt - y * sinTilt);
      const lat = Math.asin(y * cosTilt + z * sinTilt);
      const column = Math.floor((0.5 + lon / (2 * Math.PI)) * width);
      const row = Math.min(height - 1, Math.floor((0.5 - lat / Math.PI) * height));
      lookup[i] = row * width + column;
    }
    const shade = ctx.createRadialGradient(size * 0.33, size * 0.27, 0, radius, radius, radius);
    shade.addColorStop(0, "rgba(182, 243, 255, 0.27)");
    shade.addColorStop(0.5, "rgba(0, 42, 105, 0.04)");
    shade.addColorStop(0.88, "rgba(0, 22, 65, 0.52)");
    shade.addColorStop(0.98, "rgba(1, 24, 54, 0.8)");
    shade.addColorStop(1, "rgba(90, 202, 255, 0.75)");
    renderMap = () => {
      const shift = Math.round((longitude * width) / 360);
      for (let i = 0; i < pixels.length; i++) {
        const index = lookup[i];
        pixels[i] = texture[index - (index % width) + ((index + shift) % width)];
      }
      ctx.putImageData(frame, 0, 0);
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, size, size);
    };
    view.hidden = false;
    draw(performance.now());
  }

  function circle(pin, radius, color, stroke = false) {
    ctx.beginPath();
    ctx.arc(pin.x, pin.y, radius, 0, 2 * Math.PI);
    if (stroke) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else {
      ctx.fillStyle = color;
      ctx.fill();
    }
  }

  function draw(time) {
    if (!renderMap) return;
    renderMap();
    for (const pin of pins) {
      const delta = (pin.lon - longitude) * rad;
      const north = Math.sin(pin.lat);
      const front = Math.cos(pin.lat) * Math.cos(delta);
      pin.visible = cosTilt * front + sinTilt * north > 0;
      if (!pin.visible) continue;
      pin.x = radius * (1 + Math.cos(pin.lat) * Math.sin(delta));
      pin.y = radius * (1 - cosTilt * north + sinTilt * front);
      const weight = Math.log2(pin.count + 1);
      const r = 6 + (20 * weight) / (7 + weight);
      const color = pin.hot ? "#ff7a1a" : "#1676f3";
      if (pin.hot && !motion.matches) {
        const phase = (time % 1900) / 1900;
        ctx.globalAlpha = 1 - phase;
        circle(pin, r + 4 + 26 * phase, color, true);
        ctx.globalAlpha = 1;
      }
      circle(pin, r + 5, "#002c6080");
      circle(pin, r + 2.5, "white");
      circle(pin, r, color);
    }
    const current = pins.find((pin) => pin.visible && pin.code === selected);
    tip.hidden = !current;
    if (current) {
      const label = current.name + " · " + visits(current.count);
      if (tip.textContent !== label) tip.textContent = label;
      const half = tip.offsetWidth / 2;
      const x = (current.x / size) * view.clientWidth;
      tip.style.left = Math.max(half, Math.min(view.clientWidth - half, x)) + "px";
      tip.style.top = Math.max(tip.offsetHeight, (current.y / size) * view.clientHeight - 13) + "px";
    }
  }

  function rotate(degrees) {
    selected = null;
    longitude = (((longitude + degrees) % 360) + 360) % 360;
  }

  function inspect(event) {
    const bounds = canvas.getBoundingClientRect();
    const scale = size / bounds.width;
    const x = (event.clientX - bounds.left) * scale;
    const y = (event.clientY - bounds.top) * scale;
    let best = 14 * scale;
    selected = null;
    for (const pin of pins) {
      const distance = Math.hypot(pin.x - x, pin.y - y);
      if (pin.visible && distance < best) {
        best = distance;
        selected = pin.code;
      }
    }
    draw(performance.now());
  }

  canvas.addEventListener("pointerdown", (event) => {
    drag = { x: event.clientX, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!drag) {
      hovering = event.pointerType !== "touch";
      inspect(event);
      return;
    }
    const dx = drag.x - event.clientX;
    if (!drag.moved && Math.abs(dx) < 3) return;
    drag = { x: event.clientX, moved: true };
    rotate((dx * 150) / canvas.clientWidth);
    draw(performance.now());
  });
  canvas.addEventListener("pointerup", (event) => {
    if (drag && !drag.moved) inspect(event);
    drag = null;
  });
  canvas.addEventListener("pointercancel", () => {
    drag = null;
  });
  canvas.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "touch") return;
    hovering = false;
    selected = null;
    tip.hidden = true;
  });
  canvas.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Escape"].includes(event.key)) return;
    event.preventDefault();
    rotate(event.key === "Escape" ? 0 : event.key === "ArrowLeft" ? -15 : 15);
    draw(performance.now());
  });
  canvas.addEventListener("blur", () => {
    selected = null;
    tip.hidden = true;
  });

  // Count the page load even if nobody scrolls down. Only poll and animate while the globe is in view.
  let timer;
  let poll;
  let previous;
  let mapReady;
  let visible = false;
  root.hidden = false;
  function updateVisibility() {
    clearInterval(timer);
    clearInterval(poll);
    if (!visible || document.hidden) return;
    // If the map image fails, the expandable country totals still work.
    mapReady ||= prepareMap().catch(() => {
      view.hidden = true;
      mapReady = null;
    });
    refresh();
    poll = setInterval(refresh, refreshMs);
    previous = performance.now();
    timer = setInterval(() => {
      const now = performance.now();
      const elapsed = Math.min(100, now - previous);
      previous = now;
      if (document.hidden || motion.matches || view.hidden) return;
      if (!hovering && !drag && !selected && !canvas.matches(":focus-visible")) rotate(elapsed * 0.004);
      draw(now);
    }, 40);
  }
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    updateVisibility();
  });
  observer.observe(root);
  document.addEventListener("visibilitychange", updateVisibility);
})();
