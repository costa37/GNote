'use strict';
const editor = document.querySelector('#editor'), bar = document.querySelector('#bar');
const list = bar.querySelector('select'), linkBox = document.querySelector('#linkBox');
const address = document.querySelector('#address'), selection = () => window.getSelection();
let saved, frame, loaded = false, batchingInput = false;
function safeURL(value) {
  try { const url = new URL(value); return ['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol) ? url.href : ''; }
  catch { return ''; }
}
// Convert browser and native clipboard variants to a small semantic HTML vocabulary.
function clean(source, pasteDepth) {
  const template = document.createElement('template');
  // Older notes can contain a standalone list wrapped in a paragraph.
  // HTML parsers insert empty paragraphs on either side of that invalid wrapper.
  template.innerHTML = source.replace(/<p>(?=<(?:ul|ol)\b)/gi, '')
    .replace(/(<\/(?:ul|ol)>)<\/p>/gi, '$1');
  function convert(node) {
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.data);
    const fragment = document.createDocumentFragment();
    if (node.nodeType !== Node.ELEMENT_NODE || /^(SCRIPT|STYLE|HEAD|IFRAME|OBJECT|SVG|MATH|TEMPLATE)$/.test(node.tagName)) return fragment;
    if (node.matches('input[type=checkbox]')) {
      return checkbox(node.hasAttribute('checked'));
    }
    let tag = ({B:'strong', I:'em'})[node.tagName] || node.localName;
    if (tag === 'div' && !node.querySelector('div,p,ul,ol,li')) tag = 'p';
    const result = ['p','br','strong','em','ul','ol','li','a'].includes(tag) ? document.createElement(tag) : fragment;
    if (tag === 'a' && safeURL(node.getAttribute('href'))) result.href = safeURL(node.getAttribute('href'));
    if (tag === 'ol' && node.hasAttribute('start')) result.start = node.start;
    if (tag === 'ol' && ['1','a','A','i','I'].includes(node.type)) result.type = node.type;
    if (tag === 'ol' && node.reversed) result.reversed = true;
    if (tag === 'li' && node.hasAttribute('value')) result.value = node.value;
    let content = document.createDocumentFragment();
    for (const child of node.childNodes) content.append(convert(child));
    for (const [style, enabled] of [['strong', /^(bold|[6-9]00)$/.test(node.style.fontWeight)], ['em', node.style.fontStyle === 'italic']]) {
      if (enabled && style !== tag) {const wrapper = document.createElement(style); wrapper.append(content); content = wrapper;}
    }
    result.append(content);
    if (result.nodeType === Node.ELEMENT_NODE && rowMark(result)) setCheckDepth(result, checkDepth(node));
    return result;
  }
  const out = document.createElement('div');
  for (const child of template.content.childNodes) out.append(convert(child));
  // WebKit's indent command can put a nested list beside its parent item.
  // Store and copy it as a child of that item for other rich-text editors.
  for (const nested of out.querySelectorAll('ol > ol, ol > ul, ul > ol, ul > ul')) {
    const parent = nested.previousElementSibling;
    if (parent?.matches('li')) parent.append(nested);
  }
  if (pasteDepth !== undefined) {
    // Each contiguous run starts a new tree. Only the leading run can
    // continue the checklist at the insertion point.
    for (const mark of out.querySelectorAll(checkSelector)) {
      const first = mark.parentElement;
      if (adjacentCheck(first, 'previousSibling')) continue;
      const base = first === out.firstElementChild ? pasteDepth : 0;
      const ancestors = [];
      for (let row = first; row; row = adjacentCheck(row, 'nextSibling')) {
        const original = checkDepth(row);
        while (ancestors.length && ancestors.at(-1) >= original) ancestors.pop();
        setCheckDepth(row, base + ancestors.length);
        ancestors.push(original);
      }
    }
  }
  return out.innerHTML;
}
function currentRange() {
  const s = selection();
  return s.rangeCount && editor.contains(s.anchorNode) && editor.contains(s.focusNode) ? s.getRangeAt(0) : null;
}
function restore() {
  editor.focus();
  if (saved && editor.contains(saved.commonAncestorContainer)) {
    selection().removeAllRanges(); selection().addRange(saved);
  }
}
function listAt(range) {
  const n = range.startContainer;
  return (n.nodeType === 1 ? n : n.parentElement).closest('ul,ol');
}
function outdentItem(item, caret) {
  const list = item.parentElement;
  const parentItem = list.parentElement;
  if (parentItem?.matches('li')) {
    // WebKit's native outdent expects its own editing layout. Saved and pasted
    // lists use semantic HTML, with the nested list inside the parent item.
    const node = caret.startContainer, offset = caret.startOffset;
    parentItem.after(list);
    selection().collapse(node, offset);
  }
  document.execCommand('outdent');
}
let reportedStyle;
function styleAtCaret() {
  if (rowMark(rowAtCaret())) return 'checklist';
  const range = currentRange();
  return range && listAt(range)?.localName || 'none';
}
function toolbar() {
  const style = styleAtCaret();
  if (currentRange() && style !== reportedStyle) {
    reportedStyle = style;
    window.webkit?.messageHandlers?.listStyle?.postMessage(style);
  }
  if (findBar.contains(document.activeElement)) { bar.hidden = true; return; }
  if (linkBox.open) return;
  const navigating = bar.contains(document.activeElement);
  const range = navigating ? saved : currentRange();
  if (!range || range.collapsed) {bar.hidden = true; return;}
  saved = range.cloneRange();
  const rect = range.getBoundingClientRect();
  bar.hidden = rect.bottom < 0 || rect.top > innerHeight;
  if (bar.hidden) return;
  bar.style.left = Math.max(4, Math.min(rect.left, innerWidth - bar.offsetWidth - 4)) + 'px';
  bar.style.top = (rect.top > bar.offsetHeight + 8 ? rect.top - bar.offsetHeight - 5 : Math.min(innerHeight - bar.offsetHeight - 4, rect.bottom + 5)) + 'px';
  list.value = style;
  for (const name of ['bold','italic']) bar.querySelector('[data-cmd='+name+']').setAttribute('aria-pressed', document.queryCommandState(name));
}
// Index logical starts without measuring layout. Scrolling reuses this index.
let lineStarts;
function indexLines() {
  const starts = [];
  let atStart = true;
  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.data;
      if (!text) return;
      if (atStart) starts.push([node, 0]);
      for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
        if (i + 1 < text.length) starts.push([node, i + 1]);
      }
      atStart = text.endsWith('\n');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.tagName === 'BR') {
      if (atStart) starts.push([node, 0]);
      atStart = true;
      return;
    }
    const block = /^(P|DIV|LI|UL|OL)$/.test(node.tagName);
    if (block) atStart = true;
    for (const child of node.childNodes) visit(child);
    if (block) atStart = true;
  }
  visit(editor);
  return starts;
}
function gutter() {
  const starts = lineStarts ??= indexLines();
  const range = document.createRange();
  const origin = editor.getBoundingClientRect().top;
  function top(index) {
    const [node, offset] = starts[index];
    if (node.nodeType === Node.ELEMENT_NODE) return node.getBoundingClientRect().top;
    range.setStart(node, offset);
    range.collapse(true);
    return range.getBoundingClientRect().top;
  }
  let low = 0, high = starts.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (top(mid) < -80) low = mid + 1;
    else high = mid;
  }
  const fragment = document.createDocumentFragment();
  const base = editor.offsetTop - origin - 3;
  function label(number, y) {
    const el = document.createElement('span');
    el.style.top = base + y + 'px';
    el.textContent = number;
    fragment.append(el);
  }
  if (!starts.length) label(1, origin + 3);
  for (let i = low; i < starts.length; i++) {
    const y = top(i);
    if (y > innerHeight + 80) break;
    label(i + 1, y);
  }
  document.querySelector('#numbers').replaceChildren(fragment);
}
function layout(){ cancelAnimationFrame(frame); frame=requestAnimationFrame(()=>{gutter();toolbar();}); }
function changed() {
  lineStarts = null;
  if (loaded) window.webkit?.messageHandlers.note.postMessage(editor.querySelector('li + ul, li + ol') ? clean(editor.innerHTML) : editor.innerHTML);
  layout();
  scheduleFind();
}
function loadNote(html) {
  if (!findBar.hidden) closeFind();
  lastMatch = null;
  lineStarts = null;
  editor.innerHTML = clean(html);
  for (const mark of editor.querySelectorAll('input[type=checkbox]:last-child')) {
    if (!mark.nextSibling && mark.parentElement.matches('p,div,li')) mark.after(document.createElement('br'));
  }
  loaded = true;
  editor.focus();
  layout();
}
function checkbox(checked) {
  const mark = document.createElement('input');
  mark.type = 'checkbox';
  mark.defaultChecked = checked;
  mark.setAttribute('aria-label', 'Checklist item');
  mark.tabIndex = -1;
  return mark;
}
const checkSelector = 'input[type=checkbox]';
function rowAtCaret() {
  const node = currentRange()?.startContainer;
  const el = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  return el?.closest('p,li,div');
}
function rowMark(row) { return row?.querySelector(':scope > ' + checkSelector); }
function selectForEdit(range) {
  selection().removeAllRanges();
  selection().addRange(range);
}
// After a marker edit WebKit may keep the old painted caret even when the
// DOM range is already correct. Refresh once after editing, never on every
// selectionchange (which would trigger another selectionchange).
function caretAfterMark(mark, refresh = false) {
  if (!mark) return;
  if (!mark.nextSibling) mark.after(document.createElement('br'));
  let next = mark.nextSibling;
  while (next?.firstChild) next = next.firstChild;
  if (next?.nodeType === Node.TEXT_NODE) selection().collapse(next, 0);
  else {
    const range = document.createRange();
    range.setStartAfter(mark);
    range.collapse(true);
    const current = currentRange();
    if (refresh || !current?.collapsed || current.startContainer !== range.startContainer || current.startOffset !== range.startOffset) selectForEdit(range);
  }
}
// WebKit exposes several DOM caret positions around the non-text marker.
function atCheckboxStart(range, mark) {
  if (!range?.collapsed || !mark) return false;
  if (range.startContainer.nodeType === Node.TEXT_NODE && range.startOffset > 0) return false;
  const prefix = range.cloneRange();
  prefix.setStart(mark.parentNode, 0);
  const content = prefix.cloneContents();
  return !content.textContent && !content.querySelector('br,ul,ol');
}
function normalizeCheckboxCaret() {
  const range = currentRange(), mark = rowMark(rowAtCaret());
  if (range?.startContainer.nodeType !== Node.TEXT_NODE && atCheckboxStart(range, mark)) {
    caretAfterMark(mark);
  }
}
function moveFromCheckboxStart(key, row) {
  const backward = key === 'ArrowLeft' || key === 'ArrowUp';
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
  if (!horizontal && key !== 'ArrowUp' && key !== 'ArrowDown') return false;
  const other = backward ? row.previousElementSibling : row.nextElementSibling;
  if (key === 'ArrowRight' && row.textContent.length) return false;
  const isSingleLine = el => el.getBoundingClientRect().height <= parseFloat(getComputedStyle(el).lineHeight) + 1;
  if (key === 'ArrowDown' && !isSingleLine(row)) return false;
  if (!other || !rowMark(other)) {
    // Leave ordinary paragraphs and document boundaries to WebKit, starting
    // before the marker when moving back so it cannot become an extra stop.
    if (backward) selection().collapse(row, 0);
    return false;
  }
  if (key === 'ArrowLeft' || (key === 'ArrowUp' && !isSingleLine(other))) {
    const range = document.createRange();
    range.selectNodeContents(other);
    range.collapse(false);
    selectForEdit(range);
    if (key === 'ArrowUp') selection().modify('move', 'backward', 'lineboundary');
    if (!other.textContent) caretAfterMark(rowMark(other));
  } else {
    caretAfterMark(rowMark(other));
  }
  return true;
}
// WebKit's editing commands treat an absolutely positioned input as outside
// the editable text. Include it in the line only during the native undoable edit.
function editMarker(command, html) {
  editor.classList.add('editing-marker');
  try { document.execCommand(command, false, html); }
  finally { editor.classList.remove('editing-marker'); }
}
function insertMark(row) {
  selection().collapse(row, 0);
  editMarker('insertHTML', checkbox(false).outerHTML);
  caretAfterMark(rowMark(row), true);
}
let autoSortCheckboxes = true;
function checklistGroup(row) {
  const group = [row];
  for (const [step, add] of [['previousSibling','unshift'], ['nextSibling','push']]) {
    let sibling = row[step];
    while (sibling) {
      if (sibling.nodeType === Node.TEXT_NODE && !sibling.length) { sibling = sibling[step]; continue; }
      if (sibling.nodeType !== Node.ELEMENT_NODE || !rowMark(sibling)) break;
      group[add](sibling);
      sibling = sibling[step];
    }
  }
  return group;
}

function adjacentCheck(row, direction) {
  let next = row[direction];
  while (next?.nodeType === Node.TEXT_NODE && !next.length) next = next[direction];
  return next?.nodeType === Node.ELEMENT_NODE && rowMark(next) ? next : null;
}
function checkBranch(row) {
  const items = [row], depth = checkDepth(row);
  let next = adjacentCheck(row, 'nextSibling');
  while (next && checkDepth(next) > depth) {
    items.push(next);
    next = adjacentCheck(next, 'nextSibling');
  }
  return items;
}
function checkDepth(row) {
  const depth = Number(row.dataset.checkDepth);
  return Number.isSafeInteger(depth) && depth > 0 ? depth : 0;
}
function setCheckDepth(row, depth) {
  if (depth) {
    row.dataset.checkDepth = depth;
    row.style.setProperty('--check-indent', depth * 1.7 + 'em');
  } else {
    delete row.dataset.checkDepth;
    row.style.removeProperty('--check-indent');
  }
}
// Within a contiguous checklist, a shallower row ends the current sibling list.
function checkBranches(row) {
  const group = checklistGroup(row), index = group.indexOf(row), depth = checkDepth(row);
  let first = index, end = index + 1;
  while (first && checkDepth(group[first - 1]) >= depth) first--;
  while (end < group.length && checkDepth(group[end]) >= depth) end++;
  const branches = [];
  for (const item of group.slice(first, end)) {
    if (checkDepth(item) === depth) branches.push([]);
    branches.at(-1)?.push(item);
  }
  return branches;
}
function placeBranch(branch, neighbor, after) {
  if (!neighbor.parentNode || neighbor.parentNode !== branch[0].parentNode) return;
  if (after) neighbor.after(...branch);
  else neighbor.before(...branch);
}

// WebKit restores the original marker on Undo and reuses its replacement on Redo.
const sortHistory = new WeakMap();
const markerChanges = new MutationObserver(() => {});
function rememberEdit(mark, operation, counterpart, apply) {
  const edits = sortHistory.get(mark) || {};
  edits[operation] = {counterpart, apply};
  sortHistory.set(mark, edits);
  markerChanges.observe(editor, {subtree:true, childList:true});
}
function restoreSortedPosition(event) {
  const changes = markerChanges.takeRecords();
  if (event.inputType !== 'historyUndo' && event.inputType !== 'historyRedo') return;
  const removed = new Set(changes.flatMap(change => [...change.removedNodes]));
  for (const change of changes) for (const node of change.addedNodes) {
    const edit = sortHistory.get(node)?.[event.inputType];
    if (edit && removed.delete(edit.counterpart)) {
      edit.apply();
      if (editor.contains(node)) caretAfterMark(node, true);
    }
  }
}
function replaceMark(mark, checked) {
  const row = mark.parentElement, range = document.createRange();
  range.selectNode(mark);
  selectForEdit(range);
  editMarker('insertHTML', checkbox(checked).outerHTML);
  return rowMark(row);
}
function changeCheckIndent(row, outdent) {
  const branches = checkBranches(row), index = branches.findIndex(items => items[0] === row);
  const depth = checkDepth(row), branch = branches[index];
  if (outdent ? !depth : index < 1) return;
  const mark = rowMark(row), caret = currentRange();
  const caretNode = caret.startContainer, offset = caret.startOffset;
  const depths = branch.map(checkDepth);
  const replacement = replaceMark(mark, mark.defaultChecked);
  if (!replacement || replacement === mark) return;
  // Outdent past the remaining children so they keep their original parent.
  const next = branches[index + 1]?.[0], last = branches.at(-1).at(-1);
  function apply(forward) {
    if (outdent && next) placeBranch(branch, forward ? last : next, forward);
    const delta = outdent ? -1 : 1;
    branch.forEach((item, i) => setCheckDepth(item, forward ? depths[i] + delta : depths[i]));
  }
  rememberEdit(mark, 'historyUndo', replacement, () => apply(false));
  rememberEdit(replacement, 'historyRedo', mark, () => apply(true));
  apply(true);
  if (caretNode.nodeType === Node.TEXT_NODE && row.contains(caretNode)) selection().collapse(caretNode, offset);
  else caretAfterMark(replacement, true);
  changed();
}
function toggleMark(mark) {
  const row = mark.parentElement;
  const checked = !mark.defaultChecked;
  const branches = autoSortCheckboxes ? checkBranches(row) : [[row]];
  const index = branches.findIndex(items => items[0] === row);
  const branch = branches[index];
  const destination = checked ? branches.at(-1).at(-1) : branches[0][0];
  const original = currentRange()?.cloneRange();
  const keep = original && row.contains(original.startContainer) && original.startContainer.nodeType === Node.TEXT_NODE;
  const replacement = replaceMark(mark, checked);
  if (!branch.includes(destination) && replacement?.defaultChecked === checked) {
    const successor = branches[index + 1]?.[0];
    const neighbor = successor || branches[index - 1].at(-1);
    rememberEdit(mark, 'historyUndo', replacement, () => placeBranch(branch, neighbor, !successor));
    rememberEdit(replacement, 'historyRedo', mark, () => placeBranch(branch, destination, checked));
    placeBranch(branch, destination, checked);
    const focusRow = checked ? successor : row;
    caretAfterMark(rowMark(focusRow), true);
    focusRow.scrollIntoView({block:'nearest'});
    changed();
    return;
  }
  if (keep && original.startContainer.isConnected) selectForEdit(original);
  else caretAfterMark(rowMark(row), true);
}
// A plain paragraph terminates a checklist. Keep the other tasks together
// when a nested marker is removed, and promote its children one level.
function removeNestedMark(row) {
  const branch = checkBranch(row), depth = checkDepth(row);
  if (!depth && branch.length === 1) return false;
  const rows = depth ? checklistGroup(row) : branch;
  const ordered = depth ? [...rows.filter(item => item !== row), row] : rows;
  const children = new Set(branch.slice(1));
  const html = ordered.map(item => {
    const copy = item.cloneNode(true);
    if (item === row) {
      rowMark(copy).remove();
      setCheckDepth(copy, 0);
      if (!copy.firstChild) copy.append(document.createElement('br'));
    } else if (children.has(item)) {
      setCheckDepth(copy, checkDepth(item) - 1);
    }
    return copy.outerHTML;
  }).join('');
  const range = document.createRange();
  range.setStart(rows[0], 0);
  range.setEnd(rows.at(-1), rows.at(-1).childNodes.length);
  selectForEdit(range);
  editMarker('insertHTML', html);
  const last = rowAtCaret();
  let target = last;
  if (!depth) for (let i = 1; target && i < ordered.length; i++) target = target.previousElementSibling;
  if (target) selection().collapse(target, 0);
  return true;
}
function checklistCommand(cmd) {
  let row = rowAtCaret();
  if (!row && cmd === 'checklist') {
    document.execCommand('formatBlock', false, 'p');
    row = rowAtCaret();
  }
  if (!row || !editor.contains(row)) return;
  const mark = rowMark(row);
  if (cmd === 'checklist') {
    if (!mark) insertMark(row);
    else if (!removeNestedMark(row)) {
      const range = document.createRange();
      range.selectNode(mark);
      selectForEdit(range);
      if (mark.nextSibling?.nodeName === 'BR' && row.childNodes.length === 2) {
        range.selectNodeContents(row);
        selectForEdit(range);
        editMarker('insertHTML', '<br>');
      } else editMarker('delete');
    }
  } else if (mark && cmd === 'check') {
    toggleMark(mark);
  } else if (mark) {
    const up = cmd === 'checkUp';
    const branch = checkBranch(row), depth = checkDepth(row);
    let other = up ? adjacentCheck(row, 'previousSibling') : adjacentCheck(branch.at(-1), 'nextSibling');
    while (up && other && checkDepth(other) > depth) other = adjacentCheck(other, 'previousSibling');
    if (!other || checkDepth(other) !== depth) return;
    const caret = currentRange();
    const node = caret.startContainer, offset = caret.startOffset;
    placeBranch(branch, up ? other : checkBranch(other).at(-1), !up);
    selection().collapse(node, offset);
    row.scrollIntoView({block:'nearest'});
    changed();
  }
  saved = currentRange()?.cloneRange();
}
// Collect editable lines as ranges so a selection can start or end mid-line.
// A trailing BR is WebKit's placeholder for the caret, not another item.
function selectedLines(selectionRange) {
  const lines = [];
  function visit(block) {
    const line = document.createRange();
    line.setStart(block, 0);
    function finish() {
      if (line.collapsed || selectionRange.compareBoundaryPoints(Range.END_TO_START, line) >= 0 ||
          selectionRange.compareBoundaryPoints(Range.START_TO_END, line) <= 0) return;
      // An endpoint at offset zero in the next row does not select its text.
      const overlap = line.cloneRange();
      if (line.compareBoundaryPoints(Range.START_TO_START, selectionRange) < 0)
        overlap.setStart(selectionRange.startContainer, selectionRange.startOffset);
      if (line.compareBoundaryPoints(Range.END_TO_END, selectionRange) > 0)
        overlap.setEnd(selectionRange.endContainer, selectionRange.endOffset);
      if (overlap.toString() || overlap.cloneContents().querySelector('br,input')) lines.push(line.cloneRange());
    }
    function scan(parent) {
      for (const child of parent.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          for (let i = child.data.indexOf('\n'); i !== -1; i = child.data.indexOf('\n', i + 1)) {
            line.setEnd(child, i);
            if (!line.toString() && !line.cloneContents().querySelector('input')) line.setEnd(child, i + 1);
            finish();
            line.setStart(child, i + 1);
          }
        } else if (child.matches?.('p,div,ul,ol,li,br')) {
          line.setEndBefore(child);
          if (child.matches('br') && !line.toString() && !line.cloneContents().querySelector('input')) line.setEndAfter(child);
          finish();
          if (!child.matches('br') && selectionRange.intersectsNode(child)) visit(child);
          line.setStartAfter(child);
        } else scan(child);
      }
    }
    scan(block);
    line.setEnd(block, block.childNodes.length);
    finish();
  }
  visit(editor);
  return lines;
}
function formatSelectedLines(cmd) {
  const range = currentRange();
  if (!range || range.collapsed) return false;
  if (cmd !== 'checklist' && !editor.querySelector(checkSelector)) return false;
  let lines = selectedLines(range);
  if (!lines.length) return false;
  const marks = lines.map(line => !!line.cloneContents().querySelector(checkSelector));
  if (cmd !== 'checklist' && !marks.some(Boolean)) return false;
  const row = rowAtCaret();
  if (lines.length === 1 && row?.contains(range.endContainer) &&
      !row.querySelector('br') && !row.textContent.includes('\n')) return false;
  if (cmd === 'checklist' && lines.some(line => listAt(line))) {
    // Let WebKit split existing lists around the selected items.
    const command = 'insertUnorderedList';
    if (!document.queryCommandState(command)) document.execCommand(command);
    document.execCommand(command);
    lines = selectedLines(currentRange());
    if (!lines.length) return true;
  }
  const add = cmd === 'checklist' && !marks.every(Boolean);
  const output = document.createElement('div');
  for (const line of lines) {
    const row = document.createElement('p');
    let content = line.cloneContents();
    let ancestor = line.commonAncestorContainer;
    if (ancestor.nodeType === Node.TEXT_NODE) ancestor = ancestor.parentElement;
    while (ancestor.matches('strong,b,i,em,a,span')) {
      const wrapper = ancestor.cloneNode(false);
      wrapper.append(content);
      content = wrapper;
      ancestor = ancestor.parentElement;
    }
    row.append(content);
    if (row.textContent === '\n') row.replaceChildren(document.createElement('br'));
    const mark = row.querySelector(checkSelector);
    if (add && mark) setCheckDepth(row, checkDepth(ancestor));
    if (add && !mark) row.prepend(checkbox(false));
    if (!add) mark?.remove();
    if (!row.textContent && !row.querySelector('br')) row.append(document.createElement('br'));
    output.append(row);
  }
  const replacement = lines[0].cloneRange();
  const last = lines[lines.length - 1];
  replacement.setEnd(last.endContainer, last.endOffset);
  selectForEdit(replacement);
  // Restore the affected rows as the selection for subsequent style changes.
  editMarker('insertHTML', output.innerHTML);
  const end = currentRange();
  if (end) {
    const applied = end.cloneRange();
    const finalRow = rowAtCaret();
    let first = finalRow;
    for (let i = 1; first && i < lines.length; i++) first = first.previousElementSibling;
    if (first && finalRow) {
      applied.setStart(first, 0);
      applied.setEnd(finalRow, finalRow.childNodes.length);
      selectForEdit(applied);
    }
  }
  if (cmd === 'ul' || cmd === 'ol') document.execCommand(cmd === 'ul' ? 'insertUnorderedList' : 'insertOrderedList');
  return true;
}
function format(cmd) {
  if (findBar.contains(document.activeElement)) return;
  const range=currentRange(); if (range) saved=range.cloneRange();
  restore();
  if (['checklist','ul','ol','none'].includes(cmd) && formatSelectedLines(cmd)) { toolbar(); return; }
  if (['checklist','check','checkUp','checkDown'].includes(cmd)) {
    if (cmd === 'checklist' && !rowMark(rowAtCaret()) && currentRange() && listAt(currentRange())) {
      const type = listAt(currentRange()).localName;
      document.execCommand(type === 'ul' ? 'insertUnorderedList' : 'insertOrderedList');
    }
    checklistCommand(cmd);
    toolbar();
    return;
  }
  if (cmd === 'link') {
    const node = currentRange()?.startContainer;
    const anchor = (node?.nodeType === 1 ? node : node?.parentElement)?.closest('a');
    if (anchor && currentRange()?.collapsed) {
      saved = document.createRange();
      saved.selectNodeContents(anchor);
    }
    address.value = anchor?.getAttribute('href') || '';
    address.setCustomValidity('');
    linkBox.showModal();
    address.focus();
    address.select();
    return;
  }
  if (['ul','ol','none'].includes(cmd)) {
    const type = cmd==='none' ? (currentRange() && listAt(currentRange())?.localName) : cmd;
    if (rowMark(rowAtCaret())) checklistCommand('checklist');
    if(type) document.execCommand(type==='ul'?'insertUnorderedList':'insertOrderedList');
  } else document.execCommand(cmd);
  toolbar();
}
function enteredURL(text) {
  const value = text.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[\w.-]+:\d+(?:[/?#]|$)/.test(value)) return safeURL(value);
  if (!value || /\s/.test(value) || !/^[\p{L}\p{N}\[]/u.test(value)) return '';
  try {
    const url = new URL('https://' + value);
    if (url.username || url.password) return '';
    if (/^[^.]+\.[a-z]{2,}$/i.test(url.hostname)) url.hostname = 'www.' + url.hostname;
    return url.href;
  } catch { return ''; }
}
function closeLink() {
  linkBox.close();
  restore();
}
document.querySelector('#cancelLink').onclick = closeLink;
linkBox.addEventListener('cancel', event => { event.preventDefault(); closeLink(); });
address.oninput = () => address.setCustomValidity('');
linkBox.querySelector('form').onsubmit = event => {
  event.preventDefault();
  const value = address.value.trim(), url = enteredURL(value);
  if (value && !url) {
    address.setCustomValidity('Enter a valid link address.');
    address.reportValidity();
    return;
  }
  closeLink();
  if (!url) document.execCommand('unlink');
  else if (currentRange()?.collapsed) {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.textContent = url;
    document.execCommand('insertHTML', false, anchor.outerHTML);
  } else document.execCommand('createLink', false, url);
  changed();
  toolbar();
};
editor.addEventListener('click', event => {
  const mark = event.target.closest(checkSelector);
  if (mark) {
    event.preventDefault();
    editor.focus();
    toggleMark(mark);
    return;
  }
  const link = event.target.closest('a[href]');
  if (!link || !event.isTrusted || event.button !== 0 || !selection().isCollapsed) return;
  const url = safeURL(link.href);
  if (url) {
    event.preventDefault();
    window.webkit.messageHandlers.openLink.postMessage(url);
  }
});
// The grip is drawn by CSS, so it never enters saved notes or the clipboard.
let drag;
editor.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  if (event.target.matches(checkSelector)) { event.preventDefault(); return; }
  const row = event.target.closest('p,li,div');
  if (!rowMark(row) || event.target !== row) return;
  const box = rowMark(row).getBoundingClientRect();
  const bounds = row.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX >= box.left ||
      event.clientY > box.bottom + 4) return;
  event.preventDefault();
  const branches = checkBranches(row);
  const group = branches.map(items => items[0]);
  drag = {row, group, branches, pointer:event.pointerId};
  editor.setPointerCapture(event.pointerId);
});
const dropLine = document.createElement('div');
dropLine.id = 'check-drop-line';
document.body.append(dropLine);
function targetAt(y) {
  return drag.group.find(row => {
    const rect = row.getBoundingClientRect();
    return y < rect.top + rect.height / 2;
  });
}
editor.addEventListener('pointermove', event => {
  if (drag?.pointer !== event.pointerId) return;
  const next = targetAt(event.clientY);
  const rect = (next || drag.branches.at(-1).at(-1)).getBoundingClientRect();
  Object.assign(dropLine.style, {display:'block', left:rect.left+'px', width:rect.width+'px',
    top:(next ? rect.top : rect.bottom)+'px'});
});
editor.addEventListener('pointerup', event => {
  if (drag?.pointer !== event.pointerId) return;
  const next = targetAt(event.clientY), {row, group, branches} = drag;
  const index = group.indexOf(row);
  if (next !== row && next !== group[index + 1] && (next || row !== group[group.length-1])) {
    placeBranch(branches[index], next || branches.at(-1).at(-1), !next);
    changed();
  }
  editor.focus();
  caretAfterMark(rowMark(row));
  editor.releasePointerCapture(event.pointerId);
});
editor.addEventListener('lostpointercapture', () => { drag = null; dropLine.style.display = 'none'; });
editor.addEventListener('beforeinput', event => {
  if (event.inputType !== 'insertText' || event.data !== ' ' || event.isComposing) return;
  const caret = currentRange();
  if (!caret?.collapsed || listAt(caret)) return;
  const node = caret.startContainer;
  const block = (node.nodeType === 1 ? node : node.parentElement).closest('p,div,article');
  if (!block) return;
  const prefix = caret.cloneRange();
  prefix.setStart(block, 0);
  const content = prefix.cloneContents();
  for (const br of content.querySelectorAll('br')) br.replaceWith('\n');
  for (const child of content.querySelectorAll('p,div,li,ul,ol')) child.append('\n');
  const marker = content.textContent.split('\n').pop();
  if (!['-', '1.', '+'].includes(marker) || rowMark(block)) return;
  event.preventDefault();
  for (let i = 0; i < marker.length; i++) selection().modify('extend', 'backward', 'character');
  document.execCommand('delete');
  if (marker === '+') { checklistCommand('checklist'); return; }
  document.execCommand(marker === '-' ? 'insertUnorderedList' : 'insertOrderedList');
});
bar.addEventListener('mousedown',e=>{if(e.target.closest('button'))e.preventDefault();});
bar.addEventListener('click',e=>{const cmd=e.target.closest('button')?.dataset.cmd;if(cmd)format(cmd);});
list.onchange=()=>format(list.value);
document.addEventListener('keydown',e=>{
  if(linkBox.open || e.isComposing)return;
  if (!findBar.hidden && e.key === 'Escape') {
    e.preventDefault();
    closeFind();
    return;
  }
  if (findBar.contains(e.target)) {
    if (e.target === query && e.key === 'Enter') {
      e.preventDefault();
      findInNote(e.shiftKey ? -1 : 1);
    }
    return;
  }
  if (e.metaKey && e.altKey && !e.shiftKey && !e.ctrlKey && rowMark(rowAtCaret())) {
    const cmd = {Enter:'check', ArrowUp:'checkUp', ArrowDown:'checkDown'}[e.key];
    if (cmd) { e.preventDefault(); checklistCommand(cmd); return; }
  }
  const range=currentRange();
  if (range?.collapsed && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
    const row = rowAtCaret(), mark = rowMark(row);
    if (atCheckboxStart(range, mark)) {
      if (e.key === 'Backspace') {
        e.preventDefault();
        checklistCommand('checklist');
        return;
      }
      if (moveFromCheckboxStart(e.key, row)) {
        e.preventDefault();
        return;
      }
    }
  }
  if (range?.collapsed && e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
    const row = rowAtCaret(), mark = rowMark(row);
    if (mark) {
      e.preventDefault();
      if (range.comparePoint(row, Array.prototype.indexOf.call(row.childNodes, mark) + 1) > 0)
        selection().collapse(row, Array.prototype.indexOf.call(row.childNodes, mark) + 1);
      const depth = checkDepth(row);
      const hasChildren = rowMark(row.nextElementSibling) && checkDepth(row.nextElementSibling) > depth;
      batchingInput = true;
      try {
        document.execCommand('insertParagraph');
        const next = rowAtCaret();
        if (next && next !== row) {
          setCheckDepth(next, depth + (hasChildren ? 1 : 0));
          if (!rowMark(next)) insertMark(next);
        }
      } finally { batchingInput = false; changed(); }
      return;
    }
  }
  if (range?.collapsed && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
    if (e.key === 'Tab' && e.shiftKey && editor.contains(document.activeElement)) {
      const prefix = range.cloneRange();
      prefix.setStart(editor, 0);
      const content = prefix.cloneContents();
      if (!content.textContent && !content.querySelector('br') &&
          ![...editor.querySelectorAll('p,div,li')].some(block =>
            range.comparePoint(block, block.childNodes.length) < 0)) {
        e.preventDefault();
        window.webkit?.messageHandlers.renameNote.postMessage('');
        return;
      }
    }
    const checkRow = rowAtCaret();
    if (e.key === 'Tab' && rowMark(checkRow)) {
      e.preventDefault();
      changeCheckIndent(checkRow, e.shiftKey);
      return;
    }
    const node = range.startContainer;
    const item = (node.nodeType === 1 ? node : node.parentElement)?.closest('li');
    if (item && editor.contains(item)) {
      if (e.key === 'Tab') {
        e.preventDefault();
        if (e.shiftKey) outdentItem(item, range);
        else if (item.previousElementSibling) document.execCommand('indent');
        return;
      }
      const empty = !item.textContent.trim() && !item.querySelector('ul,ol');
      if (empty && !e.shiftKey && e.key === 'Enter') {
        e.preventDefault();
        // An empty item normally ends the list in WebKit. Give the native split
        // a temporary text node so it retains the list and its editing history.
        batchingInput = true;
        const marker = document.createTextNode('\u200b');
        item.prepend(marker);
        selection().collapse(marker, 1);
        try { document.execCommand('insertParagraph'); }
        finally { marker.remove(); batchingInput = false; }
        if (!item.firstChild) item.append(document.createElement('br'));
        changed();
        return;
      }
      if (!e.shiftKey && (e.key === 'Backspace' || (empty && e.key === 'Delete'))) {
        const prefix = range.cloneRange();
        prefix.setStart(item, 0);
        const before = prefix.cloneContents();
        const atMarker = !before.textContent && !before.querySelector('br,ul,ol') &&
          ![...item.querySelectorAll('p,div')].some(block =>
            range.comparePoint(block, block.childNodes.length) < 0);
        if (empty || atMarker) {
          e.preventDefault();
          outdentItem(item, range);
          return;
        }
      }
    }
  }
  if(e.key==='Escape' && (!bar.hidden || (range && !range.collapsed))){
    e.preventDefault();restore();selection().collapseToEnd();saved=null;bar.hidden=true;
  } else if(e.key==='Tab' && !bar.hidden){
    e.preventDefault();const controls=[...bar.querySelectorAll('button,select')],idx=controls.indexOf(document.activeElement);
    controls[(idx<0?(e.shiftKey?controls.length-1:0):(idx+(e.shiftKey?-1:1)+controls.length)%controls.length)].focus();
  }
});
// cloneContents omits the shared ancestor, including the outer list when
// a selection starts in a parent item and ends inside one of its children.
function listOrdinals(list) {
  const items = [...list.children].filter(el => el.localName === 'li');
  let next = list.hasAttribute('start') ? list.start : list.reversed ? items.length : 1;
  return new Map(items.map(item => {
    const value = item.hasAttribute('value') ? item.value : next;
    next = value + (list.reversed ? -1 : 1);
    return [item, value];
  }));
}
function clipboardHTML(range) {
  const fragment = document.createElement('div');
  fragment.append(range.cloneContents());
  const common = range.commonAncestorContainer;
  let node = common.nodeType === 1 ? common : common.parentElement;
  const enclosingList = node.closest('ul,ol');
  const item = node.closest('li');
  let inlineOnly = false;
  if (item) {
    const before = document.createRange(), after = document.createRange();
    before.selectNodeContents(item); before.setEnd(range.startContainer, range.startOffset);
    after.selectNodeContents(item); after.setStart(range.endContainer, range.endOffset);
    inlineOnly = [before, after].some(part => part.toString() || part.cloneContents().querySelector('br,ul,ol'));
  }
  while (node && node !== editor) {
    if (inlineOnly && node.matches('li,p,div,ul,ol')) break;
    const wrapper = node.cloneNode(false);
    if (node.localName === 'ol') {
      const first = [...listOrdinals(node)].find(([li]) => range.intersectsNode(li));
      if (first) wrapper.start = first[1];
    }
    wrapper.append(...fragment.childNodes);
    fragment.append(wrapper);
    if (node === enclosingList) break;
    node = node.parentElement;
  }
  fragment.innerHTML = clean(fragment.innerHTML);
  for (const ordered of fragment.querySelectorAll('ol ol')) {
    if (!ordered.hasAttribute('type')) ordered.type = ordered.matches('ol ol ol') ? 'i' : 'a';
  }
  // Block-based editors expect each list item's text in a paragraph,
  // followed by any nested lists.
  const items = fragment.querySelectorAll('li');
  const endNode = range.endContainer;
  const endItem = (endNode.nodeType === Node.ELEMENT_NODE ? endNode : endNode.parentElement)?.closest('li');
  const endsInsideItem = endItem && range.comparePoint(endItem, endItem.childNodes.length) > 0;
  for (const item of items) {
    // WebKit uses a terminal BR as a caret placeholder. The list item already
    // supplies a line boundary. A partial selection can end at a real soft break.
    if (item.lastChild?.nodeName === 'BR' && !(item === items[items.length - 1] && endsInsideItem)) {
      item.lastChild.remove();
    }
    let paragraph;
    for (const child of [...item.childNodes]) {
      if (child.nodeType === 1 && child.matches('p,ul,ol')) { paragraph = null; continue; }
      if (!paragraph) {
        paragraph = document.createElement('p');
        item.insertBefore(paragraph, child);
      }
      paragraph.append(child);
    }
    if (!item.firstChild || item.firstChild.matches?.('ul,ol')) item.prepend(document.createElement('p'));
  }
  return fragment.innerHTML;
}

// Plain-text paste targets need explicit markers and Markdown indentation.
function clipboardText(html, fallback) {
  const root = document.createElement('div');
  root.innerHTML = html;
  const checks = root.querySelectorAll(checkSelector);
  if (!root.querySelector('ol,ul') && !checks.length) return fallback;
  for (const mark of checks) mark.replaceWith('  '.repeat(Math.min(checkDepth(mark.parentElement), 256)) + (mark.defaultChecked ? '[x] ' : '[ ] '));
  const lines = [];
  function blocks(container, indent) {
    let inline = '';
    function flush() { if (inline) { lines.push(indent + inline); inline = ''; } }
    for (const child of container.childNodes) {
      if (child.nodeType === 1 && child.matches('ol,ul')) {
        flush();
        const ordinals = child.localName === 'ol' ? listOrdinals(child) : null;
        for (const item of child.children) {
          const marker = ordinals ? ordinals.get(item) + '. ' : '- ';
          const first = lines.length;
          const padding = indent + ' '.repeat(marker.length);
          blocks(item, padding);
          if (first === lines.length) lines.push(padding);
          lines[first] = indent + marker + lines[first].slice(padding.length);
        }
      } else if (child.nodeType === 1 && child.matches('p,br')) {
        flush();
        if (child.localName === 'br') lines.push(indent);
        else lines.push(indent + child.innerHTML.split(/<br\s*\/?\s*>/i).map(part => {
          const span = document.createElement('span');
          span.innerHTML = part;
          return span.textContent;
        }).join('\n' + indent));
      } else inline += child.textContent;
    }
    flush();
  }
  blocks(root, '');
  return lines.join('\n');
}
for(const event of ['copy','cut'])editor.addEventListener(event,e=>{
  const r=currentRange();if(!r || r.collapsed)return;
  e.preventDefault();
  const html = clipboardHTML(r);
  e.clipboardData.setData('text/html', html);
  e.clipboardData.setData('text/plain', clipboardText(html, selection().toString()));
  if(event==='cut')document.execCommand('delete');
});
editor.addEventListener('paste',e=>{
  e.preventDefault();const html=e.clipboardData.getData('text/html');
  if(html) {
    const row = rowAtCaret();
    document.execCommand('insertHTML', false, clean(html, rowMark(row) ? checkDepth(row) : 0));
  }
  else document.execCommand('insertText',false,e.clipboardData.getData('text/plain'));
});
editor.addEventListener('drop',e=>e.preventDefault());
editor.oninput = event => { restoreSortedPosition(event); if (!batchingInput) changed(); };
document.addEventListener('selectionchange', () => { normalizeCheckboxCaret(); toolbar(); });
window.addEventListener('resize',layout);window.addEventListener('scroll',layout);
document.execCommand('defaultParagraphSeparator',false,'p');
