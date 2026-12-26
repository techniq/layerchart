import { describe, expect, it } from 'vitest';
import {
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { groundPixel, groundTexture, groundView, setLineTile, widenLines } from './drapes.js';

const layer = { width: 400, height: 400 };
const scale = { k: 1, b: 0 };

/** A camera 1000 units from the middle of the ground, tipped `tilt` degrees from overhead */
function cameraAt(tilt: number) {
  const camera = new PerspectiveCamera(40, 1, 1, 10000);
  const angle = (tilt * Math.PI) / 180;
  camera.position.set(0, 1000 * Math.cos(angle), 1000 * Math.sin(angle));
  if (!tilt) camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}
const viewAt = (tilt: number) => groundView(cameraAt(tilt), layer, new Vector3(), scale, 1000);

describe('groundPixel', () => {
  // A pixel facing the camera there, 1000 units away
  const facing = (2 * 1000 * Math.tan((20 * Math.PI) / 180)) / 400;

  it('is as wide every way from overhead, and wider for a line across ground slanting away', () => {
    const [x, z] = groundPixel(viewAt(0), 0, 0, 0);
    expect(x).toBeCloseTo(facing);
    expect(z).toBeCloseTo(facing);
    // Tipped 60°, a line across the view is half as tall for its width; one into it, as wide
    const tipped = groundPixel(viewAt(60), 0, 0, 0);
    expect(tipped[0]).toBeCloseTo(2 * facing);
    expect(tipped[1]).toBeCloseTo(facing);
  });

  it('grows with distance', () => {
    const view = viewAt(60);
    expect(groundPixel(view, 0, 0, -500)[1]).toBeGreaterThan(groundPixel(view, 0, 0, 500)[1] * 1.5);
  });
});

describe('widenLines', () => {
  /** How many units of the ground a line 6 pixels wide on screen covers, drawn into a tile of it */
  function drawnWidth(tilt: number, along: 'x' | 'z', slope = 0) {
    const pixels = 512;
    const size = 400;
    const n = 4;
    const renderer = new WebGLRenderer({ alpha: true });
    renderer.setSize(pixels, pixels, false);
    const target = new WebGLRenderTarget(pixels, pixels, { depthBuffer: false });
    const material = new LineMaterial({ color: 0xffffff, linewidth: 6, transparent: true });
    const ends = along === 'x' ? [-300, 0, 0, 300, 0, 0] : [0, 0, -300, 0, 0, 300];
    const content = new Scene().add(
      new Group().add(new LineSegments2(new LineSegmentsGeometry().setPositions(ends), material))
    );
    expect(widenLines(content)).toEqual([material]);

    // Ground rising `slope` as it goes away (north, up the image)
    const heights = new Float32Array((n + 1) ** 2);
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) heights[j * (n + 1) + i] = slope * size * (0.5 - j / n);
    const texture = groundTexture(heights, n, size, size);
    const [min, max] = [new Vector3(-200, 0, -200), new Vector3(200, 0, 200)];
    setLineTile(viewAt(tilt), { min, max, heights, n, texture, pixel: size / pixels });

    const above = new OrthographicCamera(-200, 200, 200, -200, -1000, 1000);
    above.up.set(0, 0, -1);
    above.lookAt(0, -1, 0);
    renderer.setRenderTarget(target);
    renderer.render(content, above);
    setLineTile();
    const image = new Uint8Array(4 * pixels * pixels);
    renderer.readRenderTargetPixels(target, 0, 0, pixels, pixels, image);
    renderer.dispose();
    // Across the line, through the middle
    let covered = 0;
    for (let k = 0; k < pixels; k++) {
      const [x, y] = along === 'x' ? [pixels / 2, k] : [k, pixels / 2];
      covered += image[4 * (y * pixels + x) + 3] / 255;
    }
    return (covered * size) / pixels;
  }

  it('draws lines as wide on the ground as they need to look as wide on screen', () => {
    const [across, into] = groundPixel(viewAt(60), 0, 0, 0);
    expect(drawnWidth(60, 'x') / (6 * across)).toBeCloseTo(1, 1);
    expect(drawnWidth(60, 'z') / (6 * into)).toBeCloseTo(1, 1);
  });

  it('draws one narrower on a slope facing the camera than on level ground', () => {
    // Rising as it goes away, at 60° it faces the camera: its lines as wide as from overhead,
    // and seen from above, narrower by how steep it is
    const facing = groundPixel(viewAt(0), 0, 0, 0)[0];
    const slope = Math.tan((60 * Math.PI) / 180);
    expect(drawnWidth(60, 'x', slope) / (6 * facing * Math.cos(Math.PI / 3))).toBeCloseTo(1, 1);
  });
});
