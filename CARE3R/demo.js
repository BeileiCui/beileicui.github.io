import { PointCloud, sizeCanvas } from "./cloud-view.js?v=4";

const modelKeys = ["care", "pi3", "dav3"];
const palette = { care: "#7de0ce", pi3: "#eea374", dav3: "#ba9de8", fs: "#ccd9df" };
const captions = {
  hover: "The side view shows sustained hover in Clip 012. Compare how much separation each model reconstructs as the knife moves.",
  transition: "Follow the knife through its approach, contact, and lift in Clip 001. The annotation comes from the synchronized side view.",
  second: "This example follows hover in Clip 005 as the geometry around the knife tip changes.",
  hold: "In Clip 001, the tip rests on the tissue before lifting away. Watch the CARE3R gap stay close to zero during contact and widen as the tip lifts.",
  touches:
    "The knife touches the tissue twice in Clip 012. The two dips in the CARE3R curve correspond to the touches, with a clear rise between them.",
};
const path = "/assets/CARE3R/demo/v4/";
const signed = (v) => {
  const precision = Math.abs(v - 0.5) < 0.005 ? 3 : 2;
  if (Math.abs(v) < 0.005) return "0.00 mm";
  return (v > 0 ? "+" : "") + v.toFixed(precision) + " mm";
};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

function waitForVideo(video, event) {
  return new Promise((resolve, reject) => {
    function finish(ok) {
      clearTimeout(timeout);
      video.removeEventListener(event, success);
      video.removeEventListener("error", failure);
      if (ok) resolve();
      else reject(Error("Unable to decode demo video"));
    }
    const success = () => finish(true),
      failure = () => finish(false);
    const timeout = setTimeout(failure, 14000);
    video.addEventListener(event, success, { once: true });
    video.addEventListener("error", failure, { once: true });
  });
}

export function bindDemo() {
  const shell = document.querySelector("#demoShell");
  const $ = (s) => shell.querySelector(s),
    $$ = (s) => [...shell.querySelectorAll(s)];
  const video = $("#demoInput"),
    timeline = $("#timeline"),
    play = $("#playToggle"),
    status = $("#demoStatus");
  const chart = $("#gapChart"),
    arrow = $("#demoTip");
  const primary = $("#demoPrimary"),
    side = $("#demoSide");
  const primaryCtx = primary.getContext("2d"),
    sideCtx = side.getContext("2d");
  const sideArrow = $("#demoSideTip");
  const posters = [$("#demoInputPoster"), $("#demoSidePoster")];
  video.defaultPlaybackRate = 0.5;
  const tabs = $$("[data-scene]");
  const speed = $("#demoSpeed");
  const cache = new Map();
  let playFromStart = true;
  let scene,
    clouds,
    index = -1,
    change = 0,
    selected = "",
    moving = null,
    loaded = false,
    callback;
  let camera = { yaw: 0.65, pitch: -0.18, zoom: 1 };

  async function download(name) {
    if (cache.has(name)) return cache.get(name);
    const requests = Promise.all([
      fetch(path + name + ".json"),
      fetch(path + name + ".depth.gz"),
      fetch(path + name + "-colors.bin.gz"),
    ]).then(async ([a, b, c]) => {
      if (!a.ok || !b.ok || !c.ok) throw Error("Unable to load reconstruction samples");
      const json = await a.json();
      const [depthData, colorData] = await Promise.all([
        new Response(b.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(),
        new Response(c.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(),
      ]);
      const depth = new Uint16Array(depthData);
      const colors = new Uint8Array(colorData);
      if (depth.length !== json.rows.length * modelKeys.length * json.grid ** 2) throw Error("Incorrect reconstruction length");
      if (colors.length !== json.rows.length * json.grid ** 2 * 3) throw Error("Incorrect point-color length");
      return { ...json, depth, colors };
    });
    // Keep memory usage bounded as visitors switch between the five sequences.
    if (cache.size >= 3) cache.delete(cache.keys().next().value);
    cache.set(name, requests);
    requests.catch(() => {
      if (cache.get(name) === requests) cache.delete(name);
    });
    return requests;
  }

  function drawChart() {
    if (!scene || index < 0) return;
    const { w, h, ratio } = sizeCanvas(chart);
    const ctx = chart.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const width = w / ratio,
      height = h / ratio;
    const pad = { l: 33, r: 14, t: 10, b: 17 };
    const bottom = height - pad.b;
    const { rows, range } = scene;
    const x = (i) => pad.l + (i / (rows.length - 1)) * (width - pad.l - pad.r);
    const y = (v) => bottom - ((v - range[0]) / (range[1] - range[0])) * (bottom - pad.t);
    ctx.clearRect(0, 0, width, height);
    ctx.font = "10px monospace";
    ctx.lineWidth = 1;
    const tick = range[1] - range[0] <= 20 ? 5 : 10;
    for (let v = Math.ceil(range[0] / tick) * tick; v <= range[1]; v += tick) {
      ctx.strokeStyle = v === 0 ? "#789498" : "#2b4a54";
      ctx.fillStyle = "#a0b7bf";
      ctx.beginPath();
      ctx.moveTo(pad.l, y(v));
      ctx.lineTo(width - pad.r, y(v));
      ctx.stroke();
      ctx.fillText(String(v), 8, y(v) + 3);
    }
    for (const key of ["fs", "dav3", "pi3", "care"]) {
      ctx.strokeStyle = palette[key];
      ctx.lineWidth = key === "care" ? 2.5 : 1.2;
      ctx.setLineDash(key === "fs" ? [3, 3] : []);
      ctx.beginPath();
      rows.forEach((r, i) => (i === 0 ? ctx.moveTo(x(i), y(r[key])) : ctx.lineTo(x(i), y(r[key]))));
      ctx.stroke();
    }
    ctx.strokeStyle = "#f7cc72";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(x(index), pad.t);
    ctx.lineTo(x(index), bottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#f7cc72";
    ctx.beginPath();
    ctx.arc(x(index), y(rows[index].care), 3.7, 0, 2 * Math.PI);
    ctx.fill();
  }

  function drawClouds() {
    if (!scene || index < 0 || !clouds) return;
    clouds.forEach((cloud, i) => cloud.draw(scene.view, camera, scene.rows[index].endpoints[modelKeys[i]]));
  }

  function present(frame, force = false) {
    if (!scene || !loaded || video.readyState < 2 || (!force && index === frame)) return;
    index = frame;
    const r = scene.rows[index];
    video.dataset.frame = r.frame;
    function showState(badge, state) {
      badge.textContent = ["Hover", "Near contact", "Contact"][state];
      badge.closest(".observation").dataset.state = state;
    }
    showState($("#stateTag"), r.state);
    for (const key of modelKeys) showState($("[data-prediction=" + key + "]"), r.states[key]);
    $("#timeLabel").textContent = "Frame " + (index + 1) + " / " + scene.rows.length;
    timeline.value = index;
    timeline.setAttribute("aria-valuetext", "Frame " + (index + 1) + " of " + scene.rows.length);
    $("#fsReadout").textContent = "FS " + signed(r.fs);
    const half = video.videoWidth / 2;
    primaryCtx.drawImage(video, 0, 0, half, video.videoHeight, 0, 0, primary.width, primary.height);
    sideCtx.drawImage(video, half, 0, half, video.videoHeight, 0, 0, side.width, side.height);
    for (const canvas of [primary, side]) {
      canvas.dataset.frame = r.frame;
      canvas.hidden = false;
    }
    for (const poster of posters) poster.hidden = true;
    function mark(el, [u, v], [x, y, size]) {
      el.style.left = (100 * (u - x)) / size + "%";
      el.style.top = (100 * (v - y)) / size + "%";
      el.hidden = false;
    }
    mark(arrow, r.tip, scene.crop);
    mark(sideArrow, r.sideTip, scene.sideCrop);
    const m = scene.grid ** 2;
    modelKeys.forEach((key, i) => {
      $("[data-gap=" + key + "]").textContent = signed(r[key]);
      if (!clouds) return;
      const offset = (index * modelKeys.length + i) * m;
      const colorOffset = index * m * 3;
      clouds[i].setFrame(scene.depth.subarray(offset, offset + m), scene.colors.subarray(colorOffset, colorOffset + m * 3), r);
    });
    drawClouds();
    drawChart();
  }

  function at(t, rounded) {
    if (!scene) return 0;
    return clamp(rounded ? Math.round(t * scene.fps) : Math.floor(t * scene.fps + 0.001), 0, scene.rows.length - 1);
  }

  function sync() {
    if (!video.paused) {
      if (video.requestVideoFrameCallback) {
        callback = video.requestVideoFrameCallback((_, meta) => {
          present(at(meta.mediaTime, true));
          sync();
        });
      } else {
        callback = requestAnimationFrame(() => {
          present(at(video.currentTime, false));
          sync();
        });
      }
    }
  }

  function halt() {
    if (video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(callback);
    else cancelAnimationFrame(callback);
  }

  function setPlayback(active) {
    play.textContent = active ? "Pause" : "Play";
  }

  async function load(name) {
    if (name === selected && loaded) return;
    const req = ++change;
    loaded = false;
    playFromStart = true;
    index = -1;
    selected = name;
    scene = null;
    video.pause();
    arrow.hidden = sideArrow.hidden = true;
    for (const canvas of [primary, side]) {
      delete canvas.dataset.frame;
      canvas.hidden = true;
    }
    for (const poster of posters) poster.hidden = false;
    play.disabled = timeline.disabled = true;
    $("#sceneCaption").textContent = captions[name];
    $("#timeLabel").textContent = "Loading clip…";
    $("#fsReadout").textContent = "FS reference";
    for (const v of $$("[data-gap], .compare-state")) v.textContent = "…";
    for (const header of $$(".observation")) delete header.dataset.state;
    chart.getContext("2d").clearRect(0, 0, chart.width, chart.height);
    tabs.forEach((btn) => {
      const selectedTab = btn.dataset.scene === name;
      btn.classList.toggle("selected", selectedTab);
      btn.setAttribute("aria-pressed", selectedTab);
    });
    for (const panel of $$("[data-compare]")) {
      const img = panel.querySelector("img");
      img.src = path + name + "-" + panel.dataset.compare + ".webp";
      img.hidden = false;
      panel.querySelectorAll("canvas").forEach((c) => {
        c.hidden = true;
      });
    }
    posters[0].src = path + name + "-input.webp";
    posters[1].src = path + name + "-side.webp";
    video.removeAttribute("data-frame");
    status.textContent = "Loading synchronized video and point clouds…";
    try {
      const playable = waitForVideo(video, "loadeddata");
      video.src = path + name + ".mp4";
      video.load();
      video.playbackRate = video.defaultPlaybackRate;
      const [data] = await Promise.all([download(name), playable]);
      if (req !== change) return;
      scene = data;
      const values = scene.rows.flatMap((r) => Object.keys(palette).map((key) => r[key]));
      scene.range = [Math.min(-2, Math.floor(Math.min(...values) - 1)), Math.max(6, Math.ceil(Math.max(...values) + 1))];
      if (!clouds) {
        try {
          clouds = $$("[data-compare]").map((panel) => new PointCloud(panel));
        } catch {
          clouds = null;
        }
      }
      clouds?.forEach((cloud) => cloud.configure(scene));
      camera = { yaw: scene.view.yaw, pitch: scene.view.pitch, zoom: 1 };
      timeline.max = scene.rows.length - 1;
      // Seek well within the selected sample's time range so a boundary does not select its neighbor.
      const seeking = waitForVideo(video, "seeked");
      video.currentTime = (scene.poster + 0.25) / scene.fps;
      await seeking;
      if (req !== change) return;
      loaded = true;
      status.textContent = clouds ? "" : "Live rotation requires WebGL. The three point clouds show the opening frame.";
      play.disabled = timeline.disabled = !clouds;
      present(scene.poster, true);
    } catch (error) {
      if (req !== change) return;
      $("#timeLabel").textContent = "Preview";
      status.textContent = "The interactive comparison could not load. Select the clip again to retry.";
      console.warn("CARE3R demo:", error.message);
    }
  }

  function rotate(yaw, pitch) {
    camera.yaw = clamp(yaw, -1.1, 1.1);
    camera.pitch = clamp(pitch, -0.65, 0.65);
    drawClouds();
  }
  function zoom(delta) {
    camera.zoom = clamp(camera.zoom + delta, 0.72, 1.6);
    drawClouds();
  }
  function seek(n) {
    if (!loaded) return;
    video.pause();
    playFromStart = false;
    video.currentTime = (n + 0.25) / scene.fps;
  }

  tabs.forEach((btn) => btn.addEventListener("click", () => load(btn.dataset.scene)));
  speed.addEventListener("click", () => {
    const slow = speed.getAttribute("aria-pressed") !== "true";
    video.defaultPlaybackRate = slow ? 0.5 : 1;
    video.playbackRate = video.defaultPlaybackRate;
    speed.setAttribute("aria-pressed", slow);
  });
  play.addEventListener("click", async () => {
    if (!loaded) return;
    if (!video.paused) {
      video.pause();
      return;
    }
    if (video.ended || playFromStart || index === scene.rows.length - 1) video.currentTime = 0;
    playFromStart = false;
    try {
      await video.play();
    } catch {
      status.textContent = "Playback could not start. Use the slider to inspect individual frames.";
    }
  });
  video.addEventListener("play", () => {
    setPlayback(true);
    halt();
    sync();
  });
  video.addEventListener("pause", () => {
    setPlayback(false);
    halt();
    if (loaded && !video.seeking) present(at(video.currentTime, false), true);
  });
  video.addEventListener("ended", () => {
    if (scene) present(scene.rows.length - 1);
  });
  video.addEventListener("seeked", () => present(at(video.currentTime, false), true));
  timeline.addEventListener("input", () => seek(Number(timeline.value)));
  $("#viewFront").addEventListener("click", () => rotate(0, 0));
  $("#viewReset").addEventListener("click", () => {
    if (!scene) return;
    camera.zoom = 1;
    rotate(scene.view.yaw, scene.view.pitch);
  });
  $("#zoomOut").addEventListener("click", () => zoom(-0.15));
  $("#zoomIn").addEventListener("click", () => zoom(0.15));
  for (const canvas of $$("[data-compare] canvas:not(.gap-overlay)")) {
    canvas.addEventListener("pointerdown", (e) => {
      moving = [e.clientX, e.clientY, e.pointerId];
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!moving || moving[2] !== e.pointerId) return;
      rotate(camera.yaw + (e.clientX - moving[0]) * 0.009, camera.pitch + (e.clientY - moving[1]) * 0.007);
      moving = [e.clientX, e.clientY, e.pointerId];
    });
    canvas.addEventListener("lostpointercapture", () => {
      moving = null;
    });
    canvas.addEventListener("keydown", (e) => {
      const offsets = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] };
      if (!offsets[e.key]) return;
      e.preventDefault();
      const [a, b] = offsets[e.key];
      rotate(camera.yaw + a, camera.pitch + b);
    });
  }
  new ResizeObserver(() => {
    drawClouds();
    drawChart();
  }).observe(shell);
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        if (!selected) load("hover");
        observer.disconnect();
      }
    },
    { rootMargin: "280px" }
  );
  observer.observe(shell);
}
