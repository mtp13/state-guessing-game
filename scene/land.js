import * as THREE from "../vendor/three.module.min.js";
import { DEPTH } from "./shapes.js";

export const CLOUDS = `
  float cloudShade(vec2 p, float time) {
    float a = texture2D(uNoise, p / 760.0 + vec2(time * 0.0021, time * 0.0008)).a;
    float b = texture2D(uNoise, p / 310.0 + vec2(time * 0.0034, -time * 0.0011)).a;
    return smoothstep(0.54, 0.74, a * 0.68 + b * 0.32);
  }
`;

const HEADER = `
  uniform vec4 uMapRect;
  uniform sampler2D uSurface;
  uniform sampler2D uColor;
  uniform sampler2D uField;
  uniform sampler2D uNoise;
  uniform float uTime;
  uniform float uPixel;
  uniform float uDim;
  uniform float uSmooth;
  uniform float uFound;
  uniform float uWrong;
  uniform float uReveal;
  uniform float uHover;
  uniform float uSweep;
  uniform float uShimmer;
  varying vec2 vMap;
  varying vec3 vWall;
  ${CLOUDS}
`;

const COLOR = `
  #include <color_fragment>
  vec2 mapUv = (vMap - uMapRect.xy) / uMapRect.zw;
  float isWall = 1.0 - step(0.5, vWall.z);
  float edge = texture2D(uField, mapUv).r;
  vec2 fieldStep = vec2(0.7) / uMapRect.zw;
  vec2 inward = vec2(
    texture2D(uField, mapUv + vec2(fieldStep.x, 0.0)).r - texture2D(uField, mapUv - vec2(fieldStep.x, 0.0)).r,
    texture2D(uField, mapUv + vec2(0.0, fieldStep.y)).r - texture2D(uField, mapUv - vec2(0.0, fieldStep.y)).r
  ) / 1.4;
  vec4 relief = texture2D(uSurface, mapUv);
  vec4 ground = texture2D(uColor, mapUv);
  vec4 grit = texture2D(uNoise, vMap / 7.0);
  relief = mix(relief, vec4(0.0, 0.0, 1.0, 1.0), uSmooth);
  float detail = clamp(1.6 - uPixel * 1.4, 0.0, 1.0) * (1.0 - uSmooth);
  relief.xy *= 1.0 + max(uFound, max(uWrong, uReveal)) * 0.7;
  relief.xy -= (grit.gb - 0.5) * 0.55 * detail;
  vec3 land = mix(ground.rgb * ground.rgb, vec3(0.74, 0.66, 0.50), uSmooth);
  float luma = dot(land, vec3(0.3, 0.6, 0.1));
  float worn = clamp(0.62 + luma * 1.25, 0.0, 1.5);

  vec3 emerald = mix(vec3(0.001, 0.055, 0.04), vec3(0.012, 0.40, 0.19), clamp(luma * 2.1, 0.0, 1.0));
  vec3 ruby = vec3(0.72, 0.018, 0.02) * worn;
  vec3 amber = vec3(1.0, 0.42, 0.03) * worn;
  land = mix(land, emerald, uFound * 0.94);
  land = mix(land, amber, uReveal * 0.88);
  land = mix(land, ruby, uWrong * 0.86);
  land = mix(land, land * 1.25 + 0.07, uHover);

  float line = max(0.42, uPixel * 0.85);
  float groove = smoothstep(line * 0.35, line * 1.5, edge);
  float shade = relief.b * relief.b;
  land *= mix(0.40, 1.0, shade) * mix(vec3(0.46, 0.50, 0.62), vec3(1.0), relief.a);
  float ridge = smoothstep(line * 0.9, line * 1.7, edge) * (1.0 - smoothstep(line * 2.0, line * 3.6, edge));
  land = mix(land, vec3(0.92, 0.86, 0.66), ridge * 0.42 * (1.0 - max(uWrong, uReveal)));
  land *= mix(0.1, 1.0, groove);

  float strata = texture2D(uNoise, vec2((vMap.x + vMap.y) * 0.012, vWall.x * 0.06)).r;
  vec3 cliff = mix(vec3(0.30, 0.19, 0.115), vec3(0.62, 0.46, 0.29), smoothstep(0.25, 0.65, strata));
  cliff = mix(cliff, vec3(0.40, 0.33, 0.23), uSmooth);
  cliff = mix(cliff, vec3(0.02, 0.30, 0.14), uFound * 0.75);
  cliff = mix(cliff, vec3(0.75, 0.28, 0.03), uReveal * 0.75);
  cliff = mix(cliff, vec3(0.55, 0.03, 0.03), uWrong * 0.75);
  cliff *= mix(0.55, 1.1, smoothstep(-${DEPTH.toFixed(1)}, 0.0, vWall.x));
  diffuseColor.rgb = mix(land, cliff, isWall);
  diffuseColor.rgb *= (1.0 - cloudShade(vMap, uTime) * 0.34) * uDim;
`;

const NORMAL = `
  #include <normal_fragment_maps>
  if (isWall < 0.5) {
    float rim = 1.0 - smoothstep(0.0, max(1.7, uPixel * 2.6), edge);
    normal = normalize(vec3(-relief.xy * 0.92 - inward * rim * 1.15, 1.0));
  }
`;

const GLOW = `
  #include <emissivemap_fragment>
  float lip = exp(-edge / max(0.9, uPixel * 1.5)) * (1.0 - isWall);
  float halo = exp(-edge / 5.0) * (1.0 - isWall);
  float pulse = 0.6 + 0.4 * sin(uTime * 5.2);
  totalEmissiveRadiance += vec3(1.0, 0.72, 0.22) * lip * uFound * 0.8;
  totalEmissiveRadiance += vec3(1.0, 0.95, 0.78) * (lip * 0.9 + halo * 0.12) * uHover;
  totalEmissiveRadiance += vec3(1.5, 0.12, 0.05) * (lip * 1.4 + halo * 0.5) * uWrong;
  totalEmissiveRadiance += vec3(2.4, 1.25, 0.2) * (lip * 1.5 + halo * 0.55) * uReveal * pulse;
  float band = (vMap.x + vMap.y * 0.6 - vWall.y) / 9.0;
  float sweep = exp(-band * band);
  totalEmissiveRadiance += vec3(2.0, 1.9, 1.3) * sweep * uSweep * (0.35 + luma);
  totalEmissiveRadiance += vec3(0.25, 1.0, 0.45) * (lip * 1.3 + halo * 0.28 + 0.05) * uShimmer * uFound;
`;

export function createLandMaterial(shared) {
  const own = {
    uSmooth: { value: 0 },
    uFound: { value: 0 },
    uWrong: { value: 0 },
    uReveal: { value: 0 },
    uHover: { value: 0 },
    uSweep: { value: 0 },
    uSweepAt: { value: 0 },
    uShimmer: { value: 0 },
    uCenter: { value: new THREE.Vector2() },
  };
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec2 uCenter;
        uniform float uSweepAt;
        varying vec2 vMap;
        varying vec3 vWall;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vMap = position.xy + uCenter;
        vWall = vec3(position.z, uSweepAt, normal.z);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${HEADER}`)
      .replace("#include <color_fragment>", COLOR)
      .replace("#include <normal_fragment_maps>", NORMAL)
      .replace("#include <emissivemap_fragment>", GLOW);
  };
  return { material, uniforms: own };
}
