// The fire of the hall's two torches: the owner's own flame (25 Dec 2026: "make the fire flaming and moving"), burning. Every
// dot of it is carried up and swayed by two noises that rise through it, so it never repeats; it is still at the rim and
// free at the tip. A browser that cannot draw it, or a person who asked for less movement, keeps the still flame.

/** The flame's picture, and the room round it that the fire may lean and leap into, in the picture's own pixels. */
export const FLAME = { height: 400, rim: 372, room: { left: 62, right: 62, top: 130 }, width: 344 } as const;

const FIELD = { height: FLAME.height + FLAME.room.top, width: FLAME.width + FLAME.room.left + FLAME.room.right } as const;

/** Where the canvas lies over the still flame, as shares of the flame's own box. */
export const FLAME_CANVAS = {
  height: `${(FIELD.height / FLAME.height) * 100}%`,
  left: `${(-FLAME.room.left / FLAME.width) * 100}%`,
  top: `${(-FLAME.room.top / FLAME.height) * 100}%`,
  width: `${(FIELD.width / FLAME.width) * 100}%`,
} as const;

/** How high a fire burns at a moment, 0 (sunk) to 1 (leaping). Three slow waves that never meet twice; each torch has its own. */
export function burnAt(seconds: number, torch: number): number {
  const at = seconds + torch * 37.7;
  return 0.5 + 0.24 * Math.sin(at * 2.3) + 0.16 * Math.sin(at * 5.1 + 1.7) + 0.1 * Math.sin(at * 9.7 + 0.6);
}

/** How dark the wall goes as the two fires sink: the share of their light that is gone. */
export const duskAt = (seconds: number): number => 0.36 * (1 - (burnAt(seconds, 0) + burnAt(seconds, 1)) / 2);

const VERTEX = `#version 300 es
in vec2 corner; out vec2 on;
void main() {
  on = corner * vec2(${FIELD.width.toFixed(1)}, ${FIELD.height.toFixed(1)}) - vec2(${FLAME.room.left.toFixed(1)}, ${FLAME.room.top.toFixed(1)});
  gl_Position = vec4(corner.x * 2.0 - 1.0, 1.0 - corner.y * 2.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 on; out vec4 ink;
uniform sampler2D flame; uniform float time; uniform float torch; uniform float burn;
const vec2 SIZE = vec2(${FLAME.width.toFixed(1)}, ${FLAME.height.toFixed(1)});
const float RIM = ${FLAME.rim.toFixed(1)};

float dice(vec2 at) { at = fract(at * vec2(123.34, 456.21)); at += dot(at, at + 45.32); return fract(at.x * at.y); }
float noise(vec2 at) {
  vec2 cell = floor(at), in_ = fract(at);
  in_ = in_ * in_ * (3.0 - 2.0 * in_);
  return mix(mix(dice(cell), dice(cell + vec2(1, 0)), in_.x), mix(dice(cell + vec2(0, 1)), dice(cell + vec2(1, 1)), in_.x), in_.y) - 0.5;
}
vec4 fire(vec2 at) {
  vec2 spot = at / SIZE;
  vec2 inside = step(vec2(0.0), spot) * step(spot, vec2(1.0));
  return texture(flame, clamp(spot, 0.0, 1.0)) * inside.x * inside.y;
}
void main() {
  float up = max(0.0, (RIM - on.y) / RIM); // 0 at the rim, 1 at the tip
  float free = smoothstep(0.0, 0.4, up);
  vec2 from = vec2(on.x, RIM - (RIM - on.y) / mix(0.9, 1.14, burn));
  // slow and wide, quick and small, and a lean of the whole fire
  from.x += noise(vec2(on.x * 0.011, on.y * 0.0095 + time * 2.7) + torch * 9.1) * 96.0 * up;
  from.x += noise(vec2(on.x * 0.03, on.y * 0.023 + time * 5.6) + torch * 5.3) * 22.0 * free;
  from.x += noise(vec2(time * 0.55, torch * 3.7)) * 84.0 * up * up;
  // the fire itself goes up: two of it, half a beat apart, and one of them is always whole, or both are a haze
  float beat = time * 1.25 + torch * 0.37;
  float first = fract(beat), second = fract(beat + 0.5);
  vec2 whole = clamp(2.6 - 3.2 * abs(vec2(first, second) * 2.0 - 1.0), 0.0, 1.0);
  vec4 seen = max(fire(from + vec2(0.0, (first - 0.5) * 62.0 * free)) * whole.x, fire(from + vec2(0.0, (second - 0.5) * 62.0 * free)) * whole.y);
  // its tips are licked away and come again: only from the top down, or a dark band is bitten out of its middle
  float lick = noise(vec2(on.x * 0.017, time * 2.6 + torch * 2.9));
  float heat = seen.a * (1.0 - 0.95 * smoothstep(0.7, 1.0, up + lick * 0.7));
  // fire that thins out cools: its blue goes first and then its green, or a half-seen yellow is the olive of smoke
  vec3 hue = seen.rgb / max(seen.a, 0.004) * vec3(1.0, pow(heat, 0.42), pow(heat, 0.9)) * mix(0.95, 1.1, burn);
  float light = pow(heat, 0.85);
  // yellow at its heart, as in the drawing, and not white
  ink = vec4(min(hue * vec3(1.0, 0.96, 0.66), vec3(1.0)) * light, light);
  // and a few sparks, up and out
  for (float one = 0.0; one < 7.0; one += 1.0) {
    vec2 luck = vec2(dice(vec2(one * 0.37 + 1.3, torch + 2.1)), dice(vec2(one * 0.71 + 4.7, torch + 5.9)));
    float life = fract(time * mix(0.3, 0.55, luck.x) + luck.y);
    vec2 at = vec2(SIZE.x * (0.5 + (luck.x - 0.5) * mix(0.35, 1.05, life)) + sin(time * 2.1 + one * 2.4) * 16.0 * life, RIM - 110.0 - life * 370.0);
    float glow = smoothstep(mix(6.5, 3.0, life), 1.0, length(on - at)) * smoothstep(0.0, 0.15, life) * (1.0 - life);
    ink += vec4(vec3(1.0, 0.6, 0.2) * glow, glow) * (1.0 - ink.a);
  }
}`;

/** Lights one fire on its canvas; the answer draws it at a moment. Null where the browser cannot. */
export function lightFire(canvas: HTMLCanvasElement, flame: HTMLImageElement, torch: number): ((seconds: number) => void) | null {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, powerPreference: "low-power", premultipliedAlpha: true });
  const made = gl && !gl.isContextLost() ? gl.createProgram() : null;
  if (!gl || !made) return null;
  for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
  }
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) return null;
  gl.useProgram(made);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(made, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, flame);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const slot = (name: string) => gl.getUniformLocation(made, name);
  const uniform = { burn: slot("burn"), time: slot("time") };
  gl.uniform1f(slot("torch"), torch);

  return (seconds) => {
    const sharp = Math.min(2.5, Math.max(1.5, window.devicePixelRatio || 1));
    const width = Math.max(1, Math.round(canvas.clientWidth * sharp));
    const height = Math.max(1, Math.round(canvas.clientHeight * sharp));
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { height, width });
    gl.viewport(0, 0, width, height);
    gl.uniform1f(uniform.time, seconds);
    gl.uniform1f(uniform.burn, burnAt(seconds, torch));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}
