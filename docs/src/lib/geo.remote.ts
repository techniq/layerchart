import { prerender, getRequestEvent } from '$app/server';
import { z } from 'zod';

import type { GeometryCollection, Topology } from 'topojson-specification';
import { geoCentroid } from 'd3-geo';
import { csvParse, autoType } from 'd3-dsv';
import { parse } from '@layerstack/utils';

import type { USStateCapitalsData } from '$static/data/examples/geo/us-state-capitals.js';
import type { WorldLinksData } from '$static/data/examples/geo/world-links.js';
import type { Admin0Topology, Admin1Topology } from '$static/data/examples/geo/admin.js';
import admin1Countries from '$static/data/examples/geo/admin1/countries.json';
import populationStates from '$static/data/examples/geo/kontur-population/states.json';

export const getUsStatesTopology = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('https://cdn.jsdelivr.net/npm/us-atlas@3/states-10m.json').then((r) =>
		r.json()
	)) as Topology<{
		states: GeometryCollection<{ name: string }>;
		nation: GeometryCollection;
	}>;
	return data;
});

export const getUsCountiesTopology = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('https://cdn.jsdelivr.net/npm/us-atlas@3/counties-10m.json').then((r) =>
		r.json()
	)) as Topology<{
		states: GeometryCollection<{ name: string }>;
		counties: GeometryCollection<{ name: string }>;
	}>;
	return data;
});

export const getUsCountiesAlbersTopology = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch(
		'https://cdn.jsdelivr.net/npm/us-atlas@3/counties-albers-10m.json'
	).then((r) => r.json())) as Topology<{
		states: GeometryCollection<{ name: string }>;
		counties: GeometryCollection<{ name: string }>;
	}>;
	return data;
});

export const getCountriesTopology = prerender(async () => {
	const { fetch } = getRequestEvent();
	const geojson = (await fetch(
		'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json'
	).then((r) => r.json())) as Topology<{
		countries: GeometryCollection<{ name: string }>;
		land: GeometryCollection;
	}>;
	return geojson;
});

export const getCountriesDetailTopology = prerender(async () => {
	const { fetch } = getRequestEvent();
	const geojson = (await fetch(
		'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json'
	).then((r) => r.json())) as Topology<{
		countries: GeometryCollection<{ name: string }>;
		land: GeometryCollection;
	}>;
	return geojson;
});

/**
 * Points about 0.5° apart over the whole sphere (closer in longitude toward the poles, to stay even)
 * that fall on land — for binning into cells that fill wherever there is land.  Tested once against
 * world-atlas' 110m `land` with `geoContains` (each landmass' `geoBounds` first), as it takes a while.
 */
export const getWorldLandPoints = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/world-land-points.json').then((r) => r.json())) as [
		longitude: number,
		latitude: number
	][];
	return data;
});

/**
 * People in each 15′ (0.25°) cell of the contiguous US in 2020, as `[longitude, latitude, count]` at
 * the cell's center — cells inside a state with anyone in them.
 *
 * From CIESIN's Gridded Population of the World, Version 4 (GPWv4): Population Count, Revision 11
 * (NASA SEDAC, 2018, https://doi.org/10.7927/H4JW8BX5), CC BY 4.0.
 */
export const getUsPopulationGrid = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/us-population-grid.json').then((r) =>
		r.json()
	)) as [longitude: number, latitude: number, count: number][];
	return data;
});

/**
 * People in each 1° cell of the world in 2020, as `[longitude, latitude, count]` at the cell's
 * center — GPWv4's 15′ counts summed, cells with anyone in them.
 *
 * From CIESIN's Gridded Population of the World, Version 4 (GPWv4): Population Count, Revision 11
 * (NASA SEDAC, 2018, https://doi.org/10.7927/H4JW8BX5), CC BY 4.0.
 */
export const getWorldPopulationGrid = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/world-population-grid.json').then((r) =>
		r.json()
	)) as [longitude: number, latitude: number, count: number][];
	return data;
});

export const getEclipses = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/eclipses.json').then(async (r) =>
		parse(await r.text())
	)) as Topology<{
		eclipses: GeometryCollection<{ ID: string; Date: Date }>;
	}>;
	return data;
});

export const getSubmarineCables = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = await fetch('/data/examples/geo/submarine-cables.json').then((r) => r.json());
	return data;
});

export const getSubmarineCablesLandingPoints = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = await fetch('/data/examples/geo/submarine-cables-landing-points.json').then((r) =>
		r.json()
	);
	return data;
});

export const getTectonicPlates = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = await fetch(
		'https://raw.githubusercontent.com/fraxen/tectonicplates/master/GeoJSON/PB2002_boundaries.json'
	).then((r) => r.json());
	return data;
});

/** The USGS's earthquakes in a feed (ex. `2.5_week`: magnitude 2.5 and up, the last 7 days) */
async function fetchEarthquakes(feed: string) {
	const { fetch } = getRequestEvent();
	const data = await fetch(
		`https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/${feed}.geojson`
	)
		.then((r) => r.json())
		.then((d: GeoJSON.FeatureCollection<null, { place: string; mag: number }>) =>
			d.features.map((f) => {
				const c = geoCentroid(f);
				return {
					place: f.properties.place,
					magnitude: f.properties.mag,
					longitude: c[0],
					latitude: c[1]
				};
			})
		);
	return data;
}

export const getEarthquakes = prerender(() => fetchEarthquakes('2.5_week'));

export const getMonthEarthquakes = prerender(() => fetchEarthquakes('2.5_month'));

export const getTimezones = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/timezones.json').then((r) =>
		r.json()
	)) as Topology<{
		timezones: GeometryCollection<{
			objectid: number;
			scalerank: number;
			featurecla: string;
			name: string;
			map_color6: number;
			map_color8: number;
			note: any;
			zone: number;
			utc_format: string;
			time_zone: string;
			iso_8601: string;
			places: string;
			dst_places: any;
			tz_name1st: any;
			tz_namesum: number;
		}>;
	}>;
	return data;
});

export const getUsCapitals = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/us-state-capitals.csv').then(async (r) =>
		csvParse(await r.text(), autoType)
	)) as USStateCapitalsData;
	return data;
});

export const getUsAirports = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/us-airports.csv').then(async (r) =>
		csvParse(await r.text(), autoType)
	)) as { name: string; latitude: number; longitude: number }[];
	return data;
});

export const getWalmarts = prerender(async () => {
	const { fetch } = getRequestEvent();
	const raw = (await fetch('/data/examples/geo/walmarts.csv').then(async (r) =>
		csvParse(await r.text(), autoType)
	)) as { long: number; lat: number; opendate: Date; city: string; state: string; type: string }[];
	const data = raw.map((d) => ({
		longitude: d.long,
		latitude: d.lat,
		date: d.opendate,
		city: d.city,
		state: d.state,
		type: d.type
	}));
	return data;
});

export const getUsCountyPopulation = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/us-county-population-2020.json').then((r) =>
		r.json()
	)) as Array<{
		state: string;
		county: string;
		DP05_0001E: string;
		DP05_0019E: string;
		DP05_0019PE: string;
	}>;
	return data;
});

export const getUsPresidentialElection2020 = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/us-presidential-election-2020.csv').then(
		async (r) => csvParse(await r.text(), autoType)
	)) as Array<{
		state_name: string;
		county_fips: number;
		county_name: string;
		votes_gop: number;
		votes_dem: number;
		total_votes: number;
		diff: number;
		per_gop: number;
		per_dem: number;
		per_point_diff: number;
	}>;
	return data;
});

export const getWind = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/wind.csv').then(async (r) =>
		csvParse(await r.text(), autoType)
	)) as Array<{
		longitude: number;
		latitude: number;
		u: number;
		v: number;
	}>;
	return data;
});

export const getWorldCapitals = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/world-capitals.json').then(async (r) =>
		r.json()
	)) as { label: string; latitude: number; longitude: number }[];
	return data;
});

export const getWorldAirports = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/world-airports.csv').then(async (r) =>
		csvParse(await r.text(), autoType)
	)) as { name: string; latitude: number; longitude: number }[];
	return data;
});

export const getD1FootballTeams = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/d1-football-teams.csv').then(async (r) =>
		csvParse(await r.text(), autoType)
	)) as {
		team: string;
		college: string;
		conference: string;
		city: string;
		state: string;
		latitude: number;
		longitude: number;
		espn_id: number;
	}[];
	return data;
});

/** `cfb` is Division I college football (FBS and FCS), `cfb2` and `cfb3` Divisions II and III */
export type SportsLeague =
	| 'mlb'
	| 'nfl'
	| 'nba'
	| 'nhl'
	| 'wnba'
	| 'cfb'
	| 'cfb2'
	| 'cfb3'
	| 'cbb'
	| 'wcbb';

export type SportsTeam = {
	league: SportsLeague;
	/** ESPN team id (a college's is the same in every sport) */
	id: number;
	name: string;
	short_name: string;
	abbreviation: string;
	/** College football only (`FBS` or `FCS`) */
	subdivision: string | null;
	conference: string;
	/** Pro leagues only */
	division: string | null;
	/** College's name (ex. "University of Florida") */
	campus: string | null;
	venue: string | null;
	city: string | null;
	/** State or province code (ex. `TX`, `ON`) */
	state: string;
	/** Campus (college) or venue (pro) location */
	latitude: number;
	longitude: number;
	/** Primary brand color */
	color: string;
	alt_color: string;
	/** ESPN logo ids, for `sportsLogo()` (`$lib/utils/sports`), empty for teams without a logo */
	logo_key: string | number;
	logo_guid: string | null;
};

/**
 * MLB, NFL, NBA, NHL and WNBA teams, Division I, II and III college football teams, and Division I
 * men's and women's college basketball teams, built by `scripts/sports-teams.mjs` from ESPN (teams),
 * NCES IPEDS (campus locations) and Wikidata (venue locations).
 */
export const getSportsTeams = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/sports-teams.csv').then(async (r) =>
		csvParse(await r.text(), autoType)
	)) as SportsTeam[];
	return data;
});

export const getBeagleVoyage = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/beagle-voyage.csv').then(async (r) =>
		csvParse(await r.text(), autoType)
	)) as { longitude: number; latitude: number }[];
	return data;
});

export const getWorldLinks = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/world-links.json').then((r) =>
		r.json()
	)) as WorldLinksData;
	return data;
});

/**
 * Every country, merged from Natural Earth's 10m admin-1 states and provinces (public domain) by
 * `scripts/natural-earth-admin.mjs`, so its borders line up with `getAdmin1Topology`'s.
 */
export const getAdmin0Topology = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/admin0.json').then((r) =>
		r.json()
	)) as Admin0Topology;
	return data;
});

/**
 * One country's admin-1 states and provinces (by its `adm0_a3`, e.g. "ITA"), with its `regions`
 * where Natural Earth's admin-1 is the second level down.
 */
export const getAdmin1Topology = prerender(
	z.string(),
	async (country) => {
		const { fetch } = getRequestEvent();
		const data = (await fetch(`/data/examples/geo/admin1/${country}.json`).then((r) =>
			r.json()
		)) as Admin1Topology;
		return data;
	},
	{ inputs: () => admin1Countries }
);

/**
 * The people living in one US state (by its file, ex. `west-virginia`, as `getPopulationStates`
 * lists them), as `[longitude, latitude, people]` in cells of about 160 across the state, and its
 * largest places to label as `[name, longitude, latitude]`.
 *
 * From Kontur Population (November 2023, CC BY 4.0, https://data.humdata.org/dataset/kontur-population-united-states-of-america),
 * its 400m H3 hexagons summed into the cells and clipped to us-atlas' 1:10m state outlines, and
 * Natural Earth's populated places (public domain).  Built by `scripts/kontur-population.mjs`.
 */
export const getStatePopulation = prerender(
	z.string().regex(/^[a-z-]+$/),
	async (state) => {
		const { fetch } = getRequestEvent();
		// Stored as whole steps from the state's southwest corner, `[i, j, people]` flattened
		const { origin, step, cells, cities } = (await fetch(
			`/data/examples/geo/kontur-population/${state}.json`
		).then((r) => r.json())) as {
			origin: [number, number];
			step: [number, number];
			cells: number[];
			cities: [name: string, longitude: number, latitude: number][];
		};
		const data: [longitude: number, latitude: number, people: number][] = [];
		for (let k = 0; k < cells.length; k += 3) {
			data.push([origin[0] + cells[k] * step[0], origin[1] + cells[k + 1] * step[1], cells[k + 2]]);
		}
		return { cells: data, cities };
	},
	{ inputs: () => populationStates.map((s) => s.value) }
);

/** The states `getStatePopulation` has, alphabetically: their files (`value`) and names */
export const getPopulationStates = prerender(async () => populationStates);

/**
 * Lower Manhattan's buildings: footprints, with heights in meters where they're tagged (or 3.5m a
 * floor where only floors are), and names.
 *
 * From OpenStreetMap (© OpenStreetMap contributors, ODbL), fetched through the Overpass API in
 * October 2026.
 */
export const getLowerManhattanBuildings = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/lower-manhattan-buildings.json').then((r) =>
		r.json()
	)) as import('geojson').FeatureCollection<
		import('geojson').Polygon,
		{ height: number | null; name: string | null }
	>;
	return data;
});

/**
 * A drive across Amsterdam, from De Pijp to the Jordaan, as `[longitude, latitude]` along its streets.
 *
 * From OpenStreetMap (© OpenStreetMap contributors, ODbL), routed by OSRM's demo server.
 */
export const getDeliveryRoute = prerender(async () => {
	const { fetch } = getRequestEvent();
	const data = (await fetch('/data/examples/geo/delivery-route.json').then((r) => r.json())) as [
		longitude: number,
		latitude: number
	][];
	return data;
});
