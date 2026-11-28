// Self-contained film post pipeline (HalfFloat):
// scene(MSAA HDR + depth) -> half-res colour+CoC -> tile max CoC -> circular bokeh gather (scatter-as-gather)
// -> depth/CoC-aware bilateral composite -> HDR bloom pyramid -> sub-frame accumulation -> ACES + grade + grain
import * as THREE from 'three';

const VS = /* glsl */`
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

function pass(frag, uniforms = {}, defines = {}) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: '#version 300 es\nprecision highp float;\nin vec3 position;\n' + VS.replace('#version 300 es', ''),
    fragmentShader: '#version 300 es\nprecision highp float;\nprecision highp sampler2D;\nin vec2 vUv;\nout vec4 outColor;\n' + frag,
    uniforms, defines, depthTest: false, depthWrite: false,
  });
}
// glslVersion GLSL3 + RawShaderMaterial adds '#version 300 es' itself — strip ours
function fixRaw(m) { m.vertexShader = m.vertexShader.replace('#version 300 es\n', ''); m.fragmentShader = m.fragmentShader.replace('#version 300 es\n', ''); return m; }

const COC_FN = /* glsl */`
uniform float uNear, uFar, uFocus, uAperture, uFocal, uSensor, uWidthPx, uMaxCoc;
float linDepth( float d ) { float z = d * 2.0 - 1.0; return ( 2.0 * uNear * uFar ) / ( uFar + uNear - z * ( uFar - uNear ) ); }
float cocPx( float D ) {
	// thin-lens circle of confusion (signed, + behind focus), in full-res pixels
	float c = uAperture * uFocal * ( D - uFocus ) / ( D * ( uFocus - uFocal ) );
	return clamp( c / uSensor * uWidthPx, -uMaxCoc, uMaxCoc );
}`;

export class Post {
  constructor(renderer, { msaa = 4, accumFloat = false } = {}) {
    this.r = renderer; this.msaa = msaa; this.accumFloat = accumFloat;
    this.quad = new THREE.Mesh(new THREE.BufferGeometry(), null);
    this.quad.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad.frustumCulled = false;
    this.qscene = new THREE.Scene(); this.qscene.add(this.quad);
    this.qcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.params = {
      focus: 10, fstop: 1.4, focal: 0.08, sensor: 0.036, maxCoc: 34,
      exposure: 0.82, bloom: 0.06, bloomThreshold: 1.1, vignette: 0.28, grain: 0.035, frame: 0,
      dof: true, sat: 1.08, warm: 1.0,
    };
    const hf = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.hf = hf;
    this.rtScene = null;
    this.mats = {};
    this.buildMaterials();
  }

  buildMaterials() {
    const cocU = () => ({ uNear: { value: 0.1 }, uFar: { value: 500 }, uFocus: { value: 10 }, uAperture: { value: 0.05 }, uFocal: { value: 0.08 }, uSensor: { value: 0.036 }, uWidthPx: { value: 1920 }, uMaxCoc: { value: 28 } });
    this.cocUniforms = [];
    // half-res downsample: colour (Karis weighted) + signed CoC (in half-res px) of nearest sample
    const down = fixRaw(pass(COC_FN + /* glsl */`
uniform sampler2D tColor, tDepth; uniform vec2 uFullTexel;
void main() {
	vec2 uv = vUv;
	vec2 o = uFullTexel * 0.5;
	vec3 c0 = texture( tColor, uv + vec2( -o.x, -o.y ) ).rgb, c1 = texture( tColor, uv + vec2( o.x, -o.y ) ).rgb;
	vec3 c2 = texture( tColor, uv + vec2( -o.x, o.y ) ).rgb, c3 = texture( tColor, uv + vec2( o.x, o.y ) ).rgb;
	float d0 = linDepth( texture( tDepth, uv + vec2( -o.x, -o.y ) ).r ), d1 = linDepth( texture( tDepth, uv + vec2( o.x, -o.y ) ).r );
	float d2 = linDepth( texture( tDepth, uv + vec2( -o.x, o.y ) ).r ), d3 = linDepth( texture( tDepth, uv + vec2( o.x, o.y ) ).r );
	float w0 = 1.0 / ( 1.0 + dot( c0, vec3( 0.2126, 0.7152, 0.0722 ) ) ), w1 = 1.0 / ( 1.0 + dot( c1, vec3( 0.2126, 0.7152, 0.0722 ) ) );
	float w2 = 1.0 / ( 1.0 + dot( c2, vec3( 0.2126, 0.7152, 0.0722 ) ) ), w3 = 1.0 / ( 1.0 + dot( c3, vec3( 0.2126, 0.7152, 0.0722 ) ) );
	vec3 col = ( c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3 ) / ( w0 + w1 + w2 + w3 );
	float dn = min( min( d0, d1 ), min( d2, d3 ) );
	outColor = vec4( col, cocPx( dn ) * 0.5 );
}`, { tColor: { value: null }, tDepth: { value: null }, uFullTexel: { value: new THREE.Vector2() }, ...cocU() }));
    this.cocUniforms.push(down.uniforms);
    // tile max |CoC| (16x16 half-res texels per tile)
    const tile = fixRaw(pass(/* glsl */`
uniform sampler2D tHalf; uniform vec2 uHalfSize;
void main() {
	vec2 base = floor( gl_FragCoord.xy ) * 16.0;
	float m = 0.0;
	for ( int y = 0; y < 16; y += 2 ) for ( int x = 0; x < 16; x += 2 ) {
		vec2 p = ( base + vec2( float( x ), float( y ) ) + 1.0 ) / uHalfSize;
		m = max( m, abs( texture( tHalf, p ).a ) );
	}
	outColor = vec4( m );
}`, { tHalf: { value: null }, uHalfSize: { value: new THREE.Vector2() } }));
    const dil = fixRaw(pass(/* glsl */`
uniform sampler2D tTile; uniform vec2 uTileTexel;
void main() {
	float m = 0.0;
	for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) m = max( m, texture( tTile, vUv + vec2( float( x ), float( y ) ) * uTileTexel ).r );
	outColor = vec4( m );
}`, { tTile: { value: null }, uTileTexel: { value: new THREE.Vector2() } }));
    // bokeh gather (Gustafsson-style scatter-as-gather, golden-angle spiral)
    const bokeh = fixRaw(pass(/* glsl */`
uniform sampler2D tHalf, tTile; uniform vec2 uHalfTexel; uniform float uMaxR;
#define RAD_SCALE 0.62
#define GOLDEN 2.39996323
void main() {
	vec4 c = texture( tHalf, vUv );
	float centerCoc = c.a;
	float centerSize = abs( centerCoc );
	float maxR = min( uMaxR, texture( tTile, vUv ).r + 0.5 );
	vec3 color = c.rgb;
	float tot = 1.0;
	float fg = 0.0;
	float radius = RAD_SCALE;
	float ang = 0.0;
	if ( maxR > 0.9 ) {
		for ( int i = 0; i < 420; i ++ ) {
			if ( radius >= maxR ) break;
			vec2 tc = vUv + vec2( cos( ang ), sin( ang ) ) * uHalfTexel * radius;
			vec4 s = texture( tHalf, tc );
			float sampleSize = abs( s.a );
			bool behind = s.a > centerCoc;
			if ( behind ) sampleSize = clamp( sampleSize, 0.0, centerSize * 2.0 );
			float m = smoothstep( radius - 0.5, radius + 0.5, sampleSize );
			color += mix( color / tot, s.rgb, m );
			fg += ( !behind && s.a < centerCoc - 0.75 ) ? m : 0.0;
			tot += 1.0;
			ang += GOLDEN;
			radius += RAD_SCALE / radius;
		}
	}
	outColor = vec4( color / tot, fg / tot );
}`, { tHalf: { value: null }, tTile: { value: null }, uHalfTexel: { value: new THREE.Vector2() }, uMaxR: { value: 14 } }));
    // composite: bilateral (CoC-aware) upsample of bokeh onto sharp full-res
    const comp = fixRaw(pass(COC_FN + /* glsl */`
uniform sampler2D tColor, tDepth, tBokeh, tHalf; uniform vec2 uHalfSize; uniform float uDof;
void main() {
	vec3 sharp = texture( tColor, vUv ).rgb;
	if ( uDof < 0.5 ) { outColor = vec4( sharp, 1.0 ); return; }
	float coc = cocPx( linDepth( texture( tDepth, vUv ).r ) ) * 0.5; // half-res px
	vec2 p = vUv * uHalfSize - 0.5;
	vec2 f = fract( p ); vec2 b = ( floor( p ) + 0.5 ) / uHalfSize; vec2 t = 1.0 / uHalfSize;
	vec4 acc = vec4( 0.0 ); float wsum = 0.0;
	for ( int j = 0; j < 2; j ++ ) for ( int i = 0; i < 2; i ++ ) {
		vec2 uv = b + vec2( float( i ), float( j ) ) * t;
		float wb = ( i == 0 ? 1.0 - f.x : f.x ) * ( j == 0 ? 1.0 - f.y : f.y );
		float hc = texture( tHalf, uv ).a;
		float w = wb * exp( - abs( hc - coc ) * 1.6 ) + 1e-5;
		acc += texture( tBokeh, uv ) * w; wsum += w;
	}
	acc /= wsum;
	float k = max( smoothstep( 0.35, 1.25, abs( coc ) ), clamp( acc.a * 3.0, 0.0, 1.0 ) );
	outColor = vec4( mix( sharp, acc.rgb, k ), 1.0 );
}`, { tColor: { value: null }, tDepth: { value: null }, tBokeh: { value: null }, tHalf: { value: null }, uHalfSize: { value: new THREE.Vector2() }, uDof: { value: 1 }, ...cocU() }));
    this.cocUniforms.push(comp.uniforms);
    // bloom: prefilter (soft threshold) + 13-tap downsample, tent upsample
    const bdown = fixRaw(pass(/* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold; uniform float uFirst;
vec3 S( vec2 o ) { return texture( tSrc, vUv + o * uTexel ).rgb; }
vec3 pre( vec3 c ) {
	float l = max( c.r, max( c.g, c.b ) );
	float knee = uThreshold * 0.5;
	float soft = clamp( l - uThreshold + knee, 0.0, 2.0 * knee ); soft = soft * soft / ( 4.0 * knee + 1e-4 );
	float contrib = max( soft, l - uThreshold ) / max( l, 1e-4 );
	return c * contrib;
}
void main() {
	vec3 a = S( vec2( -2, -2 ) ), b = S( vec2( 0, -2 ) ), c = S( vec2( 2, -2 ) );
	vec3 d = S( vec2( -1, -1 ) ), e = S( vec2( 1, -1 ) ), f = S( vec2( 0, 0 ) );
	vec3 g = S( vec2( -2, 0 ) ), h = S( vec2( 2, 0 ) ), i = S( vec2( -1, 1 ) );
	vec3 j = S( vec2( 1, 1 ) ), k = S( vec2( -2, 2 ) ), l = S( vec2( 0, 2 ) ), m = S( vec2( 2, 2 ) );
	vec3 col = f * 0.125 + ( d + e + i + j ) * 0.125 + ( a + c + k + m ) * 0.03125 + ( b + g + h + l ) * 0.0625;
	if ( uFirst > 0.5 ) { col = pre( col ); col /= 1.0 + max( col.r, max( col.g, col.b ) ) * 0.15; }
	outColor = vec4( col, 1.0 );
}`, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.0 }, uFirst: { value: 0 } }));
    const bup = fixRaw(pass(/* glsl */`
uniform sampler2D tSrc, tPrev; uniform vec2 uTexel; uniform float uRadius;
void main() {
	vec2 t = uTexel * uRadius;
	vec3 s = texture( tSrc, vUv ).rgb * 4.0;
	s += ( texture( tSrc, vUv + vec2( -t.x, 0 ) ).rgb + texture( tSrc, vUv + vec2( t.x, 0 ) ).rgb + texture( tSrc, vUv + vec2( 0, -t.y ) ).rgb + texture( tSrc, vUv + vec2( 0, t.y ) ).rgb ) * 2.0;
	s += texture( tSrc, vUv + vec2( -t.x, -t.y ) ).rgb + texture( tSrc, vUv + vec2( t.x, -t.y ) ).rgb + texture( tSrc, vUv + vec2( -t.x, t.y ) ).rgb + texture( tSrc, vUv + vec2( t.x, t.y ) ).rgb;
	outColor = vec4( s / 16.0 + texture( tPrev, vUv ).rgb, 1.0 );
}`, { tSrc: { value: null }, tPrev: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1 } }));
    // accumulate (hdr + bloom) * weight, additive
    const accum = fixRaw(pass(/* glsl */`
uniform sampler2D tHdr, tBloom; uniform float uBloom, uWeight;
void main() { outColor = vec4( ( texture( tHdr, vUv ).rgb + texture( tBloom, vUv ).rgb * uBloom ) * uWeight, uWeight ); }`,
    { tHdr: { value: null }, tBloom: { value: null }, uBloom: { value: 0.05 }, uWeight: { value: 1 } }));
    accum.blending = THREE.CustomBlending; accum.blendSrc = THREE.OneFactor; accum.blendDst = THREE.OneFactor; accum.blendEquation = THREE.AddEquation;
    accum.blendSrcAlpha = THREE.OneFactor; accum.blendDstAlpha = THREE.OneFactor;
    accum.transparent = true;
    // final grade
    const grade = fixRaw(pass(/* glsl */`
uniform sampler2D tAccum; uniform float uExposure, uVignette, uGrain, uFrame, uSat, uWarm; uniform vec2 uRes;
const mat3 ACESIn = mat3( 0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777 );
const mat3 ACESOut = mat3( 1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602 );
vec3 RRTODT( vec3 v ) { vec3 a = v * ( v + 0.0245786 ) - 0.000090537; vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081; return a / b; }
float h12( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
vec3 toSRGB( vec3 c ) { return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) ); }
void main() {
	vec4 a = texture( tAccum, vUv );
	vec3 c = a.rgb / max( a.a, 1e-4 );
	c *= uExposure / 0.6;
	// warm morning white balance (pre tone-map)
	c *= mix( vec3( 1.0 ), vec3( 1.045, 1.0, 0.93 ), uWarm );
	c = ACESOut * RRTODT( ACESIn * c );
	c = clamp( c, 0.0, 1.0 );
	// split tone: cool-teal shadows, golden highlights
	float L = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
	vec3 shadowTint = vec3( 0.94, 1.0, 1.04 ), hiTint = vec3( 1.04, 1.0, 0.92 );
	c *= mix( shadowTint, vec3( 1.0 ), smoothstep( 0.0, 0.35, L ) );
	c = mix( c, c * hiTint, smoothstep( 0.45, 1.0, L ) * 0.6 * uWarm );
	// saturation
	L = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
	c = mix( vec3( L ), c, uSat );
	// gentle filmic toe lift
	c = c * 0.985 + 0.012 * vec3( 1.0, 0.97, 0.94 );
	// vignette
	vec2 q = vUv - 0.5; q.x *= uRes.x / uRes.y;
	float v = smoothstep( 0.95, 0.25, length( q ) * 1.05 );
	c *= mix( 1.0 - uVignette, 1.0, v );
	c = toSRGB( clamp( c, 0.0, 1.0 ) );
	// deterministic film grain (luma-weighted, midtone heavy) + dither
	vec2 px = floor( vUv * uRes );
	float g = h12( px + vec2( uFrame * 17.0, uFrame * 31.0 ) ) + h12( px * 1.37 + vec2( uFrame * 7.0, -uFrame * 13.0 ) ) - 1.0;
	float lum = dot( c, vec3( 0.299, 0.587, 0.114 ) );
	c += g * uGrain * ( 0.35 + 0.65 * 4.0 * lum * ( 1.0 - lum ) );
	c += ( h12( px + 0.5 + uFrame ) - 0.5 ) / 255.0;
	outColor = vec4( c, 1.0 );
}`, { tAccum: { value: null }, uExposure: { value: 1 }, uVignette: { value: 0.3 }, uGrain: { value: 0.03 }, uFrame: { value: 0 }, uSat: { value: 1.05 }, uWarm: { value: 1 }, uRes: { value: new THREE.Vector2() } }));
    const copy = fixRaw(pass(`uniform sampler2D tSrc; void main(){ outColor = texture( tSrc, vUv ); }`, { tSrc: { value: null } }));
    Object.assign(this.mats, { down, tile, dil, bokeh, comp, bdown, bup, accum, grade, copy });
  }

  setSize(w, h) {
    w = Math.max(2, Math.floor(w)); h = Math.max(2, Math.floor(h));
    if (this.w === w && this.h === h) return;
    this.w = w; this.h = h;
    const dispose = (rt) => rt && rt.dispose();
    [this.rtScene, this.rtHalf, this.rtBokeh, this.rtTile, this.rtTile2, this.rtComp, this.rtAccum].forEach(dispose);
    (this.bloomDown || []).forEach(dispose); (this.bloomUp || []).forEach(dispose);
    const depthTex = new THREE.DepthTexture(w, h);
    depthTex.type = THREE.UnsignedIntType;
    this.rtScene = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.msaa, depthBuffer: true, depthTexture: depthTex, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    this.rtHalf = new THREE.WebGLRenderTarget(hw, hh, this.hf);
    this.rtBokeh = new THREE.WebGLRenderTarget(hw, hh, this.hf);
    const tw = Math.ceil(hw / 16), th = Math.ceil(hh / 16);
    this.rtTile = new THREE.WebGLRenderTarget(tw, th, { ...this.hf, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.rtTile2 = new THREE.WebGLRenderTarget(tw, th, { ...this.hf, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.rtComp = new THREE.WebGLRenderTarget(w, h, this.hf);
    // 32-bit accumulation only for multi-subframe offline capture; one live frame is exact in half float
    this.rtAccum = new THREE.WebGLRenderTarget(w, h, { ...this.hf, type: this.accumFloat ? THREE.FloatType : THREE.HalfFloatType });
    this.bloomDown = []; this.bloomUp = [];
    let bw = hw, bh = hh;
    for (let i = 0; i < 6; i++) {
      this.bloomDown.push(new THREE.WebGLRenderTarget(Math.max(1, bw), Math.max(1, bh), this.hf));
      this.bloomUp.push(new THREE.WebGLRenderTarget(Math.max(1, bw), Math.max(1, bh), this.hf));
      bw = Math.ceil(bw / 2); bh = Math.ceil(bh / 2);
    }
  }

  run(mat, target, clear = true) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    if (clear) this.r.clear();
    this.r.render(this.qscene, this.qcam);
  }

  // render one (sub)frame into the accumulation buffer
  renderSub(scene, camera, weight, first) {
    const r = this.r, p = this.params, m = this.mats;
    r.setRenderTarget(this.rtScene);
    r.clear();
    r.render(scene, camera);
    // CoC uniforms
    const aperture = p.focal / p.fstop;
    for (const u of this.cocUniforms) {
      u.uNear.value = camera.near; u.uFar.value = camera.far; u.uFocus.value = Math.max(p.focus, p.focal * 1.5);
      u.uAperture.value = aperture; u.uFocal.value = p.focal; u.uSensor.value = p.sensor; u.uWidthPx.value = Math.max(this.w, this.h); u.uMaxCoc.value = p.maxCoc * (Math.max(this.w, this.h) / 1920);
    }
    let hdr = this.rtScene.texture;
    if (p.dof) {
      m.down.uniforms.tColor.value = this.rtScene.texture; m.down.uniforms.tDepth.value = this.rtScene.depthTexture;
      m.down.uniforms.uFullTexel.value.set(1 / this.w, 1 / this.h);
      this.run(m.down, this.rtHalf);
      m.tile.uniforms.tHalf.value = this.rtHalf.texture; m.tile.uniforms.uHalfSize.value.set(this.rtHalf.width, this.rtHalf.height);
      this.run(m.tile, this.rtTile);
      m.dil.uniforms.tTile.value = this.rtTile.texture; m.dil.uniforms.uTileTexel.value.set(1 / this.rtTile.width, 1 / this.rtTile.height);
      this.run(m.dil, this.rtTile2);
      m.bokeh.uniforms.tHalf.value = this.rtHalf.texture; m.bokeh.uniforms.tTile.value = this.rtTile2.texture;
      m.bokeh.uniforms.uHalfTexel.value.set(1 / this.rtHalf.width, 1 / this.rtHalf.height);
      m.bokeh.uniforms.uMaxR.value = p.maxCoc * (Math.max(this.w, this.h) / 1920) * 0.5;
      this.run(m.bokeh, this.rtBokeh);
    }
    m.comp.uniforms.tColor.value = this.rtScene.texture; m.comp.uniforms.tDepth.value = this.rtScene.depthTexture;
    m.comp.uniforms.tBokeh.value = this.rtBokeh.texture; m.comp.uniforms.tHalf.value = this.rtHalf.texture;
    m.comp.uniforms.uHalfSize.value.set(this.rtHalf.width, this.rtHalf.height); m.comp.uniforms.uDof.value = p.dof ? 1 : 0;
    this.run(m.comp, this.rtComp);
    hdr = this.rtComp.texture;
    // bloom pyramid
    let src = hdr, sw = this.w, sh = this.h;
    for (let i = 0; i < this.bloomDown.length; i++) {
      m.bdown.uniforms.tSrc.value = src; m.bdown.uniforms.uTexel.value.set(1 / sw, 1 / sh);
      m.bdown.uniforms.uThreshold.value = p.bloomThreshold; m.bdown.uniforms.uFirst.value = i === 0 ? 1 : 0;
      this.run(m.bdown, this.bloomDown[i]);
      src = this.bloomDown[i].texture; sw = this.bloomDown[i].width; sh = this.bloomDown[i].height;
    }
    let prev = this.bloomDown[this.bloomDown.length - 1].texture;
    for (let i = this.bloomDown.length - 2; i >= 0; i--) {
      const s = i + 1 === this.bloomDown.length - 1 ? this.bloomDown[i + 1] : this.bloomUp[i + 1];
      m.bup.uniforms.tSrc.value = s.texture; m.bup.uniforms.tPrev.value = this.bloomDown[i].texture;
      m.bup.uniforms.uTexel.value.set(1 / s.width, 1 / s.height); m.bup.uniforms.uRadius.value = 1.0;
      this.run(m.bup, this.bloomUp[i]);
      prev = this.bloomUp[i].texture;
    }
    m.accum.uniforms.tHdr.value = hdr; m.accum.uniforms.tBloom.value = prev;
    m.accum.uniforms.uBloom.value = p.bloom; m.accum.uniforms.uWeight.value = weight;
    this.r.setRenderTarget(this.rtAccum);
    if (first) { this.r.setClearColor(0x000000, 0); this.r.clear(); }
    this.quad.material = m.accum; this.r.render(this.qscene, this.qcam);
  }

  finish(target = null) {
    const p = this.params, g = this.mats.grade;
    g.uniforms.tAccum.value = this.rtAccum.texture;
    g.uniforms.uExposure.value = p.exposure; g.uniforms.uVignette.value = p.vignette; g.uniforms.uGrain.value = p.grain;
    g.uniforms.uFrame.value = ((p.frame % 720) + 720) % 720; g.uniforms.uSat.value = p.sat; g.uniforms.uWarm.value = p.warm; // grain seed is loop-periodic
    g.uniforms.uRes.value.set(this.w, this.h);
    this.run(g, target);
  }
}
