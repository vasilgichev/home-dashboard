// Shopping face: a Home Assistant to-do list (the built-in Shopping List). Add an item,
// tap one to tick it off, tap a bought one to put it back, clear the bought ones.

let ctx = null;
let items = []; // [{ uid, summary, status: 'needs_action' | 'completed' }]
const views = new Set();
let loading = null;

const entity = () => ctx?.config.shoppingList;

export function shoppingEnabled() {
  return !!ctx && !!ctx.state(entity());
}

/** Fills the Shopping face. */
export function shoppingPage(wrap) {
  wrap.innerHTML = `
    <form class="sh-add" autocomplete="off">
      <input type="text" enterkeyhint="done" placeholder="Add to the list…" aria-label="Add to the shopping list">
      <button type="submit" aria-label="Add"><i class="mdi mdi-plus"></i></button>
    </form>
    <div class="sh-items"></div>
    <div class="sh-done-head" hidden><span>Bought</span><button class="sh-clear">Clear</button></div>
    <div class="sh-done"></div>`;
  const input = wrap.querySelector('input');
  wrap.querySelector('form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    // Show it straight away; the list is read back from Home Assistant after.
    items.unshift({ uid: `new-${Date.now()}`, summary: text, status: 'needs_action' });
    paintAll();
    await call('add_item', { item: text });
  });
  wrap.querySelector('.sh-clear').addEventListener('click', async () => {
    items = items.filter((x) => x.status !== 'completed');
    paintAll();
    await call('remove_completed_items', {});
  });
  views.add(wrap);
  paint(wrap);
  refresh();
}

// What is being typed, kept while render() rebuilds the pages.
let draft = null;

// The input that is in the document now: replaced pages stay in views until the next paint.
function openInput() {
  for (const wrap of views) {
    if (wrap.isConnected) return wrap.querySelector('input');
  }
  return undefined;
}

export function keepShoppingDraft() {
  const input = openInput();
  if (!input) return; // the Shopping page is missing for now: keep the draft we have
  const focused = document.activeElement === input;
  draft = input.value || focused
    ? { text: input.value, start: input.selectionStart, end: input.selectionEnd, focused }
    : null;
}

export function restoreShoppingDraft() {
  if (!draft) return;
  const input = openInput();
  if (!input) {
    // The list is briefly gone (Home Assistant restarting): keep the text for when it is
    // back, but don't take the focus then.
    draft.focused = false;
    return;
  }
  input.value = draft.text;
  if (draft.focused) {
    input.focus({ preventScroll: true });
    input.setSelectionRange(draft.start, draft.end);
  }
  draft = null;
}

async function call(service, data) {
  try {
    await ctx.callService('todo', service, { entity_id: entity(), ...data });
  } catch (err) {
    ctx.toast(`The shopping list didn't update: ${err.message || err}`);
  }
  refresh();
}

async function toggle(item) {
  const status = item.status === 'completed' ? 'needs_action' : 'completed';
  item.status = status;
  paintAll();
  await call('update_item', { item: item.uid.startsWith('new-') ? item.summary : item.uid, status });
}

/** Reads the list from Home Assistant (once at a time). */
function refresh() {
  if (loading) return loading;
  loading = (async () => {
    try {
      const r = await ctx.todoItems(entity());
      items = r?.items || [];
    } catch (err) {
      console.warn('Shopping list failed', err);
    }
    loading = null;
    paintAll();
  })();
  return loading;
}

function row(item) {
  const b = document.createElement('button');
  b.className = `sh-item${item.status === 'completed' ? ' done' : ''}`;
  b.innerHTML = '<i class="mdi"></i><span></span>';
  b.querySelector('i').classList.add(item.status === 'completed' ? 'mdi-check-circle' : 'mdi-circle-outline');
  b.querySelector('span').textContent = item.summary;
  b.addEventListener('click', () => toggle(item));
  return b;
}

function paint(wrap) {
  if (!wrap.isConnected && wrap.dataset.painted) { views.delete(wrap); return; }
  wrap.dataset.painted = '1';
  const todo = items.filter((x) => x.status !== 'completed');
  const done = items.filter((x) => x.status === 'completed');
  const list = wrap.querySelector('.sh-items');
  list.replaceChildren(...todo.map(row));
  if (!todo.length) list.innerHTML = '<div class="sh-empty">Nothing to buy</div>';
  wrap.querySelector('.sh-done-head').hidden = !done.length;
  wrap.querySelector('.sh-done').replaceChildren(...done.map(row));
  const sub = wrap.closest('.page-inner')?.querySelector('.page-sub');
  if (sub) sub.textContent = todo.length ? `${todo.length} to buy` : 'All bought';
}

const paintAll = () => views.forEach(paint);

export function shoppingStateChanged(id) {
  if (ctx && id === entity() && views.size) refresh();
}

export function initShopping(context) {
  ctx = context;
}
