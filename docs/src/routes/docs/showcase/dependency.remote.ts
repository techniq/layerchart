import { prerender } from '$app/server';
import { env } from '$env/dynamic/private';

const POPULAR_STAR_THRESHOLD = 100;
const OTHER_STAR_THRESHOLD = 10;

/** Repos found by the code search that should not be listed */
const EXCLUDED_REPOS = new Set([
	'techniq/layerchart',
	'techniq/github-analysis',
	'techniq/strava-analysis'
]);

export type Dependent = {
	name?: string;
	reponame?: string;
	owner?: string;
	description: string;
	repourl?: string;
	homepageurl?: string;
	stars?: number;
	/** Social share (og:image) screenshot, saved under `static/images/showcase/`, or a live share image URL */
	image?: string;
	/** Where the image links, when it shows a page other than the home page */
	imageHref?: string;
};

/**
 * A repo's homepage is free text on GitHub (e.g. `example.com`). Without a scheme it renders as a
 * relative link, which the prerenderer follows and fails the build on.
 */
function absoluteUrl(url: string | null) {
	if (!url) return undefined;
	return URL.canParse(url) ? url : `https://${url}`;
}

export const getDependents = prerender(async () => {
	const featuredSites: Dependent[] = [
		{
			name: 'SportChart',
			description: 'Scores, standings, rankings and stats across pro and college sports',
			homepageurl: 'https://www.sportchart.dev/',
			// Chiefs at Bills, Nov 27 2026: a finished game, so the image does not change
			image: 'https://www.sportchart.dev/og/football/nfl/games/401873082',
			imageHref: 'https://www.sportchart.dev/football/nfl/games/401873082'
		},
		{
			name: 'StockChart',
			description: 'Stocks, world markets and crypto, and congressional trades',
			homepageurl: 'https://stockchart.dev/',
			// NVDA's latest session, redrawn each trading day
			image: 'https://stockchart.dev/og/s/NVDA',
			imageHref: 'https://stockchart.dev/s/NVDA'
		},
		{
			name: 'npmchart',
			description: 'Download trends, releases, and repository activity for any npm package',
			homepageurl: 'https://www.npmchart.com/',
			// LayerChart's weekly downloads, redrawn as they're counted
			image: 'https://www.npmchart.com/og/p/layerchart',
			imageHref: 'https://www.npmchart.com/p/layerchart'
		},
		{
			name: 'Zipline AI',
			description: 'Features, context and embeddings for real-time AI/ML',
			repourl: 'https://github.com/zipline-ai',
			homepageurl: 'https://zipline.ai/',
			image: '/images/showcase/zipline.webp'
		},
		{
			name: 'Sandraviz',
			description: 'Research reports reimagined as interactive web experiences',
			homepageurl: 'https://www.sandraviz.com/reports',
			image: '/images/showcase/sandraviz.webp'
		}
	];

	const supporterSites: Dependent[] = [
		// could this be automated? pull sponsers, check dependents by owner === sponser, and add them here?
		{
			name: 'shadcn-svelte',
			description: 'shadcn/ui, but for Svelte.',
			repourl: 'https://github.com/huntabyte/shadcn-svelte',
			homepageurl: 'https://shadcn-svelte.com/',
			image: '/images/showcase/shadcn-svelte.webp'
		},
		{
			name: 'Kimbia',
			description: 'Your training journal for running, trail, cycling, and hiking',
			homepageurl: 'https://kimbia.app/',
			image: '/images/showcase/kimbia.webp'
		}
	];

	// These do not have a GH repo, but will be promoted by adding to the top of popular sites.
	const highlightedSites: Dependent[] = [
		{
			name: 'RetireNumber',
			description: 'Get a second opinion on your retirement number.',
			homepageurl: 'https://retirenumber.com/'
		},
		{
			name: 'PowerOutage.com',
			description: 'Tracks, records, and aggregates power outage data across the World',
			homepageurl: 'https://poweroutage.com/'
		},
		{
			name: 'IOM UN Migration: Ukraine Regional Response',
			description: 'Needs, Intentions, and Border Crossings',
			homepageurl:
				'https://dtm.iom.int/online-interactive-resources/ukraine-regional-response-dashboard/index.html'
		},
		{
			name: 'Loyola Chicago: Center for Criminal Justice',
			description: 'The First Year of the Pretrial Fairness Act',
			homepageurl: 'https://pfa-1yr.loyolaccj.org/'
		},
		{
			name: 'ftop',
			description: 'Comperative performance metrics for Fortnite islands',
			homepageurl: 'https://ftop.app/'
		},
		{
			name: 'Nocturne',
			description: 'A next-generation platform for diabetes management',
			homepageurl: 'https://nocturne.app/'
		}
	];

	const githubHeaders: Record<string, string> = {
		Accept: 'application/vnd.github.v3+json',
		'User-Agent': 'LayerChart docs'
	};

	if (env.GITHUB_API_TOKEN) {
		const prefix = env.GITHUB_API_TOKEN.startsWith('ghp_') ? 'token' : 'Bearer';
		githubHeaders['Authorization'] = `${prefix} ${env.GITHUB_API_TOKEN}`;
	}

	const totalStart = performance.now();

	// Step 1: Find repos with "layerchart" in package.json via code search
	// NOTE: Code search API has a strict rate limit, so pages are fetched sequentially
	const repoSet = new Set<string>();
	let page = 1;
	const perPage = 100;

	const step1Start = performance.now();
	while (true) {
		const searchUrl = `https://api.github.com/search/code?q=${encodeURIComponent('"layerchart" filename:package.json')}&per_page=${perPage}&page=${page}`;
		const res = await fetch(searchUrl, { headers: githubHeaders });

		if (!res.ok) {
			console.error(`GitHub code search failed: ${res.status} ${res.statusText}`);
			break;
		}

		const data = await res.json();
		const items = data.items ?? [];

		for (const item of items) {
			const fullName = item.repository?.full_name;
			if (fullName && !EXCLUDED_REPOS.has(fullName)) {
				repoSet.add(fullName);
			}
		}

		if (items.length < perPage || repoSet.size >= data.total_count) break;
		page++;
	}
	console.log(
		`[getDependents] Step 1 - Code search: ${((performance.now() - step1Start) / 1000).toFixed(2)}s (${repoSet.size} repos found, ${page} pages)`
	);

	// Step 2: Batch-fetch repo details via GitHub GraphQL (parallel)
	const step2Start = performance.now();
	const repos = [...repoSet];
	const batchSize = 50;

	const batchPromises = [];
	for (let i = 0; i < repos.length; i += batchSize) {
		const batch = repos.slice(i, i + batchSize);
		const fragments = batch
			.map((fullName, idx) => {
				const [owner, name] = fullName.split('/');
				return `repo${idx}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { stargazerCount description homepageUrl url owner { login } name }`;
			})
			.join('\n');

		batchPromises.push(
			fetch('https://api.github.com/graphql', {
				method: 'POST',
				headers: githubHeaders,
				body: JSON.stringify({ query: `{ ${fragments} }` })
			}).then(async (res) => {
				if (!res.ok) return [];
				const { data } = await res.json();
				if (!data) return [];
				return Object.values(data)
					.filter(Boolean)
					.map((repo: any) => ({
						owner: repo.owner.login,
						reponame: repo.name,
						description: repo.description || null,
						repourl: repo.url,
						homepageurl: absoluteUrl(repo.homepageUrl),
						stars: repo.stargazerCount
					}));
			})
		);
	}

	const batchResults = await Promise.all(batchPromises);
	const dependents: Dependent[] = batchResults.flat();

	console.log(
		`[getDependents] Step 2 - GraphQL details: ${((performance.now() - step2Start) / 1000).toFixed(2)}s (${dependents.length} repos, ${batchPromises.length} batches)`
	);

	// Step 3: Fetch stars for manually-listed sites (featured, supporters, highlighted)
	const step3Start = performance.now();
	const manualSites = [...featuredSites, ...supporterSites, ...highlightedSites];
	const githubRepoPattern = /github\.com\/([^/]+)\/([^/]+)/;
	const manualSitesWithRepos = manualSites
		.map((site) => {
			const match = site.repourl?.match(githubRepoPattern);
			return match ? { site, owner: match[1], name: match[2] } : null;
		})
		.filter(Boolean) as { site: Dependent; owner: string; name: string }[];

	if (manualSitesWithRepos.length > 0) {
		const fragments = manualSitesWithRepos
			.map(
				({ owner, name }, idx) =>
					`manual${idx}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { stargazerCount }`
			)
			.join('\n');

		try {
			const res = await fetch('https://api.github.com/graphql', {
				method: 'POST',
				headers: githubHeaders,
				body: JSON.stringify({ query: `{ ${fragments} }` })
			});
			if (res.ok) {
				const { data } = await res.json();
				if (data) {
					manualSitesWithRepos.forEach(({ site }, idx) => {
						const repo = data[`manual${idx}`];
						if (repo) {
							site.stars = repo.stargazerCount;
						}
					});
				}
			}
		} catch (e) {
			console.error('[getDependents] Failed to fetch stars for manual sites:', e);
		}
	}
	console.log(
		`[getDependents] Step 3 - Manual site stars: ${((performance.now() - step3Start) / 1000).toFixed(2)}s (${manualSitesWithRepos.length} repos)`
	);

	console.log(`[getDependents] Total: ${((performance.now() - totalStart) / 1000).toFixed(2)}s`);

	// Build a set of repo URLs and homepage URLs from manually-listed sites for deduplication
	const manualUrls = new Set(
		manualSites.flatMap((s) => [s.repourl, s.homepageurl].filter(Boolean))
	);

	const filteredDependents = dependents
		.filter((d) => !manualUrls.has(d.repourl) && !manualUrls.has(d.homepageurl))
		.sort((a, b) => (b.stars ?? 0) - (a.stars ?? 0));

	const popularSites = filteredDependents.filter((d) => (d.stars ?? 0) >= POPULAR_STAR_THRESHOLD);
	const otherSites = [
		...filteredDependents.filter(
			(d) => (d.stars ?? 0) >= OTHER_STAR_THRESHOLD && (d.stars ?? 0) < POPULAR_STAR_THRESHOLD
		),
		...highlightedSites
	];

	return { featuredSites, supporterSites, popularSites, otherSites };
});
