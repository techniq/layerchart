/**
 * `$app/server` for capturing examples in Node: remote functions run in-process, and `fetch` reads
 * the docs' `static` directory, as the docs server would serve it.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const STATIC = new URL('../../../static/', import.meta.url);
/** Remote data (ex. topologies from jsDelivr) is fetched once and kept here */
const CACHE = new URL('../../../node_modules/.cache/visual-node/', import.meta.url);

type Schema = { parse(value: unknown): unknown };
type Fn = (arg?: any) => any;

function remote(schemaOrFn: Schema | Fn | 'unchecked', maybeFn?: Fn) {
	const fn = (typeof schemaOrFn === 'function' ? schemaOrFn : maybeFn) as Fn;
	const schema = typeof schemaOrFn === 'object' ? schemaOrFn : undefined;
	const cache = new Map<string, Promise<unknown>>();
	return (arg?: unknown) => {
		const key = JSON.stringify(arg ?? null);
		let result = cache.get(key);
		if (!result) {
			result = Promise.resolve().then(() => fn(schema ? schema.parse(arg) : arg));
			cache.set(key, result);
		}
		return result;
	};
}

export const prerender = remote;
export const query = remote;
export const command = remote;

async function localFetch(input: string | URL): Promise<Response> {
	const url = String(input);
	if (url.startsWith('/'))
		return new Response(await readFile(new URL(`.${url.split('?')[0]}`, STATIC)));
	const file = new URL(createHash('sha1').update(url).digest('hex'), CACHE);
	try {
		return new Response(await readFile(file));
	} catch {
		const response = await fetch(url);
		if (!response.ok) throw new Error(`${response.status} fetching ${url}`);
		const body = Buffer.from(await response.arrayBuffer());
		await mkdir(CACHE, { recursive: true });
		await writeFile(file, body);
		return new Response(body);
	}
}

export function getRequestEvent() {
	return { fetch: localFetch, url: new URL('http://localhost/') };
}
