const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const bib = `@inproceedings{cui2027care3r,
  title = {CARE3R: Contact-Aware Feed-Forward 3D Reconstruction for Surgical Endoscopy},
  author = {Cui, Beilei and Huang, Yiming and Fang, Zhiwei and Tang, Zhiqing and Su, Mingwu and Gao, Huxin and Wang, Guankun and Liu, Changjing and Shao, Liangjing and Bai, Long and Ren, Hongliang},
  booktitle = {International Conference on Learning Representations},
  year = {2027}
}`;

const sceneMeta = {
  hover: { caption: "A sustained hover interval. The signed gap remains positive as the instrument moves." },
  transition: { caption: "A contact-to-hover transition. The signed gap narrows near contact and opens as the tip lifts." },
  stereo: { caption: "A stereo session evaluated from its monocular endoscopic input." },
  ood: { caption: "An out-of-domain monocular clip. No FS reference curve is available for this clip." },
};
const curves = { care: [], pi3: [], dav3: [], fs: [] };
let activeScene = "hover",
  rows = [],
  selectedModel = "care",
  frameIndex = 28;
let rotX = -0.18,
  rotY = 0.56,
  zoom = 1,
  dragging = false,
  pointer = { x: 0, y: 0 };

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}
function cleanNumber(v) {
  if (v === null || v === undefined || v === "") return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}
function buildCurves(data) {
  rows = data;
  for (const key of Object.keys(curves)) curves[key] = data.map((r) => cleanNumber(r[key]));
}
async function loadScene(name) {
  activeScene = name;
  if (!window.demoRows?.[name]?.length) return;
  buildCurves(window.demoRows[name]);
  frameIndex = name === "hover" ? Math.min(28, rows.length - 1) : Math.min(18, rows.length - 1);
  $("#timeline").max = Math.max(rows.length - 1, 1);
  $("#timeline").value = frameIndex;
  $("#sceneCaption").textContent = sceneMeta[name].caption;
  $$(".scene-tab").forEach((t) => t.classList.toggle("selected", t.dataset.scene === name));
  updateDemo();
}
function selectedGap() {
  return cleanNumber(curves[selectedModel]?.[frameIndex]);
}
function rowState() {
  const state = Number(rows[frameIndex]?.state);
  if (state === 2) return "contact";
  if (state === 1) return "near";
  if (state === 0) return "hover";
  return "unknown";
}
function findPointSnapshot(row) {
  const snapshots = Object.values(window.pointMaps?.[activeScene] || {});
  if (!snapshots.length) return null;
  const current = Number((String(row?.frame || "").match(/\d+/) || [NaN])[0]);
  if (!Number.isFinite(current)) return snapshots[0];
  return snapshots.reduce((best, item) => {
    const frame = Number((String(item.frame || "").match(/\d+/) || [NaN])[0]);
    const bestFrame = Number((String(best.frame || "").match(/\d+/) || [NaN])[0]);
    return Math.abs(frame - current) < Math.abs(bestFrame - current) ? item : best;
  }, snapshots[0]);
}
function positionTipMarker(row) {
  const stage = $(".frame-stage"),
    image = $("#demoInput"),
    marker = $(".frame-crosshair");
  if (!row || !stage || !image || !marker || !Number.isFinite(Number(row.u)) || !Number.isFinite(Number(row.v))) return;
  const stageRect = stage.getBoundingClientRect(),
    imageRect = image.getBoundingClientRect();
  const imageWidth = Number(row.width) || image.naturalWidth,
    imageHeight = Number(row.height) || image.naturalHeight;
  if (!imageWidth || !imageHeight) return;
  const scale = Math.min(imageRect.width / imageWidth, imageRect.height / imageHeight);
  const renderedWidth = imageWidth * scale,
    renderedHeight = imageHeight * scale;
  const left = imageRect.left - stageRect.left + (imageRect.width - renderedWidth) / 2 + Number(row.u) * scale;
  const top = imageRect.top - stageRect.top + (imageRect.height - renderedHeight) / 2 + Number(row.v) * scale;
  marker.style.left = left + "px";
  marker.style.top = top + "px";
}
function updateDemo() {
  const row = rows[frameIndex] || {},
    state = rowState(),
    gap = selectedGap();
  const careGap = cleanNumber(row.care),
    snapshot = findPointSnapshot(row);
  const frameNumber = (String(row.frame || "").match(/\d+$/) || [String(frameIndex + 1)])[0];
  $("#frameId").textContent = frameNumber;
  if (row.image && $("#demoInput").getAttribute("src") !== row.image) $("#demoInput").src = row.image;
  positionTipMarker(row);
  $("#timeLabel").textContent = "t = " + (frameIndex + 1) + " / " + rows.length;
  $("#selectedGap").textContent = Number.isFinite(gap) ? (gap >= 0 ? "+" : "") + gap.toFixed(1) + " mm" : "n/a";
  $("#cloudGap").textContent = Number.isFinite(careGap) ? (careGap >= 0 ? "+" : "") + careGap.toFixed(1) : "n/a";
  $("#chartState").textContent = state;
  $("#stateTag").textContent = state.toUpperCase();
  $("#stateTag").classList.toggle("contact", state === "contact");
  $("#stateTag").classList.toggle("near", state === "near");
  $("#cloudTitle").textContent = "CARE3R POINT MAP";
  $("#cloudSnapshot").textContent = snapshot ? "snapshot " + (String(snapshot.frame).match(/\d+$/) || [""])[0] : "point map unavailable";
  $("#curveReadoutLabel").textContent = selectedModel === "fs" ? "FS reference" : selectedModel.toUpperCase() + " gap";
  drawChart();
  drawCloud();
}
function resizeCanvas(canvas) {
  const rect = canvas.getBoundingClientRect(),
    ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.floor(rect.width * ratio)),
    height = Math.max(1, Math.floor(rect.height * ratio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { ctx, width: rect.width, height: rect.height };
}
function drawChart() {
  const canvas = $("#gapChart"),
    { ctx, width, height } = resizeCanvas(canvas);
  ctx.clearRect(0, 0, width, height);
  const pad = { l: 38, r: 12, t: 16, b: 29 };
  const all = Object.values(curves).flat().filter(Number.isFinite);
  const yMin = Math.min(-3, ...all),
    yMax = Math.max(15, ...all);
  const x = (i) => pad.l + (i / Math.max(1, rows.length - 1)) * (width - pad.l - pad.r);
  const y = (v) => pad.t + ((yMax - v) / (yMax - yMin)) * (height - pad.t - pad.b);
  ctx.font = "9px DM Mono, monospace";
  ctx.strokeStyle = "rgba(153,201,199,.15)";
  ctx.lineWidth = 1;
  for (let v = Math.ceil(yMin / 5) * 5; v <= yMax; v += 5) {
    ctx.beginPath();
    ctx.moveTo(pad.l, y(v));
    ctx.lineTo(width - pad.r, y(v));
    ctx.stroke();
    ctx.fillStyle = "#64858b";
    ctx.fillText(String(v), 7, y(v) + 3);
  }
  ctx.strokeStyle = "rgba(245,139,82,.48)";
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(pad.l, y(0.5));
  ctx.lineTo(width - pad.r, y(0.5));
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#d28a63";
  ctx.fillText("contact range", pad.l + 5, y(0.5) - 5);
  const colors = { care: "#70dac9", pi3: "#e89662", dav3: "#b798e9", fs: "#c6d6d8" };
  for (const [key, values] of Object.entries(curves)) {
    if (!values?.length) continue;
    ctx.beginPath();
    let started = false;
    values.forEach((v, i) => {
      if (!Number.isFinite(v)) {
        started = false;
        return;
      }
      if (started) ctx.lineTo(x(i), y(v));
      else {
        ctx.moveTo(x(i), y(v));
        started = true;
      }
    });
    ctx.strokeStyle = colors[key];
    ctx.lineWidth = key === selectedModel ? 2.3 : 1.2;
    ctx.globalAlpha = key === selectedModel ? 1 : 0.42;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  const currentX = x(frameIndex);
  ctx.strokeStyle = "#f7cc72";
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  ctx.beginPath();
  ctx.moveTo(currentX, pad.t);
  ctx.lineTo(currentX, height - pad.b);
  ctx.stroke();
  ctx.setLineDash([]);
  const gap = selectedGap();
  if (Number.isFinite(gap)) {
    ctx.fillStyle = "#f7cc72";
    ctx.beginPath();
    ctx.arc(currentX, y(gap), 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#64858b";
  ctx.fillText("frame", width - 42, height - 8);
}
function drawCloud() {
  const canvas = $("#cloudCanvas"),
    { ctx, width, height } = resizeCanvas(canvas);
  ctx.clearRect(0, 0, width, height);
  const snapshot = findPointSnapshot(rows[frameIndex]);
  if (!snapshot?.points?.length) {
    ctx.fillStyle = "#8ba4a9";
    ctx.font = "12px DM Mono, monospace";
    ctx.textAlign = "center";
    ctx.fillText("Point map unavailable for this clip", width / 2, height / 2);
    ctx.textAlign = "start";
    return;
  }
  const coords = snapshot.points;
  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const point of coords) {
    bounds.minX = Math.min(bounds.minX, point[0]);
    bounds.maxX = Math.max(bounds.maxX, point[0]);
    bounds.minY = Math.min(bounds.minY, point[1]);
    bounds.maxY = Math.max(bounds.maxY, point[1]);
    bounds.minZ = Math.min(bounds.minZ, point[2]);
    bounds.maxZ = Math.max(bounds.maxZ, point[2]);
  }
  const center = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2, z: (bounds.minZ + bounds.maxZ) / 2 };
  const cameraDistance = 88,
    focal = Math.min(width, height) * 1.05 * zoom;
  const project = (point) => {
    const x = point[0] - center.x,
      y = point[1] - center.y,
      z = point[2] - center.z;
    const cy = Math.cos(rotY),
      sy = Math.sin(rotY),
      cx = Math.cos(rotX),
      sx = Math.sin(rotX);
    const rx = x * cy + z * sy,
      rz = -x * sy + z * cy;
    const ry = y * cx - rz * sx,
      depthOffset = y * sx + rz * cx;
    const depth = cameraDistance - depthOffset;
    return { x: width / 2 + (rx * focal) / depth, y: height / 2 - (ry * focal) / depth, depth };
  };
  const projected = coords.map((point) => ({ point, screen: project(point) })).sort((a, b) => b.screen.depth - a.screen.depth);
  for (const item of projected) {
    const color = Number(item.point[3]) >>> 0;
    const r = (color >>> 16) & 255,
      g = (color >>> 8) & 255,
      b = color & 255;
    const radius = clamp((1.15 * cameraDistance) / item.screen.depth, 0.75, 2.0);
    ctx.globalAlpha = clamp(1.08 - (item.screen.depth - cameraDistance) / 100, 0.5, 0.98);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.beginPath();
    ctx.arc(item.screen.x, item.screen.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  const tip = project(snapshot.tip),
    tissue = project(snapshot.tissue);
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = "#f58b52";
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(tissue.x, tissue.y);
  ctx.stroke();
  ctx.setLineDash([]);
  for (const [point, color] of [
    [tip, "#ff9b69"],
    [tissue, "#6ee0c8"],
  ]) {
    ctx.fillStyle = "#07151f";
    ctx.beginPath();
    ctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(point.x, point.y, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function bindDemo() {
  $$(".scene-tab").forEach((btn) => btn.addEventListener("click", () => loadScene(btn.dataset.scene)));
  $$(".curve-key").forEach((btn) =>
    btn.addEventListener("click", () => {
      selectedModel = btn.dataset.model;
      $$(".curve-key").forEach((k) => k.classList.toggle("active", k === btn));
      updateDemo();
    })
  );
  $("#timeline").addEventListener("input", (e) => {
    frameIndex = Number(e.target.value);
    updateDemo();
  });
  let playTimer = null;
  $("#playToggle").addEventListener("click", () => {
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
      $("#playToggle").textContent = "▶";
      $("#playToggle").setAttribute("aria-label", "Play clip");
    } else {
      $("#playToggle").textContent = "Ⅱ";
      $("#playToggle").setAttribute("aria-label", "Pause clip");
      playTimer = setInterval(() => {
        frameIndex = frameIndex >= rows.length - 1 ? 0 : frameIndex + 1;
        $("#timeline").value = frameIndex;
        updateDemo();
      }, 380);
    }
  });
  const canvas = $("#cloudCanvas");
  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    pointer = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    rotY += (e.clientX - pointer.x) * 0.009;
    rotX = clamp(rotX + (e.clientY - pointer.y) * 0.007, -1.1, 1.1);
    pointer = { x: e.clientX, y: e.clientY };
    drawCloud();
  });
  canvas.addEventListener("pointerup", () => {
    dragging = false;
  });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoom = clamp(zoom - e.deltaY * 0.001, 0.65, 1.8);
      drawCloud();
    },
    { passive: false }
  );
  $("#demoInput").addEventListener("load", () => positionTipMarker(rows[frameIndex]));
}
function copyCitation() {
  navigator.clipboard?.writeText(bib).catch(() => {});
  const toast = $("#toast");
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 1800);
}
function init() {
  $("#menu").addEventListener("click", () => $(".nav").classList.toggle("open"));
  $$(".nav-links a").forEach((a) => a.addEventListener("click", () => $(".nav").classList.remove("open")));
  $("#copyBib").addEventListener("click", copyCitation);
  $("#copyBib2").addEventListener("click", copyCitation);
  window.addEventListener(
    "scroll",
    () => {
      const max = document.documentElement.scrollHeight - innerHeight;
      $("#progress").style.width = (max ? (scrollY / max) * 100 : 0) + "%";
    },
    { passive: true }
  );
  const observer = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (e.isIntersecting) e.target.classList.add("visible");
      }),
    { threshold: 0.08 }
  );
  $$(".reveal").forEach((el) => observer.observe(el));
  bindDemo();
  loadScene("hover");
  window.addEventListener("resize", () => {
    positionTipMarker(rows[frameIndex]);
    drawChart();
    drawCloud();
  });
}
document.addEventListener("DOMContentLoaded", init);
