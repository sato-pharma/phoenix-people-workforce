// Draws the living phoenix: the owner's picture laid on a fine net, and the net bent by `posePhoenix`. One picture, one
// draw a frame on the graphics chip, so an old tablet carries it; a browser that cannot keeps the still picture.
import { blinkAt, EYE, PICTURE, posePhoenix, ROOM, stepPhoenix, stillPhoenix, type PhoenixMood } from "@/lib/ui/living-phoenix-pose";

const COLUMNS = 72;
const ROWS = 40;
const SPARKS = 34;

const FIELD = { height: PICTURE.height + ROOM.top + ROOM.bottom, width: PICTURE.width + ROOM.left + ROOM.right };
/** Where the canvas lies over the still picture, as shares of the picture's own box. */
export const CANVAS_BOX = {
  height: `${(FIELD.height / PICTURE.height) * 100}%`,
  left: `${(-ROOM.left / PICTURE.width) * 100}%`,
  top: `${(-ROOM.top / PICTURE.height) * 100}%`,
  width: `${(FIELD.width / PICTURE.width) * 100}%`,
} as const;

const PLACE = `vec4 place(vec2 at) {
  return vec4((at.x + ${ROOM.left.toFixed(1)}) / ${FIELD.width.toFixed(1)} * 2.0 - 1.0, 1.0 - (at.y + ${ROOM.top.toFixed(1)}) / ${FIELD.height.toFixed(1)} * 2.0, 0.0, 1.0);
}`;

const BIRD_VERTEX = `#version 300 es
in vec2 at; in vec2 rest; out vec2 on;
${PLACE}
void main() { on = rest; gl_Position = place(at); }`;

const BIRD_FRAGMENT = `#version 300 es
precision highp float;
in vec2 on; out vec4 ink;
uniform sampler2D bird; uniform float lid; uniform float heat; uniform float time;
const vec2 SIZE = vec2(${PICTURE.width.toFixed(1)}, ${PICTURE.height.toFixed(1)});
void main() {
  vec4 feather = texture(bird, on / SIZE, -0.7); // a shade sharper than the chip would choose, or small feathers blur
  // the lid: the feathers just over the eye, drawn down across it
  vec2 eye = (on - vec2(${EYE.x.toFixed(1)}, ${EYE.y.toFixed(1)})) / vec2(${EYE.wide.toFixed(1)}, ${EYE.high.toFixed(1)});
  float inside = 1.0 - smoothstep(0.86, 1.04, length(eye));
  float edge = mix(-1.25, 0.78, lid);
  float shut = inside * (1.0 - smoothstep(edge - 0.16, edge + 0.16, eye.y + 0.3 * eye.x * eye.x));
  shut = max(shut, inside * smoothstep(0.85, 1.0, lid));
  float grain = texture(bird, (on * vec2(1.0, 0.6) + vec2(-34.0, 62.0)) / SIZE).r;
  vec3 skin = mix(vec3(0.62, 0.27, 0.05), vec3(0.93, 0.58, 0.16), clamp(0.5 - 0.42 * eye.y - 0.18 * eye.x * eye.x, 0.0, 1.0)) * (0.72 + 0.32 * grain);
  float fall = edge - 0.12 - 0.3 * eye.x * eye.x; // a lid closes on a curve, not on a ruler
  float lash = inside * smoothstep(0.24, 0.0, abs(eye.y - fall)) * smoothstep(0.02, 0.25, lid);
  feather.rgb = mix(feather.rgb, skin * feather.a, shut);
  feather.rgb *= 1.0 - 0.78 * lash;
  // the bird is its own fire: the chest is the lightest part, the tips sit in the night, and a glow runs outward
  float across = abs(on.x - 742.0) / 740.0;
  float down = on.y / SIZE.y;
  feather.rgb *= mix(1.04, 0.8, smoothstep(0.25, 1.0, across)) * mix(1.0, 0.86, smoothstep(0.55, 1.0, down));
  float run = across + 0.16 * sin(on.y * 0.03) - fract(time * 0.17) * 1.9 + 0.3;
  feather.rgb *= 1.0 + exp(-run * run * 34.0) * (0.1 + 0.34 * heat) + 0.07 * heat * (1.0 - across);
  ink = feather;
}`;

const SPARK_VERTEX = `#version 300 es
in vec3 at; in float size; out float life;
${PLACE}
void main() { life = at.z; gl_PointSize = size; gl_Position = place(at.xy); }`;

const SPARK_FRAGMENT = `#version 300 es
precision mediump float;
in float life; out vec4 ink;
void main() {
  vec2 from = abs(gl_PointCoord - 0.5);
  float body = 1.0 - smoothstep(0.34, 0.5, from.x + from.y);
  float light = body * life;
  ink = vec4(mix(vec3(1.0, 0.27, 0.0), vec3(1.0, 0.74, 0.25), life) * light, light);
}`;

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram | null {
  const made = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
  }
  gl.linkProgram(made);
  return gl.getProgramParameter(made, gl.LINK_STATUS) ? made : null;
}

export type LivingPhoenix = { draw: (seconds: number, mood: PhoenixMood) => void; stop: () => void };

/** The bird on a canvas, one `draw` a frame. Null where the browser cannot draw it, and the still picture stays. */
export function wakePhoenix(canvas: HTMLCanvasElement, picture: HTMLImageElement): LivingPhoenix | null {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power", premultipliedAlpha: true });
  if (!gl || gl.isContextLost()) return null;
  const bird = program(gl, BIRD_VERTEX, BIRD_FRAGMENT);
  const spark = program(gl, SPARK_VERTEX, SPARK_FRAGMENT);
  if (!bird || !spark) return null;

  const points = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 2);
  const net = new Uint16Array(COLUMNS * ROWS * 6);
  for (let row = 0, at = 0, mesh = 0; row <= ROWS; row += 1) {
    for (let column = 0; column <= COLUMNS; column += 1) {
      points[at++] = (column / COLUMNS) * PICTURE.width;
      points[at++] = (row / ROWS) * PICTURE.height;
      if (row === ROWS || column === COLUMNS) continue;
      const corner = row * (COLUMNS + 1) + column;
      net.set([corner, corner + 1, corner + COLUMNS + 1, corner + 1, corner + COLUMNS + 2, corner + COLUMNS + 1], mesh);
      mesh += 6;
    }
  }
  const posed = new Float32Array(points.length);
  const sparks = new Float32Array(SPARKS * 4);
  const flight = Array.from({ length: SPARKS }, (_, index) => ({ age: 0, lasts: 0, up: 0, waits: (index / SPARKS) * 3.4, wind: 0, x: 0, y: 0 }));

  const birdShape = gl.createVertexArray();
  gl.bindVertexArray(birdShape);
  const moved = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, moved);
  gl.bufferData(gl.ARRAY_BUFFER, posed.byteLength, gl.DYNAMIC_DRAW);
  const input = (from: WebGLProgram, name: string, size: number, stride = 0, offset = 0) => {
    const place = gl.getAttribLocation(from, name);
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, size, gl.FLOAT, false, stride, offset);
  };
  input(bird, "at", 2);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
  input(bird, "rest", 2);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, net, gl.STATIC_DRAW);

  const sparkShape = gl.createVertexArray();
  gl.bindVertexArray(sparkShape);
  const blown = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, blown);
  gl.bufferData(gl.ARRAY_BUFFER, sparks.byteLength, gl.DYNAMIC_DRAW);
  input(spark, "at", 3, 16, 0);
  input(spark, "size", 1, 16, 12);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const uniform = { heat: gl.getUniformLocation(bird, "heat"), lid: gl.getUniformLocation(bird, "lid"), time: gl.getUniformLocation(bird, "time") };
  let state = stillPhoenix();
  let seed = 7;
  const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  /** Sparks leave the trailing edge of a wing, hang, and go out. */
  const blow = (seconds: number, scale: number) => {
    flight.forEach((one, index) => {
      one.age += seconds * (1 + state.heat);
      if (one.age > one.waits + one.lasts) {
        const vertex = (Math.floor(ROWS * (0.36 + chance() * 0.2)) * (COLUMNS + 1) + Math.floor(COLUMNS * (chance() < 0.5 ? 0.06 + chance() * 0.34 : 0.6 + chance() * 0.34))) * 2;
        Object.assign(one, { age: 0, lasts: 1.6 + chance() * 1.8, up: 26 + chance() * 46, waits: chance() * 0.9, wind: (chance() - 0.5) * 46, x: posed[vertex], y: posed[vertex + 1] + 30 });
      }
      const at = Math.max(0, one.age - one.waits);
      const part = one.lasts > 0 ? at / one.lasts : 0;
      sparks.set([one.x + one.wind * at + Math.sin(at * 4 + index) * 7, one.y + 20 * at - one.up * at * part, at > 0 ? Math.sin(Math.min(1, part) * Math.PI) * 0.9 : 0, (3 + (index % 4) * 1.6) * scale], index * 4);
    });
  };

  return {
    draw(seconds, mood) {
      const sharp = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
      const width = Math.max(1, Math.round(canvas.clientWidth * sharp));
      const height = Math.max(1, Math.round(canvas.clientHeight * sharp));
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { height, width });
      state = stepPhoenix(state, mood, seconds);
      posePhoenix(state, points, posed);
      blow(Math.min(0.1, seconds), sharp);

      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(bird);
      gl.bindVertexArray(birdShape);
      gl.bindBuffer(gl.ARRAY_BUFFER, moved);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, posed);
      gl.uniform1f(uniform.lid, Math.max(state.lid, blinkAt(state.time)));
      gl.uniform1f(uniform.heat, state.heat);
      gl.uniform1f(uniform.time, state.time);
      gl.drawElements(gl.TRIANGLES, net.length, gl.UNSIGNED_SHORT, 0);
      gl.useProgram(spark);
      gl.bindVertexArray(sparkShape);
      gl.bindBuffer(gl.ARRAY_BUFFER, blown);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, sparks);
      gl.drawArrays(gl.POINTS, 0, SPARKS);
    },
    stop() {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
