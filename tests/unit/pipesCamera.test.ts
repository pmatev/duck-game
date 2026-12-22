import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { CHAMBER, PIPES, PipesLevel, type Part } from "../../src/pipes";
import { PIPE_CAM, PipesCamera } from "../../src/pipesCamera";

const DT = 1 / 60;
const b = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
const offset = new THREE.Vector3(7, 7, 9);

function setup(part: Part) {
  const level = new PipesLevel(new THREE.Vector2(-1, 1).normalize(), { part });
  const landing = level.pipes[0].at(level.landAt);
  const water = landing.pos.z - (PIPES.radius - PIPES.depth);
  const camera = new PipesCamera(level, b, { offset, shaft: { top: water + PIPES.fallFrom, water, downstream: landing.tangent }, aspect: 16 / 9 });
  camera.update(0);
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) { level.step(DT); camera.update(DT); } };
  return { level, camera, run };
}

describe("the pipes' mixed camera", () => {
  it("looks down the shaft on the falling duck, then blends to the chase behind it", () => {
    const { level, camera } = setup("ride");
    expect(camera.kind).toBe("drop");
    expect(camera.cam.getWorldDirection(new THREE.Vector3()).y).toBeCloseTo(-1, 5);
    while (level.mode === "fall") { level.step(DT); camera.update(DT); }
    expect(camera.kind).toBe("chase");
    expect(camera.blend).toBeGreaterThan(0);
    expect(camera.blend).toBeLessThan(1);
    for (let i = 0; i < PIPE_CAM.blend * 60 + 1; i++) { level.step(DT); camera.update(DT); }
    expect(camera.blend).toBe(1);
  });

  it("holds the bath's fixed angle over the chamber, through its own lens", () => {
    const { level, camera, run } = setup("hub");
    level.place("chamber", 33, 0);
    run(2);
    expect(camera.kind).toBe("fixed");
    expect(camera.cam.fov).toBe(PIPE_CAM.fixedFov);
    const target = camera.cam.position.clone().sub(offset);
    expect(target.y).toBeCloseTo(CHAMBER.z + level.flood, 5);
    expect(Math.hypot(target.x - level.chamberSim.pos.x, -target.z - level.chamberSim.pos.y)).toBeLessThan(1.5);
  });

  it("cuts, rather than blends, out of the drain grate and into the garden", () => {
    const { level, camera, run } = setup("hub");
    level.place("gutter", 0.01, 0, -3);
    run(DT);
    expect([camera.kind, camera.blend]).toEqual(["peek", 1]);
    level.place("outfall", level.pipes[level.pipeIndex("outfall")].length - 0.05, 0, 3);
    while (level.mode !== "daylight") run(DT);
    expect([camera.kind, camera.blend]).toEqual(["garden", 1]);
  });
});
