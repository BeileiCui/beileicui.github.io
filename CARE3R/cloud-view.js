const vertexSource = [
  "attribute vec2 sampleUV;",
  "attribute float sampleZ;",
  "uniform vec3 eye, right, down, forward;",
  "uniform vec4 gridToRay;",
  "uniform vec2 aspect;",
  "uniform float focal, dotSize, distance, step;",
  "varying vec2 colorUV;",
  "void main() {",
  "  float z = sampleZ * step;",
  "  colorUV = sampleUV;",
  "  vec3 p = vec3((gridToRay.xy + sampleUV * gridToRay.zw) * z, z) - eye;",
  "  float d = dot(p, forward);",
  "  if (z == 0.0 || d < 1.0) {",
  "    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);",
  "    gl_PointSize = 1.0;",
  "  } else {",
  "    vec2 screen = vec2(dot(p, right), -dot(p, down)) * aspect * (focal / d);",
  "    gl_Position = vec4(screen, clamp(d / 500.0, 0.0, 0.999) * 2.0 - 1.0, 1.0);",
  "    gl_PointSize = dotSize * clamp(distance / d, 0.72, 1.62);",
  "  }",
  "}",
].join("\n");

const fragmentSource = [
  "precision mediump float;",
  "uniform sampler2D rgb;",
  "varying vec2 colorUV;",
  "void main() {",
  "  if (distance(gl_PointCoord, vec2(0.5)) > 0.50) discard;",
  "  vec3 color = texture2D(rgb, vec2(0.5 * colorUV.x, colorUV.y)).rgb;",
  "  gl_FragColor = vec4(clamp((color - 0.502) * 1.06 + 0.518, 0.0, 1.0), 1.0);",
  "}",
].join("\n");

function makeProgram(gl) {
  const program = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vertexSource],
    [gl.FRAGMENT_SHADER, fragmentSource],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  return program;
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function sizeCanvas(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  const ratio = Math.min(devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(width * ratio)),
    h = Math.max(1, Math.round(height * ratio));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  return { w, h, ratio };
}

export class PointCloud {
  constructor(panel) {
    this.panel = panel;
    this.canvas = panel.querySelector("canvas");
    this.overlay = panel.querySelector(".gap-overlay");
    const gl = this.canvas.getContext("webgl", { alpha: false, antialias: true });
    if (!gl) throw Error("WebGL unavailable");
    this.gl = gl;
    this.program = makeProgram(gl);
    gl.useProgram(this.program);
    this.attrUV = gl.getAttribLocation(this.program, "sampleUV");
    this.attrZ = gl.getAttribLocation(this.program, "sampleZ");
    this.uniforms = Object.fromEntries(
      ["eye", "right", "down", "forward", "gridToRay", "aspect", "focal", "dotSize", "distance", "step"].map((key) => [
        key,
        gl.getUniformLocation(this.program, key),
      ])
    );
    this.uv = gl.createBuffer();
    this.depth = gl.createBuffer();
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(gl.getUniformLocation(this.program, "rgb"), 0);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(10 / 255, 25 / 255, 34 / 255, 1);
  }

  hide() {
    this.canvas.hidden = true;
    this.overlay.hidden = true;
    this.panel.querySelector(".cloud-poster").hidden = false;
    this.canvas.removeAttribute("data-frame");
  }

  configure(scene) {
    const { gl, uniforms } = this;
    if (this.grid !== scene.grid) {
      this.grid = scene.grid;
      const coords = new Float32Array(this.grid ** 2 * 2);
      for (let i = 0; i < this.grid ** 2; i++) {
        coords[2 * i] = ((i % this.grid) + 0.5) / this.grid;
        coords[2 * i + 1] = (Math.floor(i / this.grid) + 0.5) / this.grid;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.uv);
      gl.bufferData(gl.ARRAY_BUFFER, coords, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(this.attrUV);
      gl.vertexAttribPointer(this.attrUV, 2, gl.FLOAT, false, 0, 0);
    }
    const [f, cx, cy] = scene.intrinsics;
    const [x, y, side] = scene.crop;
    gl.uniform4f(uniforms.gridToRay, (x - cx) / f, (y - cy) / f, side / f, side / f);
    gl.uniform1f(uniforms.step, scene.step);
    this.frame = null;
  }

  setFrame(depth, colors, row) {
    if (this.frame === row.frame) return;
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.depth);
    gl.bufferData(gl.ARRAY_BUFFER, depth, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.attrZ);
    gl.vertexAttribPointer(this.attrZ, 1, gl.UNSIGNED_SHORT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, this.grid, this.grid, 0, gl.RGB, gl.UNSIGNED_BYTE, colors);
    this.frame = row.frame;
    this.canvas.dataset.frame = row.frame;
  }

  draw(meta, camera, endpoints) {
    if (this.frame == null) return;
    const { canvas, gl, overlay, uniforms } = this;
    canvas.hidden = overlay.hidden = false;
    const { w, h, ratio } = sizeCanvas(canvas);
    sizeCanvas(overlay);
    const { yaw, pitch, zoom } = camera;
    const cs = Math.cos(yaw),
      sn = Math.sin(yaw),
      cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    const forward = [cp * sn, sp, cp * cs],
      right = [cs, 0, -sn],
      down = [-sp * sn, cp, -sp * cs];
    const { anchor, distance, span } = meta;
    const eye = anchor.map((v, i) => v - distance * forward[i]);
    const focal = (Math.min(w, h) * distance * zoom) / span;
    for (const [key, val] of Object.entries({ eye, forward, right, down })) gl.uniform3fv(uniforms[key], val);
    gl.uniform2f(uniforms.aspect, 2 / w, 2 / h);
    gl.uniform1f(uniforms.focal, focal);
    gl.uniform1f(uniforms.distance, distance);
    gl.uniform1f(uniforms.dotSize, Math.max(ratio * 1.6, Math.min(w, h) * 0.012));
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, this.grid ** 2);
    this.panel.querySelector(".cloud-poster").hidden = true;

    const ctx = overlay.getContext("2d");
    ctx.clearRect(0, 0, w, h);
    if (!endpoints) return;
    const [tip, tissue] = endpoints.map((point) => {
      const p = point.map((v, i) => v - eye[i]);
      const d = dot(p, forward);
      return [w / 2 + (dot(p, right) * focal) / d, h / 2 + (dot(p, down) * focal) / d, d];
    });
    if (Math.min(tip[2], tissue[2]) < 1) return;
    ctx.strokeStyle = "#ffd4ab";
    ctx.setLineDash([4 * ratio, 3 * ratio]);
    ctx.lineWidth = 2 * ratio;
    ctx.beginPath();
    ctx.moveTo(...tip.slice(0, 2));
    ctx.lineTo(...tissue.slice(0, 2));
    ctx.stroke();
    ctx.setLineDash([]);
    for (const [p, color, radius] of [
      [tissue, "#72e8d2", 4],
      [tip, "#ff9c67", 4.5],
    ]) {
      ctx.fillStyle = color;
      ctx.strokeStyle = "#0a1922";
      ctx.lineWidth = ratio * 1.5;
      ctx.beginPath();
      ctx.arc(p[0], p[1], radius * ratio, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}
