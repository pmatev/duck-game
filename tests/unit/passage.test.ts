import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { Passage } from "../../src/passage";

/** Just enough of a page: a window that passes events on, and an address. */
let page: EventTarget, address: { search: string; reload: ReturnType<typeof vi.fn<() => void>> };

beforeEach(() => {
  page = new EventTarget();
  address = { search: "?test&level=garden&from=kitchen", reload: vi.fn<() => void>() };
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  vi.stubGlobal("location", address);
});
afterEach(() => vi.unstubAllGlobals());

const enter = (query: string) => new Passage(new THREE.Scene(), new URLSearchParams(query), { here: "garden", from: "kitchen", to: "slide", fadeIn: 0.5 });
const back = (persisted: boolean) => page.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));

describe("Passage", () => {
  it("opens in the light only when it's reached from the level before", () => {
    expect(enter("level=garden&from=kitchen").light.show).toBe(1);
    expect(enter("level=garden").light.show).toBe(0);
    expect(enter("level=garden&from=pool").light.show).toBe(0);
  });

  it("fades in over its time, a slow frame counting as a short one, and out as far as it's told", () => {
    const p = enter("from=kitchen");
    p.update(1, 0);
    expect(p.light.show).toBeCloseTo(0.9);
    for (let i = 0; i < 40; i++) p.update(1 / 60, 0);
    expect(p.light.show).toBe(0);
    p.update(1 / 60, 0.4);
    expect(p.light.show).toBeCloseTo(0.4);
  });

  it("stays light on the way to another go at the level, however long the page takes", () => {
    const p = enter("level=garden");
    p.to("?level=garden&slide=7");
    for (let i = 0; i < 300; i++) p.update(1 / 60, 0);
    expect(p.light.show).toBe(1);
    expect(address.search).toBe("?level=garden&slide=7");
    p.leave();
    expect(address.search).toBe("?level=garden&slide=7");
  });

  it("goes on to the next level once, keeping the rest of the address", () => {
    const p = enter("from=kitchen");
    p.leave();
    expect(p.leaving).toBe(true);
    expect(new URLSearchParams(address.search).toString()).toBe("test=&level=slide&from=garden");
    address.search = "loading";
    p.leave();
    expect(address.search).toBe("loading");
  });

  it("starts the level again if the browser's Back button brings the page back as it was left", () => {
    const p = enter("from=kitchen");
    back(true);
    expect(address.reload, "never left").not.toHaveBeenCalled();
    p.leave();
    back(false);
    expect(address.reload, "a fresh page").not.toHaveBeenCalled();
    back(true);
    expect(address.reload).toHaveBeenCalledTimes(1);
  });
});
