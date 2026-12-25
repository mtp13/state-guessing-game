import * as THREE from "../vendor/three.module.min.js";
import { createBakes, SUN } from "./bake.js";
import { createEffects } from "./effects.js";
import { createLandMaterial } from "./land.js";
import { createOcean } from "./ocean.js";
import { createNoise } from "./passes.js";
import { createPost } from "./post.js";
import { buildPiece, circle, DEPTH, parsePath } from "./shapes.js";

const TILT = 0.55;
const CAMERA_HEIGHT = 500;
const MIN_QUALITY = 0.5;
const PAD_RADIUS = 11;
const CELEBRATION = 11;
const DAY = { sun: 4.1, sky: 3 };
const DUSK = { sun: 0.75, sky: 0.95 };

const mix = THREE.MathUtils.lerp;

export function createScene(canvas, svg) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.autoClear = false;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
  camera.position.z = CAMERA_HEIGHT;
  const noise = createNoise();
  const post = createPost();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const states = new Map();
  const pieces = [];
  const addPiece = (id, polygons, isPad) => {
    const piece = { id, isPad, ...buildPiece(polygons) };
    pieces.push(piece);
    states.get(id).pieces.push(piece);
  };
  for (const path of svg.querySelectorAll(".state, .dc")) {
    states.set(path.id, {
      path,
      pieces: [],
      lift: 0,
      speed: 0,
      pop: 0,
      shake: 1,
      sweep: 1,
      hover: 0,
      found: 0,
      wrong: 0,
      reveal: 0,
    });
    addPiece(path.id, parsePath(path.getAttribute("d")), false);
  }
  for (const pad of svg.querySelectorAll(".pad")) {
    const center = [pad.cx.baseVal.value, pad.cy.baseVal.value];
    addPiece(pad.dataset.for, [circle(...center, PAD_RADIUS)], true);
  }

  const screenPixels =
    Math.max(window.screen.width, window.screen.height) *
    Math.min(2, window.devicePixelRatio || 1);
  const bakes = createBakes(
    pieces.flatMap((piece) => piece.outlines),
    pieces,
    noise,
    screenPixels > 1500 ? 2048 : 1280,
  );
  const shared = {
    ...bakes.uniforms,
    uTime: { value: 20 },
    uPixel: { value: 1 },
    uDim: { value: 1 },
    uDay: { value: 1 },
    uSunDirection: { value: SUN },
  };

  const bakeAll = () => {
    noise.bake(renderer);
    bakes.bake(renderer);
    renderer.shadowMap.needsUpdate = true;
  };
  bakeAll();

  const sun = new THREE.DirectionalLight(0xffeccf, DAY.sun);
  sun.position.set(480, -297, 0).addScaledVector(SUN, 700);
  sun.target.position.set(480, -297, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -560,
    right: 560,
    top: 440,
    bottom: -440,
    near: 100,
    far: 1300,
  });
  sun.shadow.radius = 3;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.4;
  const bounce = new THREE.DirectionalLight(0x86b8ff, 0.5);
  bounce.position.set(0.7, -0.8, 0.45);
  const sky = new THREE.HemisphereLight(0xb0ccf6, 0x54534c, DAY.sky);
  sky.position.set(0, 0, 1);
  scene.add(sun, sun.target, bounce, sky);

  createOcean(scene, shared);
  const trayMaterial = new THREE.MeshLambertMaterial({ color: 0x2a1c12 });
  for (const piece of pieces) {
    const { material, uniforms } = createLandMaterial(shared);
    uniforms.uCenter.value.copy(piece.center);
    uniforms.uSmooth.value = piece.isPad ? 1 : 0;
    piece.uniforms = uniforms;
    piece.mesh = new THREE.Mesh(piece.geometry, material);
    piece.mesh.castShadow = true;
    piece.mesh.receiveShadow = true;
    piece.mesh.frustumCulled = false;
    const tray = new THREE.Mesh(piece.geometry, trayMaterial);
    tray.position.set(piece.center.x, piece.center.y, -DEPTH * 0.45);
    tray.frustumCulled = false;
    tray.receiveShadow = true;
    scene.add(piece.mesh, tray);
  }
  const effects = createEffects(scene, noise, TILT);

  const view = { key: "", x: 0, y: 0, scale: 1, width: 1, height: 1 };
  const speed = {
    skip: 3,
    frames: [],
    total: 0,
    before: 0,
    quality: 1,
    settled: false,
  };
  let quality = 1;
  let hovered = null;
  let time = 20;
  let dusk = 0;
  let dim = 0;
  let spotlight = 0;
  let party = null;
  let lastStill = "";

  const drop = (z) => z * TILT * view.scale;
  const toScreen = ({ x, y }) => [
    view.x + x * view.scale,
    view.y - y * view.scale,
  ];

  function applySize() {
    const pixels = Math.min(2, window.devicePixelRatio || 1) * quality;
    renderer.setPixelRatio(pixels);
    renderer.setSize(view.width, view.height, false);
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    post.resize(size.x, size.y, view.width, view.height, quality < 0.7 ? 0 : 4);
    shared.uPixel.value = 1 / (view.scale * pixels);
  }

  function applyLayout() {
    const area = canvas.getBoundingClientRect();
    const map = svg.getBoundingClientRect();
    const box = svg.viewBox.baseVal;
    const scale = Math.min(map.width / box.width, map.height / box.height);
    if (!(scale > 0)) return;
    const x = map.x - area.x + (map.width - box.width * scale) / 2;
    const y = map.y - area.y + (map.height - box.height * scale) / 2;
    const key = [area.width, area.height, x, y, scale]
      .map((n) => n.toFixed(2))
      .join();
    if (key === view.key) return;
    const resized =
      view.width !== area.width ||
      view.height !== area.height ||
      view.scale !== scale;
    Object.assign(view, {
      key,
      x,
      y,
      scale,
      width: area.width,
      height: area.height,
    });
    camera.left = -x / scale;
    camera.right = (area.width - x) / scale;
    camera.top = y / scale;
    camera.bottom = (y - area.height) / scale;
    camera.updateProjectionMatrix();
    camera.projectionMatrix.multiply(
      new THREE.Matrix4().set(
        ...[1, 0, 0, 0],
        ...[0, 1, TILT, TILT * CAMERA_HEIGHT],
        ...[0, 0, 1, 0],
        ...[0, 0, 0, 1],
      ),
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    if (resized) applySize();
  }

  function setQuality(value) {
    quality = value;
    speed.skip = 3;
    speed.frames = [];
    speed.total = 0;
    applySize();
  }

  function watchSpeed(frameSeconds) {
    if (speed.settled) return;
    if (speed.skip > 0) {
      speed.skip -= 1;
      return;
    }
    speed.frames.push(frameSeconds);
    speed.total += Math.min(0.25, frameSeconds);
    if (speed.total < 1) return;
    speed.frames.sort((a, b) => a - b);
    const typical = speed.frames[speed.frames.length >> 1];
    speed.frames = [];
    speed.total = 0;
    if (speed.before && typical > speed.before * 0.92) {
      speed.settled = true;
      setQuality(speed.quality);
      return;
    }
    speed.before = 0;
    if (typical > 0.021 && quality > MIN_QUALITY) {
      speed.before = typical;
      speed.quality = quality;
      const step = THREE.MathUtils.clamp(Math.sqrt(0.016 / typical), 0.5, 0.85);
      setQuality(Math.max(MIN_QUALITY, quality * step));
    }
  }

  function updateParty(dt, reduced) {
    dusk = mix(dusk, party ? 1 : 0, reduced ? 1 : 1 - Math.exp(-2.2 * dt));
    if (!party) return;
    party.age += dt;
    party.nextRocket -= dt;
    if (party.nextRocket <= 0 && party.age < CELEBRATION - 2) {
      party.nextRocket = 0.2 + Math.random() * 0.28;
      const x = 90 + Math.random() * 780;
      effects.rocket(
        x + (Math.random() - 0.5) * 120,
        Math.max(camera.bottom, -640),
        x,
        -30 - Math.random() * 330,
        34 + Math.random() * 30,
      );
    }
    if (party.nextRain <= party.age && party.age < CELEBRATION - 4) {
      party.nextRain = party.age + 0.4;
      effects.rain(
        Math.max(camera.left, -200),
        Math.min(camera.right, 1160),
        Math.min(camera.top, 160),
        26,
      );
    }
    if (party.age > CELEBRATION) party = null;
  }

  function updateState(state, dt, reduced) {
    const { status } = state.path.dataset;
    const follow = (key, on, rate) => {
      state[key] = reduced
        ? Number(on)
        : mix(state[key], Number(on), 1 - Math.exp(-rate * dt));
    };
    const { x } = state.pieces[0].center;
    const isHovered = hovered === state.path.id && !status;
    follow("found", status === "correct", 9);
    follow("wrong", status === "incorrect", status === "incorrect" ? 26 : 6);
    follow("reveal", status === "revealed", 8);
    follow("hover", isHovered, 16);

    let wave = 0;
    if (party && !reduced) {
      const front = ((party.age * 520) % 1500) - 200;
      wave = Math.exp(-(((x - front) / 85) ** 2));
    }
    state.pop = Math.max(0, state.pop - dt);
    let target = state.found * 3 + state.reveal * 13 + state.hover * 4.5;
    target += wave * 15 - state.wrong * 3.5;
    if (state.pop > 0) target += 24;
    if (reduced) {
      state.lift = target;
    } else {
      state.speed += ((target - state.lift) * 190 - state.speed * 15) * dt;
      state.lift += state.speed * dt;
    }
    state.shake = Math.min(1, state.shake + dt / 0.6);
    state.sweep = Math.min(1, state.sweep + dt / 0.85);
    const wobble = Math.sin(state.shake * 34) * (1 - state.shake) ** 1.5;

    for (const piece of state.pieces) {
      const { mesh, uniforms, size, center } = piece;
      const boost = Math.min(0.9, 9 / size) + 0.004;
      const raised = Math.max(0, state.lift - 5);
      mesh.position.set(center.x + wobble * 4.5, center.y, state.lift);
      mesh.rotation.z = wobble * Math.min(0.05, 2 / size);
      mesh.scale.set(1 + (boost * raised) / 22, 1 + (boost * raised) / 22, 1);
      uniforms.uFound.value = state.found;
      uniforms.uWrong.value = state.wrong;
      uniforms.uReveal.value = state.reveal;
      uniforms.uHover.value = state.hover;
      uniforms.uShimmer.value = dusk * 0.55 + wave * 0.9;
      uniforms.uSweep.value = state.sweep < 1 ? 1 : 0;
      uniforms.uSweepAt.value =
        center.x + center.y * 0.6 + (state.sweep * 2 - 1) * (size + 30);
    }
  }

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const elapsed = (now - last) / 1000;
    const dt = Math.min(0.04, elapsed);
    last = now;
    const reduced = reducedMotion.matches;
    applyLayout();

    if (reduced) {
      const still = [view.key, hovered]
        .concat([...states.values()].map((s) => s.path.dataset.status))
        .join();
      if (still === lastStill) return;
      lastStill = still;
    } else {
      lastStill = "";
      watchSpeed(elapsed);
      time += dt;
    }

    updateParty(dt, reduced);
    let moved = 0;
    for (const state of states.values()) {
      const before = state.lift;
      updateState(state, dt, reduced);
      moved += Math.abs(state.lift - before) + (1 - state.shake);
    }
    if (moved > 0.002) renderer.shadowMap.needsUpdate = true;

    spotlight = Math.max(0, spotlight - dt);
    dim = reduced ? 0 : mix(dim, spotlight > 0 ? 1 : 0, 1 - Math.exp(-5 * dt));
    shared.uTime.value = time;
    shared.uDim.value = 1 - dim * 0.5;
    shared.uDay.value = 1 - dusk * 0.85;
    sun.intensity = mix(DAY.sun, DUSK.sun, dusk);
    sky.intensity = mix(DAY.sky, DUSK.sky, dusk);
    effects.update(dt);

    renderer.setRenderTarget(post.target);
    renderer.clear();
    renderer.render(scene, camera);
    post.render(renderer, time, dt);
  }

  const hoverTarget = (event) => {
    const { target } = event;
    hovered = target.dataset.for || (target.dataset.name && target.id) || null;
  };
  for (const type of ["pointerover", "focusin"]) {
    svg.addEventListener(type, hoverTarget);
  }
  for (const type of ["pointerout", "focusout"]) {
    svg.addEventListener(type, () => {
      hovered = null;
    });
  }
  canvas.addEventListener("webglcontextrestored", () => {
    bakeAll();
    lastStill = "";
  });
  applyLayout();
  renderer.compile(scene, camera);
  requestAnimationFrame(frame);

  return {
    correct(id) {
      if (reducedMotion.matches) return;
      const state = states.get(id);
      state.pop = 0.42;
      state.sweep = 0;
      for (const { outlines, center, size, isPad } of state.pieces) {
        if (isPad) continue;
        effects.rise(outlines, center.x, center.y, size);
        const [x, y] = toScreen(center);
        post.shockwave(
          x,
          y - drop(DEPTH),
          (90 + size * 1.4) * view.scale,
          5 * view.scale,
          0.8,
        );
      }
    },
    wrong(id) {
      if (reducedMotion.matches) return;
      const state = states.get(id);
      state.shake = 0;
      for (const { outlines } of state.pieces) effects.thud(outlines);
    },
    reveal(id) {
      if (reducedMotion.matches) return;
      const { center } = states.get(id).pieces[0];
      spotlight = 2.6;
      effects.beacon(center.x, center.y);
    },
    celebrate() {
      if (reducedMotion.matches) return;
      party = { age: 0, nextRocket: 0.5, nextRain: 0.3 };
    },
    calm() {
      party = null;
      spotlight = 0;
      effects.clear();
    },
  };
}
