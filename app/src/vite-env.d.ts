/// <reference types="svelte" />
/// <reference types="vite/client" />
declare module 'svelte/elements' {
  interface SvelteHTMLElements { 'claude-share': Record<string, unknown> }
}
export {}
