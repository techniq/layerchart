/**
 * `node --import @layerchart/custom-renderer/register app.js`: compile Svelte components on import
 * with this package's SVG renderer.  See `register()` in `node.ts` for options.
 */
import { register } from './node.ts';

register();
