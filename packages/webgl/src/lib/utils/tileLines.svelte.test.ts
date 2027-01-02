import { describe, expect, it } from 'vitest';
import {
  LessDepth,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LINE_CAP, setLineCaps, setLinePlane, useLineCaps, useLinePlane } from './tileLines.js';

describe('line caps', () => {
  /** Whether a line 20 wide from 30 to 70 across is drawn at spots of a 100 pixel square */
  function drawn(caps: [number, number], spots: [number, number][]) {
    const renderer = new WebGLRenderer({ alpha: true });
    renderer.setSize(100, 100, false);
    const target = new WebGLRenderTarget(100, 100);
    const geometry = new LineSegmentsGeometry().setPositions([30, 50, 0, 70, 50, 0]);
    setLineCaps(geometry, new Float32Array(caps));
    const material = new LineMaterial({ color: 0xffffff, linewidth: 20 });
    useLineCaps(material);
    renderer.setRenderTarget(target);
    renderer.render(
      new Scene().add(new LineSegments2(geometry, material)),
      new OrthographicCamera(0, 100, 100, 0, -1, 1)
    );
    const pixel = new Uint8Array(4);
    const result = spots.map(([x, y]) => {
      renderer.readRenderTargetPixels(target, x, y, 1, 1, pixel);
      return pixel[3] > 0;
    });
    renderer.dispose();
    return result;
  }
  // Along its middle, just past each end, and the corners past them
  const spots: [number, number][] = [
    [50, 50],
    [23, 50],
    [76, 50],
    [21, 58],
    [78, 58],
  ];

  it('ends each segment rounded, flat, or square, each end its own', () => {
    const { round, butt, square } = LINE_CAP;
    expect(drawn([round, round], spots)).toEqual([true, true, true, false, false]);
    expect(drawn([butt, butt], spots)).toEqual([true, false, false, false, false]);
    expect(drawn([butt, round], spots)).toEqual([true, false, true, false, false]);
    expect(drawn([round, square], spots)).toEqual([true, true, true, false, true]);
  });
});

describe('useLinePlane', () => {
  /** Pixels of a road's outline (red) and its fill (green) over it, on ground tilted away */
  function road(planar: boolean, depthTest = true) {
    const renderer = new WebGLRenderer({ alpha: true });
    renderer.setSize(200, 200, false);
    const target = new WebGLRenderTarget(200, 200);
    const camera = new PerspectiveCamera(40, 1, 1, 1000);
    camera.position.set(0, 60, 100);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const plane = { value: new Vector4() };
    const scene = new Scene();
    // Bending on its way towards the camera
    const points = [
      [-20, -30],
      [-5, -10],
      [-8, 5],
      [10, 15],
      [5, 30],
    ];
    const positions = points
      .slice(1)
      .flatMap(([x, z], i) => [points[i][0], 0, points[i][1], x, 0, z]);
    [0xff0000, 0x00ff00].forEach((color, i) => {
      const material = new LineMaterial({
        color,
        linewidth: i ? 14 : 20,
        depthTest,
        depthFunc: LessDepth,
      });
      if (planar) useLinePlane(material, plane, i);
      const lines = new LineSegments2(new LineSegmentsGeometry().setPositions(positions), material);
      lines.renderOrder = i;
      scene.add(lines);
    });
    renderer.setRenderTarget(target);
    setLinePlane(plane, scene.matrixWorld, camera, renderer);
    renderer.render(scene, camera);
    const pixels = new Uint8Array(4 * 200 * 200);
    renderer.readRenderTargetPixels(target, 0, 0, 200, 200, pixels);
    renderer.dispose();
    let [red, green] = [0, 0];
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] > 128) red++;
      else if (pixels[i + 1] > 128) green++;
    }
    return { red, green };
  }

  it('draws lines over those before them on ground slanting away, however they bend', () => {
    // As painted one over the other
    const painted = road(false, false);
    expect(painted.green).toBeGreaterThan(500);
    expect(road(true)).toEqual(painted);
    // (Where, as deep as their middles, the outline shows through its fill)
    expect(road(false).red).toBeGreaterThan(painted.red + 100);
  });
});
