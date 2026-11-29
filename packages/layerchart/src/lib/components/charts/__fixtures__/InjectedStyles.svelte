<svelte:options css="injected" />

<!--
  Sizes axis labels inside `.injected-styles` (to `--injected-font-size`) with a style this component injects itself, as
  Svelte's `css: 'injected'` does (ex. Vite's dev server pre-bundling layerchart): the style lands
  in an effect, so an axis mounting beside it has already measured its labels without it.  It
  stays in the document once added, so tests remove it afterwards.
-->

<style>
  :global(.injected-styles .lc-axis-tick-label) {
    font-size: var(--injected-font-size);
  }
</style>
