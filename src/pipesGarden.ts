/**
 * The garden outside the house (grey-box), seen when the duck peeks out of the drain grate at the top of the
 * gutter pipe: a rainy lawn sloping down to the stream that the outfall runs into, the house wall with its
 * downpipe, and the grate itself. Cosy, never gloomy: soft grey-blue rain light, bright greens.
 *
 * Positions are Blender axes (x, y ground, z up), in units of 10 cm. `gardenHeight` is plain code so tests
 * (and the garden finale) can use it.
 */
import * as THREE from "three";
import { GRATE, STREAM } from "./pipes";

export const GARDEN = {
  /** The lawn's height by the house, where the drain grate sits. */
  lawn: GRATE.z,
  /** Where the lawn starts sloping down towards the stream, and the bank's top (x, z). */
  slopeFrom: 37,
  bankX: 55,
  bankZ: -1.4,
  /** The stream: runs north-south between these x, its bed and its water's height. */
  streamFrom: STREAM.fromX,
  streamTo: STREAM.toX,
  bed: STREAM.water - 0.6,
  water: STREAM.water,
  /** The far bank rises back to farZ by farX. */
  farX: 66,
  farZ: 0.8,
  /** The house's back wall (y) that the gutter's downpipe runs down. */
  wallY: GRATE.y + 2.4,
  /** Rainy-day air: sky colour, fog near and far (units). */
  sky: "#AFC3D2",
  /** The finale's sunny sky. */
  sunnySky: "#CFE8F8",
  fogNear: 14,
  fogFar: 75,
  /** Rain: streaks, how fast they fall (units/s), and how long each is. */
  drops: 900,
  rainSpeed: 16,
  dropLength: 0.5,
  /** Colours. */
  grass: "#7DBE5A",
  grassDark: "#5E9C45",
  mud: "#8B6B4A",
  streamColour: "#8FD8E0",
  wall: "#EDE3D0",
  downpipe: "#6F7480",
  grate: "#3A3F48",
} as const;

const smooth = (x: number, a: number, b: number) => THREE.MathUtils.smoothstep(x, a, b);

/** The ground's height (Blender z) at (x, y). */
export function gardenHeight(x: number, y: number): number {
  const G = GARDEN;
  const wobble = 0.12 * Math.sin(x * 0.45 + y * 0.3) + 0.08 * Math.sin(y * 0.7 - x * 0.2);
  if (x < G.slopeFrom) return G.lawn + (x < G.slopeFrom - 4 ? 0 : wobble * smooth(x, G.slopeFrom - 4, G.slopeFrom));
  // Steepest by the house, levelling out towards the stream, so from the grate you can see down into the valley
  const t = (x - G.slopeFrom) / (G.bankX - G.slopeFrom);
  if (x < G.bankX) return G.lawn + (G.bankZ - G.lawn) * (1 - (1 - t) ** 2) + wobble * (1 - t);
  if (x < G.streamFrom) return G.bankZ + (G.bed - G.bankZ) * smooth(x, G.bankX, G.streamFrom);
  if (x < G.streamTo) return G.bed;
  if (x < G.farX) return G.bed + (G.farZ - G.bed) * smooth(x, G.streamTo, G.farX);
  return G.farZ + 0.8 * smooth(x, G.farX, G.farX + 20) + wobble;
}

/** Builds the garden into a group (hidden until shown); `update` moves the rain. */
export function makeGarden(b: (x: number, y: number, z: number) => THREE.Vector3) {
  const G = GARDEN;
  const group = new THREE.Group();
  group.visible = false;
  const sunDir = new THREE.Vector3(0.4, 0.8, 0.3).normalize(); // three axes: soft light from high up

  // The lawn: a height field, shaded once by its slope (unlit at run time, like the pipes)
  const x0 = 24, x1 = 90, y0 = -40, y1 = 24;
  const ground = new THREE.PlaneGeometry(x1 - x0, y1 - y0, 132, 96).rotateX(-Math.PI / 2);
  const pos = ground.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + (x0 + x1) / 2, y = -pos.getZ(i) + (y0 + y1) / 2;
    const p = b(x, y, gardenHeight(x, y));
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  ground.computeVertexNormals();
  const nrm = ground.getAttribute("normal") as THREE.BufferAttribute;
  const colours = new Float32Array(pos.count * 3);
  const grass = new THREE.Color(G.grass), dark = new THREE.Color(G.grassDark), mud = new THREE.Color(G.mud), c = new THREE.Color(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = -pos.getZ(i), z = pos.getY(i);
    n.fromBufferAttribute(nrm, i);
    const patch = 0.5 + 0.5 * Math.sin(x * 1.3) * Math.sin(y * 1.1);
    c.copy(grass).lerp(dark, patch * 0.5);
    if (z < G.bankZ + 0.4) c.lerp(mud, smooth(G.bankZ + 0.4 - z, 0, 1.2)); // muddy banks down to the stream
    c.multiplyScalar(0.7 + 0.35 * Math.max(0, n.dot(sunDir)));
    colours.set([c.r, c.g, c.b], i * 3);
  }
  ground.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  group.add(new THREE.Mesh(ground, new THREE.MeshBasicMaterial({ vertexColors: true })));

  // The stream: a strip of water along its bed
  const stream = new THREE.Mesh(new THREE.PlaneGeometry(G.streamTo - G.streamFrom + 1.6, y1 - y0).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: G.streamColour }));
  stream.position.copy(b((G.streamFrom + G.streamTo) / 2, (y0 + y1) / 2, G.water));
  group.add(stream);

  // The house's back wall, with the gutter's downpipe running down it into the grate's hopper
  const wall = new THREE.Mesh(new THREE.BoxGeometry(30, 26, 0.6), new THREE.MeshBasicMaterial({ color: G.wall }));
  wall.position.copy(b(GRATE.x - 3, G.wallY + 0.3, G.lawn + 13));
  group.add(wall);
  const pipeMat = new THREE.MeshBasicMaterial({ color: G.downpipe });
  // (down the wall beside the grate, then a short shoe that spouts the rain onto it)
  const downX = GRATE.x + 1.9, downY = G.wallY - 0.5, shoeZ = G.lawn + 1.4;
  const down = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 26, 12), pipeMat);
  down.position.copy(b(downX, downY, shoeZ + 13));
  group.add(down);
  const shoeTo = b(GRATE.x + 0.5, GRATE.y + 0.6, G.lawn + 0.7), shoeFrom = b(downX, downY, shoeZ + 0.3);
  const shoe = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, shoeFrom.distanceTo(shoeTo), 12), pipeMat);
  shoe.position.copy(shoeFrom).lerp(shoeTo, 0.5);
  shoe.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), shoeTo.clone().sub(shoeFrom).normalize());
  group.add(shoe);

  // The drain grate: a dark square of bars in the lawn, with the shaft below it down to the gutter pipe
  const grate = new THREE.Group();
  const bar = new THREE.BoxGeometry(1.8, 0.08, 0.14);
  const barMat = new THREE.MeshBasicMaterial({ color: G.grate });
  for (let k = -3; k <= 3; k++) {
    const m = new THREE.Mesh(bar, barMat);
    m.position.set(0, 0, k * 0.27);
    grate.add(m);
  }
  for (const s of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(2, 0.1, 0.12), barMat);
    side.position.set(0, 0, s * 0.95);
    const end = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 2), barMat);
    end.position.set(s * 0.95, 0, 0);
    grate.add(side, end);
  }
  // (the dark drain under the bars, instead of lawn)
  const pit = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#1A2038" }));
  pit.position.y = -0.015;
  grate.add(pit);
  grate.position.copy(b(GRATE.x, GRATE.y, G.lawn + 0.02));
  group.add(grate);

  // Rain: streaks falling round the grate, looping back up when they reach the ground
  const R = { x0: GRATE.x - 8, x1: GRATE.x + 24, y0: GRATE.y - 22, y1: G.wallY, z0: G.lawn - 6, z1: G.lawn + 14 };
  const rand = (() => { let s = 11; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  const drops = Array.from({ length: G.drops }, () => ({ x: R.x0 + rand() * (R.x1 - R.x0), y: R.y0 + rand() * (R.y1 - R.y0), z: R.z0 + rand() * (R.z1 - R.z0) }));
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(G.drops * 6), 3));
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: "#E9F3FA", transparent: true, opacity: 0.85 }));
  rain.frustumCulled = false;
  group.add(rain);
  const layRain = (dt: number) => {
    const p = rainGeo.getAttribute("position") as THREE.BufferAttribute;
    drops.forEach((d, i) => {
      d.z -= G.rainSpeed * dt;
      if (d.z < R.z0) d.z += R.z1 - R.z0; // (below the lawn it's hidden anyway)
      // Blender (x, y, z) is three (x, z, -y)
      p.setXYZ(i * 2, d.x, d.z + G.dropLength, -d.y);
      p.setXYZ(i * 2 + 1, d.x - 0.05, d.z, -d.y);
    });
    p.needsUpdate = true;
  };
  layRain(0);

  return {
    group,
    /** Rain (the gutter's peek) or sunshine (the finale). */
    setRain(on: boolean) { rain.visible = on; },
    update(dt: number) { if (group.visible && rain.visible) layRain(dt); },
  };
}
