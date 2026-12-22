import {contours} from 'd3-contour';
import * as T from 'three';
import {createDepth, floatPosition, LEVELS, mooring, noise, smooth, TONES, type AreaCounts, type CoveArea} from '../../lib/chart/cove';

/** The 3D cove behind the homepage. Loaded only in the browser, after the page is already readable. */

export type DiveArea = CoveArea & {count: number; products: {id: string; name: string}[]};
export type DiveTrial = {id: string; productId: string; name: string; note: string};
export type DiveOptions = {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  labels: HTMLElement;
  counts: AreaCounts;
  areas: DiveArea[];
  trials: DiveTrial[];
  steps: number;
  onTrial: (trial: DiveTrial | null) => void;
  onProduct: (id: string) => void;
  onReady: () => void;
};

const {PI, sin, cos, hypot, min, max, sqrt, floor, abs} = Math;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const HOT = '#ff6b2c';
/** Height of each plate, land first, then deeper and deeper. */
const TOPS = [0.3, -0.7, -2.1, -3.6, -5.3, -7.2, -9.2, -12.6];
/** How the lights blink. Like real buoys, each has its own rhythm, in seconds. */
const BEATS = [{every: 4, on: [[0, 0.5]]}, {every: 6, on: [[0, 0.35], [0.9, 1.25]]}, {every: 5, on: [[0, 1.5]]}, {every: 7, on: [[0, 0.3], [0.8, 1.1], [1.6, 1.9]]}];
/** Where the boat sits once the dive starts. */
const DIVE = {x: -0.2, z: 0.5};

type Key = {angle: number; radius: number; y: number; look: number; sx: number; sy: number; lead: number; fog: number; fov?: number};
type Ring = [number, number][];
type Light = DiveTrial & {x: number; z: number; glow: T.Sprite; core: T.Mesh<T.SphereGeometry, T.MeshBasicMaterial>};
type FloatPoint = {id: string; name: string; x: number; y: number; z: number};
type Label = {el: HTMLElement; x: number; z: number; centred: boolean; width?: number; dx?: number; dy?: number};

const FOG = 'uniform vec3 fogC;uniform float fogD;vec3 fg(vec3 c,float d){return mix(fogC,c,exp(-d*d*fogD*fogD));}\n';
/** Fades things out behind the words. `calm` points to the side of the screen the words are not on. */
const QUIET = 'float quiet(vec4 p,vec2 c,float dv){float e=dot(p.xy/p.w,c);return mix(1.,smoothstep(-.34,-.06,e),dv);}\n';

function ringArea(ring: Ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return sum / 2;
}

/** Returns a function that stops the scene and frees everything it made, or null if 3D is not available. */
export function startDive(options: DiveOptions): (() => void) | null {
  const {root, canvas, labels, counts, areas, trials, steps} = options;
  let gl: T.WebGLRenderer;
  try {
    gl = new T.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
  } catch {
    return null;
  }
  const abort = new AbortController(), {signal} = abort;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const depth = createDepth(counts, innerWidth / innerHeight < 0.95);
  const floorAt = (x: number, z: number) => {
    const v = depth(x, z);
    let k = 0;
    while (k < 7 && v > LEVELS[k]) k++;
    return TOPS[k];
  };

  const scene = new T.Scene(), camera = new T.PerspectiveCamera(35, 1, 0.2, 120);
  const background = new T.Color('#5c7483');
  const fogAbove = new T.Color('#3f4f5b'), fogUnder = new T.Color('#2f4a5a'), fogDeep = new T.Color('#1a303e');
  const fog = new T.FogExp2(0x3a4751, 0);
  scene.background = background;
  scene.fog = fog;
  const shared = {
    fogC: {value: fog.color}, fogD: {value: 0}, near: {value: new T.Vector3()}, reach: {value: 4}, t: {value: 0},
    dive: {value: 0}, calm: {value: new T.Vector2(1, 0)}, loud: {value: 1},
  };
  const points3 = (values: number[] | Float32Array) => new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(values, 3));

  /* ---- The seabed. Each depth is one sheet with the deeper water cut out of it. ---- */
  const STEP = 0.4, X0 = -42, Z0 = -36, COLS = 190, ROWS = 170;
  const field = new Array<number>(COLS * ROWS);
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) field[j * COLS + i] = depth(X0 + i * STEP, Z0 + j * STEP);

  const tidy = (raw: number[][]): Ring => {
    let ring: Ring = [];
    for (const [cx, cz] of raw) {
      const p: [number, number] = [X0 + (cx - 0.5) * STEP, Z0 + (cz - 0.5) * STEP], last = ring[ring.length - 1];
      if (!last || hypot(p[0] - last[0], p[1] - last[1]) > 0.36) ring.push(p);
    }
    const first = ring[0], end = ring[ring.length - 1];
    if (ring.length > 2 && hypot(first[0] - end[0], first[1] - end[1]) < 0.36) ring.pop();
    for (let pass = 0; pass < 2; pass++) {
      const current = ring;
      ring = current.flatMap((a, i): Ring => {
        const b = current[(i + 1) % current.length];
        return [[a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]];
      });
    }
    return ring;
  };
  const walls = (rings: Ring[], top: number, bottom: number) => {
    const position: number[] = [], normal: number[] = [], index: number[] = [];
    for (const ring of rings) {
      const base = position.length / 3, n = ring.length;
      for (let i = 0; i < n; i++) {
        const p = ring[(i + n - 1) % n], q = ring[(i + 1) % n], dx = q[0] - p[0], dz = q[1] - p[1], l = hypot(dx, dz) || 1;
        position.push(ring[i][0], top, ring[i][1], ring[i][0], bottom, ring[i][1]);
        normal.push(-dz / l, 0, dx / l, -dz / l, 0, dx / l);
        const a = base + i * 2, b = base + ((i + 1) % n) * 2;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const geometry = points3(position);
    geometry.setAttribute('normal', new T.Float32BufferAttribute(normal, 3));
    geometry.setIndex(index);
    return geometry;
  };
  const lines: number[] = [], coast: number[] = [];
  const flat2 = (ring: Ring) => ring.map(([x, z]) => new T.Vector2(x, -z));
  contours().size([COLS, ROWS]).thresholds([...LEVELS])(field).forEach((level, k) => {
    const holes: Ring[] = [], isles: Ring[] = [];
    for (const polygon of level.coordinates) polygon.forEach((raw, i) => {
      const ring = tidy(raw);
      if (ring.length < 5 || abs(ringArea(ring)) < 0.12) return;
      if ((ringArea(ring) > 0) === (i > 0)) ring.reverse();
      (i ? isles : holes).push(ring);
    });
    const sheet = new T.Shape([[-70, -60], [60, -60], [60, 60], [-70, 60]].map(([x, y]) => new T.Vector2(x, y)));
    sheet.holes = holes.map(ring => new T.Path(flat2(ring)));
    const top = new T.Mesh(
      new T.ShapeGeometry([sheet, ...isles.map(ring => new T.Shape(flat2(ring)))]).rotateX(-PI / 2),
      new T.MeshLambertMaterial({color: TONES[k]}),
    );
    top.position.y = TOPS[k];
    const side = new T.Mesh(walls([...holes, ...isles], TOPS[k], TOPS[k + 1]), new T.MeshLambertMaterial({color: new T.Color(TONES[k]).multiplyScalar(0.94)}));
    for (const mesh of [top, side]) mesh.receiveShadow = mesh.castShadow = true;
    scene.add(top, side);
    for (const ring of [...holes, ...isles]) ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      if (k) {
        lines.push(p[0], TOPS[k] + 0.015, p[1], q[0], TOPS[k] + 0.015, q[1]);
        return;
      }
      const l = hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = -(q[1] - p[1]) / l * 0.035, nz = (q[0] - p[0]) / l * 0.035, y = TOPS[0] + 0.02;
      coast.push(p[0] - nx, y, p[1] - nz, p[0] + nx, y, p[1] + nz, q[0] - nx, y, q[1] - nz, q[0] - nx, y, q[1] - nz, p[0] + nx, y, p[1] + nz, q[0] + nx, y, q[1] + nz);
    });
  });
  const bed = new T.Mesh(new T.PlaneGeometry(130, 120).rotateX(-PI / 2), new T.MeshLambertMaterial({color: TONES[7]}));
  bed.position.y = TOPS[7];
  bed.receiveShadow = true;
  scene.add(bed, new T.Mesh(points3(coast), new T.MeshBasicMaterial({color: '#fff', side: T.DoubleSide})));

  /** Contour lines sharpen near the boat, and near the lead once it is under. */
  const lineMaterial = (base: number, gain: number) => new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: {...shared, base: {value: base}, gain: {value: gain}},
    vertexShader: 'varying vec3 w;varying float d;void main(){w=position;vec4 m=modelViewMatrix*vec4(position,1.);d=-m.z;gl_Position=projectionMatrix*m;}',
    fragmentShader: 'uniform vec3 near;uniform float reach,base,gain,fogD;varying vec3 w;varying float d;void main(){float k=1.-smoothstep(reach*.3,reach,distance(w*vec3(1.,.5,1.),near*vec3(1.,.5,1.)));gl_FragColor=vec4(vec3(1.),(base+k*gain)*exp(-d*d*fogD*fogD));}',
  });
  scene.add(new T.LineSegments(points3(lines), lineMaterial(0.2, 0.7)));

  /* ---- Light. The shadows are worked out once and then kept. ---- */
  const sky = new T.HemisphereLight('#f2f7fa', '#5b6a76', 0.78), sun = new T.DirectionalLight('#fff', 0.42);
  sun.position.set(-17, 34, -19);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, {left: -27, right: 27, top: 27, bottom: -27, near: 5, far: 80});
  scene.add(sky, sun);
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = T.PCFSoftShadowMap;
  gl.shadowMap.autoUpdate = false;

  /* ---- Products: glass floats on lines. ---- */
  const floats: FloatPoint[] = [], tethers: number[] = [];
  for (const area of areas) area.products.forEach((product, i) => {
    const {x, z} = floatPosition(area, i), ground = floorAt(x, z);
    const u = area.slug === 'developer-tools' ? ((i * 7) % 16 + 0.5) / 16 : noise(i + 3, area.x);
    const y = mix(-0.5, max(ground + 1, -10.9), u);
    floats.push({...product, x, y, z});
    tethers.push(x, y, z, x, ground, z);
  });
  const held3 = {value: new T.Vector3(99, 99, 99)};
  const balls = new T.InstancedMesh(new T.SphereGeometry(0.17, 22, 16), new T.ShaderMaterial({
    uniforms: {...shared, held: held3},
    vertexShader: `uniform vec2 calm;uniform float dive;uniform vec3 held;varying float c0,h;varying vec3 n,v,w;${QUIET}void main(){vec3 at=(instanceMatrix*vec4(0.,0.,0.,1.)).xyz;h=1.-step(.05,distance(at,held));vec4 p=instanceMatrix*vec4(position*(1.+h*.35),1.);w=p.xyz;vec4 m=modelViewMatrix*p;v=-m.xyz;n=normalMatrix*normal;gl_Position=projectionMatrix*m;c0=quiet(projectionMatrix*modelViewMatrix*vec4(at,1.),calm,dive);}`,
    fragmentShader: `${FOG}uniform vec3 near;uniform float reach,dive;varying float c0,h;varying vec3 n,v,w;void main(){vec3 N=normalize(n),V=normalize(v);float f=pow(1.-max(dot(N,V),0.),1.5);float k=1.-smoothstep(reach*.2,reach*.8,distance(w.xz,near.xz)+abs(w.y-near.y)*dive*.8);float s=pow(max(dot(reflect(-V,N),normalize(vec3(-.4,.8,.35))),0.),26.);vec3 c=mix(vec3(.17,.215,.25),vec3(1.),clamp(f*1.5+k*.55+s*.9+h*.5,0.,1.));gl_FragColor=vec4(mix(fogC,fg(c,length(v)*(1.-h*.6)),.16+.84*c0),1.);}`,
  }), max(1, floats.length));
  balls.count = floats.length;
  const matrix = new T.Matrix4();
  floats.forEach((p, i) => balls.setMatrixAt(i, matrix.makeTranslation(p.x, p.y, p.z)));
  balls.frustumCulled = false;
  scene.add(balls, new T.LineSegments(points3(tethers), lineMaterial(0.1, 0.25)));

  /* Their names, all drawn on one sheet and sent to the graphics chip once. */
  const uiFont = getComputedStyle(document.body).fontFamily;
  const CELL = 72, rows = Math.ceil(max(2, floats.length) / 2), sheetHeight = 2 ** Math.ceil(Math.log2(rows * CELL));
  const nameSheet = document.createElement('canvas');
  nameSheet.width = 1024;
  nameSheet.height = sheetHeight;
  const nameTexture = new T.CanvasTexture(nameSheet);
  nameTexture.anisotropy = 4;
  const letter = () => {
    const c = nameSheet.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, 1024, sheetHeight);
    c.font = `600 42px ${uiFont}`;
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    floats.forEach((p, i) => c.fillText(p.name, 256 + (i % 2) * 512, CELL / 2 + floor(i / 2) * CELL, 500));
    nameTexture.needsUpdate = true;
  };
  const nameQuads = new T.InstancedBufferGeometry();
  nameQuads.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  nameQuads.setIndex([0, 1, 2, 0, 2, 3]);
  nameQuads.setAttribute('at', new T.InstancedBufferAttribute(new Float32Array(floats.flatMap(p => [p.x, p.y, p.z])), 3));
  nameQuads.setAttribute('cell', new T.InstancedBufferAttribute(new Float32Array(floats.flatMap((_, i) => [i % 2, floor(i / 2)])), 2));
  const nameSize = {value: 1};
  const names = new T.Mesh(nameQuads, new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: {...shared, tex: {value: nameTexture}, size: nameSize},
    vertexShader: `attribute vec3 at;attribute vec2 cell;uniform float size,dive;uniform vec2 calm;varying float c0,d;varying vec2 q;${QUIET}void main(){vec4 m=modelViewMatrix*vec4(at,1.);d=-m.z;m.xy+=vec2(position.x,position.y*.14)*size+vec2(0.,-.17-.15*size);q=vec2((cell.x+position.x*.5+.5)*.5,1.-(cell.y*${CELL}.+${CELL / 2}.-position.y*${CELL / 2}.)/${sheetHeight}.);gl_Position=projectionMatrix*m;vec4 c=projectionMatrix*modelViewMatrix*vec4(at,1.);c0=mix(1.,smoothstep(.02,.16,dot(c.xy/c.w,calm)),dive)*(1.-smoothstep(.6,.7,abs(c.x/c.w)));}`,
    fragmentShader: 'uniform sampler2D tex;uniform float dive,loud;varying float c0,d;varying vec2 q;void main(){float k=smoothstep(.5,.58,smoothstep(2.,3.4,d)*(1.-smoothstep(6.5,10.,d))*dive*c0*loud);float a=texture2D(tex,q).a*k;if(a<.02)discard;gl_FragColor=vec4(vec3(1.),a);}',
  }));
  names.frustumCulled = false;
  names.renderOrder = 3;
  scene.add(names);

  /* ---- Orange lights: the apps that are open to try. ---- */
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = glowCanvas.height = 128;
  const glowContext = glowCanvas.getContext('2d');
  if (glowContext) {
    const g = glowContext.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,90,54,1)');
    g.addColorStop(0.3, 'rgba(255,90,54,.45)');
    g.addColorStop(1, 'rgba(255,90,54,0)');
    glowContext.fillStyle = g;
    glowContext.fillRect(0, 0, 128, 128);
  }
  const glowTexture = new T.CanvasTexture(glowCanvas);
  const glowMaterial = (opacity = 1) => new T.SpriteMaterial({map: glowTexture, transparent: true, depthWrite: false, fog: false, opacity});
  const hot = new T.MeshBasicMaterial({color: HOT, fog: false}), white = new T.MeshLambertMaterial({color: '#fff'});
  let spare = 0;
  const lights: Light[] = trials.map(trial => {
    const own = floats.find(p => p.id === trial.productId), {x, z} = own ?? mooring(spare++);
    const glow = new T.Sprite(glowMaterial());
    glow.position.set(x, 0.2, z);
    glow.scale.setScalar(3);
    const body = new T.Mesh(new T.SphereGeometry(0.2, 18, 12), hot);
    body.position.set(x, 0.1, z);
    const core = new T.Mesh(new T.SphereGeometry(0.09, 12, 8), new T.MeshBasicMaterial({color: '#fff', transparent: true, fog: false}));
    core.position.set(x, 0.28, z);
    scene.add(glow, body, core);
    return {...trial, x, z, glow, core};
  });

  /* ---- The boat, its line and the lead. ---- */
  const hull = (scale: number, lift: number) => {
    const position: number[] = [], index: number[] = [], A = 18, B = 8, rim: T.Vector3[][] = [[], []];
    for (let i = 0; i <= A; i++) {
      const s = i / A, w = 0.31 * scale * (1 - 0.28 * (1 - s) ** 2) * sqrt(max(0, 1 - s ** 3.2)), d = 0.27 * (1 - 0.35 * s * s), sheer = 0.1 * s * s + 0.02 * (1 - s);
      for (let j = 0; j <= B; j++) {
        const t = (j / B * 2 - 1) * PI / 2, ct = max(0, cos(t));
        const p = new T.Vector3((s - 0.5) * 1.32 * (scale < 1 ? 0.93 : 1), sheer + 0.13 - ct ** 0.8 * d * (i === A ? 0.2 : 1) + lift * ct, sin(t) * w);
        position.push(p.x, p.y, p.z);
        if (j === 0) rim[0].push(p);
        if (j === B && i < A) rim[1].push(p);
        if (i < A && j < B) {
          const a = i * (B + 1) + j;
          index.push(a, a + 1, a + B + 1, a + 1, a + B + 2, a + B + 1);
        }
      }
    }
    const geometry = points3(position);
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return {geometry, rim: [...rim[0], ...rim[1].reverse()]};
  };
  const boat = new T.Group(), outer = hull(1, 0), inner = hull(0.78, 0.06);
  boat.add(
    new T.Mesh(outer.geometry, new T.MeshLambertMaterial({color: HOT, side: T.DoubleSide, emissive: '#5a1a0c'})),
    new T.Mesh(inner.geometry, new T.MeshLambertMaterial({color: '#b23a20', side: T.DoubleSide})),
    new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(outer.rim, true), 72, 0.022, 6, true), white),
  );
  for (const [x, w] of [[-0.3, 0.42], [0.1, 0.46]]) {
    const bench = new T.Mesh(new T.BoxGeometry(0.12, 0.04, w), white);
    bench.position.set(x, 0.12, 0);
    boat.add(bench);
  }
  const oars = [-1, 1].map(side => {
    const oar = new T.Group();
    const shaft = new T.Mesh(new T.CylinderGeometry(0.014, 0.014, 0.86, 6).rotateX(PI / 2), white);
    const blade = new T.Mesh(new T.BoxGeometry(0.09, 0.012, 0.26), white);
    shaft.position.z = side * 0.36;
    blade.position.z = side * 0.88;
    oar.add(shaft, blade);
    oar.position.set(-0.08, 0.17, side * 0.2);
    boat.add(oar);
    return {oar, side};
  });
  scene.add(boat);
  const rope = new T.Mesh(new T.CylinderGeometry(0.022, 0.022, 1, 6).translate(0, -0.5, 0), hot);
  const lead = new T.Group();
  lead.add(new T.Mesh(
    new T.LatheGeometry([[0, 0], [0.05, 0], [0.075, -0.06], [0.1, -0.2], [0.15, -0.62], [0.16, -0.7], [0.13, -0.74], [0, -0.74]].map(([x, y]) => new T.Vector2(x, y)), 24),
    new T.MeshLambertMaterial({color: HOT, emissive: '#8a2a14', side: T.DoubleSide}),
  ));
  const eye = new T.Mesh(new T.TorusGeometry(0.055, 0.016, 8, 20), white);
  const band = new T.Mesh(new T.CylinderGeometry(0.128, 0.14, 0.1, 24, 1, true), new T.MeshBasicMaterial({color: '#fff'}));
  eye.position.y = 0.045;
  band.position.y = -0.42;
  const halo = new T.Sprite(glowMaterial(0.55));
  halo.position.y = -0.4;
  halo.scale.setScalar(2.6);
  const lamp = new T.PointLight('#ff8a66', 0, 7, 1.6);
  lamp.position.y = -0.4;
  lead.add(eye, band, halo, lamp);
  scene.add(rope, lead);

  /* Cloth marks tied on the line, one for each step of the trial. */
  const markHeights = Array.from({length: steps}, (_, i) => -6.6 - (steps > 1 ? i * 3.2 / (steps - 1) : 1.6));
  const cloth = new T.Shape([[0, 0.13], [0.62, 0.1], [0.5, 0], [0.62, -0.1], [0, -0.13]].map(([x, y]) => new T.Vector2(x, y)));
  const marks = markHeights.map(() => {
    const mark = new T.Mesh(new T.ShapeGeometry(cloth), new T.MeshBasicMaterial({color: '#fff', side: T.DoubleSide}));
    scene.add(mark);
    return mark;
  });
  const landing = new T.Mesh(new T.RingGeometry(0.94, 1, 64).rotateX(-PI / 2), new T.MeshBasicMaterial({color: HOT, transparent: true, depthWrite: false, fog: false}));
  landing.position.y = TOPS[7] + 0.03;
  scene.add(landing);

  const WAKE = 150;
  const wake = new T.InstancedMesh(new T.PlaneGeometry(0.26, 0.055).rotateX(-PI / 2), new T.MeshBasicMaterial({color: HOT, fog: false}), WAKE);
  wake.frustumCulled = false;
  scene.add(wake);

  /* ---- The surface from below, light falling through it, drifting specks, and a school of fish. ---- */
  const surface = new T.Mesh(new T.PlaneGeometry(70, 70).rotateX(-PI / 2), new T.ShaderMaterial({
    side: T.BackSide, transparent: true, depthWrite: false, uniforms: shared,
    vertexShader: 'varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform float t;uniform vec3 near;varying vec3 w;void main(){vec2 p=w.xz;float a=sin(p.x*1.9+sin(p.y*1.3+t*.5)*1.4+t*.4)+sin(p.y*2.3+sin(p.x*1.1-t*.35)*1.6-t*.3);float r=length(p-near.xz);float c=pow(max(0.,1.-abs(a)*.55),3.);float g=exp(-r*r*.022);gl_FragColor=vec4(mix(vec3(.5,.6,.68),vec3(1.),c),g*(.3+c*.6));}',
  }));
  const rays = new T.Group(), rayMaterial = new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, uniforms: shared,
    vertexShader: 'varying vec2 q;void main(){q=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform float dive;varying vec2 q;void main(){float s=sin(q.x*3.1416);gl_FragColor=vec4(vec3(.62,.74,.82),s*s*q.y*q.y*.13*dive);}',
  });
  for (const [x, z, turn, width] of [[-1.6, -1.8, 0.2, 1.5], [1.5, -1.4, -0.35, 1], [0.2, -2.6, 0.05, 2.2]]) {
    const ray = new T.Mesh(new T.PlaneGeometry(width, 9.5), rayMaterial);
    ray.position.set(x, -4.6, z);
    ray.rotation.set(0, turn, -0.16);
    rays.add(ray);
  }
  const specks = innerWidth < 700 ? 140 : 240, speckAt = new Float32Array(specks * 3);
  for (let i = 0; i < specks; i++) speckAt.set([(noise(i, 1) - 0.5) * 13, -noise(i, 2) * 12.4, (noise(i, 3) - 0.5) * 13], i * 3);
  const speckSize = {value: 1};
  const snow = new T.Points(points3(speckAt), new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: {...shared, px: speckSize},
    vertexShader: 'uniform float t,px;varying float a;void main(){vec3 p=position;p.y=-mod(-p.y+t*.07,12.4);p.x+=sin(t*.2+p.z*3.)*.15;vec4 m=modelViewMatrix*vec4(p,1.);a=smoothstep(.6,2.,-m.z)*(1.-smoothstep(6.,12.,-m.z));gl_PointSize=px*14./-m.z;gl_Position=projectionMatrix*m;}',
    fragmentShader: 'uniform float dive;varying float a;void main(){float r=length(gl_PointCoord-.5);gl_FragColor=vec4(1.,1.,1.,smoothstep(.5,.1,r)*a*.5*dive);}',
  }));
  snow.frustumCulled = false;

  /* The fish are worked out on the graphics chip: a loose ring that turns around the line and flashes as it catches the light. */
  const FISH = innerWidth < 700 ? 110 : 220;
  const fishShape = new T.InstancedBufferGeometry();
  fishShape.setAttribute('position', new T.Float32BufferAttribute([0.5, 0, 0, 0.12, 0.15, 0, 0.12, -0.15, 0, -0.34, 0, 0, -0.56, 0.14, 0, -0.56, -0.14, 0], 3));
  fishShape.setIndex([0, 1, 2, 1, 3, 2, 3, 4, 5]);
  fishShape.setAttribute('seed', new T.InstancedBufferAttribute(new Float32Array(Array.from({length: FISH}, (_, i) => [noise(i, 5), noise(i, 6), noise(i, 7), noise(i, 8)]).flat()), 4));
  fishShape.instanceCount = FISH;
  const school = {value: 0};
  const fish = new T.Mesh(fishShape, new T.ShaderMaterial({
    side: T.DoubleSide, transparent: true, uniforms: {...shared, school},
    vertexShader: `attribute vec4 seed;uniform float t,dive;uniform vec3 near;uniform vec2 calm;varying float shine,c0,d;${QUIET}void main(){float a=-t*.16-seed.x*seed.x*2.1;float r=2.6+seed.y*1.9+sin(t*.23+seed.x*5.)*.35;vec3 c=vec3(near.x+cos(a)*r,near.y+.7+(seed.z-.5)*1.9+sin(a*2.+seed.y*2.)*.4,near.z+sin(a)*r);vec3 f=normalize(vec3(sin(a),cos(a*2.)*.12,-cos(a)));float s=.07+seed.w*.05;float wag=sin(t*7.+seed.x*40.+position.x*5.)*.14*(.5-position.x);vec3 side=normalize(cross(vec3(0.,1.,0.),f));vec3 p=c+f*position.x*s+vec3(0.,1.,0.)*position.y*s+side*wag*s;vec4 m=modelViewMatrix*vec4(p,1.);d=-m.z;gl_Position=projectionMatrix*m;shine=pow(abs(sin(a*1.5+t*.25+seed.z*.9)),14.);c0=quiet(projectionMatrix*modelViewMatrix*vec4(c,1.),calm,dive);}`,
    fragmentShader: `${FOG}uniform float school;varying float shine,c0,d;void main(){float a=school*c0*smoothstep(3.4,5.4,d);if(a<.02)discard;gl_FragColor=vec4(fg(mix(vec3(.36,.43,.48),vec3(1.),shine),d),a);}`,
  }));
  fish.frustumCulled = false;
  scene.add(surface, rays, snow, fish);

  /* ---- Where the camera is at each part of the page. ---- */
  let W = 1, H = 1, tall = false, q = 0, pixelRatio = 1, keys: Key[] = [], anchors: number[] = [];
  const sections = Array.from(root.querySelectorAll<HTMLElement>('section'));
  const last = sections.length - 1;
  const buildKeys = () => {
    const far = tall ? 1.28 : 1, aspect = W / H, half = tall ? 9.1 / aspect : max(10.3, 15.6 / aspect);
    const side = {sx: tall ? 0 : 0.16, sy: tall ? -0.17 : 0};
    const angles = [0.3, 0.72, 0.25, -0.2, 0.2];
    keys = [
      {angle: 0, radius: 0.02, y: half / Math.tan(17.5 * PI / 180), look: 0, sx: tall ? 0 : 0.185, sy: tall ? 0.305 : 0, lead: -0.1, fog: 0},
      {angle: -0.34, radius: 20 * (tall ? 1.35 : 1), y: 15 * (tall ? 1.35 : 1), look: -2, sx: tall ? 0 : 0.255, sy: tall ? -0.12 : 0, lead: -0.6, fog: 0.006},
      {angle: 0.42, radius: 7.6 * far, y: -2.3, look: -3.1, ...side, lead: -3, fog: 0.05},
      {angle: -0.12, radius: 6.8 * far, y: -4.3, look: -5, ...side, lead: -4.9, fog: 0.06},
      ...markHeights.map((height, i): Key => ({angle: angles[i % angles.length], radius: (5.6 - i * 0.2) * far, y: height + 0.6 - i * 0.1, look: height - 0.1, ...side, lead: height - 0.15, fog: 0.066 + i * 0.003})),
      {angle: -0.1, radius: 5.4 * far, y: -11.2, look: tall ? -11.1 : -10.5, sx: tall ? 0 : 0.17, sy: tall ? -0.16 : 0.06, lead: -11.86, fog: 0.05, fov: tall ? 60 : 56},
    ];
  };
  const measure = () => {
    anchors = sections.map((section, i) => {
      const view = innerHeight;
      return i === 0 ? 0 : i === last ? document.documentElement.scrollHeight - view : section.offsetTop + section.offsetHeight / 2 - view / 2;
    });
  };
  const progress = () => {
    let i = 0;
    while (i < anchors.length - 2 && scrollY > anchors[i + 1]) i++;
    return i + min(1, max(0, (scrollY - anchors[i]) / (anchors[i + 1] - anchors[i] || 1)));
  };
  const at = (pick: (key: Key) => number) => {
    const i = min(keys.length - 2, floor(q)), t = q - i;
    return mix(pick(keys[i]), pick(keys[i + 1]), mix(t, t * t * (3 - 2 * t), 0.75));
  };

  /* ---- Labels laid over the chart. They are real links and buttons in the page; this only places them. ---- */
  const placed: Label[] = Array.from(labels.querySelectorAll<HTMLElement>('[data-area]')).flatMap(el => {
    const area = areas.find(item => item.slug === el.dataset.area);
    return area ? [{el, x: area.x, z: area.z - 0.6 * sqrt(max(1, area.products.length)) - 0.62, centred: true}] : [];
  });
  for (const el of Array.from(labels.querySelectorAll<HTMLElement>('[data-trial]'))) {
    const light = lights.find(item => item.id === el.dataset.trial);
    if (light) placed.push({el, x: light.x + 0.35, z: light.z, centred: false});
  }
  const tag = labels.querySelector<HTMLElement>('[data-tag]')!;
  const projected = new T.Vector3();
  const project = (x: number, y: number, z: number) => {
    projected.set(x, y, z).project(camera);
    return [(projected.x + 1) / 2 * W, (1 - projected.y) / 2 * H, projected.z] as const;
  };

  /* ---- The boat follows the pointer, and goes to look at the lights when left alone. ---- */
  const free = {x: -1.2, z: 8.6, angle: PI + 0.3, tx: -1.2, tz: 8.6, idle: performance.now() + 3000, leg: 0};
  const trail = Array.from({length: 40}, (_, i) => {
    const t = i / 40;
    return {x: mix(11.5, free.x, t), z: mix(10.2, free.z, t) + sin(t * 5) * 0.5, angle: -(PI + 0.12), life: 0.55 + 0.45 * t};
  });
  let visiting: Light | null = null, held: FloatPoint | null = null, mouseX = 0, mouseY = 0, easeX = 0, easeY = 0;
  const ray = new T.Raycaster(), water = new T.Plane(new T.Vector3(0, 1, 0), 0), hit = new T.Vector3(), pointer = new T.Vector2();
  const overControl = (event: Event) => event.target instanceof Element && event.target.closest('a,button,aside') !== null;
  const leave = () => {
    if (!visiting) return;
    visiting = null;
    options.onTrial(null);
  };
  const steer = (event: MouseEvent) => {
    ray.setFromCamera(pointer.set(event.clientX / W * 2 - 1, 1 - event.clientY / H * 2), camera);
    if (!ray.ray.intersectPlane(water, hit)) return;
    free.tx = max(-8.5, min(13, hit.x));
    free.tz = max(-11, min(11, hit.z));
    free.idle = performance.now() + 5000;
  };
  const grab = (event: MouseEvent) => {
    let best = 30, found: FloatPoint | null = null;
    if (q > 1.5 && q < last - 0.3 && !overControl(event)) for (const p of floats) {
      const [x, y, z] = project(p.x, p.y, p.z), d = hypot(x - event.clientX, y - event.clientY);
      if (z < 1 && d < best && camera.position.distanceTo(projected.set(p.x, p.y, p.z)) < 11) {
        best = d;
        found = p;
      }
    }
    held = found;
    held3.value.set(found?.x ?? 99, found?.y ?? 99, found?.z ?? 99);
    root.style.cursor = found ? 'pointer' : '';
  };
  root.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse') return;
    mouseX = event.clientX / W - 0.5;
    mouseY = event.clientY / H - 0.5;
    grab(event);
    if (q < 0.4 && !visiting && !overControl(event)) steer(event);
  }, {signal, passive: true});
  root.addEventListener('click', event => {
    if (overControl(event)) return;
    if (q < 0.4) {
      leave();
      steer(event);
      return;
    }
    grab(event);
    if (held) options.onProduct(held.id);
  }, {signal});
  labels.addEventListener('click', event => {
    const id = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-trial]')?.dataset.trial : undefined;
    const light = lights.find(item => item.id === id);
    if (!light) return;
    visiting = light;
    free.tx = light.x - 0.75;
    free.tz = light.z + 0.75;
    options.onTrial(light);
  }, {signal});

  const setRatio = (value: number) => {
    pixelRatio = value;
    gl.setPixelRatio(value);
    gl.setSize(W, H, false);
  };
  const size = () => {
    W = canvas.clientWidth || 1;
    H = canvas.clientHeight || 1;
    tall = W / H < 0.95;
    setRatio(min(devicePixelRatio || 1, tall ? 1.6 : 1.75));
    camera.aspect = W / H;
    buildKeys();
    measure();
    nameSize.value = tall ? 0.95 : 0.76;
    shared.calm.value.set(tall ? 0 : 1, tall ? 1 : 0);
    speckSize.value = pixelRatio * H / 860 * 1.6;
  };

  /**
   * If a device can't keep up, draw fewer pixels. If that doesn't help (a browser held at 30 frames a second to save
   * battery), put the pixels back and leave it alone, so it never swings back and forth.
   */
  let slow = 0, before = 0, count = 0, settled = false;
  const tune = (dt: number) => {
    if (settled || dt >= 50) return;
    slow += dt;
    if (++count < 50) return;
    const average = slow / count;
    slow = count = 0;
    if (before && average > before * 0.88) {
      setRatio(pixelRatio / 0.75);
      settled = true;
    } else if (average > 21 && pixelRatio > 0.95) {
      before = average;
      setRatio(pixelRatio * 0.75);
    } else before = 0;
  };

  // Finds each name a free spot once, seen from above. It keeps that offset, so nothing jumps while the page scrolls.
  const spreadLabels = () => {
    const taken: [number, number, number, number][] = [];
    for (const label of [...placed].sort((a, b) => Number(a.centred) - Number(b.centred))) {
      const [x, y] = project(label.x, 0, label.z), width = label.width ??= label.el.offsetWidth, half = label.centred ? 13 : 20;
      const home = label.centred ? x - width / 2 : x, sides = label.centred ? [home] : [home, project(label.x - 0.7, 0, label.z)[0] - width];
      const tries = [0, 22, -22, 44, -44, 66, -66].flatMap(dy => sides.map(left => [min(W - width - 6, max(6, left)), dy] as const));
      const free = ([left, dy]: readonly [number, number]) => taken.every(box => left > box[2] || left + width < box[0] || y + dy - half > box[3] || y + dy + half < box[1]);
      // A name that fits without being pushed in from the edge comes first.
      const inside = tries.filter(([left]) => sides.includes(left));
      const [left, dy] = inside.find(free) ?? tries.find(free) ?? tries[0];
      label.dx = left - home;
      label.dy = dy;
      taken.push([left, y + dy - half, left + width, y + dy + half]);
    }
  };

  const placeLabels = (hero: number, bx: number, bz: number) => {
    const strength = tall ? 1 - smooth(0.35, 0.7, q) : 1 - smooth(1.15, 1.55, q);
    labels.style.setProperty('--strength', String(strength));
    labels.dataset.hidden = String(strength === 0);
    if (strength && q < 0.5 && placed.some(label => label.dx === undefined)) spreadLabels();
    const taken: [number, number, number, number][] = [];
    if (strength) for (const label of placed) {
      const [x, y] = project(label.x, 0, label.z), width = label.width ??= label.el.offsetWidth;
      let left = (label.centred ? x - width / 2 : x) + (label.dx ?? 0);
      if (q < 0.5) left = min(W - width - 6, max(6, left));
      label.el.style.transform = `translate(${left.toFixed(1)}px,${(y - 22 + (label.dy ?? 0)).toFixed(1)}px)`;
      taken.push([left - 4, y - 20 + (label.dy ?? 0), left + width + 4, y + 20 + (label.dy ?? 0)]);
    }
    // One name on a white tag: the float beside the boat, or the one under the pointer.
    let near: FloatPoint | null = held, best = 1.3;
    if (!near && hero > 0.5) for (const p of floats) {
      const d = hypot(p.x - bx, p.z - bz);
      if (d < best) {
        best = d;
        near = p;
      }
    }
    if (!near) {
      tag.style.visibility = 'hidden';
      return;
    }
    if (tag.textContent !== near.name) tag.textContent = near.name;
    const [x, y] = project(near.x, near.y, near.z), width = tag.offsetWidth, below = !held && bz < near.z, left = min(W - width - 8, max(8, x - width / 2));
    // It never covers a name that is already there: it tries the other side of the float, then stays away.
    const clear = (top: number) => !strength || taken.every(([l, t, r, b]) => left > r || left + width < l || top > b || top + 32 < t);
    const top = [y + 13, y - 50].sort((a, b) => below ? b - a : a - b).find(clear) ?? (held ? y - 50 : undefined);
    tag.style.visibility = top === undefined ? 'hidden' : 'visible';
    if (top !== undefined) tag.style.transform = `translate(${left.toFixed(1)}px,${top.toFixed(1)}px)`;
  };

  let raf = 0, time = 0, ready = false, visible = !document.hidden, lost = false;
  const frame = (now: number) => {
    raf = 0;
    if (!visible || lost) return;
    raf = requestAnimationFrame(frame);
    const dt = min(50, now - time || 16), calm = still.matches, s = now / 1000, k60 = dt / 16.7;
    time = now;
    tune(dt);
    const target = progress();
    q = calm ? Math.round(target) : q + (target - q) * (1 - 0.88 ** k60);
    if (abs(q - target) < 0.0005) q = target;
    const dive = smooth(1.25, 1.9, q), hero = 1 - smooth(0.02, 0.4, q), down = smooth(2.2, last - 0.4, q);

    // Boat.
    if (hero > 0) {
      if (now > free.idle && !visiting && !calm && lights.length) {
        const light = lights[free.leg++ % lights.length];
        free.tx = light.x + 0.9 * cos(free.leg * 2);
        free.tz = light.z + 1;
        free.idle = now + 8500;
      }
      const dx = free.tx - free.x, dz = free.tz - free.z, d = hypot(dx, dz);
      if (calm) {
        free.x = free.tx;
        free.z = free.tz;
        trail.length = 0;
      } else if (d > 0.08) {
        const want = Math.atan2(dz, dx), turn = Math.atan2(sin(want - free.angle), cos(want - free.angle));
        free.angle += turn * min(1, 0.09 * k60);
        const speed = min(d * 0.05, 0.17) * (0.35 + 0.65 * max(0, cos(turn))) * k60, heading = d < 1 ? want : free.angle;
        free.x += cos(heading) * speed;
        free.z += sin(heading) * speed;
        const end = trail[trail.length - 1];
        if (!end || hypot(end.x - free.x, end.z - free.z) > 0.42) trail.push({x: free.x, z: free.z, angle: -free.angle, life: 1});
      }
      for (const {oar, side} of oars) oar.rotation.y = side * (calm ? 0.3 : 0.3 + sin(s * 2.6) * min(0.4, d * 0.3));
    }
    for (const mark of trail) mark.life -= 0.0018 * k60;
    while (trail.length && (trail[0].life <= 0 || trail.length > WAKE)) trail.shift();
    const settle = smooth(0.02, 0.75, q), bx = mix(free.x, DIVE.x, settle), bz = mix(free.z, DIVE.z, settle);
    boat.position.set(bx, 0.02 + (calm ? 0 : sin(s * 1.3) * 0.03), bz);
    boat.rotation.set(calm ? 0 : sin(s * 1.1) * 0.05, -mix(free.angle, PI * 1.15, settle), calm ? 0 : sin(s * 0.9) * 0.03);
    const leadY = at(key => key.lead), sway = calm ? 0 : sin(s * 0.6) * 0.05 * dive;
    rope.position.set(bx, 0.05, bz);
    rope.scale.y = max(0.01, 0.05 - leadY);
    rope.rotation.z = sway * 0.06;
    lead.position.set(bx + sway * 0.5, leadY, bz);
    lead.visible = q > 0.5;
    lead.rotation.y = s * 0.2;
    lamp.intensity = 1.5 * dive;
    halo.material.opacity = 0.5 * dive;
    marks.forEach((mark, i) => {
      mark.position.set(bx + 0.02, markHeights[i], bz);
      mark.visible = q > 1.5 && leadY < markHeights[i] + 0.05;
      mark.rotation.y = at(key => key.angle) + (calm ? 0 : sin(s * 1.4 + i) * 0.18);
      mark.material.color.set(abs(q - 4 - i) < 0.5 ? HOT : '#ffffff');
    });
    const landed = smooth(last - 0.25, last, q);
    landing.visible = landed > 0;
    if (landed) {
      const u = calm ? 0.5 : (s * 0.22) % 1;
      landing.scale.setScalar(0.3 + u * 3.2);
      landing.material.opacity = (1 - u) * 0.8 * landed;
      landing.position.x = bx;
      landing.position.z = bz;
    }
    wake.visible = hero > 0;
    if (wake.visible) {
      for (let i = 0; i < WAKE; i++) {
        const mark = trail[i];
        if (mark) {
          const z = min(1, mark.life * 1.6) * hero;
          matrix.makeRotationY(mark.angle).scale(projected.set(z, 1, z)).setPosition(mark.x, 0.04, mark.z);
        } else matrix.makeScale(0, 0, 0);
        wake.setMatrixAt(i, matrix);
      }
      wake.instanceMatrix.needsUpdate = true;
    }
    lights.forEach((light, i) => {
      const beat = BEATS[i % BEATS.length], u = s % beat.every;
      let g = calm ? 0.7 : 0;
      if (!calm) for (const [a, b] of beat.on) g = max(g, smooth(a - 0.12, a + 0.12, u) * (1 - smooth(b, b + 0.7, u)));
      light.glow.material.opacity = 0.28 + g * 0.72;
      light.core.material.opacity = g;
    });

    // Camera.
    const blend = smooth(0, 1, q);
    easeX += ((calm ? 0 : mouseX) - easeX) * 0.05 * k60;
    easeY += ((calm ? 0 : mouseY) - easeY) * 0.05 * k60;
    const angle = at(key => key.angle) + easeX * 0.16 * blend, radius = at(key => key.radius), cx = DIVE.x * blend, cz = DIVE.z * blend;
    camera.fov = at(key => key.fov ?? 35);
    camera.position.set(cx + sin(angle) * radius, max(at(key => key.y) - easeY * 0.5 * dive, -12.2), cz + cos(angle) * radius);
    camera.lookAt(cx, at(key => key.look), cz);
    camera.setViewOffset(W, H, -at(key => key.sx) * W, -at(key => key.sy) * H, W, H);
    camera.updateMatrixWorld();

    // Water.
    fog.density = shared.fogD.value = at(key => key.fog);
    fog.color.copy(fogAbove).lerp(fogUnder, smooth(1, 2, q)).lerp(fogDeep, down);
    background.copy(fog.color);
    sky.intensity = mix(mix(0.78, 0.7, dive), 0.4, down);
    sun.intensity = mix(0.42, 0.2, down);
    shared.t.value = calm ? 12 : s;
    shared.dive.value = dive;
    shared.loud.value = mix(1, 0.5, smooth(2.5, 3.4, q));
    shared.near.value.set(bx, dive > 0 ? leadY : -1, bz);
    shared.reach.value = mix(3.6, 4.6, dive);
    names.visible = snow.visible = rays.visible = surface.visible = dive > 0;
    school.value = smooth(2.3, 2.9, q) * (1 - smooth(last - 0.7, last - 0.2, q));
    fish.visible = school.value > 0;

    placeLabels(hero, bx, bz);
    if (q > 0.5) leave();
    gl.render(scene, camera);
    if (!ready) {
      ready = true;
      options.onReady();
    }
  };

  const run = () => {
    if (raf || !visible || lost) return;
    time = performance.now();
    raf = requestAnimationFrame(frame);
  };
  document.addEventListener('visibilitychange', () => {
    visible = !document.hidden;
    run();
  }, {signal});
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    lost = true;
  }, {signal});
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    gl.shadowMap.needsUpdate = true;
    run();
  }, {signal});
  size();
  letter();
  gl.shadowMap.needsUpdate = true;
  q = progress();
  run();

  let known = `${W}x${H}`;
  const observer = new ResizeObserver(() => {
    const next = `${canvas.clientWidth}x${canvas.clientHeight}`;
    if (next === known) {
      measure();
      return;
    }
    known = next;
    for (const label of placed) label.width = label.dx = undefined;
    size();
  });
  observer.observe(canvas);
  observer.observe(root);
  void document.fonts.ready.then(() => {
    if (signal.aborted) return;
    for (const label of placed) label.width = label.dx = undefined;
    letter();
    measure();
  });

  return () => {
    abort.abort();
    observer.disconnect();
    visible = false;
    cancelAnimationFrame(raf);
    scene.traverse(object => {
      const mesh = object as Partial<T.Mesh>;
      mesh.geometry?.dispose();
      for (const material of [mesh.material ?? []].flat()) material.dispose();
    });
    nameTexture.dispose();
    glowTexture.dispose();
    gl.dispose();
  };
}
