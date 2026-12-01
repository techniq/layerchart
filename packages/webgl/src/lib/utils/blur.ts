import {
  Color,
  Mesh,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type Object3D,
  type WebGLRenderer,
} from 'three';

/** The most samples each side of a pixel a blur pass takes (wider blurs space them apart) */
const TAPS = 48;

const fullscreenVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
  }
`;

/** One direction of a Gaussian blur of premultiplied colors */
const blurFragment = /* glsl */ `
  uniform sampler2D map;
  uniform vec2 step;
  uniform float sigma;
  varying vec2 vUv;
  void main() {
    float reach = 3.0 * sigma;
    float stride = max(1.0, ceil(reach / ${TAPS.toFixed(1)}));
    vec4 sum = texture2D(map, vUv);
    float total = 1.0;
    for (int i = 1; i <= ${TAPS}; i++) {
      float offset = float(i) * stride;
      if (offset > reach) break;
      float weight = exp(-0.5 * offset * offset / (sigma * sigma));
      sum += weight * (texture2D(map, vUv + step * offset) + texture2D(map, vUv - step * offset));
      total += 2.0 * weight;
    }
    gl_FragColor = sum / total;
  }
`;

const compositeVertex = /* glsl */ `
  #include <common>
  #include <clipping_planes_pars_vertex>
  void main() {
    #include <begin_vertex>
    #include <project_vertex>
    #include <clipping_planes_vertex>
  }
`;

/** Where it covers the screen, what was drawn there, blurred (premultiplied, in linear color) */
const compositeFragment = /* glsl */ `
  #include <common>
  #include <clipping_planes_pars_fragment>
  uniform sampler2D map;
  uniform vec2 resolution;
  void main() {
    #include <clipping_planes_fragment>
    vec4 color = texture2D(map, gl_FragCoord.xy / resolution);
    if (color.a <= 0.0) discard;
    gl_FragColor = vec4(color.rgb / color.a, color.a);
    #include <colorspace_fragment>
    gl_FragColor.rgb *= gl_FragColor.a;
  }
`;

/**
 * A blur of what's in a group: drawn on its own each frame (as the camera sees it, with the
 * scene's lights), blurred across then down, and shown by `composite`, a sheet where the group
 * stands in the scene, so what's drawn before it shows beneath and what's after covers it
 */
export class SceneBlur {
  /** The sheet that shows the blur, the size of the plot (and well past it, for its spread) */
  readonly composite: Mesh<PlaneGeometry, ShaderMaterial>;
  /** Its spread, in the canvas' (device) pixels */
  sigma = 5;

  readonly #targets = [new WebGLRenderTarget(1, 1), new WebGLRenderTarget(1, 1)];
  readonly #pass = new Mesh(
    new PlaneGeometry(1, 1),
    new ShaderMaterial({
      vertexShader: fullscreenVertex,
      fragmentShader: blurFragment,
      uniforms: { map: { value: null }, step: { value: new Vector2() }, sigma: { value: 5 } },
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
    })
  );
  readonly #passScene = new Scene();
  readonly #passCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly #size = new Vector2();
  readonly #clear = new Color();
  /** What's hidden while the group draws on its own, to show again */
  readonly #hidden: Object3D[] = [];

  constructor(
    /** The group blurred, hidden from the scene's own drawing */
    readonly content: Object3D
  ) {
    content.visible = false;
    this.#pass.frustumCulled = false;
    this.#passScene.add(this.#pass);
    const material = new ShaderMaterial({
      vertexShader: compositeVertex,
      fragmentShader: compositeFragment,
      uniforms: { map: { value: this.#targets[0].texture }, resolution: { value: new Vector2() } },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
    });
    // Lies on the floor (chart `x` along the scene's `x`, `y` along its `z`)
    const geometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.composite = new Mesh(geometry, material);
    this.composite.frustumCulled = false;
    this.composite.onBeforeRender = (renderer, scene, camera) =>
      this.#render(renderer, scene, camera);
  }

  /** Cover the plot of `width` × `height` chart pixels, and its spread beyond */
  fit(width: number, height: number) {
    const margin = Math.max(width, height);
    this.composite.scale.set(width + 2 * margin, 1, height + 2 * margin);
    this.composite.position.set(width / 2, 0, height / 2);
  }

  #render(renderer: WebGLRenderer, scene: Object3D, camera: Camera) {
    const [a, b] = this.#targets;
    const { width, height } = renderer.getDrawingBufferSize(this.#size);
    if (a.width !== width || a.height !== height) {
      a.setSize(width, height);
      b.setSize(width, height);
    }
    this.composite.material.uniforms.resolution.value.set(width, height);

    const target = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    const clearAlpha = renderer.getClearAlpha();
    // Shadows are drawn for the scene as a whole, not again for the group alone
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.getClearColor(this.#clear);
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);

    // The group alone (with the lights), as the camera sees it
    this.#isolate(scene);
    renderer.setRenderTarget(a);
    renderer.clear();
    renderer.render(scene, camera);
    this.#restore();

    // Blurred across, then down
    const { uniforms } = this.#pass.material;
    uniforms.sigma.value = Math.max(this.sigma, 0.01);
    uniforms.map.value = a.texture;
    uniforms.step.value.set(1 / width, 0);
    renderer.setRenderTarget(b);
    renderer.clear();
    renderer.render(this.#passScene, this.#passCamera);
    uniforms.map.value = b.texture;
    uniforms.step.value.set(0, 1 / height);
    renderer.setRenderTarget(a);
    renderer.clear();
    renderer.render(this.#passScene, this.#passCamera);

    renderer.setRenderTarget(target);
    renderer.setClearColor(this.#clear, clearAlpha);
    renderer.autoClear = autoClear;
    renderer.shadowMap.autoUpdate = shadows;
  }

  /** Hide all but the group, the groups it's in, and the scene's lights */
  #isolate(scene: Object3D) {
    this.content.visible = true;
    for (let object: Object3D = this.content; object !== scene && object.parent; ) {
      const parent: Object3D = object.parent;
      for (const sibling of parent.children) {
        if (sibling === object || !sibling.visible || (sibling as { isLight?: boolean }).isLight)
          continue;
        sibling.visible = false;
        this.#hidden.push(sibling);
      }
      object = parent;
    }
  }

  #restore() {
    for (const object of this.#hidden) object.visible = true;
    this.#hidden.length = 0;
    this.content.visible = false;
  }

  dispose() {
    for (const target of this.#targets) target.dispose();
    this.#pass.geometry.dispose();
    this.#pass.material.dispose();
    this.composite.geometry.dispose();
    this.composite.material.dispose();
  }
}
