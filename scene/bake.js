import * as THREE from "../vendor/three.module.min.js";
import { createPass, fullscreenTriangle } from "./passes.js";

const MAP = { x: -20, y: -614, width: 1000, height: 634 };
const SEA = { x: -270, y: -864, width: 1500, height: 1134 };
export const SUN = new THREE.Vector3(-0.62, 0.6, 0.5).normalize();
export const FIELD_REACH = 14;

const RANGES = [
  [128, 8, 112, 60, 13, 0.95],
  [112, 60, 86, 118, 12, 0.85],
  [86, 118, 66, 165, 12, 0.85],
  [82, 26, 84, 34, 12, 0.7],
  [66, 90, 42, 150, 9, 0.35],
  [42, 160, 34, 205, 12, 0.55],
  [34, 205, 62, 318, 8, 0.4],
  [66, 178, 82, 236, 11, 0.8],
  [82, 236, 126, 312, 14, 1.15],
  [70, 348, 112, 358, 9, 0.55],
  [112, 358, 132, 384, 10, 0.5],
  [186, 36, 196, 84, 15, 0.85],
  [196, 84, 232, 124, 16, 0.95],
  [168, 110, 206, 146, 20, 0.95],
  [214, 34, 240, 84, 15, 0.9],
  [240, 84, 268, 112, 14, 0.75],
  [248, 126, 248, 178, 13, 1.05],
  [262, 160, 288, 190, 10, 0.85],
  [306, 136, 318, 168, 9, 0.8],
  [322, 206, 334, 226, 10, 0.6],
  [220, 190, 216, 236, 10, 0.85],
  [216, 236, 200, 288, 13, 0.7],
  [226, 218, 262, 224, 9, 0.75],
  [306, 226, 304, 266, 15, 1.1],
  [304, 266, 282, 304, 15, 1.1],
  [328, 236, 326, 288, 10, 0.95],
  [320, 290, 312, 350, 9, 0.85],
  [276, 318, 262, 356, 12, 0.5],
  [288, 366, 296, 418, 9, 0.5],
  [172, 352, 246, 392, 13, 0.6],
  [188, 402, 236, 424, 12, 0.35],
  [342, 420, 352, 470, 12, 0.4],
  [366, 158, 370, 176, 7, 0.55],
  [530, 348, 568, 332, 18, 0.2],
  [512, 374, 552, 384, 13, 0.24],
  [664, 372, 692, 344, 11, 0.42],
  [692, 344, 726, 322, 11, 0.62],
  [726, 322, 762, 284, 10, 0.55],
  [762, 284, 784, 246, 9, 0.5],
  [784, 246, 818, 208, 10, 0.42],
  [722, 288, 756, 238, 13, 0.36],
  [756, 238, 806, 190, 13, 0.32],
  [826, 124, 836, 138, 12, 0.6],
  [846, 108, 850, 158, 6, 0.48],
  [866, 104, 872, 124, 8, 0.6],
  [880, 94, 906, 58, 10, 0.42],
  [570, 98, 612, 116, 10, 0.18],
  [72, 454, 140, 462, 13, 0.85],
  [86, 536, 120, 518, 13, 1.2],
  [120, 518, 152, 530, 12, 1],
  [150, 532, 206, 574, 9, 0.85],
  [30, 580, 84, 556, 7, 0.6],
  [326, 566, 330, 574, 7, 1.05],
  [306, 546, 312, 550, 5, 0.6],
  [240, 524, 246, 528, 5, 0.5],
  [276, 536, 288, 540, 4, 0.4],
];

const NOISE = `
  vec2 hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.xx + q.yz) * q.zy);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 a = hash(i) * 2.0 - 1.0;
    vec2 b = hash(i + vec2(1.0, 0.0)) * 2.0 - 1.0;
    vec2 c = hash(i + vec2(0.0, 1.0)) * 2.0 - 1.0;
    vec2 d = hash(i + 1.0) * 2.0 - 1.0;
    return mix(
      mix(dot(a, f), dot(b, f - vec2(1.0, 0.0)), u.x),
      mix(dot(c, f - vec2(0.0, 1.0)), dot(d, f - 1.0), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    return noise(p) + noise(p * 2.03 + 7.1) * 0.5 + noise(p * 4.1 + 3.7) * 0.25;
  }
`;

const HEIGHT_FRAGMENT = `
  varying vec2 vUv;
  uniform vec4 uMap;
  uniform vec4 uLine[${RANGES.length}];
  uniform vec2 uShape[${RANGES.length}];

  ${NOISE}
  float ranges(vec2 p) {
    float sum = 0.0;
    for (int i = 0; i < ${RANGES.length}; i++) {
      vec2 a = uLine[i].xy;
      vec2 ab = uLine[i].zw - a;
      vec2 ap = p - a;
      float t = clamp(dot(ap, ab) / dot(ab, ab), 0.0, 1.0);
      vec2 d = ap - ab * t;
      sum += uShape[i].y * exp(-dot(d, d) / (uShape[i].x * uShape[i].x));
    }
    return sum;
  }

  float basins(vec2 p) {
    vec2 q = (p - vec2(138.0, 248.0)) / vec2(56.0, 74.0);
    float stripes = 0.5 + 0.5 * sin(p.x * 0.42 + p.y * 0.07 + fbm(p / 30.0) * 7.0);
    float broken = smoothstep(-0.12, 0.28, noise(p / vec2(9.0, 21.0) + 5.0));
    return exp(-dot(q, q) * 1.4) * stripes * stripes * broken * 0.62;
  }

  float shape(vec2 p, out float mountain) {
    vec2 q = p + vec2(fbm(p / 34.0), fbm(p / 34.0 + 21.0)) * 13.0;
    mountain = ranges(q) + max(basins(p), 0.0);
    float hills = fbm(p / 27.0 + 4.0) * 0.5 + 0.5;
    float west = 1.0 - smoothstep(300.0, 560.0, p.x);
    return mountain * (15.0 + hills * 12.0) + hills * (2.4 + west * 2.2);
  }

  vec3 gully(vec2 p, vec2 dir) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    vec3 sum = vec3(0.0);
    float total = 0.0;
    for (int i = -2; i <= 1; i++) {
      for (int j = -2; j <= 1; j++) {
        vec2 o = vec2(float(i), float(j));
        vec2 v = f + o - hash(cell - o) * 0.5;
        float w = exp(-dot(v, v) * 2.0);
        float wave = dot(v, dir) * 6.2832;
        sum += vec3(cos(wave), -sin(wave) * dir) * w;
        total += w;
      }
    }
    return sum / total;
  }

  void main() {
    vec2 p = uMap.xy + vUv * uMap.zw;
    p.y = -p.y;
    float mountain;
    float unused;
    float h = shape(p, mountain);
    vec2 slope = vec2(
      shape(p + vec2(1.0, 0.0), unused) - h,
      shape(p + vec2(0.0, 1.0), unused) - h
    );
    float steep = length(slope);
    vec2 dir = vec2(slope.y, -slope.x) / max(steep, 0.0001) * min(steep * 2.6 + 0.25, 1.25);
    float frequency = 1.0 / 10.0;
    float amplitude = 0.5;
    vec3 cut = vec3(0.0);
    for (int i = 0; i < 5; i++) {
      cut += gully(p * frequency, dir + cut.zy * vec2(1.0, -1.0) * 1.6)
        * amplitude * vec3(1.0, vec2(1.0));
      amplitude *= 0.52;
      frequency *= 1.95;
    }
    float relief = clamp(mountain, 0.0, 1.2);
    h += cut.x * (1.5 + relief * 8.5);
    gl_FragColor = vec4(h, mountain, cut.x, 1.0);
  }
`;

const SURFACE_FRAGMENT = `
  varying vec2 vUv;
  uniform sampler2D uHeight;
  uniform vec4 uMap;
  uniform vec3 uSun;
  uniform vec2 uTexel;

  float height(vec2 offset) {
    return texture2D(uHeight, vUv + offset / uMap.zw).r;
  }

  void main() {
    vec2 e = uTexel * uMap.zw;
    float h = height(vec2(0.0));
    vec2 slope = vec2(
      height(vec2(e.x, 0.0)) - height(vec2(-e.x, 0.0)),
      height(vec2(0.0, e.y)) - height(vec2(0.0, -e.y))
    ) / (2.0 * e);
    float open = 0.0;
    for (int i = 0; i < 10; i++) {
      float a = float(i) * 0.6283;
      vec2 d = vec2(cos(a), sin(a));
      float rise = max(
        max((height(d * 1.4) - h) / 1.4, (height(d * 3.5) - h) / 3.5),
        (height(d * 8.0) - h) / 8.0
      );
      open += 1.0 / (1.0 + max(rise, 0.0) * 1.7);
    }
    float lit = 1.0;
    vec2 toward = uSun.xy / length(uSun.xy);
    float climb = uSun.z / length(uSun.xy);
    for (int i = 1; i <= 28; i++) {
      float t = float(i) * float(i) * 0.03 + float(i) * 0.35;
      float over = height(toward * t) - h - t * climb;
      lit = min(lit, 1.0 - over / (0.5 + t * 0.12));
    }
    gl_FragColor = vec4(slope, open / 10.0, clamp(lit, 0.0, 1.0));
  }
`;

const COLOR_FRAGMENT = `
  varying vec2 vUv;
  uniform sampler2D uHeight;
  uniform sampler2D uSurface;
  uniform vec4 uMap;
  ${NOISE}

  void main() {
    vec2 p = uMap.xy + vUv * uMap.zw;
    vec4 land = texture2D(uHeight, vUv);
    vec4 surface = texture2D(uSurface, vUv);
    float broad = fbm(p / 88.0) * 0.55;
    float fine = fbm(p / 19.0 + 9.0) * 0.5;
    float grain = fbm(p / 4.2 + 31.0) * 0.5;
    float x = p.x + broad * 130.0 + fine * 40.0;
    float y = -p.y + broad * 70.0;
    float steep = length(surface.xy);
    float mountain = land.g;

    float dry = 1.0 - smoothstep(270.0, 590.0, x);
    float south = smoothstep(120.0, 310.0, y);
    float coast = (1.0 - smoothstep(84.0, 128.0, x)) * (1.0 - smoothstep(150.0, 290.0, y));
    float inset = step(430.0 + max(0.0, p.x - 150.0) * 0.12, -p.y) * step(p.x, 226.0);
    float tropic = step(226.0, p.x) * step(p.x, 345.0) * step(504.0, -p.y);
    dry *= (1.0 - coast) * (1.0 - inset) * (1.0 - tropic);

    vec3 meadow = mix(vec3(0.27, 0.33, 0.105), vec3(0.135, 0.245, 0.072), smoothstep(-0.2, 0.2, fine + broad * 0.6));
    vec3 prairie = mix(vec3(0.44, 0.40, 0.155), vec3(0.33, 0.35, 0.12), smoothstep(-0.1, 0.2, fine));
    vec3 sage = mix(vec3(0.42, 0.36, 0.20), vec3(0.30, 0.31, 0.16), smoothstep(-0.1, 0.2, broad + fine));
    vec3 desert = mix(vec3(0.62, 0.42, 0.22), vec3(0.54, 0.27, 0.13), smoothstep(-0.08, 0.2, broad - fine * 0.6));
    vec3 open = mix(meadow, prairie, smoothstep(0.12, 0.62, dry));
    open = mix(open, mix(sage, desert, south), smoothstep(0.5, 1.0, dry));
    open = mix(open, vec3(0.30, 0.34, 0.19), inset);
    open = mix(open, vec3(0.13, 0.30, 0.075), tropic);

    vec3 forest = mix(vec3(0.055, 0.135, 0.045), vec3(0.095, 0.18, 0.055), smoothstep(-0.1, 0.2, grain));
    float woods = smoothstep(0.02, 0.24, broad * 0.8 + fine * 0.7 + grain * 0.25) * (1.0 - dry) * 0.62;
    float trees = max(smoothstep(0.1, 0.42, mountain + fine * 0.35) * mix(1.0, 0.72, dry * south), woods);
    vec3 color = mix(open, forest, trees * 0.82);

    vec3 rock = mix(vec3(0.36, 0.30, 0.235), vec3(0.23, 0.20, 0.175), smoothstep(-0.1, 0.2, grain));
    rock = mix(rock, vec3(0.50, 0.27, 0.15), dry * south * 0.6);
    float high = land.r + fine * 7.0;
    color = mix(color, rock, smoothstep(12.0, 19.0, high) * 0.85);
    color = mix(color, rock, smoothstep(0.75, 1.7, steep) * smoothstep(0.25, 0.6, mountain) * 0.6);
    float line = mix(22.5, 29.0, smoothstep(130.0, 330.0, y));
    line = mix(line, 13.5, inset);
    line += tropic * 9.0;
    float snow = smoothstep(line, line + 3.5, high) * (1.0 - smoothstep(1.7, 3.2, steep));
    color = mix(color, vec3(0.86, 0.90, 0.95), snow);
    color *= 1.0 + grain * 0.35 + land.b * 0.16;
    gl_FragColor = vec4(sqrt(clamp(color, 0.0, 1.0)), snow);
  }
`;

const FIELD_VERTEX = `
  attribute vec2 iStart;
  attribute vec2 iEnd;
  uniform vec4 uMap;
  varying vec2 vPoint;
  varying vec2 vStart;
  varying vec2 vEnd;
  void main() {
    vec2 along = normalize(iEnd - iStart);
    vec2 side = vec2(-along.y, along.x);
    vec2 p = position.x < 0.0 ? iStart : iEnd;
    p += (along * position.x + side * position.y) * ${FIELD_REACH.toFixed(1)};
    vPoint = p;
    vStart = iStart;
    vEnd = iEnd;
    gl_Position = vec4((p - uMap.xy) / uMap.zw * 2.0 - 1.0, 0.0, 1.0);
  }
`;

const FIELD_FRAGMENT = `
  varying vec2 vPoint;
  varying vec2 vStart;
  varying vec2 vEnd;
  void main() {
    vec2 ab = vEnd - vStart;
    vec2 ap = vPoint - vStart;
    float t = clamp(dot(ap, ab) / dot(ab, ab), 0.0, 1.0);
    gl_FragColor = vec4(vec3(length(ap - ab * t)), 1.0);
  }
`;

const BLUR_FRAGMENT = `
  varying vec2 vUv;
  uniform sampler2D uMap;
  uniform vec2 uStep;
  void main() {
    vec2 sum = vec2(0.0);
    vec2 total = vec2(0.0);
    for (int i = -20; i <= 20; i++) {
      float x = float(i) / 9.0;
      float w = exp(-x * x);
      sum.x += texture2D(uMap, vUv + uStep * float(i) * 2.6).r * w;
      sum.y += texture2D(uMap, vUv + uStep * float(i) * 0.7).g * w;
      total += w;
    }
    gl_FragColor = vec4(sum / total, 0.0, 1.0);
  }
`;

const rect = ({ x, y, width, height }) =>
  new THREE.Vector4(x, y, width, height);

function createTarget(width, height, options = {}) {
  return new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    ...options,
  });
}

const MIPMAPS = {
  generateMipmaps: true,
  minFilter: THREE.LinearMipmapLinearFilter,
  anisotropy: 4,
};

function createField(outlines) {
  const starts = [];
  const ends = [];
  for (const outline of outlines) {
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length];
      starts.push(a.x, a.y);
      ends.push(b.x, b.y);
    });
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
      3,
    ),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute(
    "iStart",
    new THREE.InstancedBufferAttribute(new Float32Array(starts), 2),
  );
  geometry.setAttribute(
    "iEnd",
    new THREE.InstancedBufferAttribute(new Float32Array(ends), 2),
  );
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      vertexShader: FIELD_VERTEX,
      fragmentShader: FIELD_FRAGMENT,
      uniforms: { uMap: { value: rect(MAP) } },
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.MinEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    }),
  );
  mesh.frustumCulled = false;
  return mesh;
}

export function createBakes(outlines, pieces, noise, size) {
  const height = Math.round((size * MAP.height) / MAP.width);
  const seaHeight = Math.round((512 * SEA.height) / SEA.width);
  const terrain = createTarget(size, height);
  const surface = createTarget(size, height, MIPMAPS);
  const color = createTarget(size, height, {
    ...MIPMAPS,
    type: THREE.UnsignedByteType,
  });
  const field = createTarget(size, height);
  const shelf = createTarget(512, seaHeight);
  const scratch = createTarget(512, seaHeight);
  const map = { value: rect(MAP) };

  const heightPass = createPass(HEIGHT_FRAGMENT, {
    uMap: map,
    uLine: { value: RANGES.map((r) => new THREE.Vector4(...r.slice(0, 4))) },
    uShape: { value: RANGES.map((r) => new THREE.Vector2(r[4], r[5])) },
  });
  const surfacePass = createPass(SURFACE_FRAGMENT, {
    uMap: map,
    uHeight: { value: terrain.texture },
    uSun: { value: SUN },
    uTexel: { value: new THREE.Vector2(1 / size, 1 / height) },
  });
  const colorPass = createPass(COLOR_FRAGMENT, {
    uMap: map,
    uHeight: { value: terrain.texture },
    uSurface: { value: surface.texture },
  });
  const blurPass = createPass(BLUR_FRAGMENT, {
    uMap: { value: null },
    uStep: { value: new THREE.Vector2() },
  });
  const fieldMesh = createField(outlines);
  const seaCamera = new THREE.OrthographicCamera(
    SEA.x,
    SEA.x + SEA.width,
    SEA.y + SEA.height,
    SEA.y,
    0,
    200,
  );
  seaCamera.position.z = 100;
  const mask = new THREE.Scene();
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const { geometry, center } of pieces) {
    const mesh = new THREE.Mesh(geometry, white);
    mesh.position.set(center.x, center.y, 0);
    mask.add(mesh);
  }

  return {
    uniforms: {
      uMapRect: map,
      uSeaRect: { value: rect(SEA) },
      uSurface: { value: surface.texture },
      uColor: { value: color.texture },
      uField: { value: field.texture },
      uShelf: { value: shelf.texture },
      uNoise: { value: noise.texture },
    },
    bake(renderer) {
      heightPass.render(renderer, terrain);
      surfacePass.render(renderer, surface);
      colorPass.render(renderer, color);

      const background = renderer.getClearColor(new THREE.Color());
      renderer.setRenderTarget(field);
      renderer.setClearColor(new THREE.Color().setScalar(1), 1);
      renderer.clear();
      renderer.render(farPlane, seaCamera);
      renderer.render(fieldMesh, seaCamera);

      renderer.setRenderTarget(shelf);
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      renderer.render(mask, seaCamera);
      for (const [from, to, x, y] of [
        [shelf, scratch, 1 / 512, 0],
        [scratch, shelf, 0, 1 / seaHeight],
      ]) {
        blurPass.uniforms.uMap.value = from.texture;
        blurPass.uniforms.uStep.value.set(x, y);
        blurPass.render(renderer, to);
      }
      renderer.setRenderTarget(null);
      renderer.setClearColor(background);
    },
  };
}

const farPlane = new THREE.Mesh(
  fullscreenTriangle(),
  new THREE.ShaderMaterial({
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `void main() { gl_FragColor = vec4(${FIELD_REACH.toFixed(1)}); }`,
    depthTest: false,
    depthWrite: false,
  }),
);
farPlane.frustumCulled = false;
