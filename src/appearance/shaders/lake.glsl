uniform sampler2D lake;
uniform vec4 drops[5]; // world coordinates on the lake, age, strength
uniform float palette;
uniform float fit;

const float horizon=.674;
const float focal=1.08;

// Analytic slopes of travelling gravity waves, in world space. Wave speed
// follows the deep-water dispersion relation. No part of the plate moves.
vec2 wave(vec2 point,vec2 dir,float k,float steepness,float phase) {
    float a=dot(point,dir)*k-sqrt(9.81*k)*time*.52+phase;
    return dir*(steepness*cos(a)/(1.-.14*sin(a)));
}
vec3 reflection(vec2 p,vec3 base) {
    vec3 ray=normalize(vec3((p.x-.5)*1.5,horizon-p.y,focal));
    vec2 point=ray.xz*(-.62/ray.y);
    float z=point.y;
    float detail=1.-smoothstep(2.7,10.,z);
    vec2 slope=wave(point,vec2(.22,.975),13.23,.018,.86)
              +wave(point,vec2(-.37,.929),21.13,.012,4.1)
              +wave(point,vec2(.82,.572),8.35,.012,1.18)
              +wave(point,vec2(.13,.992),46.61,.010,3.25)*detail
              +wave(point,vec2(-.66,.75),63.16,.008,2.7)*detail;
    for(int i=0;i<5;i++) {
        vec4 a=drops[i];
        if(a.w<.001) continue;
        vec2 r=point-a.xy;
        float dist=length(r);
        float u=dist-a.z*.93;
        slope+=a.w*.068*r/max(.001,dist)*sin(u*43.)*bell(u*5.6)*exp(-a.z*2.04);
    }
    vec3 N=normalize(vec3(-slope.x,1.,-slope.y));
    vec3 reflected=reflect(ray,N);
    vec2 env=vec2(.5,horizon)+vec2(reflected.x/1.5,-abs(reflected.y))*focal/reflected.z;
    float fresnel=.021+.979*pow(1.-sat(dot(-ray,N)),5.);
    vec3 radiance=texture(lake,clamp(env,vec2(.001),vec2(.999,horizon))).rgb;
    float light=pow(max(0.,dot(reflected,normalize(vec3(mix(.32,.57,night),.29,1.)))),94.);
    float spec=pow(sat(.46+slope.y*11.),5.)*light;
    float amount=.58*smoothstep(0.,.135,p.y-horizon)*(.48+.52*fresnel);
    return mix(base,radiance,amount) + spec*mix(vec3(.44,.31,.15),vec3(.16,.29,.42),night)*detail;
}
void main() {
    float aspect=size.x/size.y;
    vec2 cover=min(vec2(1.),vec2(aspect/1.5,1.5/aspect));
    vec2 p=.5+(uv-.5-camera.xy)*cover/fit;
    vec3 c=texture(lake,p).rgb;
    if(p.y>horizon+.001) c=reflection(p,c);
    // Thin drifting vapour sits on the actual shoreline, behind the trees.
    float bank=smoothstep(.28,.45,p.x)*(1.-smoothstep(.77,.85,p.x));
    float air=sin(p.x*35.+time*.11)+sin(p.x*68.-time*.24+p.y*36.);
    float mist=bell((p.y-.653+.004*air)*51.) * bank*(.13+.054*air);
    c=mix(c,mix(vec3(.994,.959,.904),vec3(.54,.75,.86),night),mist);
    // The two extra light palettes preserve the same sun and shoreline.
    if(palette>1.5) {
        float luma=dot(c,vec3(.21,.72,.07));
        vec3 grade=palette>2.5 ? mix(vec3(.09,.15,.14),vec3(1.,.951,.82),luma) :
           mix(vec3(.07,.14,.38),vec3(.98,.86,1.),luma);
        c=mix(c,grade,.47);
    }
    frag=vec4(finishSurface(mix(c,ground,mix(.089,.061,night))),1.);
}
