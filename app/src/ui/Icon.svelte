<script lang="ts" module>
  const PATHS = {
    undo: 'M8 5 4 9l4 4M4 9h9a5 5 0 0 1 0 10H9', redo: 'm14 5 4 4-4 4M18 9H9a5 5 0 0 0 0 10h4',
    plus: 'M11 4v14M4 11h14', close: 'm5 5 12 12M17 5 5 17', up: 'm5 13 6-6 6 6', down: 'm5 9 6 6 6-6',
    left: 'm13 5-6 6 6 6', right: 'm9 5 6 6-6 6', play: 'M7 4.5v13l10-6.5Z', stop: 'M6 6h10v10H6Z', pause: 'M7 5v12M15 5v12',
    mic: 'M11 3a2.5 2.5 0 0 0-2.5 2.5v5a2.5 2.5 0 0 0 5 0v-5A2.5 2.5 0 0 0 11 3ZM5.5 10.5a5.5 5.5 0 0 0 11 0M11 16v3',
    trash: 'M4 6h14M9 6V4h4v2M6 6l1 12h8l1-12M9.5 9.5v5M12.5 9.5v5', copy: 'M8 8h9v10H8ZM5 14V4h9',
    pen: 'M4 18l1-4L15 4l3 3L8 17Z', marker: 'M6 18h10M8 14l6-10 4 2.4L12 16H8Z', image: 'M4 5h14v12H4ZM4 14l4-4 4 4 2-2 4 4', settings: 'M4 7h8M16 7h2M4 15h2M10 15h8M14 5v4M8 13v4',
    grip: 'M8 5v12M14 5v12', strips: 'M4 5h14v3H4ZM4 11h14v5H4Z', page: 'M6 3h7l3 3v13H6ZM9 10h5M9 13h5', board: 'M3 5h7v5H3ZM12 5h7v5h-7ZM3 13h7v5H3ZM12 13h7v5h-7Z', list: 'M4 6h2M9 6h9M4 11h2M9 11h9M4 16h2M9 16h9', voice: 'M4 9v4h3l4 3.5v-11L7 9ZM14.5 8a4 4 0 0 1 0 6M17 5.5a8 8 0 0 1 0 11',
  }
  export type IconName = keyof typeof PATHS
</script>

<script lang="ts">
  let { name, size = 22 }: { name: IconName; size?: number } = $props()
</script>

<svg width={size} height={size} viewBox="0 0 22 22" fill={name === 'play' || name === 'stop' ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="1.7" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><path d={PATHS[name]} /></svg>
