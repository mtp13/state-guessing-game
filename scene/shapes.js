import * as THREE from "../vendor/three.module.min.js";

export const DEPTH = 9;

export function parsePath(d) {
  const polygons = [];
  let points = [];
  let x = 0;
  let y = 0;
  let start = [0, 0];
  const close = () => {
    if (points.length > 2) polygons.push(points);
    points = [];
  };
  const add = () => {
    const last = points[points.length - 1];
    if (!last || Math.hypot(last[0] - x, last[1] - y) > 0.01) {
      points.push([x, y]);
    }
  };
  for (const [, command, rest] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    const numbers = (rest.match(/-?(?:\d+\.?\d*|\.\d+)/g) || []).map(Number);
    const relative = command === command.toLowerCase();
    switch (command.toLowerCase()) {
      case "m":
      case "l":
        for (let i = 0; i < numbers.length; i += 2) {
          x = numbers[i] + (relative ? x : 0);
          y = numbers[i + 1] + (relative ? y : 0);
          if (command.toLowerCase() === "m" && i === 0) {
            close();
            start = [x, y];
          }
          add();
        }
        break;
      case "h":
        for (const n of numbers) {
          x = n + (relative ? x : 0);
          add();
        }
        break;
      case "v":
        for (const n of numbers) {
          y = n + (relative ? y : 0);
          add();
        }
        break;
      case "z":
        close();
        [x, y] = start;
        break;
      default:
        throw new Error(`Unsupported path command: ${command}`);
    }
  }
  close();
  return polygons.map((polygon) => {
    const [first, last] = [polygon[0], polygon[polygon.length - 1]];
    return Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.01
      ? polygon.slice(0, -1)
      : polygon;
  });
}

export function circle(x, y, radius) {
  return Array.from({ length: 48 }, (_, i) => {
    const a = (i / 48) * Math.PI * 2;
    return [x + Math.cos(a) * radius, y + Math.sin(a) * radius];
  });
}

export function buildPiece(polygons) {
  const outlines = polygons.map((polygon) => {
    const points = polygon.map(([x, y]) => new THREE.Vector2(x, -y));
    return THREE.ShapeUtils.isClockWise(points) ? points.reverse() : points;
  });
  const box = new THREE.Box2().setFromPoints(outlines.flat());
  const center = box.getCenter(new THREE.Vector2());
  const positions = [];
  const normals = [];
  const index = [];

  for (const outline of outlines) {
    const top = positions.length / 3;
    for (const p of outline) {
      positions.push(p.x - center.x, p.y - center.y, 0);
      normals.push(0, 0, 1);
    }
    for (const face of THREE.ShapeUtils.triangulateShape(outline, [])) {
      index.push(...face.map((i) => top + i));
    }
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length];
      const length = a.distanceTo(b);
      const nx = (b.y - a.y) / length;
      const ny = (a.x - b.x) / length;
      const k = positions.length / 3;
      for (const [p, z] of [
        [a, 0],
        [b, 0],
        [a, -DEPTH * 2],
        [b, -DEPTH * 2],
      ]) {
        positions.push(p.x - center.x, p.y - center.y, z);
        normals.push(nx, ny, 0);
      }
      index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(index);
  const size = box.getSize(new THREE.Vector2());
  return { geometry, center, outlines, size: Math.max(size.x, size.y) };
}
