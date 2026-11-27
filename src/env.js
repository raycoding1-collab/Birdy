// Procedural Mediterranean morning sky dome, PMREM IBL, sun (two shadow cascades), hemisphere fill.
import * as THREE from 'three';

export const SUN_DIR = new THREE.Vector3(-0.74, 0.50, 0.42).normalize(); // direction TO the sun (world)

const skyVert = /* glsl */`
varying vec3 vDir;
void main() { vDir = normalize( ( modelMatrix * vec4( position, 0.0 ) ).xyz ); vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); gl_Position = p.xyww; }`;
const skyFrag = /* glsl */`
uniform vec3 uSun; uniform float uEnv;
varying vec3 vDir;
float h( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float n3( vec3 x ) { vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( h( i ), h( i + vec3( 1, 0, 0 ) ), f.x ), mix( h( i + vec3( 0, 1, 0 ) ), h( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
	            mix( mix( h( i + vec3( 0, 0, 1 ) ), h( i + vec3( 1, 0, 1 ) ), f.x ), mix( h( i + vec3( 0, 1, 1 ) ), h( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
void main() {
	vec3 d = normalize( vDir );
	float y = d.y;
	float sd = max( dot( d, uSun ), 0.0 );
	vec3 zenith = vec3( 0.16, 0.34, 0.78 ), mid = vec3( 0.42, 0.60, 0.92 ), horizon = vec3( 0.96, 0.86, 0.72 );
	float hy = max( y, 0.0 );
	vec3 sky = mix( horizon, mid, smoothstep( 0.0, 0.22, hy ) );
	sky = mix( sky, zenith, smoothstep( 0.2, 0.95, hy ) );
	// warm forward scatter around the morning sun
	sky += vec3( 1.0, 0.72, 0.42 ) * ( pow( sd, 6.0 ) * 0.55 + pow( sd, 48.0 ) * 1.4 );
	// wispy high clouds
	float cl = n3( d * 4.0 + vec3( 0.0, 0.0, 1.7 ) ) * 0.6 + n3( d * 9.0 ) * 0.3 + n3( d * 21.0 ) * 0.1;
	cl = smoothstep( 0.55, 0.85, cl ) * smoothstep( 0.02, 0.18, hy ) * ( 1.0 - smoothstep( 0.55, 0.9, hy ) );
	sky = mix( sky, vec3( 1.05, 0.97, 0.9 ) + vec3( 0.5, 0.3, 0.1 ) * pow( sd, 4.0 ), cl * 0.55 );
	// sun disc (bright for crisp catch-lights)
	sky += vec3( 1.0, 0.86, 0.66 ) * smoothstep( 0.99955, 0.99985, sd ) * ( uEnv > 0.5 ? 60.0 : 18.0 );
	vec3 col = sky;
	if ( uEnv > 0.5 ) {
		// light-dome surroundings for reflections: sunlit facades (-Z), shaded facades (+Z), warm cobbles below
		float az = abs( d.z );
		float top = 0.62 * az + 0.02;
		vec3 ground = mix( vec3( 0.36, 0.28, 0.21 ), vec3( 0.52, 0.42, 0.31 ), smoothstep( -1.0, -0.05, y ) );
		vec3 litFacade = vec3( 0.95, 0.72, 0.50 ) * ( 0.85 + 0.15 * n3( vec3( d.x * 30.0, y * 12.0, 1.0 ) ) );
		// windows / doors pattern on facades
		float win = step( 0.55, fract( d.x * 9.0 ) ) * step( 0.25, fract( y * 7.0 + 0.3 ) );
		litFacade = mix( litFacade, vec3( 0.12, 0.14, 0.16 ), win * 0.55 * step( 0.04, y ) );
		vec3 shadeFacade = vec3( 0.32, 0.31, 0.33 );
		vec3 fac = d.z < 0.0 ? litFacade : shadeFacade;
		float facMask = ( 1.0 - smoothstep( top - 0.02, top + 0.02, y ) ) * smoothstep( 0.25, 0.45, az );
		col = mix( col, fac, facMask * step( -0.02, y ) );
		col = y < 0.0 ? mix( ground, fac, facMask * 0.5 ) : col;
	} else {
		col = y < 0.0 ? mix( horizon * 0.8, vec3( 0.5, 0.42, 0.34 ), smoothstep( 0.0, -0.3, y ) ) : col;
	}
	gl_FragColor = vec4( col, 1.0 );
}`;

export function makeSky(env = false) {
  const m = new THREE.ShaderMaterial({
    vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uSun: { value: SUN_DIR.clone() }, uEnv: { value: env ? 1 : 0 } },
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(env ? 50 : 900, 64, 32), m);
  s.frustumCulled = false;
  s.renderOrder = -1000;
  return s;
}

export function makeEnvironment(renderer) {
  const pm = new THREE.PMREMGenerator(renderer);
  const sc = new THREE.Scene();
  sc.add(makeSky(true));
  const rt = pm.fromScene(sc, 0.0, 0.1, 200, { size: 256 });
  pm.dispose();
  return rt.texture;
}

export function makeLights(scene) {
  const sunColor = new THREE.Color(1.0, 0.84, 0.64);
  const sun = new THREE.DirectionalLight(sunColor, 6.0);
  const target = new THREE.Object3D(); target.position.set(0, 0.85, -0.2);
  scene.add(target);
  sun.target = target;
  sun.position.copy(target.position).addScaledVector(SUN_DIR, 18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const c = sun.shadow.camera;
  c.left = -1.65; c.right = 1.65; c.top = 1.65; c.bottom = -1.65; c.near = 8; c.far = 30; c.updateProjectionMatrix();
  sun.shadow.bias = -0.00012; sun.shadow.normalBias = 0.0025; sun.shadow.radius = 1.6;
  scene.add(sun);

  // wide cascade: same direction, zero intensity, large frustum for the street
  const sunWide = new THREE.DirectionalLight(0x000000, 0.0);
  const tW = new THREE.Object3D(); tW.position.set(-1.0, 1.5, -3.0); scene.add(tW);
  sunWide.target = tW;
  sunWide.position.copy(tW.position).addScaledVector(SUN_DIR, 40);
  sunWide.castShadow = true;
  sunWide.shadow.mapSize.set(2048, 2048);
  const cw = sunWide.shadow.camera;
  cw.left = -11; cw.right = 11; cw.top = 11; cw.bottom = -11; cw.near = 5; cw.far = 90; cw.updateProjectionMatrix();
  sunWide.shadow.bias = -0.0004; sunWide.shadow.normalBias = 0.02; sunWide.shadow.radius = 1.4;
  scene.add(sunWide);

  const hemi = new THREE.HemisphereLight(new THREE.Color(0.60, 0.74, 1.0), new THREE.Color(0.62, 0.46, 0.30), 0.22);
  scene.add(hemi);
  return { sun, sunWide, hemi, sunTarget: target, wideTarget: tW };
}
