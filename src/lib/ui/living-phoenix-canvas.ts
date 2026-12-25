// Draws the living phoenix: the owner's picture laid on a fine net, and the net bent by `posePhoenix`, once for each of his
// three layers. One picture on the graphics chip, so an old tablet carries it; a browser that cannot keeps the still one.
import { HEADS, partOf, PARTS, type PhoenixFigure } from "@/lib/ui/living-phoenix-figures";
import { faceOf, type PhoenixGaze, type PhoenixMood, posePhoenix, stepPhoenix, stillPhoenix } from "@/lib/ui/living-phoenix-pose";

const COLUMNS = 56;
const ROWS = 66;

const fieldOf = ({ picture, room }: PhoenixFigure) => ({ height: picture.height + room.top + room.bottom, width: picture.width + room.left + room.right });

/** Where the canvas lies over the still picture, as shares of the picture's own box. */
export function canvasBox(figure: PhoenixFigure) {
  const { picture, room } = figure;
  const field = fieldOf(figure);
  return {
    height: `${(field.height / picture.height) * 100}%`,
    left: `${(-room.left / picture.width) * 100}%`,
    top: `${(-room.top / picture.height) * 100}%`,
    width: `${(field.width / picture.width) * 100}%`,
  };
}

const vertexOf = (figure: PhoenixFigure) => `#version 300 es
in vec2 at; in vec2 rest; out vec2 on;
void main() {
  on = rest;
  gl_Position = vec4((at.x + ${figure.room.left.toFixed(1)}) / ${fieldOf(figure).width.toFixed(1)} * 2.0 - 1.0, 1.0 - (at.y + ${figure.room.top.toFixed(1)}) / ${fieldOf(figure).height.toFixed(1)} * 2.0, 0.0, 1.0);
}`;

/** One of the two lines between his layers, written out for the graphics chip. */
const chipLine = (name: string, line: readonly (readonly [number, number])[]) => `float ${name}(float at) {
  const vec2 p[${line.length}] = vec2[${line.length}](${line.map(([from, to]) => `vec2(${from.toFixed(1)}, ${to.toFixed(1)})`).join(", ")});
  for (int i = 1; i < ${line.length}; i++) if (at < p[i].x) return mix(p[i - 1].y, p[i].y, clamp((at - p[i - 1].x) / (p[i].x - p[i - 1].x), 0.0, 1.0));
  return p[${line.length - 1}].y;
}`;

const fragmentOf = ({ headBox, neckLine, picture, wingLine, wingRight }: PhoenixFigure) => `#version 300 es
precision highp float;
in vec2 on; out vec4 ink;
uniform sampler2D bird; uniform sampler2D heads; uniform int part; uniform int head;
uniform vec4 ends[2]; uniform vec2 depth[2]; uniform vec2 lids; uniform vec2 glow;
const vec2 SIZE = vec2(${picture.width.toFixed(1)}, ${picture.height.toFixed(1)});
const vec4 PAPER = vec4(${[headBox.left, headBox.top, headBox.right - headBox.left, headBox.bottom - headBox.top].map((side) => side.toFixed(1)).join(", ")});
${chipLine("neckLine", neckLine)}
${chipLine("wingLine", wingLine)}
float within(float past) { return smoothstep(-0.8, 0.8, past); }

vec2 across, below; // how fast the picture passes under one dot: taken before a lid bends it, or its edge would blur

// a shade sharper than the chip would choose, or small feathers blur
vec4 worn(vec2 at) {
  if (part < 2 || head == 0) return textureGrad(bird, at / SIZE, across / SIZE, below / SIZE);
  vec2 spot = (at - PAPER.xy) / PAPER.zw;
  vec2 row = vec2(${(HEADS - 1).toFixed(1)}, 1.0) * PAPER.zw;
  return textureGrad(heads, vec2((clamp(spot.x, 0.002, 0.998) + float(head - 1)) / ${(HEADS - 1).toFixed(1)}, spot.y), across / row, below / row);
}

// a lid is no patch of colour: the feathers over the eye and the dark line under them slide down, the lower lid comes up
// a little, and the two lines meet across the eye
vec4 shut(vec4 feather, vec4 ends, vec2 depth, float lid) {
  vec2 along = normalize(ends.zw - ends.xy);
  vec2 from = on - (ends.xy + ends.zw) * 0.5;
  float u = dot(from, along) / (length(ends.zw - ends.xy) * 0.5 + 4.5);
  float down = dot(from, vec2(-along.y, along.x));
  float open = 1.0 - u * u;
  float top = -(depth.x + 0.4) * open;
  float foot = (depth.y + 0.6) * open;
  float over = top - 19.0;
  float cheek = foot + 11.0;
  if (lid < 0.02 || open <= 0.0 || down < over || down > cheek) return feather;
  float meet = mix(top, foot, 0.74);
  float upper = mix(top, meet, lid);
  float lower = mix(foot, meet, lid);
  float line = 5.0;
  float was = down > lower ? foot + (down - lower) * (cheek - foot) / (cheek - lower)
    : down > upper - line ? top - (upper - down)
    : over + (down - over) * (top - line - over) / (upper - line - over);
  vec4 moved = worn(on + vec2(-along.y, along.x) * (was - down));
  return mix(moved, feather, smoothstep(upper - 0.4, upper + 0.4, down) * (1.0 - smoothstep(lower - 0.4, lower + 0.4, down)) * (1.0 - smoothstep(0.9, 1.0, lid)));
}

// an eye that burns: its own gold goes bright and the pupil stays dark in it, the feathers round it take its light, those
// further off go darker for it, and a little of it hangs in the air. Drawn small, as on a phone, the light reaches further
vec4 burn(vec4 feather, vec4 ends, vec2 depth, float glow) {
  vec2 along = normalize(ends.zw - ends.xy);
  vec2 reach = vec2(length(ends.zw - ends.xy), depth.x + depth.y) * 0.5;
  vec2 from = on - (ends.xy + ends.zw) * 0.5;
  vec2 at = vec2(dot(from, along), dot(from, vec2(-along.y, along.x)) - (depth.y - depth.x) * 0.5);
  float inside = 1.0 - smoothstep(0.85, 1.15, length(at / reach));
  float gold = smoothstep(0.3, 0.6, (feather.r - feather.b) / max(feather.r, 0.01)) * smoothstep(0.25, 0.5, feather.r);
  float far = length(at) / max(reach.x, length(across) * 9.0);
  float light = min(1.0, 0.85 * exp(-far * far * 0.42) + 0.4 * exp(-far * 0.7)) * (1.0 - inside);
  float shade = dot(feather.rgb, vec3(0.3, 0.59, 0.11));
  vec3 lit = vec3(1.0, 0.61, 0.13) * (0.3 * feather.a + shade);
  vec3 ink = feather.rgb * mix(vec3(1.0), vec3(0.93, 0.85, 0.76), glow * exp(-far * far * 0.022) * (1.0 - inside));
  ink = mix(ink, lit, light * glow);
  ink = mix(ink, min(vec3(1.0), feather.rgb * 1.2 + vec3(0.34, 0.36, 0.16)), inside * gold * glow);
  return vec4(ink + vec3(1.0, 0.47, 0.07) * (0.34 * exp(-far * far * 0.4) + 0.12 * exp(-far * 0.55)) * glow, feather.a);
}

void main() {
  across = dFdx(on) * 0.66;
  below = dFdy(on) * 0.66;
  vec4 feather = worn(on);
  // the wing runs a little under the body and the body under the head, so no seam opens where they meet
  float neck = neckLine(on.x) - on.y;
  float paper = step(PAPER.x, on.x) * step(on.x, PAPER.x + PAPER.z);
  float under = part == 0 ? 6.0 : 0.0;
  float wing = within(wingLine(on.x) - on.y + under) * within(${wingRight.toFixed(1)} - on.x + under);
  float shown = part == 2 ? within(neck) * paper : (part == 0 ? wing : 1.0 - wing) * (1.0 - within(neck - 6.0) * paper);
  if (shown < 0.004) discard;
  if (part == 2) for (int eye = 0; eye < 2; eye++) if (ends[eye].z > 0.0) {
    feather = shut(feather, ends[eye], depth[eye], lids[eye]);
    if (glow[eye] > 0.004) feather = burn(feather, ends[eye], depth[eye], glow[eye]);
  }
  ink = feather * shown;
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

export type LivingPhoenix = {
  draw: (seconds: number, mood: PhoenixMood, gaze?: PhoenixGaze | null) => void;
  /** Hands him the three turned heads. Until they come he looks at the person. */
  wear: (heads: HTMLImageElement) => void;
};

/** The bird on a canvas, one `draw` a frame. Null where the browser cannot draw it, and the still picture stays. */
export function wakePhoenix(figure: PhoenixFigure, canvas: HTMLCanvasElement, still: HTMLImageElement): LivingPhoenix | null {
  const { headBox, picture } = figure;
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power", premultipliedAlpha: true });
  if (!gl || gl.isContextLost()) return null;
  const bird = program(gl, vertexOf(figure), fragmentOf(figure));
  if (!bird) return null;

  const points = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 2);
  const nets: Record<(typeof PARTS)[number], number[]> = { body: [], head: [], wing: [] };
  const place = (column: number, row: number) => [(column / COLUMNS) * picture.width, (row / ROWS) * picture.height] as const;
  for (let row = 0, at = 0; row <= ROWS; row += 1) {
    for (let column = 0; column <= COLUMNS; column += 1) {
      const [x, y] = place(column, row);
      points[at++] = x;
      points[at++] = y;
      if (row === ROWS || column === COLUMNS) continue;
      const corner = row * (COLUMNS + 1) + column;
      const touched = new Set<string>();
      const [right, foot] = place(column + 1, row + 1);
      if (right > headBox.left && x < headBox.right && foot > headBox.top && y < headBox.bottom) touched.add("head");
      for (const [across, down] of [[-0.4, -0.4], [1.4, -0.4], [-0.4, 1.4], [1.4, 1.4], [0.5, 0.5]]) touched.add(partOf(figure, ...place(column + across, row + down)));
      for (const part of PARTS) if (touched.has(part)) nets[part].push(corner, corner + 1, corner + COLUMNS + 1, corner + 1, corner + COLUMNS + 2, corner + COLUMNS + 1);
    }
  }
  const net = new Uint16Array(PARTS.flatMap((part) => nets[part]));
  const posed = new Float32Array(points.length);

  const birdShape = gl.createVertexArray();
  gl.bindVertexArray(birdShape);
  const moved = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, moved);
  gl.bufferData(gl.ARRAY_BUFFER, points.byteLength, gl.DYNAMIC_DRAW);
  const input = (name: string) => {
    const place = gl.getAttribLocation(bird, name);
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, 2, gl.FLOAT, false, 0, 0);
  };
  input("at");
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
  input("rest");
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, net, gl.STATIC_DRAW);

  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const lay = (from: HTMLImageElement, unit: number) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  lay(still, 0);
  let wears = 0;
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const slot = (name: string) => gl.getUniformLocation(bird, name);
  const uniform = { bird: slot("bird"), depth: slot("depth"), ends: slot("ends"), glow: slot("glow"), head: slot("head"), heads: slot("heads"), lids: slot("lids"), part: slot("part") };
  let state = stillPhoenix();
  return {
    wear(heads) {
      lay(heads, 1);
      wears = HEADS - 1;
    },
    draw(seconds, mood, gaze = null) {
      const sharp = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
      const width = Math.max(1, Math.round(canvas.clientWidth * sharp));
      const height = Math.max(1, Math.round(canvas.clientHeight * sharp));
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { height, width });
      state = stepPhoenix(state, mood, seconds, gaze);

      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(bird);
      gl.bindVertexArray(birdShape);
      gl.bindBuffer(gl.ARRAY_BUFFER, moved);
      const face = faceOf(state);
      const head = Math.min(face.head, wears);
      const [near, far] = figure.eyes[head];
      gl.uniform1i(uniform.bird, 0);
      gl.uniform1i(uniform.heads, wears ? 1 : 0);
      gl.uniform1i(uniform.head, head);
      gl.uniform4fv(uniform.ends, [...near.ends, ...(far?.ends ?? [0, 0, 0, 0])]);
      gl.uniform2fv(uniform.depth, [near.top, near.bottom, far?.top ?? 0, far?.bottom ?? 0]);
      gl.uniform2fv(uniform.lids, face.lids);
      gl.uniform2fv(uniform.glow, face.glow);
      PARTS.reduce((from, part, index) => {
        posePhoenix(figure, state, part, points, posed);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, posed);
        gl.uniform1i(uniform.part, index);
        gl.drawElements(gl.TRIANGLES, nets[part].length, gl.UNSIGNED_SHORT, from * 2);
        return from + nets[part].length;
      }, 0);
    },
  };
}
