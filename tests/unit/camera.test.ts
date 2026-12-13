import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { FOLLOW, FollowCam } from "../../src/camera";

const v = (x: number, y: number) => new THREE.Vector2(x, y);
const run = (cam: FollowCam, seconds: number, pos: (t: number) => THREE.Vector2, vel = v(0, 0)) => {
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) cam.update(1 / 60, pos(i / 60), vel);
};

describe("FollowCam", () => {
  it("starts on the duck", () => {
    const cam = new FollowCam(v(1, 2));
    expect(cam.state()).toEqual({ focusX: 1, focusY: 2, leadX: 0, leadY: 0 });
  });

  it("ignores small moves inside the dead zone", () => {
    const cam = new FollowCam(v(0, 0));
    run(cam, 3, () => v(FOLLOW.deadZone * 0.9, 0));
    expect(cam.focus.x).toBe(0);
    expect(cam.focus.y).toBe(0);
  });

  it("catches up with a duck that has moved away, stopping at the dead zone edge", () => {
    const cam = new FollowCam(v(0, 0));
    run(cam, 5, () => v(3, 0));
    expect(cam.focus.x).toBeCloseTo(3 - FOLLOW.deadZone, 3);
    expect(cam.focus.y).toBeCloseTo(0, 6);
  });

  it("eases rather than snapping", () => {
    const cam = new FollowCam(v(0, 0));
    cam.update(1 / 60, v(3, 0), v(0, 0));
    expect(cam.focus.x).toBeGreaterThan(0);
    expect(cam.focus.x).toBeLessThan(0.2);
  });

  it("looks ahead in the direction of travel, capped", () => {
    const cam = new FollowCam(v(0, 0));
    run(cam, 5, (t) => v(2 * t, 0), v(2, 0));
    expect(cam.lead.x).toBeCloseTo(Math.min(2 * FOLLOW.leadTime, FOLLOW.maxLead), 3);
    run(cam, 5, () => v(10, 0), v(100, 0));
    expect(cam.lead.length()).toBeLessThanOrEqual(FOLLOW.maxLead + 1e-9);
    // Keeps the moving duck near the middle of the frame
    expect(Math.abs(cam.focus.x - 10)).toBeLessThan(FOLLOW.maxLead + FOLLOW.deadZone);
  });

  it("looks further ahead when asked (surfing)", () => {
    const cam = new FollowCam(v(0, 0));
    for (let i = 1; i <= 300; i++) cam.update(1 / 60, v((3 * i) / 60, 0), v(3, 0), 1.6);
    expect(cam.lead.x).toBeGreaterThan(FOLLOW.maxLead * 1.5);
    expect(cam.lead.x).toBeLessThanOrEqual(FOLLOW.maxLead * 1.6 + 1e-9);
  });

  it("lets the look-ahead fade once the duck stops", () => {
    const cam = new FollowCam(v(0, 0));
    run(cam, 2, (t) => v(2 * t, 0), v(2, 0));
    run(cam, 4, () => v(4, 0));
    expect(cam.lead.length()).toBeLessThan(0.01);
  });

  it("snap() jumps straight to a new spot", () => {
    const cam = new FollowCam(v(0, 0));
    run(cam, 1, () => v(2, 0), v(2, 0));
    cam.snap(v(-1, 5));
    expect(cam.state()).toEqual({ focusX: -1, focusY: 5, leadX: 0, leadY: 0 });
  });

  it("ignores zero, negative or broken time steps", () => {
    const cam = new FollowCam(v(0, 0));
    for (const dt of [0, -1, NaN]) cam.update(dt, v(5, 5), v(5, 5));
    expect(cam.state()).toEqual({ focusX: 0, focusY: 0, leadX: 0, leadY: 0 });
  });
});
