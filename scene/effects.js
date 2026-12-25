import * as THREE from "../vendor/three.module.min.js";

const CAPACITY = 1400;
const PAPERS = 420;
const KIND = { glow: 0, smoke: 1, spark: 2 };
const PAPER_COLORS = [
  [0.95, 0.09, 0.12],
  [0.02, 0.3, 0.95],
  [1, 0.55, 0.02],
  [0.04, 0.68, 0.26],
  [0.9, 0.12, 0.58],
  [0.95, 0.93, 0.88],
  [0.42, 0.13, 0.85],
];
const FIREWORKS = [
  [5.5, 1.1, 0.5],
  [1, 2.6, 6],
  [5.4, 3.5, 0.9],
  [0.9, 5, 1.8],
  [5, 0.9, 3.4],
  [4.4, 4.2, 4.6],
];

const SPRITE_VERTEX = `
  attribute vec3 iPosition;
  attribute vec4 iShape;
  attribute vec4 iColor;
  attribute vec3 iInfo;
  varying vec2 vUv;
  varying vec4 vColor;
  varying vec3 vInfo;
  void main() {
    vUv = uv;
    vColor = iColor;
    vInfo = iInfo;
    vec2 p = position.xy * iShape.xy;
    float c = cos(iShape.z);
    float s = sin(iShape.z);
    vec3 world = iPosition + vec3(p.x * c - p.y * s, p.x * s + p.y * c, 0.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const SPRITE_FRAGMENT = `
  varying vec2 vUv;
  varying vec4 vColor;
  varying vec3 vInfo;
  uniform sampler2D uNoise;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    vec3 color = vec3(0.0);
    float cover = 0.0;
    if (vInfo.x < 0.5) {
      float g = exp(-r * r * 5.0) * (1.0 - smoothstep(0.6, 1.0, r));
      color = vColor.rgb * g * vColor.a;
    } else if (vInfo.x < 1.5) {
      vec4 n = texture2D(uNoise, p * 0.2 + vInfo.z + vInfo.y * 0.05);
      float density = 1.0 - smoothstep(0.1, 1.0, r + (n.r - 0.5) * 0.9);
      density *= smoothstep(vInfo.y * 0.75 - 0.1, vInfo.y * 0.75 + 0.4, n.a);
      cover = density * vColor.a;
      color = vColor.rgb * clamp(0.75 + dot(p, vec2(-0.3, 0.28)), 0.2, 1.4) * cover;
    } else {
      float body = exp(-p.y * p.y * 7.0) * (1.0 - smoothstep(0.1, 1.0, abs(p.y)));
      float taper = smoothstep(-1.0, 0.75, p.x) * (1.0 - smoothstep(0.8, 1.0, p.x));
      color = vColor.rgb * body * taper * vColor.a;
    }
    gl_FragColor = vec4(color, cover);
  }
`;

const range = (low, high) => low + Math.random() * (high - low);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function createEffects(scene, noise, tilt) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0],
      3,
    ),
  );
  geometry.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const attribute = (name, size) => {
    const buffer = new THREE.InstancedBufferAttribute(
      new Float32Array(CAPACITY * size),
      size,
    );
    buffer.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, buffer);
    return buffer;
  };
  const iPosition = attribute("iPosition", 3);
  const iShape = attribute("iShape", 4);
  const iColor = attribute("iColor", 4);
  const iInfo = attribute("iInfo", 3);
  geometry.instanceCount = 0;
  const sprites = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      vertexShader: SPRITE_VERTEX,
      fragmentShader: SPRITE_FRAGMENT,
      uniforms: { uNoise: { value: noise.texture } },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    }),
  );
  sprites.frustumCulled = false;
  sprites.renderOrder = 10;
  scene.add(sprites);

  const paperMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 0.62),
    new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }),
    PAPERS,
  );
  paperMesh.frustumCulled = false;
  paperMesh.count = 0;
  paperMesh.setColorAt(0, new THREE.Color(1, 1, 1));
  scene.add(paperMesh);

  const lights = Array.from({ length: 4 }, () => {
    const light = new THREE.PointLight(0xffffff, 0, 420, 1.4);
    scene.add(light);
    return { light, age: 1, duration: 1, power: 0 };
  });
  let nextLight = 0;
  let particles = [];
  let papers = [];
  let rockets = [];
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();
  const position = new THREE.Vector3();
  const tint = new THREE.Color();

  function emit(options) {
    if (particles.length >= CAPACITY) return;
    particles.push({
      kind: KIND.glow,
      z: 20,
      vx: 0,
      vy: 0,
      drag: 0,
      fall: 0,
      age: 0,
      life: 1,
      size: 10,
      grow: 0,
      angle: Math.random() * 7,
      color: [1, 1, 1],
      alpha: 1,
      seed: Math.random(),
      delay: 0,
      ...options,
    });
  }

  function flash(x, y, z, color, power, duration) {
    const slot = lights[nextLight];
    nextLight = (nextLight + 1) % lights.length;
    slot.light.position.set(x, y, z);
    slot.light.color.setRGB(...color);
    Object.assign(slot, { age: 0, duration, power });
  }

  function paper(x, y, vx, vy, size, life) {
    if (papers.length >= PAPERS) return;
    papers.push({
      x,
      y,
      z: 60,
      vx,
      vy,
      size,
      life,
      age: 0,
      spin: [range(-7, 7), range(-7, 7), range(-4, 4)],
      turn: [range(0, 6), range(0, 6), range(0, 6)],
      sway: range(0, 6),
      color: pick(PAPER_COLORS),
    });
  }

  function burst(x, y, size) {
    const color = pick(FIREWORKS);
    const second = Math.random() < 0.5 ? color : pick(FIREWORKS);
    emit({ x, y, z: 80, life: 0.22, size: size * 1.8, color: [4, 3.7, 3.2] });
    emit({
      x,
      y,
      z: 80,
      life: 1.1,
      size: size * 3.4,
      color: color.map((c) => c * 0.12),
    });
    flash(
      x,
      y,
      70,
      color.map((c) => c / 6),
      size * size * 1.7,
      1.1,
    );
    const count = 74;
    for (let i = 0; i < count; i++) {
      const outer = i % 3 > 0;
      const a = (i / count) * Math.PI * 2 * 3 + range(-0.06, 0.06);
      const v = size * (outer ? range(2.5, 2.8) : range(1.1, 1.7));
      emit({
        kind: KIND.spark,
        x,
        y,
        z: 80,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        drag: 2.1,
        fall: size * 0.42,
        life: range(1.1, 1.75),
        size: size * 0.075,
        color: outer ? color : second,
      });
    }
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = size * range(0.3, 1.2);
      emit({
        x: x + Math.cos(a) * d,
        y: y + Math.sin(a) * d - size * 0.1,
        z: 80,
        delay: range(0.7, 1.3),
        life: range(0.12, 0.35),
        size: size * range(0.08, 0.15),
        color: [5, 4.4, 3.2],
        fall: size * 0.4,
      });
    }
  }

  return {
    rise(outlines, x, y, size) {
      const reach = Math.max(size, 26);
      emit({
        x,
        y: y + 10,
        z: 30,
        life: 0.5,
        size: reach * 2.2,
        grow: reach,
        color: [0.5, 0.42, 0.14],
        alpha: 0.6,
      });
      flash(x, y, 45, [1, 0.9, 0.5], 260 + reach * 7, 0.7);
      const points = outlines.flat();
      for (let i = 0; i < 70; i++) {
        const p = pick(points);
        const away = Math.atan2(p.y - y, p.x - x) + range(-0.5, 0.5);
        const v = range(14, 46) + reach * 0.35;
        emit({
          kind: KIND.spark,
          x: p.x,
          y: p.y,
          vx: Math.cos(away) * v,
          vy: Math.sin(away) * v + range(18, 52),
          drag: 1.5,
          fall: 70,
          life: range(0.55, 1.15),
          size: range(1.8, 3.2),
          color: pick([
            [5, 3.6, 1.1],
            [1.4, 4.6, 1.9],
            [5, 4.8, 3.8],
          ]),
        });
      }
      for (let i = 0; i < 30; i++) {
        paper(
          x + range(-0.3, 0.3) * size,
          y + range(-0.2, 0.3) * size,
          range(-52, 52),
          range(50, 120),
          range(5.5, 8.5),
          range(1.3, 2.1),
        );
      }
    },
    thud(outlines) {
      const points = outlines.flat();
      for (let i = 0; i < 22; i++) {
        const p = pick(points);
        emit({
          kind: KIND.smoke,
          x: p.x,
          y: p.y,
          z: 6,
          vx: range(-14, 14),
          vy: range(-10, 16),
          drag: 2.2,
          life: range(0.5, 0.95),
          size: range(7, 14),
          grow: 18,
          color: pick([
            [0.62, 0.42, 0.34],
            [0.75, 0.6, 0.5],
          ]),
          alpha: 0.42,
        });
      }
    },
    beacon(x, y) {
      flash(x, y, 60, [1, 0.62, 0.2], 5200, 1.6);
      for (let i = 0; i < 3; i++) {
        emit({
          x,
          y: y + 12,
          z: 40,
          delay: i * 0.45,
          life: 0.9,
          size: 40,
          grow: 130,
          color: [1.1, 0.55, 0.1],
          alpha: 0.6,
        });
      }
    },
    rocket(x, y, targetX, targetY, size) {
      rockets.push({ x, y, targetX, targetY, size, age: 0 });
    },
    rain(left, right, top, count) {
      for (let i = 0; i < count; i++) {
        paper(
          range(left, right),
          top + range(0, 90),
          range(-14, 14),
          range(-60, -20),
          range(8, 13),
          range(5, 8),
        );
      }
    },
    clear() {
      particles = [];
      papers = [];
      rockets = [];
    },
    update(dt) {
      rockets = rockets.filter((rocket) => {
        rocket.age += dt / 0.75;
        const t = Math.min(1, rocket.age);
        const eased = 1 - (1 - t) ** 2;
        const x = rocket.x + (rocket.targetX - rocket.x) * eased;
        const y = rocket.y + (rocket.targetY - rocket.y) * eased;
        emit({
          kind: KIND.spark,
          x,
          y,
          z: 80,
          vx: (rocket.targetX - rocket.x) * (1 - t) * 1.2,
          vy: (rocket.targetY - rocket.y) * (1 - t) * 1.2,
          life: 0.35,
          size: 3,
          color: [4, 2.6, 1.1],
        });
        if (t === 1) burst(x, y, rocket.size);
        return t < 1;
      });

      let count = 0;
      const next = [];
      for (const p of particles) {
        if (p.delay > 0) {
          p.delay -= dt;
          next.push(p);
          continue;
        }
        p.age += dt / p.life;
        if (p.age >= 1) continue;
        next.push(p);
        const slow = Math.exp(-p.drag * dt);
        p.vx *= slow;
        p.vy = p.vy * slow - p.fall * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.size += p.grow * dt * (1 - p.age);
        const isSpark = p.kind === KIND.spark;
        const long = isSpark
          ? p.size * 2 + Math.hypot(p.vx, p.vy) * 0.085
          : p.size;
        const fade =
          p.kind === KIND.smoke
            ? (1 - p.age) * Math.min(1, p.age * 9)
            : (1 - p.age) ** 1.4;
        iPosition.setXYZ(count, p.x, p.y - p.z * tilt, p.z);
        iShape.setXYZW(
          count,
          long,
          p.size,
          isSpark ? Math.atan2(p.vy, p.vx) : p.angle,
          0,
        );
        iColor.setXYZW(count, ...p.color, p.alpha * fade);
        iInfo.setXYZ(count, p.kind, p.age, p.seed);
        count += 1;
      }
      particles = next;
      geometry.instanceCount = count;
      if (count > 0) {
        for (const buffer of [iPosition, iShape, iColor, iInfo]) {
          buffer.needsUpdate = true;
        }
      }

      papers = papers.filter((p) => (p.age += dt / p.life) < 1);
      papers.forEach((p, i) => {
        p.vx *= Math.exp(-1.3 * dt);
        p.vy += (-46 - p.vy) * (1 - Math.exp(-2.4 * dt));
        p.sway += dt * 3.4;
        p.x += (p.vx + Math.sin(p.sway) * 17) * dt;
        p.y += p.vy * dt;
        p.turn = p.turn.map((angle, k) => angle + p.spin[k] * dt);
        matrix.compose(
          position.set(p.x, p.y - p.z * tilt, p.z),
          quaternion.setFromEuler(euler.set(...p.turn)),
          scale.setScalar(p.size * Math.min(1, (1 - p.age) * 5)),
        );
        paperMesh.setMatrixAt(i, matrix);
        paperMesh.setColorAt(i, tint.setRGB(...p.color));
      });
      paperMesh.count = papers.length;
      if (papers.length > 0) {
        paperMesh.instanceMatrix.needsUpdate = true;
        paperMesh.instanceColor.needsUpdate = true;
      }

      for (const slot of lights) {
        slot.age = Math.min(1, slot.age + dt / slot.duration);
        slot.light.intensity = slot.power * (1 - slot.age) ** 2;
      }
    },
  };
}
