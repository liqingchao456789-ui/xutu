#version 300 es
precision highp float;

in vec2 uv;
out vec4 frag;
uniform vec3 camera;
uniform vec2 size;
uniform float time;
uniform sampler2D field;
uniform float span;
uniform float night;
// Material palette, from shadow through midtone to fibre highlights.
uniform vec3 shadow, body, tint, ground, glint, mineral;

float sat(float x) { return clamp(x, 0., 1.); }
float bell(float x) { return exp(-x*x); }
float grain(vec2 p) {
    // Subpixel dither, fixed to the pixel grid. Never animated noise.
    return fract(52.982 * fract(dot(p, vec2(.06711056,.00583715)))) - .5;
}
vec2 coordinates() { return (uv - .5 - camera.xy) / camera.z; }
vec2 metric() { return pow(size / min(size.x, size.y), vec2(.73)); }
vec3 finishSurface(vec3 c) {
    return c + grain(gl_FragCoord.xy) * mix(.011, .008, night);
}
