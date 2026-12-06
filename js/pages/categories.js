import { requireAuth } from '../auth.js?v=__ASSET_VERSION__';
import { mountAccountMenu } from '../ui/account-menu.js?v=__ASSET_VERSION__';
import {
  CATEGORY_COLORS,
  listCategories,
  getCategoryUsage,
  createCategory,
  updateCategory,
  deleteCategory,
  sortCategories,
} from '../services/categories.js?v=__ASSET_VERSION__';
import { el, $, setBusy, setFormError, showToast } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import { formatCount } from '../utils/format.js?v=__ASSET_VERSION__';
import { t, tp, categoryName, compareText, onLanguageChange } from '../i18n.js?v=__ASSET_VERSION__';

// i18n: English keys, translated where shown
const TYPE_LABELS = { expense: 'Money out', income: 'Money in' };

const state = {
  categories: [],
  usage: {}, // { [category_id]: transaction count }
  editing: null, // category being edited, or null when adding
  deleting: null, // category being deleted
};

const ui = {
  account: $('#account'),
  addButton: $('#add-category'),
  lists: $('#category-lists'),
  dialog: $('#category-dialog'),
  form: $('#category-form'),
  dialogTitle: $('#category-dialog-title'),
  typeField: $('#category-type'),
  typeFixed: $('#type-fixed'),
  nameInput: $('#category-name'),
  swatches: $('#swatches'),
  error: $('#category-error'),
  save: $('#save-category'),
  deleteDialog: $('#delete-dialog'),
  deleteForm: $('#delete-form'),
  deleteMessage: $('#delete-message'),
  moveField: $('#move-field'),
  moveTo: $('#move-to'),
  deleteError: $('#delete-error'),
  confirmDelete: $('#confirm-delete'),
};

const session = await requireAuth();
if (session) start(session);

// ---------------------------------------------------------------------------
// Setup + data
// ---------------------------------------------------------------------------

async function start(session) {
  document.body.dataset.auth = 'ready';
  mountAccountMenu(ui.account, session.user);

  buildSwatches();
  wireDialog(ui.dialog);
  wireDialog(ui.deleteDialog);
  ui.addButton.addEventListener('click', () => openCategoryDialog(null));
  ui.form.addEventListener('submit', onSaveCategory);
  ui.form.addEventListener('change', (event) => {
    if (event.target.name === 'type') pickUnusedColor(event.target.value);
  });
  ui.deleteForm.addEventListener('submit', onConfirmDelete);

  // Names, counts and the order of the list follow the language.
  onLanguageChange(() => {
    buildSwatches();
    state.categories = sortCategories(state.categories);
    render();
  });

  await load();
}

async function load() {
  ui.lists.setAttribute('aria-busy', 'true');
  try {
    [state.categories, state.usage] = await Promise.all([listCategories(), getCategoryUsage()]);
    render();
  } catch (error) {
    console.error(error);
    ui.lists.replaceChildren(
      el('div', { className: 'empty is-error', role: 'alert' },
        el('p', { className: 'empty-title', text: t('Couldn’t load your categories.') }),
        el('p', { text: friendlyDbError(error) }),
        el('button', { type: 'button', className: 'btn btn-ghost', text: t('Try again'), onclick: () => window.location.reload() }),
      ),
    );
  } finally {
    ui.lists.setAttribute('aria-busy', 'false');
  }
}

const isOwn = (category) => category.user_id !== null && category.user_id !== undefined;

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function render() {
  ui.lists.replaceChildren(...['expense', 'income'].map(renderGroup));
}

function renderGroup(type) {
  const items = state.categories.filter((c) => c.type === type);
  const headingId = `group-${type}`;
  return el('section', { className: 'cat-group', 'aria-labelledby': headingId },
    el('h2', { className: 'cat-group-title', id: headingId, text: t(TYPE_LABELS[type]) }),
    el('ul', { className: 'cat-list' }, items.map(renderRow)),
  );
}

function usageText(count) {
  if (!count) return t('Not used yet');
  return tp(count, '{count} transaction', '{count} transactions', { count: formatCount(count) });
}

function renderRow(category) {
  const dot = el('span', { className: 'txn-dot', 'aria-hidden': 'true' });
  if (/^#[0-9a-f]{6}$/i.test(category.color)) dot.style.setProperty('--dot', category.color);

  const own = isOwn(category);
  const actions = own
    ? el('span', { className: 'cat-actions' },
        el('button', {
          type: 'button', className: 'btn btn-ghost btn-small', text: t('Edit'),
          'aria-label': t('Edit {name}', { name: categoryName(category) }), onclick: () => openCategoryDialog(category),
        }),
        el('button', {
          type: 'button', className: 'btn btn-ghost btn-small btn-ghost-danger', text: t('Delete'),
          'aria-label': t('Delete {name}', { name: categoryName(category) }), onclick: () => openDeleteDialog(category),
        }),
      )
    : el('span', { className: 'cat-actions' }, el('span', { className: 'cat-tag', text: t('Built-in') }));

  return el('li', { className: `cat-row${own ? ' is-own' : ''}` },
    dot,
    el('span', { className: 'cat-name', text: categoryName(category) }),
    el('span', { className: 'cat-usage', text: usageText(state.usage[category.id]) }),
    actions,
  );
}

// ---------------------------------------------------------------------------
// Add / edit
// ---------------------------------------------------------------------------

function wireDialog(dialog) {
  dialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dialog.close()));
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}

function buildSwatches() {
  ui.swatches.replaceChildren(
    ...CATEGORY_COLORS.map(({ value, name }) => {
      const chip = el('span', { className: 'swatch-chip', 'aria-hidden': 'true' });
      chip.style.setProperty('--swatch', value);
      return el('label', { className: 'swatch', title: t(name) },
        el('input', { type: 'radio', name: 'color', value, 'aria-label': t(name) }),
        chip,
      );
    }),
  );
}

function setColor(value) {
  const input = ui.form.querySelector(`input[name="color"][value="${value}"]`)
    || ui.form.querySelector('input[name="color"]');
  input.checked = true;
}

// New category: start with a colour no category of that type uses yet.
function pickUnusedColor(type) {
  if (state.editing) return;
  const used = new Set(state.categories.filter((c) => c.type === type).map((c) => c.color.toUpperCase()));
  const free = CATEGORY_COLORS.find((c) => !used.has(c.value.toUpperCase()));
  setColor((free || CATEGORY_COLORS[0]).value);
}

function openCategoryDialog(category) {
  state.editing = category;
  const form = ui.form;
  form.reset();
  setFormError(ui.error, '');
  setBusy(ui.save, false);

  if (category) {
    ui.dialogTitle.textContent = t('Edit category');
    ui.save.textContent = t('Save changes');
    form.querySelector(`input[name="type"][value="${category.type}"]`).checked = true;
    ui.typeField.disabled = true;
    ui.typeFixed.hidden = false;
    ui.nameInput.value = category.name;
    setColor(category.color);
  } else {
    ui.dialogTitle.textContent = t('Add category');
    ui.save.textContent = t('Add category');
    ui.typeField.disabled = false;
    ui.typeFixed.hidden = true;
    pickUnusedColor('expense');
  }

  ui.dialog.showModal();
  ui.nameInput.focus();
}

async function onSaveCategory(event) {
  event.preventDefault();
  setFormError(ui.error, '');
  const form = ui.form;

  const editing = state.editing;
  const type = editing ? editing.type : form.querySelector('input[name="type"]:checked').value;
  const name = ui.nameInput.value.trim().replace(/\s+/g, ' ');
  const color = form.querySelector('input[name="color"]:checked')?.value;

  if (!name) {
    setFormError(ui.error, t('Give the category a name.'));
    ui.nameInput.focus();
    return;
  }
  const taken = state.categories.some(
    // Built-in names count in English and in the language they're shown in.
    (c) => c.type === type && c.id !== editing?.id && [c.name, categoryName(c)].some((n) => compareText(n, name) === 0),
  );
  if (taken) {
    setFormError(ui.error, t('There’s already a “{name}” category in {type}. Pick another name.', { name, type: t(TYPE_LABELS[type]) }));
    ui.nameInput.focus();
    return;
  }
  if (!color) {
    setFormError(ui.error, t('Pick a colour.'));
    return;
  }

  setBusy(ui.save, true, editing ? t('Saving…') : t('Adding…'));
  try {
    if (editing) await updateCategory(editing.id, { name, color });
    else await createCategory({ name, type, color });
  } catch (err) {
    console.error(err);
    setBusy(ui.save, false);
    setFormError(ui.error, friendlyDbError(err));
    return;
  }

  ui.dialog.close();
  showToast(editing ? t('Changes saved') : t('Category added'));
  await load();
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

function openDeleteDialog(category) {
  state.deleting = category;
  setFormError(ui.deleteError, '');
  setBusy(ui.confirmDelete, false);

  const count = state.usage[category.id] || 0;
  if (count === 0) {
    ui.deleteMessage.textContent = t('Delete “{name}”? This can’t be undone.', { name: categoryName(category) });
    ui.moveField.hidden = true;
    ui.confirmDelete.textContent = t('Delete category');
  } else {
    ui.deleteMessage.textContent =
      t('“{name}” is used by {usage}. They’ll be moved to the category you pick, then “{name}” is deleted.', { name: categoryName(category), usage: usageText(count) });
    const targets = state.categories.filter((c) => c.type === category.type && c.id !== category.id);
    ui.moveTo.replaceChildren(...targets.map((c) => el('option', { value: c.id, text: categoryName(c) })));
    const other = targets.find((c) => c.name === 'Other' && !isOwn(c));
    if (other) ui.moveTo.value = other.id;
    ui.moveField.hidden = false;
    ui.confirmDelete.textContent = t('Move and delete');
  }

  ui.deleteDialog.showModal();
  (count === 0 ? ui.confirmDelete : ui.moveTo).focus();
}

async function onConfirmDelete(event) {
  event.preventDefault();
  const category = state.deleting;
  if (!category) return;
  setFormError(ui.deleteError, '');

  const count = state.usage[category.id] || 0;
  const moveToId = count > 0 ? ui.moveTo.value : null;
  if (count > 0 && !moveToId) {
    setFormError(ui.deleteError, t('Pick a category to move the transactions to.'));
    return;
  }

  setBusy(ui.confirmDelete, true, t('Deleting…'));
  let moved;
  try {
    moved = await deleteCategory(category.id, moveToId);
  } catch (err) {
    console.error(err);
    setBusy(ui.confirmDelete, false);
    setFormError(ui.deleteError, friendlyDbError(err));
    return;
  }

  ui.deleteDialog.close();
  if (moved > 0) {
    const target = state.categories.find((c) => c.id === moveToId);
    showToast(t('Moved {usage} to {target} and deleted {name}', {
      usage: usageText(moved),
      target: target ? categoryName(target) : t('another category'),
      name: categoryName(category),
    }));
  } else {
    showToast(t('Category deleted'));
  }
  await load();
}
