import { redirect } from '@sveltejs/kit';
import { loadExample } from '$lib/examples.js';

/** Examples moved to another component's page */
const moved: Record<string, string> = {
	'GeoPoint/icons': 'Group/icons',
	'GeoPoint/us-airports': 'Circle/us-airports',
	'GeoPoint/us-state-capitals': 'Group/us-state-capitals',
	'GeoPoint/world-airports': 'Circle/world-airports',
	'GeoPoint/world-capitals': 'Group/world-capitals'
};

export async function load({ params, parent }) {
	const to = moved[`${params.name}/${params.example}`];
	if (to) redirect(308, `/docs/components/${to}`);

	// Eagerly load the specific example for this page
	const { componentName, metadata } = await parent();
	const example = await loadExample(componentName, params.example);

	// As the component layout titles examples: in sentence case (ex. `Axis labels inside`)
	const title = example?.module?.title ?? sentence(params.example);

	return {
		example,
		// Replaces the component's, which hides the table of contents on example pages, while still
		// naming the page for its tab and link previews, as a breadcrumb (ex. `AreaChart › Basic`)
		metadata: {
			name: `${metadata.name ?? componentName} › ${title}`,
			description: metadata.description,
			toc: []
		}
	};
}

function sentence(slug: string) {
	const words = slug.replaceAll('-', ' ');
	return words[0].toUpperCase() + words.slice(1);
}
