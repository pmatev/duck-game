/**
 * The bright kitchen light between the pipe ride and the kitchen: the picture fades out to it as the duck nears the
 * sink's plughole, and the kitchen fades in from it. It is the page's own background colour (index.html), which shows
 * while the kitchen loads, so the whole change is one flash of light.
 */
import * as THREE from "three";

const LIGHT = "#F0E2CF";

export class Whiteout {
  private readonly material = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(LIGHT) }, uShow: { value: 0 } },
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }", // (over the whole screen, wherever the camera is)
    fragmentShader: "uniform vec3 uColor; uniform float uShow; void main() { gl_FragColor = vec4(uColor, uShow);\n#include <colorspace_fragment>\n}",
    transparent: true, depthTest: false, depthWrite: false,
  });
  private readonly sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);

  constructor(scene: THREE.Scene, show = 0) {
    this.sheet.frustumCulled = false;
    this.sheet.renderOrder = 1000;
    scene.add(this.sheet);
    this.show = show;
  }

  /** How much of the picture it covers (0..1). */
  get show(): number { return this.material.uniforms.uShow.value; }
  set show(k: number) {
    this.material.uniforms.uShow.value = THREE.MathUtils.clamp(k, 0, 1);
    this.sheet.visible = k > 0;
  }
}
