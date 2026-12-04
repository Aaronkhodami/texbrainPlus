<script lang="ts">
  import { onMount } from 'svelte';
  import { recentProjects, refreshRecent, removeRecent, clearRecent, type RecentEntry } from '$lib/project/recent';
  import { openRecentProject } from '$lib/project/manager';

  let open = false;
  let root: HTMLDivElement;

  onMount(() => { void refreshRecent(); });

  function ago(t: number): string {
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    const d = Math.floor(s / 86400);
    return d === 1 ? 'yesterday' : `${d} days ago`;
  }

  function pick(e: RecentEntry) {
    open = false;
    void openRecentProject(e);
  }

  function onWindowClick(ev: MouseEvent) {
    if (open && root && !root.contains(ev.target as Node)) open = false;
  }

  function onKey(ev: KeyboardEvent) {
    if (ev.key === 'Escape') open = false;
  }
</script>

<svelte:window on:click={onWindowClick} on:keydown={onKey} />

<div class="recent" bind:this={root}>
  <button class="action-btn" class:on={open} on:click={() => { open = !open; if (open) void refreshRecent(); }} aria-haspopup="menu" aria-expanded={open} title="Recent folders">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.3"/><path d="M8 4.5V8l2.5 1.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <span>Recent</span>
  </button>

  {#if open}
    <div class="menu" role="menu">
      {#if $recentProjects.length === 0}
        <div class="empty">No recent folders yet. Folders you open show up here.</div>
      {:else}
        {#each $recentProjects as entry (entry.id)}
          <div class="row">
            <button class="item" role="menuitem" on:click={() => pick(entry)} title={`Open ${entry.name}`}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M2 13V3a1 1 0 011-1h4l2 2h4a1 1 0 011 1v8a1 1 0 01-1 1H3a1 1 0 01-1-1z" stroke="currentColor" stroke-width="1.2"/></svg>
              <span class="name">{entry.name}</span>
              <span class="when">{ago(entry.lastOpened)}</span>
            </button>
            <button class="x" on:click={() => removeRecent(entry.id)} title="Remove from the list" aria-label={`Remove ${entry.name} from the list`}>
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M2 2l6 6M8 2L2 8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
            </button>
          </div>
        {/each}
        <button class="clear" on:click={() => clearRecent()}>Clear list</button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .recent { position: relative; display: flex; }
  .action-btn { display: flex; align-items: center; gap: 5px; padding: 5px 10px; font-size: 11.5px; font-weight: 500; color: var(--text-secondary); }
  .action-btn:hover, .action-btn.on { background: var(--bg-hover); color: var(--text-primary); }
  .action-btn span { display: none; }
  @media (min-width: 768px) { .action-btn span { display: inline; } }

  .menu {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    z-index: 60;
    min-width: 280px;
    max-width: 360px;
    padding: 4px;
    background: var(--bg-elevated);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  }
  .row { display: flex; align-items: center; }
  .item {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    font-size: 12px;
    color: var(--text-primary);
    text-align: left;
  }
  .item:hover, .x:hover, .clear:hover { background: var(--bg-hover); }
  .item svg { flex-shrink: 0; color: var(--text-muted); }
  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .when { flex-shrink: 0; font-size: 10.5px; color: var(--text-muted); }
  .x { padding: 6px 7px; color: var(--text-muted); }
  .x:hover { color: var(--error); }
  .clear { width: 100%; margin-top: 2px; padding: 6px 8px; font-size: 11px; color: var(--text-muted); text-align: left; border-top: 1px solid var(--border); }
  .empty { padding: 10px 12px; font-size: 11.5px; color: var(--text-muted); }
</style>
