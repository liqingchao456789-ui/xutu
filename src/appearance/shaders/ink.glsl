// Smooth gradient noise and successively rotated octaves give the pigment
// a fine capillary edge, without a repeating baked noise texture.
vec2 grad(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031,.11369,.13787));
    q += dot(q, q.yzx+19.19);
    return -1.+2.*fract((q.xx+q.yz)*q.zy);
}
float noise2(vec2 p) {
    vec2 i=floor(p), f=fract(p), a=f*f*(3.-2.*f);
    return mix(mix(dot(grad(i),f), dot(grad(i+vec2(1,0)),f-vec2(1,0)),a.x),
               mix(dot(grad(i+vec2(0,1)),f-vec2(0,1)),dot(grad(i+1.),f-1.),a.x),a.y);
}
const mat2 twist = mat2(1.63,1.29,-1.29,1.63);
float wash(vec2 p) {
    float a=noise2(p);
    p=twist*p+3.17; a+=.49*noise2(p);
    p=twist*p-7.3; a+=.23*noise2(p);
    p=twist*p+2.63; a+=.105*noise2(p);
    return a;
}
// Curl a sheet of dye around an eddy with a still centre and soft edges.
vec2 eddy(vec2 p,vec2 centre,float spin,float width) {
    vec2 d=p-centre;
    float a=spin*exp(-dot(d,d)*width);
    return centre+mat2(cos(a),sin(a),-sin(a),cos(a))*d;
}
void main() {
    vec2 st=coordinates();
    vec4 wake=texture(field,st/span+.5);
    vec2 p=(st-wake.rg)*metric();
    float t=time*.136;
    vec2 q=eddy(p,vec2(-.51+.065*sin(t),-.09+.056*cos(t)),2.25+.41*sin(t),11.);
    q=eddy(q,vec2(.48+.078*sin(t*.84),.17+.058*cos(t*.83)),-2.13+.32*cos(t),13.);
    q+=vec2(.054*sin(t+q.y*6.),.06*cos(4.*q.x+t*.73));
    vec2 u=q*2.14+vec2(3.7,8.9);
    vec2 warp=vec2(wash(u+vec2(.13*t,0.)),wash(u+vec2(4.33,-.13*t)));
    float plume=wash(u+warp*1.38+vec2(-.10*t,3.2));
    float veil=wash(2.23*u+warp*1.86+plume*.74+vec2(5.2,.06*t));
    float capillary=wash(5.6*u+warp*2.3+plume*1.51+veil*.7);
    float band=q.y+.43*q.x-.18*cos(q.x*5.+t*.62)+.15*warp.x+.145*plume;
    float d=abs(band+.04)-.19+plume*.22+veil*.064+capillary*.032;
    float centre=length(p*vec2(.92,1.12));
    float weight=.26+.74*smoothstep(.14,.76,centre);
    float density=sat(.5+plume*.68+veil*.42+.22*warp.y+capillary*.16);
    vec3 base=mix(ground,tint,.12+.14*warp.y);
    vec3 pigment=mix(body,shadow,sat(density*1.45-.17));
    float cloud=smoothstep(-.18,.24,d);
    float rim=bell((d-.015)*36.)+.53*bell((d+.045)*84.);
    float depth=bell((d-.12)*7.);
    vec3 c=mix(base,tint,weight*sat(cloud*1.2+.11+plume*.42));
    float load=weight*sat(cloud*(.56+.35*density)+depth*.24+.17*rim);
    c=mix(c,pigment,load);
    float veins=bell((d-.066)*86.)+.4*bell((plume+veil*.31-.102)*42.);
    float trace=sat(.49+warp.x*.95+veil*.4+capillary*.56);
    c=mix(c,mineral,sat(veins*trace*weight+.34*depth*trace*trace));
    c=mix(c,glint,sat(rim*weight*.36+max(0.,veil-.31)*.48));
    // Dye filaments share the same warp and capillary noise as the wash.
    // Fine ragged edges soften as pigment diffuses through the current.
    float wet=sat(4.*(wake.b+wake.a));
    vec2 separation=wet*vec2(plume*.041+veil*.018,warp.x*.032+veil*.019);
    vec2 stain=texture(field,st/span+.5+separation).ba;
    float paint=sat(stain.x*1.9+stain.y*.36);
    float fibres=capillary*.17+plume*.35+veil*.3;
    float stainEdge=bell((paint+wet*fibres-.46)*18.)*wet;
    vec3 dye=mix(body,shadow,sat(.57+fibres));
    dye=mix(dye,tint,night*.37);
    c=mix(c,dye,sat(paint*(.94+fibres)));
    c=mix(c,mineral,sat((stain.y-stain.x*.83)*.52+stainEdge*.42*trace));
    c=mix(c,glint,sat(stainEdge*.21+(stain.x-.67)*.50)*wet);
    frag=vec4(finishSurface(c),1.);
}
