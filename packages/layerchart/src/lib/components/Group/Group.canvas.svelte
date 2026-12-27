<script lang="ts" module>
  export type { GroupProps, GroupPropsWithoutHTML } from './Group.shared.svelte.js';
</script>

<script lang="ts">
  import GroupRow from './GroupRow.canvas.svelte';
  import { GroupState, type GroupProps } from './Group.shared.svelte.js';

  let { children, ...rest }: GroupProps = $props();

  const c = new GroupState(() => ({ children, ...rest }) as GroupProps);

  c.chartCtx.registerComponent({
    name: 'Group',
    kind: 'group',
    canvasRender: {
      render: (ctx) => {
        ctx.translate(c.motionX ?? 0, c.motionY ?? 0);
        if (c.opacity != null) {
          ctx.globalAlpha *= c.opacity;
        }
      },
      events: {
        click: (rest as any).onclick,
        dblclick: (rest as any).ondblclick,
        pointerenter: (rest as any).onpointerenter,
        pointermove: (rest as any).onpointermove,
        pointerleave: (rest as any).onpointerleave,
        pointerdown: (rest as any).onpointerdown,
      },
      deps: () => [c.motionX, c.motionY, c.opacity],
    },
  });
</script>

{#if c.hidden}
  <!-- `seriesKey` names a series the legend has hidden -->
{:else if c.dataMode}
  <!-- (Its opacity and events are this group's, around them all) -->
  {#each c.resolvedItems as item (item.key)}
    <GroupRow x={item.x} y={item.y}>
      {@render children?.({ data: item.d })}
    </GroupRow>
  {/each}
{:else}
  {@render children?.({ data: undefined })}
{/if}
