---
description: Deprecated in favor of Circle and Group, which plot geographic locations on a map directly.
category: geo
layers: [svg, canvas, html]
related: [Group, Circle, GeoTile]
---

:::warning
`GeoPoint` is deprecated. Primitives take a longitude and latitude directly in a geo chart ([geo mode](/docs/guides/geo#primitives-in-geo-mode)), so use [Circle](/docs/components/Circle) for points, and [Group](/docs/components/Group) for custom markers.
:::

:::tip
See the [Geo guide](/docs/guides/geo) for a full walkthrough of projections, fitting, rendering components, tooltips, and pan/zoom on maps.
:::

## Using `Circle` and `Group` instead

A circle at each row's location:

```svelte
<!-- instead of {#each cities as city}<GeoPoint lat={city.latitude} long={city.longitude} r={4} />{/each} -->
<Circle data={cities} cx="longitude" cy="latitude" r={4} />
```

A custom marker at each, given its row (in an [Html](/docs/components/Html) layer it can be any markup, with its top left at the location):

```svelte
<Group data={cities} x="longitude" y="latitude">
	{#snippet children({ data: city })}
		<button class="absolute -translate-1/2">{city.name}</button>
	{/snippet}
</Group>
```

For a single location, pass it as the only row (ex. `data={[city]}`).

:example{ component="Group" name="us-state-capitals" showCode }
