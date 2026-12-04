import { clsx } from 'clsx';
import type { ClassValue, HTMLAttributes, SVGAttributes } from 'svelte/elements';

type ExtractObjectType<T> = T extends object ? (T extends Function ? never : T) : never;
type WithClass<T> = T & { class?: string };
type DefaultProps = WithClass<{ [key: string]: any }>;

// type guard to narrow props to an object with optional class
// for extractLayerProps
function isObjectWithClass(val: any): val is { class?: string } {
  return typeof val === 'object' && val !== null && typeof val !== 'function';
}

/**
 * Pulls out the props from an arbitrary object/function/boolean and appends
 * a class name to its class property to identify the layer for CSS targeting.
 *
 * @param props The props to be extracted, can be an object, function or any other type
 * @param className The class name to be applied to the layer for targeting styling (e.g. 'lc-layer')
 * @param extraClasses Additional classes to be applied to the layer if they don't exist in the props already
 * @returns a typed spreadable object with props for the layer
 */
export function extractLayerProps<T>(
  props: T,
  className: string,
  ...extraClasses: ClassValue[]
): WithClass<ExtractObjectType<T> extends never ? DefaultProps : ExtractObjectType<T>> {
  if (isObjectWithClass(props)) {
    return {
      ...props,
      class: clsx(className, ...extraClasses, props.class),
    } as WithClass<ExtractObjectType<T>>;
  }

  return {
    class: clsx(className, ...extraClasses),
  } as WithClass<ExtractObjectType<T> extends never ? DefaultProps : ExtractObjectType<T>>;
}

type AttributeName = Extract<keyof HTMLAttributes<any> | keyof SVGAttributes<any>, string>;

/**
 * Attribute names without a hyphen that `elementAttributes` passes through. Typed against
 * `svelte/elements`, so a misspelled or unknown name fails to compile.
 */
const plainAttributes: ReadonlySet<string> = new Set<AttributeName>([
  // Global
  'id',
  'class',
  'style',
  'title',
  'role',
  'tabindex',
  'hidden',
  'lang',
  'dir',
  'slot',
  'part',
  'inert',
  'draggable',
  'translate',
  'popover',
  'autofocus',
  'contenteditable',
  'spellcheck',
  'accesskey',
  'inputmode',
  'enterkeyhint',
  'autocapitalize',
  'itemid',
  'itemprop',
  'itemref',
  'itemscope',
  'itemtype',
  // SVG presentation
  'fill',
  'stroke',
  'opacity',
  'transform',
  'filter',
  'mask',
  'cursor',
  'display',
  'visibility',
  'overflow',
  'color',
  'direction',
  // SVG, camelCase
  'clipPathUnits',
  'filterUnits',
  'gradientTransform',
  'gradientUnits',
  'lengthAdjust',
  'markerHeight',
  'markerUnits',
  'markerWidth',
  'maskContentUnits',
  'maskUnits',
  'pathLength',
  'patternContentUnits',
  'patternTransform',
  'patternUnits',
  'preserveAspectRatio',
  'primitiveUnits',
  'refX',
  'refY',
  'spreadMethod',
  'systemLanguage',
  'textLength',
  'viewBox',
]);

/**
 * Whether `key` names an element attribute rather than a component option: hyphenated names
 * (`data-*`, `aria-*`, `stroke-width`), DOM event handlers (`onclick`), and the global and SVG
 * attributes above. Options are camelCase or plain words, so they're left out without listing them.
 */
export function isAttribute(key: string) {
  return key.includes('-') || /^on[a-z]+$/.test(key) || plainAttributes.has(key);
}

/**
 * The attributes among a component's props, to spread onto the element it renders without its
 * options (`data`, accessors, layout settings…). Symbol keys (`{@attach}` attachments) are kept.
 */
export function elementAttributes(props: Record<string, unknown>): Record<string, unknown> {
  const source = props as Record<PropertyKey, unknown>;
  const attributes: Record<PropertyKey, unknown> = {};
  // One `ownKeys` call, rather than `for…in`'s descriptor lookup per key, since `props` is often a
  // `$props()` proxy
  for (const key of Reflect.ownKeys(source)) {
    if (typeof key === 'symbol' || isAttribute(key)) attributes[key] = source[key];
  }
  return attributes;
}
