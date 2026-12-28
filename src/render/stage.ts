import type { Engine } from '../engine';
import type { PulseReader } from '../pulseReader';
import { CROP, GRID } from '../vision/sampler';
import { OVAL, pick, skinPolygons, type Point } from '../vision/regions';

const VERT = `
attribute vec2 p;
varying vec2 uv;
void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
varying vec2 uv;
uniform sampler2D video;
uniform sampler2D cells;
uniform sampler2D mask;
uniform mat3 toCrop;
uniform float effect;   // 0 camera, 1 pulse mirror, 2 pulse strength map
uniform float split;    // left of this screen position stays untouched

float skin(vec2 c) {
  float s = 0.0;
  for (int i = -1; i <= 1; i++)
    for (int j = -1; j <= 1; j++)
      s += texture2D(mask, c + vec2(float(i), float(j)) * 0.02).r;
  return smoothstep(0.15, 0.95, s / 9.0);
}

vec3 heat(float v) {
  vec3 a = vec3(0.13, 0.10, 0.34);
  vec3 b = vec3(0.56, 0.12, 0.38);
  vec3 c = vec3(1.00, 0.35, 0.24);
  vec3 d = vec3(1.00, 0.86, 0.55);
  if (v < 0.35) return mix(a, b, v / 0.35);
  if (v < 0.7) return mix(b, c, (v - 0.35) / 0.35);
  return mix(c, d, (v - 0.7) / 0.3);
}

void main() {
  vec3 rgb = texture2D(video, uv).rgb;
  vec2 c = (toCrop * vec3(uv, 1.0)).xy;
  bool inside = c.x > 0.0 && c.x < 1.0 && c.y > 0.0 && c.y < 1.0;
  // The picture is shown mirrored, so screen x = 1 - uv.x.
  if (effect > 0.5 && inside && 1.0 - uv.x >= split) {
    vec4 cell = texture2D(cells, c);
    if (effect < 1.5) {
      rgb += (cell.rgb - 128.0 / 255.0) * 0.5 * skin(c);
    } else {
      float o = 0.6 / 24.0;
      vec4 m = cell * 0.4 + 0.15 * (texture2D(cells, c + vec2(o, 0.0)) + texture2D(cells, c - vec2(o, 0.0))
        + texture2D(cells, c + vec2(0.0, o)) + texture2D(cells, c - vec2(0.0, o)));
      if (m.a > 0.01) {
        float light = dot(rgb, vec3(0.299, 0.587, 0.114));
        // Keep some of the face's own shading so features stay readable under the colour.
        rgb = mix(rgb, heat(m.r / m.a) * (0.55 + 0.75 * light), 0.85 * skin(c) * m.a);
      }
    }
  }
  gl_FragColor = vec4(rgb, 1.0);
}`;

export type StageMode = 'live' | 'mirror' | 'map' | 'duo';

/** Red, green, blue of each person in Two Hearts. The first also colors every single-person view. */
export const PERSON_COLOURS = ['255,122,94', '134,201,207'] as const;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error');
  return s;
}

/** The mirrored camera picture, drawn with WebGL so effects run on the GPU at camera resolution. */
export class Stage {
  readonly el = document.createElement('div');
  mode: StageMode = 'live';
  private readonly canvas = document.createElement('canvas');
  private readonly lines = document.createElement('canvas');
  private readonly gl: WebGLRenderingContext;
  private readonly uniforms: Record<string, WebGLUniformLocation | null> = {};
  /** Screen position (0..1) of the before/after divider in effect modes. 0 = effect everywhere. */
  split = 0;
  private drawn = -1;

  constructor(private readonly engine: Engine) {
    this.el.className = 'stage';
    this.canvas.className = 'stage-video';
    this.lines.className = 'stage-lines';
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'Your camera picture');
    this.el.append(this.canvas, this.lines);

    const gl = this.canvas.getContext('webgl', { alpha: false, antialias: false });
    if (!gl) throw new Error('This browser has WebGL turned off, which the camera view needs.');
    this.gl = gl;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const name of ['video', 'cells', 'mask', 'toCrop', 'effect', 'split']) {
      this.uniforms[name] = gl.getUniformLocation(prog, name);
    }
    ['video', 'cells', 'mask'].forEach((name, unit) => {
      this.texture(unit);
      gl.uniform1i(this.uniforms[name], unit);
    });
  }

  private texture(unit: number): WebGLTexture {
    const { gl } = this;
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    ]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }

  /** Call every animation frame. */
  draw(now: number): void {
    const { engine, gl, canvas, lines } = this;
    const { video } = engine;
    if (!engine.running || video.readyState < 2) return;
    if (engine.frameId !== this.drawn) {
      this.drawn = engine.frameId;
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = lines.width = w;
        canvas.height = lines.height = h;
        gl.viewport(0, 0, w, h);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
      this.loadEffect(w, h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    this.drawLines(now);
  }

  private loadEffect(w: number, h: number): void {
    const { gl, engine, uniforms } = this;
    const { frame } = engine.pulse;
    const on = frame !== null && (this.mode === 'mirror' || (this.mode === 'map' && engine.reading.bpm !== null));
    gl.uniform1f(uniforms.effect, !on ? 0 : this.mode === 'mirror' ? 1 : 2);
    if (!on) return;
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, GRID, GRID, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.mode === 'mirror' ? engine.magnifier.bytes : engine.flow.bytes);
    gl.activeTexture(gl.TEXTURE2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, engine.pulse.sampler.maskCanvas);
    const { a, b, c, d, e, f } = frame.sample.toCrop;
    gl.uniformMatrix3fv(uniforms.toCrop, false, [
      (a * w) / CROP, (b * w) / CROP, 0,
      (c * h) / CROP, (d * h) / CROP, 0,
      e / CROP, f / CROP, 1,
    ]);
    gl.uniform1f(uniforms.split, this.split);
  }

  /** Shows which patches of skin are being read. They light up on each beat. */
  private drawLines(now: number): void {
    const ctx = this.lines.getContext('2d')!;
    ctx.clearRect(0, 0, this.lines.width, this.lines.height);
    if (this.mode === 'duo') {
      this.engine.duo.people.forEach((p, i) => this.drawPerson(ctx, p, PERSON_COLOURS[i], now));
      return;
    }
    if (!this.engine.pulse.frame) return;
    if (this.mode !== 'live') {
      if (this.split > 0) {
        ctx.fillStyle = 'rgba(247,236,228,.9)';
        ctx.fillRect(this.lines.width * (1 - this.split) - 1, 0, 2, this.lines.height);
      }
      return;
    }
    this.drawPerson(ctx, this.engine.pulse, PERSON_COLOURS[0], now);
  }

  private drawPerson(ctx: CanvasRenderingContext2D, person: PulseReader, colour: string, now: number): void {
    const face = person.frame;
    if (!face) return;
    const beat = person.beatLevel(now);
    const path = (pts: Point[]) => {
      ctx.beginPath();
      // Curve through edge midpoints for a soft outline.
      pts.forEach((a, i) => {
        const b = pts[(i + 1) % pts.length];
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        if (i === 0) {
          const z = pts[pts.length - 1];
          ctx.moveTo((z.x + a.x) / 2, (z.y + a.y) / 2);
        }
        ctx.quadraticCurveTo(a.x, a.y, mx, my);
      });
      ctx.closePath();
    };
    const good = person.reading.status === 'good';
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = 'rgba(247,236,228,.28)';
    path(pick(face.landmarks, OVAL));
    ctx.stroke();
    for (const poly of skinPolygons(face.landmarks)) {
      path(poly);
      ctx.fillStyle = `rgba(${colour},${good ? 0.08 + 0.3 * beat : 0.04})`;
      ctx.strokeStyle = good ? `rgba(${colour},.9)` : 'rgba(247,236,228,.5)';
      ctx.fill();
      ctx.stroke();
    }
  }
}
