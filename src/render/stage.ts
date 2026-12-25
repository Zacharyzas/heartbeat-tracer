import type { Engine } from '../engine';
import { CROP, type Affine } from '../vision/sampler';
import { OVAL, pick, skinPolygons, type Point } from '../vision/regions';

const VERT = `
attribute vec2 p;
varying vec2 uv;
void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `
precision mediump float;
varying vec2 uv;
uniform sampler2D video;
void main() {
  gl_FragColor = vec4(texture2D(video, uv).rgb, 1.0);
}`;

export type StageMode = 'live';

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
    for (const name of ['video']) this.uniforms[name] = gl.getUniformLocation(prog, name);
    this.texture(0);
    gl.uniform1i(this.uniforms.video, 0);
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
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    this.drawLines(engine.beatLevel(now));
  }

  /** Shows which patches of skin are being read. They light up on each beat. */
  private drawLines(beat: number): void {
    const ctx = this.lines.getContext('2d')!;
    ctx.clearRect(0, 0, this.lines.width, this.lines.height);
    const face = this.engine.frame;
    if (!face || this.mode !== 'live') return;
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
    const good = this.engine.reading.status === 'good';
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = 'rgba(247,236,228,.28)';
    path(pick(face.landmarks, OVAL));
    ctx.stroke();
    for (const poly of skinPolygons(face.landmarks)) {
      path(poly);
      ctx.fillStyle = `rgba(255,90,60,${good ? 0.08 + 0.3 * beat : 0.04})`;
      ctx.strokeStyle = good ? 'rgba(255,122,94,.9)' : 'rgba(247,236,228,.5)';
      ctx.fill();
      ctx.stroke();
    }
  }
}

export type { Affine };
export { CROP };
