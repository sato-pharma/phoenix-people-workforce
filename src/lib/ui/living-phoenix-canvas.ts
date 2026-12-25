// Draws the living phoenix: the owner's picture laid on a fine net, and the net bent by `posePhoenix`, once for each of his
// three layers. One picture on the graphics chip, so an old tablet carries it; a browser that cannot keeps the still one.
import {
  CREST_LINE, EYES, faceOf, HEAD_BOX, HEAD_FOOT, HEAD_RIGHT, HEADS, partOf, PARTS, PICTURE, posePhoenix, ROOM, stepPhoenix, stillPhoenix, TAIL_LINE, TAIL_RIGHT,
  type PhoenixGaze, type PhoenixMood,
} from "@/lib/ui/living-phoenix-pose";

const COLUMNS = 56;
const ROWS = 54;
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

/** One of the two lines between his layers, written out for the graphics chip. */
const chipLine = (name: string, line: readonly (readonly [number, number])[]) => `float ${name}(float at) {
  const vec2 p[${line.length}] = vec2[${line.length}](${line.map(([from, to]) => `vec2(${from.toFixed(1)}, ${to.toFixed(1)})`).join(", ")});
  for (int i = 1; i < ${line.length}; i++) if (at < p[i].x) return mix(p[i - 1].y, p[i].y, clamp((at - p[i - 1].x) / (p[i].x - p[i - 1].x), 0.0, 1.0));
  return p[${line.length - 1}].y;
}`;

const paper = { height: HEAD_BOX.bottom - HEAD_BOX.top, width: HEAD_BOX.right - HEAD_BOX.left };
const BIRD_FRAGMENT = `#version 300 es
precision highp float;
in vec2 on; out vec4 ink;
uniform sampler2D bird; uniform sampler2D heads; uniform int part; uniform int head;
uniform vec4 ends[2]; uniform vec2 depth[2]; uniform vec2 lids;
const vec2 SIZE = vec2(${PICTURE.width.toFixed(1)}, ${PICTURE.height.toFixed(1)});
const vec4 PAPER = vec4(${[HEAD_BOX.left, HEAD_BOX.top, paper.width, paper.height].map((side) => side.toFixed(1)).join(", ")});
${chipLine("tailLine", TAIL_LINE)}
${chipLine("crestLine", CREST_LINE)}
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
  float over = top - 12.5;
  float cheek = foot + 7.0;
  if (lid < 0.02 || open <= 0.0 || down < over || down > cheek) return feather;
  float meet = mix(top, foot, 0.74);
  float upper = mix(top, meet, lid);
  float lower = mix(foot, meet, lid);
  float line = 6.0 - 2.6 * lid * open;
  float was = down > lower ? foot + (down - lower) * (cheek - foot) / (cheek - lower)
    : down > upper - line ? top - (upper - down) * 6.0 / line
    : over + (down - over) * (top - 6.0 - over) / (upper - line - over);
  vec4 moved = worn(on + vec2(-along.y, along.x) * (was - down));
  return mix(moved, feather, smoothstep(upper - 0.4, upper + 0.4, down) * (1.0 - smoothstep(lower - 0.4, lower + 0.4, down)) * (1.0 - smoothstep(0.9, 1.0, lid)));
}

void main() {
  across = dFdx(on) * 0.66;
  below = dFdy(on) * 0.66;
  vec4 feather = worn(on);
  // the tail runs a little under the wing and the neck a little under the head, so no seam opens where they stand still
  float under = part == 0 ? 5.0 : 0.0;
  float tail = within(on.y - tailLine(on.x) + under) * within(${TAIL_RIGHT.toFixed(1)} - on.x + under);
  float neck = part == 1 ? (on.x < 562.0 ? 2.0 : -20.0) : 0.0;
  float skull = within(on.x - crestLine(on.y)) * within(${HEAD_RIGHT.toFixed(1)} - on.x) * within(${HEAD_FOOT.toFixed(1)} - on.y + neck);
  float shown = part == 0 ? tail : part == 1 ? (1.0 - tail) * (1.0 - skull) : skull;
  vec2 spot = (on - PAPER.xy) / PAPER.zw;
  if (part == 2 && head > 0) shown = step(0.0, spot.x) * step(spot.x, 1.0) * step(0.0, spot.y) * step(spot.y, 1.0);
  if (shown < 0.004) discard;
  if (part == 2) for (int eye = 0; eye < 2; eye++) if (ends[eye].z > 0.0) feather = shut(feather, ends[eye], depth[eye], lids[eye]);
  ink = feather * shown;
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
  float body = 1.0 - smoothstep(0.42, 0.5, from.x + from.y);
  ink = vec4(mix(vec3(0.902, 0.361, 0.071), vec3(0.984, 0.714, 0.314), step(0.45, life)), 1.0) * body * smoothstep(0.0, 0.25, life);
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
  /** Hands him the four turned heads. Until they come he looks to the side. */
  wear: (heads: HTMLImageElement) => void;
};

/** The bird on a canvas, one `draw` a frame. Null where the browser cannot draw it, and the still picture stays. */
export function wakePhoenix(canvas: HTMLCanvasElement, picture: HTMLImageElement): LivingPhoenix | null {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power", premultipliedAlpha: true });
  if (!gl || gl.isContextLost()) return null;
  const bird = program(gl, BIRD_VERTEX, BIRD_FRAGMENT);
  const spark = program(gl, SPARK_VERTEX, SPARK_FRAGMENT);
  if (!bird || !spark) return null;

  const points = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 2);
  const nets: Record<(typeof PARTS)[number], number[]> = { body: [], head: [], tail: [] };
  const place = (column: number, row: number) => [(column / COLUMNS) * PICTURE.width, (row / ROWS) * PICTURE.height] as const;
  for (let row = 0, at = 0; row <= ROWS; row += 1) {
    for (let column = 0; column <= COLUMNS; column += 1) {
      const [x, y] = place(column, row);
      points[at++] = x;
      points[at++] = y;
      if (row === ROWS || column === COLUMNS) continue;
      const corner = row * (COLUMNS + 1) + column;
      const touched = new Set<string>();
      const [right, foot] = place(column + 1, row + 1);
      if (right > HEAD_BOX.left && x < HEAD_BOX.right && foot > HEAD_BOX.top && y < HEAD_BOX.bottom) touched.add("head");
      for (const [across, down] of [[-0.4, -0.4], [1.4, -0.4], [-0.4, 1.4], [1.4, 1.4], [0.5, 0.5]]) touched.add(partOf(...place(column + across, row + down)));
      for (const part of PARTS) if (touched.has(part)) nets[part].push(corner, corner + 1, corner + COLUMNS + 1, corner + 1, corner + COLUMNS + 2, corner + COLUMNS + 1);
    }
  }
  const net = new Uint16Array(PARTS.flatMap((part) => nets[part]));
  const posed = { body: new Float32Array(points.length), head: new Float32Array(points.length), tail: new Float32Array(points.length) };
  const sparks = new Float32Array(SPARKS * 4);
  const flight = Array.from({ length: SPARKS }, (_, index) => ({ age: 0, lasts: 0, up: 0, waits: (index / SPARKS) * 3.4, wind: 0, x: 0, y: 0 }));

  const birdShape = gl.createVertexArray();
  gl.bindVertexArray(birdShape);
  const moved = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, moved);
  gl.bufferData(gl.ARRAY_BUFFER, points.byteLength, gl.DYNAMIC_DRAW);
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
  lay(picture, 0);
  let wears = 0;
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const slot = (name: string) => gl.getUniformLocation(bird, name);
  const uniform = { bird: slot("bird"), depth: slot("depth"), ends: slot("ends"), head: slot("head"), heads: slot("heads"), lids: slot("lids"), part: slot("part") };
  let state = stillPhoenix();
  let seed = 7;
  const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  /** Sparks leave the trailing edge of a wing when he beats hard, hang, and go out. A bird at rest throws none. */
  const blow = (seconds: number, scale: number) => {
    flight.forEach((one, index) => {
      one.age += seconds * (1 + state.heat);
      if (one.age > one.waits + one.lasts) {
        const vertex = (Math.floor(ROWS * (0.26 + chance() * 0.14)) * (COLUMNS + 1) + Math.floor(COLUMNS * (chance() < 0.55 ? 0.05 + chance() * 0.32 : 0.7 + chance() * 0.24))) * 2;
        Object.assign(one, { age: 0, lasts: 1.6 + chance() * 1.8, up: 26 + chance() * 46, waits: chance() * 0.9, wind: (chance() - 0.5) * 46, x: posed.body[vertex], y: posed.body[vertex + 1] + 30 });
      }
      const at = Math.max(0, one.age - one.waits);
      const part = one.lasts > 0 ? at / one.lasts : 0;
      sparks.set([one.x + one.wind * at + Math.sin(at * 4 + index) * 7, one.y + 20 * at - one.up * at * part, at > 0 ? Math.sin(Math.min(1, part) * Math.PI) * Math.min(1, state.heat * 1.4) : 0, (3 + (index % 4) * 1.6) * scale], index * 4);
    });
  };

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
      for (const part of PARTS) posePhoenix(state, part, points, posed[part]);
      blow(Math.min(0.1, seconds), sharp);

      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(bird);
      gl.bindVertexArray(birdShape);
      gl.bindBuffer(gl.ARRAY_BUFFER, moved);
      const face = faceOf(state);
      const head = Math.min(face.head, wears);
      const [near, far] = EYES[head];
      gl.uniform1i(uniform.bird, 0);
      gl.uniform1i(uniform.heads, wears ? 1 : 0);
      gl.uniform1i(uniform.head, head);
      gl.uniform4fv(uniform.ends, [...near.ends, ...(far?.ends ?? [0, 0, 0, 0])]);
      gl.uniform2fv(uniform.depth, [near.top, near.bottom, far?.top ?? 0, far?.bottom ?? 0]);
      gl.uniform2fv(uniform.lids, face.lids);
      PARTS.reduce((from, part, index) => {
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, posed[part]);
        gl.uniform1i(uniform.part, index);
        gl.drawElements(gl.TRIANGLES, nets[part].length, gl.UNSIGNED_SHORT, from * 2);
        return from + nets[part].length;
      }, 0);
      if (state.heat < 0.03) return;
      gl.useProgram(spark);
      gl.bindVertexArray(sparkShape);
      gl.bindBuffer(gl.ARRAY_BUFFER, blown);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, sparks);
      gl.drawArrays(gl.POINTS, 0, SPARKS);
    },
  };
}
