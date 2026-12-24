import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { PIPES, PipesLevel } from "../../src/pipes";
import { PIPE_CAM, PipesCamera } from "../../src/pipesCamera";

const DT = 1 / 60;
const b = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

function setup() {
  const level = new PipesLevel();
  const landing = level.pipes[0].at(level.landAt);
  const water = landing.pos.z - (PIPES.radius - PIPES.depth);
  const camera = new PipesCamera(level, b, { shaft: { top: water + PIPES.fallFrom, water, downstream: landing.tangent }, aspect: 16 / 9 });
  camera.update(0);
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) { level.step(DT); camera.update(DT); } };
  return { level, camera, run };
}

describe("the pipe ride's camera", () => {
  it("looks down the shaft on the falling duck, then blends to the chase behind it", () => {
    const { level, camera } = setup();
    expect(camera.kind).toBe("drop");
    expect(camera.cam.getWorldDirection(new THREE.Vector3()).y).toBeCloseTo(-1, 5);
    while (level.mode === "fall") { level.step(DT); camera.update(DT); }
    expect(camera.kind).toBe("chase");
    expect(camera.blend).toBeGreaterThan(0);
    expect(camera.blend).toBeLessThan(1);
    for (let i = 0; i < PIPE_CAM.blend * 60 + 1; i++) { level.step(DT); camera.update(DT); }
    expect(camera.blend).toBe(1);
  });

  it("stays inside the pipe behind the duck all the way up the spiral, with the picture never flipping over", () => {
    const { level, camera, run } = setup();
    level.place("spiral", 6);
    level.keyDown("ArrowUp");
    run(0.5);
    const spiral = level.current, up = new THREE.Vector3(), was = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.cam.quaternion);
    while (!level.rideOver) {
      run(DT);
      const at = camera.cam.position, here = new THREE.Vector3(at.x, -at.z, at.y);
      expect(Math.min(...spiral.samples.map((q) => q.pos.distanceTo(here)))).toBeLessThan(PIPES.radius);
      up.set(0, 1, 0).applyQuaternion(camera.cam.quaternion);
      expect(up.dot(was), "turns smoothly").toBeGreaterThan(0.98);
      was.copy(up);
    }
  });
});
