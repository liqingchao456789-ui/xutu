import type { Material, Theme } from './settings'
import { themes } from './settings'
import type { Flow } from './flow'
import { span } from './flow'
import type { Pose } from './camera'
import common from './shaders/surface.glsl?raw'
import silk from './shaders/silk.glsl?raw'
import ink from './shaders/ink.glsl?raw'
import lake from './shaders/lake.glsl?raw'

export type MaterialScene = Material | 'lake'
export function still(kind: MaterialScene, theme: Theme) {
  return (
    '/themes/' +
    (kind === 'lake'
      ? 'lake-' + (theme === 'night' ? 'night' : 'day') + '.png'
      : kind + '-' + theme + '.webp')
  )
}
export const palettes = {
  pine: ['103b3d', '33877e', '89cbbb', 'eef5ec', 'fffced', 'e5aa5f'],
  night: ['030e24', '194e76', '369d9f', '091c37', 'c2eae6', 'c69a65'],
  prism: ['312c8b', '5e80df', '97dcf3', 'eaf3ff', 'fffffd', 'f99d8f'],
  paper: ['382b2a', '986149', 'e5bd8c', 'faf3e2', 'fffcf6', 'b64e2a'],
}
const vertex = `#version 300 es
out vec2 uv;
void main() {
    vec2 p=vec2(gl_VertexID==1 ? 2. : 0.,gl_VertexID==2 ? 2. : 0.);
    uv=vec2(p.x,1.-p.y);
    gl_Position=vec4(p*2.-1.,0.,1.);
}`

// Compile just the selected material. No private browser APIs, remote assets,
// float render targets, frame readbacks or per-frame program compilation.
function link(gl: WebGL2RenderingContext, frag: string) {
  const program = gl.createProgram()!
  function stage(type: number, source: string) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  stage(gl.VERTEX_SHADER, vertex)
  stage(gl.FRAGMENT_SHADER, common + '\n' + frag)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl
      .getAttachedShaders(program)
      ?.map((s) => gl.getShaderInfoLog(s))
      .join(' ')
    gl.deleteProgram(program)
    throw new Error(log || 'Surface program failed')
  }
  gl.useProgram(program)
  return program
}
export type Frame = {
  time: number
  camera: Pose
  fit: number
  flow?: Flow
  changed: boolean
  drops: Float32Array
}

export interface Renderer {
  backend: 'webgl' | 'canvas'
  draw: (frame: Frame) => boolean
  dispose: () => void
}
export function surface(
  canvas: HTMLCanvasElement,
  kind: MaterialScene,
  theme: Theme,
  wake: () => void,
  imageUrl = still(kind, theme),
): Renderer | undefined {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
  })
  if (!gl) return
  const program = link(gl, { ink, silk, lake }[kind])
  const uniform = (n: string) => gl.getUniformLocation(program, n)
  const uView = uniform('camera'),
    uTime = uniform('time'),
    uSize = uniform('size'),
    uFit = uniform('fit'),
    uDrops = uniform('drops[0]')
  const data = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, data)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.uniform1f(uniform('span'), span)
  gl.uniform1f(uniform('night'), theme === 'night' ? 1 : 0)
  gl.uniform1f(uniform('palette'), themes.indexOf(theme))
  const names = ['shadow', 'body', 'tint', 'ground', 'glint', 'mineral']
  palettes[theme].forEach((hex, i) => {
    const n = parseInt(hex, 16)
    gl.uniform3f(uniform(names[i]), (n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
  })
  let ready = kind !== 'lake'
  let old: Flow | undefined
  const photo = ready ? undefined : new Image()
  if (photo) {
    photo.onload = () => {
      if (gl.isContextLost()) return
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo)
      ready = true
      wake()
    }
    photo.src = imageUrl
  }
  return {
    backend: 'webgl',
    draw({ time, camera, fit, flow, changed, drops }: Frame) {
      if (!ready || gl.isContextLost()) return false
      if (flow) {
        if (old !== flow) {
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA16F,
            flow.w,
            flow.h,
            0,
            gl.RGBA,
            gl.FLOAT,
            flow.field,
          )
          old = flow
        } else if (changed)
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, flow.w, flow.h, gl.RGBA, gl.FLOAT, flow.field)
      } else {
        gl.uniform4fv(uDrops, drops)
        gl.uniform1f(uFit, fit)
      }
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform1f(uTime, time)
      gl.uniform2f(uSize, canvas.width, canvas.height)
      gl.uniform3f(uView, camera.x, camera.y, camera.zoom)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      return true
    },
    dispose() {
      if (photo) photo.onload = null
      gl.deleteTexture(data)
      gl.deleteProgram(program)
    },
  }
}
