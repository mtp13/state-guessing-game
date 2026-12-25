import * as THREE from "../vendor/three.module.min.js";
import { FIELD_REACH } from "./bake.js";
import { CLOUDS } from "./land.js";
import { DEPTH } from "./shapes.js";

const HEADER = `
  uniform vec4 uMapRect;
  uniform vec4 uSeaRect;
  uniform sampler2D uField;
  uniform sampler2D uShelf;
  uniform sampler2D uNoise;
  uniform float uTime;
  uniform float uPixel;
  uniform float uDim;
  uniform vec3 uSunDirection;
  uniform float uDay;
  varying vec2 vMap;
  ${CLOUDS}

  vec2 turn(vec2 p, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  }

  vec2 slopeAt(vec2 p, float scale, float angle, vec2 drift) {
    vec2 g = texture2D(uNoise, turn(p, angle) / scale + drift * uTime).gb - 0.5;
    return turn(g, -angle);
  }
`;

const COLOR = `
  #include <color_fragment>
  vec2 mapUv = (vMap - uMapRect.xy) / uMapRect.zw;
  vec2 inside = step(vec2(0.0), mapUv) * step(mapUv, vec2(1.0));
  float shore = mix(${FIELD_REACH.toFixed(1)}, texture2D(uField, clamp(mapUv, 0.0, 1.0)).r, inside.x * inside.y);
  vec2 shelf = texture2D(uShelf, clamp((vMap - uSeaRect.xy) / uSeaRect.zw, 0.0, 1.0)).rg;

  vec4 floorBroad = texture2D(uNoise, vMap / 620.0 + 0.2);
  vec4 floorFine = texture2D(uNoise, turn(vMap, 0.5) / 170.0);
  float seabed = shelf.x * 1.45 + shelf.y * 0.5 + (floorBroad.a - 0.5) * 0.30 + (floorFine.r - 0.45) * 0.13;

  vec2 swell = slopeAt(vMap, 260.0, 0.4, vec2(0.0045, 0.0016))
    + slopeAt(vMap, 330.0, 2.1, vec2(-0.003, 0.0032));
  vec2 chop = slopeAt(vMap, 74.0, 1.1, vec2(0.013, 0.004))
    + slopeAt(vMap, 61.0, 2.7, vec2(-0.011, 0.009));
  vec2 ripple = slopeAt(vMap, 21.0, 0.2, vec2(0.031, 0.012))
    + slopeAt(vMap, 17.0, 1.9, vec2(-0.027, 0.022));
  float calm = clamp(1.35 - uPixel * 0.35, 0.25, 1.0);
  vec2 wave = swell * 0.55 + chop * 0.42 + ripple * 0.32 * calm;

  vec3 abyss = vec3(0.0045, 0.036, 0.105);
  vec3 deep = vec3(0.006, 0.095, 0.215);
  vec3 shallow = vec3(0.012, 0.29, 0.37);
  vec3 lagoon = vec3(0.10, 0.56, 0.52);
  vec3 water = mix(abyss, deep, smoothstep(-0.05, 0.32, seabed));
  water = mix(water, shallow, smoothstep(0.26, 0.86, seabed));
  water = mix(water, lagoon, smoothstep(0.78, 1.5, seabed + (1.0 - smoothstep(0.0, 11.0, shore)) * 0.42));
  water *= 1.0 + (floorFine.g - floorFine.b) * 0.5 * smoothstep(0.05, 0.5, seabed);

  vec2 bend = wave * 9.0;
  float net = abs(texture2D(uNoise, (vMap + bend) / 34.0 + uTime * 0.006).a - 0.5)
    + abs(texture2D(uNoise, turn(vMap - bend, 1.3) / 29.0 - uTime * 0.007).a - 0.5);
  float caustic = 1.0 - smoothstep(0.0, 0.13, net);
  water += vec3(0.16, 0.34, 0.26) * caustic * smoothstep(0.62, 1.4, seabed) * 0.55 * calm;

  float facing = dot(wave, uSunDirection.xy);
  water *= 1.0 - facing * 1.5;
  water += vec3(0.02, 0.10, 0.12) * max(-facing, 0.0);

  float lace = texture2D(uNoise, (vMap + bend * 0.5) / 15.0 + vec2(uTime * 0.012, 0.0)).r;
  float lace2 = texture2D(uNoise, turn(vMap, 0.9) / 38.0 - uTime * 0.004).a;
  float surge = sin(uTime * 0.9 + lace2 * 15.0) * 0.5 + 0.5;
  float wash = 1.0 - smoothstep(0.4, 1.5 + surge * 1.7, shore + (lace - 0.45) * 3.2);
  float travel = fract(uTime * 0.09 + lace2 * 1.4);
  float crest = 1.0 - smoothstep(0.0, 0.55 + uPixel * 0.3, abs(shore - (1.0 - travel) * 8.5 - 1.0 + (lace - 0.45) * 2.0));
  float foam = clamp(wash * 0.85 + crest * smoothstep(0.0, 0.35, travel) * (1.0 - smoothstep(0.75, 1.0, travel)) * smoothstep(0.38, 0.6, lace) * 0.62, 0.0, 1.0);
  float white = smoothstep(0.62, 0.78, texture2D(uNoise, turn(vMap, 0.35) / vec2(150.0, 90.0) + uTime * 0.003).a)
    * smoothstep(0.60, 0.74, lace) * (1.0 - smoothstep(0.3, 0.9, seabed));
  foam = max(foam, white * 0.45);
  water = mix(water, vec3(0.80, 0.90, 0.93), foam);

  float contact = 1.0 - smoothstep(0.0, 3.4, shore);
  water *= 1.0 - contact * 0.22;
  diffuseColor.rgb = water * (1.0 - cloudShade(vMap, uTime) * 0.36) * uDim;
`;

const NORMAL = `
  #include <normal_fragment_maps>
  normal = normalize(vec3(-wave * 0.62, 1.0));
`;

const GLOW = `
  #include <emissivemap_fragment>
  vec3 tilt = normalize(vec3(-(swell * 0.5 + chop * 0.75 + ripple * 1.15) * 1.25, 1.0));
  vec3 halfway = normalize(uSunDirection + vec3(0.0, -0.35, 1.0));
  float glint = pow(max(dot(tilt, halfway), 0.0), 420.0);
  float twinkle = smoothstep(0.52, 0.72, texture2D(uNoise, vMap / 9.0 + vec2(-uTime * 0.05, uTime * 0.035)).r);
  totalEmissiveRadiance += vec3(1.0, 0.94, 0.80) * glint * (0.25 + twinkle * 3.4) * (1.0 - foam) * uDay * calm;
`;

export function createOcean(scene, shared) {
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec2 vMap;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vMap = (modelMatrix * vec4(position, 1.0)).xy;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${HEADER}`)
      .replace("#include <color_fragment>", COLOR)
      .replace("#include <normal_fragment_maps>", NORMAL)
      .replace("#include <emissivemap_fragment>", GLOW);
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.position.set(480, -297, -DEPTH);
  mesh.scale.set(12000, 12000, 1);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
}
