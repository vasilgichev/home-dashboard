import { test, until, wait, equal, ok } from './harness.js';

// The ids in config.js.
const DISHWASHER = 'sensor.bistritsa_dishwasher_operation_state';
const LG = 'sensor.washer_current_status';
const MIELE = 'sensor.washing_machine';
const LIST = 'todo.shopping_list';

const basics = (ha) => {
  ha.entity(LIST, '0');
  ha.entity('climate.test', 'heat', { temperature: 21, current_temperature: 20 });
};

const loaded = (dash) => until(() => dash.status() === '' && dash.doc.querySelectorAll('.page').length > 1, 'the pages');
const button = (dash) => dash.$('#status button')?.textContent;
const field = (dash) => dash.$('.sh-add input');
const applianceText = (dash, id) => dash.$(`.ap-cell[data-status="${id}"] .ap-state`)?.textContent;

/** Opens the shopping list with "milk" typed but not added yet. */
const typing = async (ha, open) => {
  const dash = await open({ page: 'shopping' });
  await loaded(dash);
  field(dash).focus();
  field(dash).value = 'milk';
  return dash;
};

/** A new entity rebuilds every page. */
const redraw = async (ha, dash) => {
  const old = field(dash);
  ha.set('sensor.new', '1');
  await until(() => field(dash) && field(dash) !== old, 'the redraw');
};

test('Home Assistant down at load: keeps the error with Settings, then loads by itself on the same page', async (ha, open) => {
  basics(ha);
  ha.mode = 'down';
  const dash = await open({ page: 'shopping' });
  await until(() => dash.status().includes("Couldn't reach Home Assistant"), 'the error');
  ok(dash.status().includes('Trying again…'), 'says it is trying again');
  equal(button(dash), 'Settings', 'button');
  // The screen waking starts a reconnect, which must not replace the error.
  dash.doc.dispatchEvent(new dash.win.Event('visibilitychange'));
  await wait(100);
  equal(button(dash), 'Settings', 'button after waking');
  ha.mode = 'up';
  await loaded(dash);
  equal(dash.win.sessionStorage.getItem('hd.page'), 'shopping', 'page');
});

test('Rejected login: shows Sign In and does not retry', async (ha, open) => {
  basics(ha);
  ha.mode = 'badauth';
  const dash = await open();
  await until(() => button(dash) === 'Sign In', 'Sign In');
  const before = ha.attempts;
  await wait(2500);
  equal(ha.attempts, before, 'connection attempts');
});

test('Loading the data fails: waits before reconnecting', async (ha, open) => {
  basics(ha);
  ha.mode = 'loadfail';
  const dash = await open();
  await until(() => dash.status().includes("Couldn't reach"), 'the error');
  const before = ha.attempts;
  await wait(2000);
  equal(ha.attempts, before, 'connection attempts');
  ha.mode = 'up';
  await loaded(dash);
});

test('Connection lost while running: reconnects by itself', async (ha, open) => {
  basics(ha);
  const dash = await open();
  await loaded(dash);
  ha.mode = 'down';
  ha.dropAll();
  await until(() => dash.status() === 'Reconnecting…', 'Reconnecting');
  ha.mode = 'up';
  await until(() => dash.status() === '', 'the connection');
});

test('Shopping list: typed text, focus and selection survive a redraw', async (ha, open) => {
  basics(ha);
  const dash = await typing(ha, open);
  field(dash).setSelectionRange(1, 3);
  await redraw(ha, dash);
  const input = field(dash);
  equal([input.value, input.selectionStart, input.selectionEnd, dash.doc.activeElement === input], ['milk', 1, 3, true], 'text, selection, focus');
});

test('Shopping list: an added item does not come back into the field', async (ha, open) => {
  basics(ha);
  const dash = await typing(ha, open);
  dash.$('.sh-add').requestSubmit();
  await until(() => ha.todos.length === 1, 'the item in Home Assistant');
  await redraw(ha, dash);
  equal(field(dash).value, '', 'field');
  await until(() => [...dash.doc.querySelectorAll('.sh-item span')].filter((el) => el.textContent === 'milk').length === 1, 'the item once');
});

test('Shopping list: the text returns after the list was briefly gone', async (ha, open) => {
  basics(ha);
  const dash = await typing(ha, open);
  ha.remove(LIST);
  await until(() => !field(dash), 'no list');
  ha.set(LIST, '0');
  await until(() => field(dash), 'the list');
  equal(field(dash).value, 'milk', 'field');
  equal(dash.doc.activeElement === field(dash), false, 'focus');
});

test('Appliances: no connection says No Response, off says Off', async (ha, open) => {
  basics(ha);
  ha.entity(DISHWASHER, 'unavailable');
  ha.entity(LG, 'power_off');
  ha.entity(MIELE, 'not_connected'); // Miele's own word for a machine that is off
  const dash = await open();
  await until(() => applianceText(dash, DISHWASHER), 'the tile');
  equal([DISHWASHER, LG, MIELE].map((id) => applianceText(dash, id)), ['No Response', 'Off', 'Off'], 'texts');
});

test('Appliances: losing the connection changes Off to No Response', async (ha, open) => {
  basics(ha);
  ha.entity(LG, 'power_off');
  const dash = await open();
  await until(() => applianceText(dash, LG) === 'Off', 'Off');
  ha.set(LG, 'unavailable');
  await until(() => applianceText(dash, LG) === 'No Response', 'No Response');
});
