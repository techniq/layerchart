---
description: Credits who made what a chart draws, such as its map tiles or its data, in a corner of the chart.
category: common
layers: [html]
withinLayer: false
related: [GeoTile, Legend]
---

Most map tile services, and many datasets, ask to be credited where they're shown. `Attribution` lists who, linking to each.

## Maps

Place it in a chart with a [GeoTile](/docs/components/GeoTile), and it credits what the tiles say to, following them as they change.

:example{ name="map" showCode }

The credits are read from a TileJSON `url` or a map `style`. For tiles without either (a URL template, a function, or `load`), or to replace what they say, give `GeoTile` its `attribution`:

```svelte
<GeoTile
	url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
	attribution={[
		{ label: '© OpenStreetMap contributors', href: 'https://www.openstreetmap.org/copyright' }
	]}
/>
```

It can also be a string, including the HTML that services often give to copy. Only its text and links are used. In a [WebGL](/docs/components/WebGL) layer, `elevation` takes an `attribution` too.

With several sources, each credit is listed once.

## Data and more

Use `credits` for anything else (ex. the chart's data, photos, or icons), as a list or a string. They're added after those of the map's tiles.

:example{ name="data-source" showCode }

## Showing and hiding

The credits start out showing. Each time the chart is panned or zoomed they hide behind their button, so they don't cover the map while it's explored.

Set `open` to decide for yourself. With `open={true}`, they stay as the chart moves:

```svelte
<Attribution open={true} />
```

Check what each source asks for before hiding its credit. For example, [OpenStreetMap](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines) should be credited without having to click anything, though the credit can be hidden once the map is used.

## Placement

`placement` picks the corner of the chart, bottom right unless set. The button stays in the corner, with the credits beside it.

:example{ name="placement" showCode }

## Customizing

`classes` styles each part. The credits stay on one line, cut short where the chart is too narrow for them, with the full text shown on hover. To wrap them instead, use `classes={{ credits: 'whitespace-normal' }}`.

To lay the credits out differently, use the `children` snippet, which is given them all:

```svelte
<Attribution>
	{#snippet children({ credits })}
		{#each credits as { label, href }}
			<a {href}>{label}</a>
		{/each}
	{/snippet}
</Attribution>
```
