// Multiple optically thin ribbons of a single folded sheet of satin.
// The phase, glancing highlights and fibres all follow the wake.
vec3 satin(vec3 under,float h,float x,float width,float direction,float light,float opacity) {
    float v=h/width;
    float t=direction*v;
    float line=1.-smoothstep(-.012,.021,t);
    float angle=x*3.9+v*.87;
    float fall=exp(-abs(t)*1.72);
    float fringe=bell((t+.065)*13.);
    float reflected=bell((t+.18)*5.);
    float ambient=bell((t+.25)*1.42);
    float ridge=bell((t+.008)*74.);
    float crease=bell((t-.135)*5.);
    float turn=.5+.5*sin(angle);
    float filament=.54*sin(t*142.+sin(t*17.+angle)*2.45)+.23*sin(t*251.+angle*2.37)
                  +.13*sin(t*65.+2.*angle);
    float threads=(.21*filament+.31*sin(t*30.-angle)+.22*cos(t*21.+angle)) * ambient;
    float strand=.5+.5*sin(45.*t+3.6*sin(11.3*t+angle*.7)+.92*cos(t*24.-angle));
    float filamentLight=bell((t+.17)*5.) * (.21+.79*strand) * (.35+.65*light);
    vec3 pearl=mix(tint,glint,.38+.52*turn);
    vec3 dusk=mix(shadow,body,.19+.42*turn);
    vec3 sheer=mix(body,pearl,sat(.28+turn*.41+threads*.26));
    float lucent=sat(.04+(.31*light+.23)*reflected+fringe*.30+ridge*.83+.34*threads+.32*filamentLight);
    vec3 lit=mix(sheer,glint,lucent);
    lit=mix(lit,mix(mineral,glint,.67),.25*filamentLight+.15*turn*fringe);
    vec3 c=mix(under,dusk,sat((fall*.68+crease*.37)*opacity));
    c=mix(c,lit,opacity*line*(.73*ambient+.27*fall));
    return mix(c,glint,sat(.21*ridge+.087*filamentLight)*opacity*(.65+.35*sin(angle)));
}
void main() {
    vec2 st=coordinates();
    vec4 wake=texture(field,st/span+.5);
    vec2 p=(st-wake.rg*1.12)*metric();
    float t=time*.211;
    float x=p.x+.088*sin(p.y*4.15+.83*t)+.019*cos(p.y*8.17+t);
    float y=p.y;
    // Several broad arches meet at a waist. The changing path lengths on
    // either side shear the weave instead of simply translating a texture.
    float s=x*.42+y+.196*sin(x*3.39+t*.67+.75*y+.37)
           +.092*cos(x*6.24-t*.86+.51)+.035*sin(y*5.+x*2.-t*.55);
    float waist=.5+.5*cos(x*4.4-y*1.35-.5*t+.7);
    float a=sin(x*2.48-.8*y+.44+t*.9);
    float b=cos(x*4.86+y*1.1-t*.75-.62);
    float w=.48+.53*waist;
    float sheen=.5+.5*cos(2.7*s-x*2.4+t*.7);
    vec3 base=mix(ground,tint,.19+.13*sin(y*5.-x*3.+t*.73));
    vec3 c=mix(base,body,.17+.21*cos(7.5*s+x*2.-t*.5));
    c=satin(c,s+.77-.16*b,x+.73,.46*w, 1.,1.-sheen,.78);
    c=satin(c,s+.52-.081*a,x+.41,.33*w,1.,sheen,.84);
    c=satin(c,s+.46-.10*a+.026*b,x-.32,.24*w,1.,sheen,.60);
    c=satin(c,s+.17-.14*a,x,.61*w,-1.,1.-sheen,.92);
    c=satin(c,s-.012-.17*a+.059*b,x-.3,.39*w,1.,sheen,.89);
    c=satin(c,s-.29-.086*b,x+.22,.53*w,1.,1.-sheen,.98);
    c=satin(c,s-.38-.127*b+.025*a,x+.64,.33*w,1.,sheen,.78);
    c=satin(c,s-.55-.10*a+.15*b,x-.49,.51*w,-1.,1.-sheen,.96);
    float light=smoothstep(.035,.75,length(p*vec2(1.,1.2)));
    float relief=.39+.50*light+.065*(1.-waist)+.34*wake.b;
    c=mix(ground,c,sat(relief));
    c=mix(c,glint,sat(.33*wake.b+.09*wake.a));
    frag=vec4(finishSurface(c),1.);
}
