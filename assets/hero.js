// The moon as a rotating particle cloud, drawn with WebGL.
//
// Every particle sits on a sphere. Its brightness and surface slope come from
// NASA's lunar maps (moon.jpg: albedo on top, elevation below; public domain,
// svs.gsfc.nasa.gov/4720). Particles are uploaded once; all motion, lighting
// and pointer reaction is computed per particle in the vertex shader, so each
// frame costs the main thread a few uniform updates and one draw call.
(() => {
  const RELIEF = 5; // exaggeration of crater shading
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const SPEED = calm ? 0.07 : 0.18; // rad/s
  const COUNT = Math.min(innerWidth, innerHeight) < 600 ? 30000 : 80000;
  const STRIDE = 11;

  const canvas = document.getElementById("hero");
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, powerPreference: "low-power" });
  if (!gl) return; // the page is fully usable without the background

  const store = {
    get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* private mode */ } },
  };

  const VERT = `
precision highp float;
attribute vec3 a_pos;   // on the unit sphere, -z faces the viewer
attribute vec4 a_nrm;   // surface normal including relief; w = albedo
attribute vec4 a_rnd;   // per-particle randomness, 0..1
uniform vec2 u_res;     // viewport, css px
uniform vec3 u_view;    // moon centre x, y and radius, css px
uniform vec2 u_rot;     // sin, cos of the rotation
uniform float u_time, u_intro, u_dpr, u_size;
uniform vec2 u_near, u_far; // pointer, followed quickly and slowly
uniform float u_force, u_radius;
varying float v_a;

const vec3 LIGHT = vec3(-0.56, -0.30, -0.77);

vec3 spin(vec3 p) {
  p = vec3(p.x * u_rot.y - p.z * u_rot.x, p.y, p.z * u_rot.y + p.x * u_rot.x);
  return vec3(p.x * 0.9925 - p.y * 0.1219, p.x * 0.1219 + p.y * 0.9925, p.z); // axial tilt
}

void main() {
  vec3 ph = a_rnd.xyz * 6.2832;
  vec3 p = spin(a_pos * (1.0 + 0.006 * sin(u_time * (0.5 + a_rnd.w) + ph.x)));

  // entrance: every particle starts elsewhere and arrives on its own schedule
  float e = clamp((u_intro - a_rnd.w * 0.6) / 1.8, 0.0, 1.0);
  e = 1.0 - pow(1.0 - e, 3.0);
  p = mix((a_rnd.xyz - 0.5) * vec3(5.0, 3.4, 2.0), p, e);

  float k = 4.0 / (4.0 + p.z);
  vec2 s = u_view.xy + p.xy * k * u_view.z;

  // hide the far side, then light the near side from the upper left
  float vis = mix(1.0, smoothstep(-0.22, -0.30, p.z), e * e);
  float sun = smoothstep(0.0, 0.62, dot(normalize(spin(a_nrm.xyz)), LIGHT));

  // pointer: each particle is pushed aside by its own amount, in its own
  // slightly different direction, following the pointer at its own pace
  vec2 d = s - mix(u_near, u_far, a_rnd.x);
  float r = length(d);
  float f = max(0.0, 1.0 - r / u_radius);
  f = f * f * (3.0 - 2.0 * f) * u_force;
  float turn = (a_rnd.y - 0.5) * 2.4;
  vec2 dir = r > 0.5 ? d / r : vec2(cos(ph.z), sin(ph.z));
  dir = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * dir;
  s += dir * f * u_radius * (0.25 + 0.95 * a_rnd.z);

  v_a = vis * (0.05 + a_nrm.w * sun + 0.2 * f) * (0.75 + 0.25 * a_rnd.y);
  gl_Position = vec4(s.x / u_res.x * 2.0 - 1.0, 1.0 - s.y / u_res.y * 2.0, 0.0, 1.0);
  if (vis < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // clipped, costs no pixels
  // larger towards the centre, where a sphere's particles look furthest apart
  gl_PointSize = max(1.0, (1.2 + 0.7 * a_rnd.w + 1.3 * clamp(-p.z, 0.0, 1.0)) * k * u_size * u_dpr);
}`;

  const FRAG = `
precision mediump float;
varying float v_a;
void main() { gl_FragColor = vec4(vec3(v_a), 1.0); }`;

  // Spread points evenly over the sphere (golden-angle spiral) and read the
  // maps at each one. The order is shuffled, so drawing only the first n
  // particles thins the moon evenly.
  function sample(img) {
    const c = document.createElement("canvas");
    const w = (c.width = img.naturalWidth), h = img.naturalHeight / 2;
    c.height = h * 2;
    const o = c.getContext("2d", { willReadFrequently: true });
    o.drawImage(img, 0, 0);
    const px = o.getImageData(0, 0, w, h * 2).data;
    const at = (x, y, map) =>
      px[((Math.min(h - 1, Math.max(0, y)) + map * h) * w + ((x + w) % w)) * 4] / 255;

    const order = Uint32Array.from({ length: COUNT }, (_, i) => i);
    for (let i = COUNT - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      [order[i], order[j]] = [order[j], order[i]];
    }

    const out = new Float32Array(COUNT * STRIDE);
    for (let i = 0; i < COUNT; i++) {
      const n = order[i] + Math.random();
      const sinLat = 1 - (2 * n) / COUNT, cosLat = Math.sqrt(Math.max(0, 1 - sinLat * sinLat));
      const lon = ((n * 2.399963) % (2 * Math.PI)) - Math.PI;
      const sl = Math.sin(lon), cl = Math.cos(lon);
      const x = Math.floor((lon / (2 * Math.PI) + 0.5) * w) % w;
      const y = Math.min(h - 1, Math.floor((0.5 - Math.asin(sinLat) / Math.PI) * h));

      // tilt the normal against the slope: east = (cl,0,sl), north = (-sinLat*sl, -cosLat, sinLat*cl)
      const gE = ((at(x + 1, y, 1) - at(x - 1, y, 1)) * RELIEF) / Math.max(0.3, cosLat);
      const gN = (at(x, y - 1, 1) - at(x, y + 1, 1)) * RELIEF;
      const X = cosLat * sl, Y = -sinLat, Z = -cosLat * cl;
      const albedo = 0.2 + 0.85 * Math.pow(Math.min(1, Math.max(0, (at(x, y, 0) - 0.24) / 0.46)), 1.4);
      out.set([
        X, Y, Z,
        X - gE * cl + gN * sinLat * sl, Y + gN * cosLat, Z - gE * sl - gN * sinLat * cl, albedo,
        Math.random(), Math.random(), Math.random(), Math.random(),
      ], i * STRIDE);
    }
    return out;
  }

  let points;
  let U;

  function setup() {
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    U = {};
    for (const n of ["res", "view", "rot", "time", "intro", "dpr", "size", "near", "far", "force", "radius"])
      U[n] = gl.getUniformLocation(prog, "u_" + n);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
    for (const [name, size, offset] of [["a_pos", 3, 0], ["a_nrm", 4, 12], ["a_rnd", 4, 28]]) {
      const l = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, STRIDE * 4, offset);
    }
    gl.clearColor(0, 0, 0, 1);
    resize();
    return true;
  }

  function resize() {
    const W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(U.res, W, H);
    const radius = Math.min(W * 0.42, H * 0.38);
    gl.uniform3f(U.view, W / 2, H * 0.47, radius);
    gl.uniform1f(U.size, Math.min(1.6, Math.max(0.6, radius / 340)));
    gl.uniform1f(U.dpr, dpr);
    gl.uniform1f(U.radius, Math.max(80, Math.min(W, H) * 0.2));
  }

  // Pointer state. Everything eases exponentially, so nothing overshoots.
  const ptr = { x: 0, y: 0, on: false, seen: false };
  const near = [0, 0], far = [0, 0];
  let force = 0;
  const follow = (e) => {
    ptr.x = e.clientX; ptr.y = e.clientY; ptr.on = true;
    if (!ptr.seen || force < 0.02) { near[0] = far[0] = ptr.x; near[1] = far[1] = ptr.y; ptr.seen = true; }
  };
  const release = () => { ptr.on = false; };
  addEventListener("pointermove", follow, { passive: true });
  addEventListener("pointerdown", follow, { passive: true });
  addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") release(); });
  addEventListener("pointercancel", release);
  document.documentElement.addEventListener("pointerleave", release);

  // The entrance plays once per session; the rotation
  // continues across reloads.
  let intro = !store.get("bd-intro") ? 0 : 10;
  store.set("bd-intro", "1");
  let angle = parseFloat(store.get("bd-moon"));
  if (!Number.isFinite(angle)) angle = 0; // the side that faces Earth
  addEventListener("pagehide", () => store.set("bd-moon", angle % (Math.PI * 2)));

  let count = COUNT, last = 0, time = 0, slow = 0, raf = 0;

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const raw = last ? (now - last) / 1000 : 0.016;
    last = now;
    const dt = Math.min(raw, 0.05);

    // Weak GPU: draw fewer particles after a sustained run of slow frames.
    // Gaps over 0.5s are a hidden tab, not slowness.
    if (raw > 0.04 && raw < 0.5) {
      if (++slow > 30 && count > COUNT / 4) { count = (count * 0.7) | 0; slow = 0; }
    } else if (slow > 0) slow--;

    time += dt; intro += dt; angle += SPEED * dt;
    const a = 1 - Math.exp(-dt * 14), b = 1 - Math.exp(-dt * 3.5);
    near[0] += (ptr.x - near[0]) * a; near[1] += (ptr.y - near[1]) * a;
    far[0] += (ptr.x - far[0]) * b; far[1] += (ptr.y - far[1]) * b;
    force += ((ptr.on ? 1 : 0) - force) * (1 - Math.exp(-dt * (ptr.on ? 6 : 2.5)));

    gl.uniform2f(U.rot, Math.sin(angle), Math.cos(angle));
    gl.uniform1f(U.time, time);
    gl.uniform1f(U.intro, intro);
    gl.uniform2f(U.near, near[0], near[1]);
    gl.uniform2f(U.far, far[0], far[1]);
    gl.uniform1f(U.force, force);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, count);
  }

  let pending = 0;
  addEventListener("resize", () => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => { if (!gl.isContextLost()) resize(); });
  });
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); cancelAnimationFrame(raf); });
  canvas.addEventListener("webglcontextrestored", () => { if (setup()) raf = requestAnimationFrame(frame); });

  const img = new Image();
  img.onload = () => {
    points = sample(img);
    if (setup()) raf = requestAnimationFrame(frame);
  };
  img.src = canvas.dataset.map;
})();
