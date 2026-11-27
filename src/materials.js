// Shader patching: two-cascade sun shadows, thin-surface translucency, hero rim light,
// world-space grime / contact occlusion hooks. Applied globally by overriding ShaderChunks.
import * as THREE from 'three';

// shared uniforms (same object references are handed to every patched material)
export const G = {
  uRimColor: { value: new THREE.Color(1.0, 0.86, 0.70).multiplyScalar(0.0) },
  uRimDirView: { value: new THREE.Vector3(0, 0, -1) },
  uSunDirView: { value: new THREE.Vector3(0, 1, 0) },
  uTime: { value: 0 },
  uContact: { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] },
  uRoadScroll: { value: 0 },
};

const sunShadowFn = /* glsl */`
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1 && defined( SHADOWMAP_TYPE_PCF )
float sunPCF( sampler2DShadow sm, vec2 size, float bias, float radius, vec4 sc4, out float inside, const int taps ) {
	vec3 sc = sc4.xyz / sc4.w;
	sc.z += bias;
	vec2 e = min( sc.xy, 1.0 - sc.xy );
	inside = ( sc.z <= 1.0 ) ? smoothstep( 0.0, 0.04, min( e.x, e.y ) ) : 0.0;
	if ( inside <= 0.0 ) return 1.0;
	vec2 texel = radius / size;
	float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
	float s = 0.0;
	for ( int k = 0; k < taps; k ++ ) {
		vec2 o = vogelDiskSample( k, taps, phi );
		s += texture( sm, vec3( sc.xy + o * texel, sc.z ) );
	}
	return s / float( taps );
}
#endif
`;

const customLightsBegin = () => {
  let src = THREE.ShaderChunk.lights_fragment_begin;
  const start = src.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  const end = src.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  if (start < 0 || end < 0) throw new Error('three.js lights chunk layout changed');
  const dir = /* glsl */`
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	DirectionalLight directionalLight;
	// ---- light 0: the sun. cascade 0 = tight hero map, cascade 1 = wide street map (light 1 has zero intensity)
	directionalLight = directionalLights[ 0 ];
	getDirectionalLightInfo( directionalLight, directLight );
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1 && defined( SHADOWMAP_TYPE_PCF )
	if ( receiveShadow ) {
		float inT, inW = 0.0;
		float sT = sunPCF( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ], inT, 10 );
		float sW = 1.0;
		if ( inT < 0.999 ) sW = sunPCF( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ], inW, 8 );
		float sh = mix( mix( 1.0, sW, inW ), sT, inT );
		directLight.color *= sh;
	}
	#endif
	#ifdef USE_TRANSLUCENCY
	transLight += directLight.color * saturate( - dot( geometryNormal, directLight.direction ) );
	transWrap += directLight.color * saturate( dot( geometryNormal, directLight.direction ) * 0.5 + 0.5 );
	#endif
	RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	// ---- remaining (non shadowed) lights
	for ( int i = 2; i < NUM_DIR_LIGHTS; i ++ ) {
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
#endif
`;
  src = src.slice(0, start) + dir + src.slice(end);
  src = `#ifdef USE_TRANSLUCENCY\nvec3 transLight = vec3(0.0); vec3 transWrap = vec3(0.0);\n#endif\n` + src;
  return src;
};

let installed = false;
export function installChunks() {
  if (installed) return; installed = true;
  THREE.ShaderChunk.lights_fragment_begin = customLightsBegin();
  THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment + sunShadowFn;
}

// ------------------------------------------------------------------------------------------
// per-material patching
// opts: { translucency: {color: Color, amount, wrap}, rim: amount, grime: {...}, contact: true,
//         fragHead, fragBody (after lights_fragment_end), vertHead, vertBody }
// ------------------------------------------------------------------------------------------
let keyId = 0;
export function patch(mat, opts = {}) {
  const key = 'p' + (keyId++);
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    let fh = '', fb = '', vh = '', vb = '';
    shader.uniforms.uTime = G.uTime;
    if (opts.translucency) {
      shader.defines = shader.defines || {};
      shader.defines.USE_TRANSLUCENCY = '';
      shader.uniforms.uTransColor = { value: opts.translucency.color };
      shader.uniforms.uTransAmt = { value: opts.translucency.amount ?? 1.0 };
      shader.uniforms.uTransWrap = { value: opts.translucency.wrap ?? 0.0 };
      fh += 'uniform vec3 uTransColor; uniform float uTransAmt; uniform float uTransWrap;\n';
      fb += `reflectedLight.directDiffuse += ( transLight * uTransAmt + transWrap * uTransWrap ) * uTransColor * RECIPROCAL_PI * transMask;\n`;
      if (!/transMask/.test(opts.fragPre || '')) fh += '#define transMask 1.0\n';
    }
    if (opts.rim) {
      shader.uniforms.uRimColor = G.uRimColor; shader.uniforms.uRimDirView = G.uRimDirView;
      shader.uniforms.uRimAmt = { value: opts.rim };
      fh += 'uniform vec3 uRimColor; uniform vec3 uRimDirView; uniform float uRimAmt;\n';
      fb += `{ float fr = pow( 1.0 - saturate( dot( normal, geometryViewDir ) ), 3.0 );
               float rl = saturate( dot( normal, uRimDirView ) * 0.6 + 0.4 );
               reflectedLight.directDiffuse += uRimColor * fr * rl * uRimAmt * ( 0.35 + 0.65 * material.diffuseColor ); }\n`;
    }
    if (opts.worldPos) {
      vh += 'varying vec3 vWPos; varying vec3 vLPos;\n';
      vb += 'vWPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vLPos = transformed;\n';
      fh += 'varying vec3 vWPos; varying vec3 vLPos;\n';
    }
    if (opts.uniforms) Object.assign(shader.uniforms, opts.uniforms);
    fh += opts.fragHead || '';
    vh += opts.vertHead || '';
    vb += opts.vertBody || '';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + vh)
      .replace('#include <project_vertex>', (opts.vertPre || '') + '\n#include <project_vertex>\n' + vb);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + fh)
      .replace('#include <lights_fragment_begin>', (opts.fragPre || '') + '\n#include <lights_fragment_begin>')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + fb + (opts.fragBody || ''));
    if (opts.fragMap) shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + opts.fragMap);
    if (opts.fragRough) shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + opts.fragRough);
    if (opts.fragNormal) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + opts.fragNormal);
    if (opts.onShader) opts.onShader(shader);
  };
  const prevKey = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => (prevKey ? prevKey.call(mat) : '') + key;
  return mat;
}
