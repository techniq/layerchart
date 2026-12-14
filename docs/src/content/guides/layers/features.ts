export const graphics = [
	{
		feature: 'line',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: true
		},
		webgl: {
			support: true
		}
	},
	{
		feature: 'rectangle',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: true
		},
		webgl: {
			support: true
		}
	},
	{
		feature: 'circle',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: true
		},
		webgl: {
			support: true
		}
	},
	{
		feature: 'ellipse',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: true
		},
		webgl: {
			support: true
		}
	},
	{
		feature: 'path',
		html: {
			support: false
		},
		svg: {
			support: true
		},
		canvas: {
			support: true
		},
		webgl: {
			support: true,
			note: 'Path data lies on the floor, filled and outlined (ex. Trail, Violin, Density, Ribbon), with markers'
		}
	},
	{
		feature: 'text',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: true
		},
		webgl: {
			support: true
		}
	},
	{
		feature: 'image',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: true
		},
		webgl: {
			support: true,
			note: 'Only from servers sending CORS headers (drawn from a texture)',
			link: 'https://developer.mozilla.org/en-US/docs/Web/HTML/How_to/CORS_enabled_image'
		}
	},
	{
		feature: 'blur',
		html: {
			support: false
		},
		svg: {
			support: true,
			note: '<feGaussianBlur>'
		},
		canvas: {
			support: true,
			note: 'ctx.filter'
		},
		webgl: {
			support: true,
			note: 'Drawn offscreen and blurred'
		}
	}
];

export const styles = [
	{
		feature: 'hover styling',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: false,
			note: 'LayerChart provides pointer events via a "hit canvas", but no hover: styling is provided out of the box'
		},
		webgl: {
			support: false
		}
	},
	{
		feature: 'CSS pseudo (first-child, etc)',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: false
		},
		webgl: {
			support: false
		}
	},
	{
		feature: 'path/point markers',
		html: {
			support: false
		},
		svg: {
			support: true,
			link: 'https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/marker'
		},
		canvas: {
			support: false
		},
		webgl: {
			support: true,
			note: "LayerChart's marker shapes (arrow, triangle, circle, dot, square, ...), lying on the floor; not custom snippets"
		}
	},
	{
		feature: 'clipping',
		html: {
			support: true,
			note: 'clip-path: ...',
			link: 'https://developer.mozilla.org/en-US/docs/Web/CSS/clip-path'
		},
		svg: {
			support: true,
			note: '<clipPath>',
			link: 'https://developer.mozilla.org/en-US/docs/Web/SVG/Element/clipPath'
		},
		canvas: {
			support: true,
			note: 'ctx.clip()',
			link: 'https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/clip'
		},
		webgl: {
			support: true,
			note: 'Planes for rectangles, a mask for other shapes'
		}
	},
	{
		feature: 'inset borders',
		html: {
			support: true
		},
		svg: {
			support: false,
			note: 'Workaround via <clipPath> and 2x stroke',
			link: 'https://svelte.dev/playground/00fdbf89041340fe9e57c4e83b87ff2a?version=5.25.8'
		},
		canvas: {
			support: false,
			note: 'Workaround via ctx.clip() and 2x stroke',
			link: 'https://stackoverflow.com/questions/36615592/canvas-inner-stroke'
		},
		webgl: {
			support: false
		}
	},
	{
		feature: 'stroke / border / outline',
		html: {
			support: true,
			note: `
        border: inside
        outline: outside
      `
		},
		svg: {
			support: false,
			note: 'stroke: along (1/2 in/out)'
		},
		canvas: {
			support: false,
			note: 'stroke: along (1/2 in/out)'
		},
		webgl: {
			support: true,
			note: 'Outlines of bars, rects, circles, and shapes, and lines a CSS pixel wide, dashed with dashArray'
		}
	},
	{
		feature: 'Transitions (`in:`, `out:`)',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: false
		},
		webgl: {
			support: false,
			note: 'motion (tweens and springs) works'
		}
	}
] as const;

export const text = [
	{
		feature: 'multiline wrapping',
		html: {
			support: true
		},
		svg: {
			support: false
		},
		canvas: {
			support: false
		},
		webgl: {
			support: true,
			note: 'Labels lying on the surface wrap to width'
		}
	},
	{
		feature: 'truncation',
		html: {
			support: true
		},
		svg: {
			support: false
		},
		canvas: {
			support: false
		},
		webgl: {
			support: true
		}
	},
	{
		feature: 'text path',
		html: {
			support: false
		},
		svg: {
			support: true
		},
		canvas: {
			support: true,
			note: 'Laid letter by letter, as Svg lays it'
		},
		webgl: {
			support: true,
			note: "Straight, turned the way the path runs at its offset (GeoTileLabels' line names bend letter by letter)"
		}
	},
	{
		feature: 'selectable / copyable',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: false
		},
		webgl: {
			support: false
		}
	},
	{
		feature: 'background',
		html: {
			support: true
		},
		svg: {
			support: false,
			note: 'Hacky way with <filter> but no padding, gradient, etc',
			link: 'https://svelte.dev/playground/6713b04bc8274b6dbf6b7487fdd80404?version=5.28.2'
		},
		canvas: {
			support: false
		},
		webgl: {
			support: false
		}
	}
] as const;

export const gradient = [
	{
		feature: 'linear gradient',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: true
		},
		webgl: {
			support: true
		}
	},
	{
		feature: 'radial gradient',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: true
		},
		webgl: {
			support: false,
			note: 'Requires custom shader implementation',
			link: 'https://stackoverflow.com/questions/47376499/creating-a-gradient-color-in-fragment-shader/47379071#47379071'
		}
	},
	{
		feature: 'conic gradient',
		html: {
			support: true
		},
		svg: {
			support: false
		},
		canvas: {
			support: true
		},
		webgl: {
			support: false,
			note: 'Requires custom shader implementation',
			link: 'https://stackoverflow.com/questions/47376499/creating-a-gradient-color-in-fragment-shader/47379071#47379071'
		}
	}
];

export const other = [
	{
		feature: 'Extend past bounds',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: false
		},
		webgl: {
			support: false,
			note: "Drawn within its canvas: tick labels at the plot's edge can be clipped"
		}
	},
	{
		feature: 'Performance optimized',
		html: {
			support: false
		},
		svg: {
			support: false
		},
		canvas: {
			support: true
		},
		webgl: {
			support: true
		}
	},
	{
		feature: 'Server-side rendered (SSR)',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: false,
			note: 'Draws once hydrated'
		},
		webgl: {
			support: false,
			note: 'Draws once hydrated'
		}
	},
	{
		feature: 'Accessible (screen readers)',
		html: {
			support: true
		},
		svg: {
			support: true
		},
		canvas: {
			support: false
		},
		webgl: {
			support: false
		}
	},
	{
		feature: 'True 3D (perspective, lighting, shadows)',
		html: {
			support: false
		},
		svg: {
			support: false,
			note: 'Faux 3D with isometric'
		},
		canvas: {
			support: false,
			note: 'Faux 3D with isometric'
		},
		webgl: {
			support: true
		}
	},
	{
		feature: 'Marks can contain children',
		html: {
			support: true,
			note: '<Rect>Example content</Rect>'
		},
		svg: {
			support: false
		},
		canvas: {
			support: false
		},
		webgl: {
			support: true,
			note: 'Inside a Group'
		}
	}
];
