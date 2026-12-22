import { sizeCanvas } from "./cloud-view.js?v=3";

const source = "/assets/CARE3R/scared-d5k3/";
const vertex = [
  "attribute vec3 xyz, rgb;",
  "uniform vec3 horizontal, vertical, forward;",
  "uniform vec2 projection;",
  "uniform vec3 center;",
  "uniform float unit;",
  "uniform float diameter;",
  "varying vec3 color;",
  "void main() {",
  "  vec3 p = (xyz * 0.01 - center) / unit;",
  "  float z = dot(forward,p) + 300.;",
  "  gl_Position = vec4(projection * vec2(dot(horizontal,p),-dot(vertical,p)) / z, z / 300. - 1., 1.);",
  "  gl_PointSize = diameter * 300. / z;",
  "  color = rgb;",
  "}",
].join("\n");
const fragment = [
  "precision mediump float;",
  "varying vec3 color;",
  "void main() {",
  "  if(distance(gl_PointCoord,vec2(0.5))>.5) discard;",
  "  gl_FragColor = vec4(color,1.);",
  "}",
].join("\n");

function initCloud(canvas, points, framing) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: true });
  if (!gl) throw Error("WebGL unavailable");
  const program = gl.createProgram();
  for (const [type, body] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, body);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
  // Each sample is XYZ in hundredths of a millimetre, RGB, and one padding byte.
  for (const [key, type, norm, offset] of [
    ["xyz", gl.SHORT, false, 0],
    ["rgb", gl.UNSIGNED_BYTE, true, 6],
  ]) {
    const attr = gl.getAttribLocation(program, key);
    gl.enableVertexAttribArray(attr);
    gl.vertexAttribPointer(attr, 3, type, norm, 10, offset);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(10 / 255, 25 / 255, 34 / 255, 1);
  const uniform = (key) => gl.getUniformLocation(program, key);
  gl.uniform3fv(uniform("center"), framing.center);
  gl.uniform1f(uniform("unit"), framing.unit);
  return (w, h, focal, axes) => {
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    for (const [key, v] of Object.entries(axes)) gl.uniform3fv(uniform(key), v);
    gl.uniform2f(uniform("projection"), (2 * focal) / w, (2 * focal) / h);
    gl.uniform1f(uniform("diameter"), Math.max(2, Math.min(w, h) * 0.009));
    gl.drawArrays(gl.POINTS, 0, points.byteLength / 10);
  };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export async function bindScene(section) {
  const get = (s) => section.querySelector(s);
  const canvas = get("#orbitCloud"),
    overlay = get("#orbitCameras");
  const buttons = [...section.querySelectorAll("[data-view]")];
  const reset = get("#resetOrbit");
  let current = Number(section.querySelector("[data-view][aria-pressed=true]").dataset.view),
    yaw = -0.72,
    pitch = 0.2,
    pointer,
    poses,
    framing,
    drawPoints;
  const ctx = overlay.getContext("2d");
  function draw() {
    if (!drawPoints) return;
    const { w, h, ratio } = sizeCanvas(canvas);
    sizeCanvas(overlay);
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw),
      cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    const axes = { horizontal: [cy, 0, -sy], vertical: [-sp * sy, cp, -sp * cy], forward: [cp * sy, sp, cp * cy] };
    const focal = 300 * Math.min(w / 172, h / 168);
    drawPoints(w, h, focal, axes);
    function project([x, y, z]) {
      const p = [x, y, z].map((a, i) => (a - framing.center[i]) / framing.unit);
      const s = focal / (300 + dot(p, axes.forward));
      return [w / 2 + s * dot(p, axes.horizontal), h / 2 + s * dot(p, axes.vertical)];
    }
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = "round";
    function path(pts, color, thickness, fill = false) {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = ratio * thickness;
      ctx.stroke();
    }
    // Use the model's camera-to-world rotation and translation. The wireframe size is for display.
    function frustum({ id, position, rotation }) {
      const active = id === current;
      const color = active ? "#ffae73" : "#92e4d5";
      const origin = project(position);
      const corners = [
        [-4, -3.2, 6],
        [4, -3.2, 6],
        [4, 3.2, 6],
        [-4, 3.2, 6],
      ].map((p) => project(rotation.map((row, j) => dot(row, p) * framing.unit + position[j])));
      const outline = [...corners, corners[0]];
      const width = active ? 1.9 : 1.15;
      for (const corner of corners) path([origin, corner], color, width);
      path(outline, color, width, active ? "#ff9e564a" : "#71dcc620");
      if (active) {
        const [x, y] = origin;
        const side = x > w * 0.5 ? -1 : 1;
        const lx = x + side * 26 * ratio,
          ly = y - 29 * ratio;
        path([origin, [lx, ly]], color, 1.5);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(lx, ly, 11 * ratio, 0, 2 * Math.PI);
        ctx.fill();
        ctx.fillStyle = "#07151f";
        ctx.font = "bold " + 11 * ratio + "px monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(id).padStart(2, "0"), lx, ly);
      }
    }
    poses.filter((p) => p.id !== current).forEach(frustum);
    frustum(poses[current - 1]);
    overlay.dataset.view = String(current);
  }
  function turn(dx, dy) {
    yaw += dx;
    pitch = Math.max(-1.25, Math.min(1.25, pitch + dy));
    draw();
  }
  let request = 0;
  for (const btn of buttons)
    btn.addEventListener("click", async () => {
      const n = Number(btn.dataset.view);
      const ticket = ++request;
      const img = new Image();
      img.src = source + "outputs-" + n + ".webp";
      try {
        await img.decode();
      } catch {
        return;
      }
      if (request !== ticket) return;
      current = n;
      get("#outputStrip").src = img.src;
      get("#outputLink").href = img.src;
      get("#outputStrip").alt = "View " + n + ". Monocular RGB, predicted depth and instrument segmentation";
      get("#viewIndex").textContent = String(n).padStart(2, "0");
      buttons.forEach((b) => b.setAttribute("aria-pressed", b === btn));
      draw();
    });
  reset.addEventListener("click", () => {
    yaw = -0.72;
    pitch = 0.2;
    draw();
  });
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointer = [e.clientX, e.clientY, e.pointerId];
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!pointer || pointer[2] !== e.pointerId) return;
    turn((e.clientX - pointer[0]) * 0.008, (e.clientY - pointer[1]) * 0.007);
    pointer = [e.clientX, e.clientY, e.pointerId];
  });
  canvas.addEventListener("lostpointercapture", () => {
    pointer = null;
  });
  canvas.addEventListener("keydown", (e) => {
    const delta = { ArrowUp: [0, -0.09], ArrowDown: [0, 0.09], ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0] }[e.key];
    if (delta) {
      e.preventDefault();
      turn(...delta);
    }
  });
  try {
    const [a, b] = await Promise.all([fetch(source + "poses.json"), fetch(source + "reconstruction.bin.gz")]);
    if (!a.ok || !b.ok) throw Error("Missing reconstruction");
    const [meta, points] = await Promise.all([a.json(), new Response(b.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()]);
    if (points.byteLength !== meta.count * 10) throw Error("Invalid point count");
    poses = meta.views;
    framing = meta.framing;
    drawPoints = initCloud(canvas, points, framing);
    get("#orbitPoster").hidden = true;
    canvas.hidden = overlay.hidden = false;
    draw();
    new ResizeObserver(draw).observe(canvas);
  } catch {
    reset.hidden = true;
    get("#orbitHelp").textContent = "Static preview";
    get(".orbit-foot span").textContent = "Predicted camera poses";
  }
}
