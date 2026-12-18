<script lang="ts">
  import Plus from '@lucide/svelte/icons/plus';
  import Undo from '@lucide/svelte/icons/undo-2';
  import Flip from '@lucide/svelte/icons/arrow-up-down';
  import Chart from '@lucide/svelte/icons/activity';
  import Chevron from '@lucide/svelte/icons/chevron-down';

  type Command = { label: string; run: () => void; disabled?: boolean; checked?: boolean; shortcut?: string };
  type ChoiceMenu = {label:string; disabled?:boolean; choices:Command[]};
  export let menus: Record<string, (Command | ChoiceMenu | null)[]>;
  let child: HTMLDivElement;
  let parent: HTMLButtonElement;
  let submenu: ChoiceMenu | undefined;

  async function expand(item: ChoiceMenu, button: HTMLButtonElement) {
    parent = button;
    submenu = item;
    await tick();
    if (!child) return;
    const rect = popup.getBoundingClientRect();
    const x = rect.right + child.offsetWidth <= innerWidth ? rect.right : rect.left - child.offsetWidth;
    child.style.left = Math.max(4,x) + 'px';
    child.style.top = Math.min(button.getBoundingClientRect().top - 5, innerHeight - child.offsetHeight - 4) + 'px';
    child.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus();
  }
  export let toolbar: Command[];
  let open = '';
  let root: HTMLDivElement;
  let trigger: HTMLButtonElement;
  let popup: HTMLDivElement;
  import { tick } from 'svelte';

  function close(restore = false) {
    if (open && restore) trigger.focus();
    submenu = undefined;
    open = '';
  }

  async function reveal(label: string, button: HTMLButtonElement, last = false) {
    trigger = button;
    submenu = undefined;
    open = label;
    await tick();
    if (!popup) return;
    const rect = button.getBoundingClientRect();
    popup.style.left = Math.max(4, Math.min(rect.left, innerWidth - popup.offsetWidth - 4)) + 'px';
    popup.style.top = rect.bottom + 3 + 'px';
    const items = popup.querySelectorAll<HTMLButtonElement>('button:enabled');
    (items[last ? items.length - 1 : 0] ?? button).focus();
  }

  function keys(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Tab') return close(true);
    if (event.shiftKey) return;
    const key = event.key;
    if (submenu && (key === 'Escape' || key === 'ArrowLeft')) {
      event.preventDefault();
      submenu = undefined;
      parent.focus();
      return;
    }
    const target = event.target as HTMLButtonElement;
    if (open && key === 'ArrowRight' && target.hasAttribute('aria-haspopup') && target !== trigger) {
      event.preventDefault();
      target.click();
      return;
    }
    if (key === 'Escape' && open) {
      event.preventDefault();
      close(true);
      return;
    }
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-menu]'));
    const button = open ? trigger : event.target as HTMLButtonElement;
    if (!buttons.includes(button)) return;
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const next = buttons[(buttons.indexOf(button) + (key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length];
      if (open) void reveal(next.dataset.menu!, next);
      else next.focus();
    } else if (['ArrowDown','ArrowUp','Home','End'].includes(key)) {
      if (!open) void reveal(button.dataset.menu!, button, key === 'ArrowUp');
      else {
        const items = Array.from((submenu ? child : popup).querySelectorAll<HTMLButtonElement>('button:enabled'));
        if (!items.length) return;
        const i = items.indexOf(event.target as HTMLButtonElement);
        items[key === 'Home' ? 0 : key === 'End' ? items.length - 1 :
          (i + (key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
      }
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
</script>

<svelte:window onpointerdown={e => { if (!root.contains(e.target as Node)) close(); }}
  onfocusin={e => { if (!root.contains(e.target as Node)) close(); }} onresize={() => close(true)} />
<div class="commands" bind:this={root} role="group" aria-label="Chess commands">
  <a href="/">Epsilon Chess</a>
  {#each Object.keys(menus) as name}
    <button onkeydown={keys} data-menu={name} onpointerenter={e => { if (open && open !== name && e.pointerType === 'mouse') void reveal(name, e.currentTarget); }}
      aria-label={name} title={name} class:new={name === 'New Game'} aria-haspopup="menu" aria-expanded={open === name}
      onclick={e => open === name ? close(true) : reveal(name, e.currentTarget)}>
      {#if name === 'New Game'}<Plus size={16}/>{/if}
      {#if name === 'New Game'}<Chevron size={12}/>{:else}{name}{/if}
    </button>
  {/each}
  {#each toolbar as command, i}
    <button title={command.label} aria-label={command.label} disabled={command.disabled} aria-pressed={command.checked} onclick={() => {close(); command.run();}}>
      <svelte:component this={[Undo, Flip, Chart][i]} size={16}/>
    </button>
  {/each}
  {#if open}
    <div role="menu" aria-label={open} bind:this={popup}>
      {#each menus[open] as item}
        {#if item && 'choices' in item}
          <button onkeydown={keys} role="menuitem" aria-haspopup="menu" aria-expanded={submenu === item}
            tabindex="-1" disabled={item.disabled} onclick={e => expand(item, e.currentTarget)}>
            <span></span>{item.label}<kbd aria-hidden="true">❯</kbd>
          </button>
        {:else if item}
          <button onkeydown={keys} onpointerenter={event => {
            if (submenu && !item.disabled) {
              event.currentTarget.focus();
              submenu = undefined;
            }
          }} role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={item.checked}
            tabindex="-1" disabled={item.disabled} onclick={() => {close(true); item.run();}}>
            <span aria-hidden="true">{item.checked ? '✓' : ''}</span>{item.label}<kbd>{item.shortcut ?? ''}</kbd>
          </button>
        {:else}
          <hr/>
        {/if}
      {/each}
    </div>
    {#if submenu}
      <div role="menu" aria-label={submenu.label} bind:this={child}>
        {#each submenu.choices as choice}
          <button role="menuitemradio" aria-checked={choice.checked} tabindex="-1" onkeydown={keys}
            onclick={() => {close(true); choice.run();}}>
            <span aria-hidden="true">{choice.checked ? '✓' : ''}</span>{choice.label}
          </button>
        {/each}
      </div>
    {/if}
  {/if}
</div>

<style>
  .commands { display:flex; align-items:center; flex:1; gap:2px; flex-wrap:wrap }
  a { font-weight:650; font-size:15px; margin-right:12px }
  button { display:flex; align-items:center; gap:5px; background:none; border:none; padding:6px 8px; border-radius:6px; cursor:pointer }
  button:hover:enabled, button[aria-pressed=true], button[aria-expanded=true] { background:var(--hover) }
  button:active:enabled { background:var(--line) }
  .new { margin-left:auto }
  .new,.new ~ button { color:var(--muted); padding:8px 11px }
  [role=menu] { position:fixed; z-index:20; background:var(--surface); padding:5px; border-radius:10px; border:1px solid var(--line); box-shadow:0 6px 22px #0003; min-width:242px; max-height:75vh; overflow:auto }
  [role=menu] button { width:100%; text-align:left; padding:3px 8px }
  [role=menu] button:is(:hover,:focus):enabled { background:#1264cc; color:white; outline:none }
  span { width:13px }
  kbd { margin-left:auto; padding-left:6px; font:inherit }
  hr { border:0; border-top:1px solid var(--line); margin:4px 8px }
</style>
