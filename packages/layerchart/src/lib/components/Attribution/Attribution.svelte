<script lang="ts" module>
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { AttributionCredit, AttributionCredits } from '$lib/utils/attribution.svelte.js';
  import type { Without } from '$lib/utils/types.js';

  export type { AttributionCredit, AttributionCredits };

  export type AttributionPropsWithoutHTML = {
    /**
     * What to credit, after what the chart's map tiles say to: each a `label` and the `href` it
     * links to, or as a string (ex. `Source: World Bank`), which can have HTML links in it.
     */
    credits?: AttributionCredits;

    /**
     * The corner of the chart it's in.
     *
     * @default 'bottom-right'
     */
    placement?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

    /**
     * Whether the credits are showing, or only the button that shows them.  They are to begin with,
     * and hide each time the chart is panned or zoomed, unless set.
     *
     * @bindable
     */
    open?: boolean;

    /** Classes to apply to the elements */
    classes?: {
      root?: string;
      button?: string;
      credits?: string;
      link?: string;
    };

    /**
     * A bindable reference to the wrapping `<div>` element.
     *
     * @bindable
     */
    ref?: HTMLElement;

    /** Draw the credits yourself, given them all */
    children?: Snippet<[{ credits: AttributionCredit[] }]>;
  };

  export type AttributionProps = AttributionPropsWithoutHTML &
    Without<HTMLAttributes<HTMLDivElement>, AttributionPropsWithoutHTML>;
</script>

<script lang="ts">
  import { getChartContext } from '$lib/contexts/chart.js';
  import { attributionSources } from '$lib/utils/attribution.svelte.js';
  import { mergeCredits } from '$lib/utils/attributionCredits.js';

  let {
    credits: creditsProp,
    placement = 'bottom-right',
    open: openProp = $bindable(),
    classes = {},
    ref: refProp = $bindable(),
    class: className,
    children,
    ...restProps
  }: AttributionProps = $props();

  let ref = $state<HTMLElement>();
  $effect.pre(() => {
    refProp = ref;
  });

  const ctx = getChartContext();
  const id = $props.id();

  // (Not within the `$derived`, which wouldn't follow state it made itself)
  const sources = attributionSources(ctx);
  const credits = $derived(mergeCredits([...sources.current, creditsProp ?? []].flat()));

  const open = $derived(openProp ?? true);
  // Out of the way each time the chart is panned or zoomed, unless `open` was given
  if (openProp === undefined) {
    $effect(() => {
      if (ctx.transform.moving) openProp = false;
    });
  }
</script>

{#if credits.length || children}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    bind:this={ref}
    ondblclick={(e) => {
      // Not a zoom of the chart beneath
      e.stopPropagation();
    }}
    {...restProps}
    data-placement={placement}
    data-open={open || undefined}
    class={['lc-attribution', className, classes.root]}
  >
    <button
      type="button"
      aria-label="Attribution"
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      onclick={() => (openProp = !open)}
      class={['lc-attribution-button', classes.button]}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <path d="M12 16v-4M12 8h.01" />
      </svg>
    </button>
    {#if open}
      <div
        {id}
        title={children ? undefined : credits.map(({ label }) => label).join(', ')}
        class={['lc-attribution-credits', !children && 'lc-attribution-line', classes.credits]}
      >
        {#if children}
          {@render children({ credits })}
        {:else}
          {#each credits as { label, href }, i (i)}
            {i ? ', ' : ''}{#if href}<a
                {href}
                target="_blank"
                rel="noopener"
                class={['lc-attribution-link', classes.link]}>{label}</a
              >{:else}{label}{/if}
          {/each}
        {/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  @layer components {
    :where(.lc-attribution) {
      position: absolute;
      z-index: 10; /* above tooltip context layers, and the chart's own controls */
      display: flex;
      align-items: center;
      gap: 2px;
      box-sizing: border-box;
      max-width: calc(100% - 8px);
      margin: 4px;
      padding: 2px;
      font-size: 0.75rem;
      line-height: 1.4;
      color: color-mix(in oklab, var(--color-surface-content, currentColor) 80%, transparent);
      background: color-mix(
        in oklab,
        var(--color-surface-100, light-dark(white, black)) 70%,
        transparent
      );
      border-radius: 14px;
      backdrop-filter: blur(8px);

      &[data-placement^='top'] {
        top: 0;
      }
      &[data-placement^='bottom'] {
        bottom: 0;
      }
      &[data-placement$='left'] {
        left: 0;
      }
      /* The button in the corner, with the credits beside it */
      &[data-placement$='right'] {
        right: 0;
        flex-direction: row-reverse;
      }
    }

    :where(.lc-attribution-button) {
      flex: none;
      display: grid;
      place-items: center;
      width: 24px;
      height: 24px;
      padding: 0;
      color: inherit;
      background: none;
      border: none;
      border-radius: 9999px;
      cursor: pointer;

      &:hover {
        background: color-mix(
          in oklab,
          var(--color-surface-content, currentColor) 10%,
          transparent
        );
      }

      & svg {
        width: 16px;
        height: 16px;
        fill: none;
        stroke: currentColor;
        stroke-width: 2;
        stroke-linecap: round;
      }
    }

    :where(.lc-attribution-credits) {
      min-width: 0;
      padding: 0 6px;
    }

    /* Cut short where there isn't room, with the rest in its `title` */
    :where(.lc-attribution-line) {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    :where(.lc-attribution-link) {
      color: inherit;
      text-decoration: none;

      &:hover {
        color: var(--color-surface-content, currentColor);
        text-decoration: underline;
        text-underline-offset: 2px;
      }
    }
  }
</style>
