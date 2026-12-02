// Run in a fresh WKWebView so native undo history starts with this checklist.
(() => {
  const check = (value, message) => { if (!value) throw Error(message); };
  const nestedRow = name => [...editor.children].find(row => row.textContent === name);
  const focusCheck = name => caretAfterMark(rowMark(nestedRow(name)));
  const toggle = name => rowMark(nestedRow(name)).click();
  const key = key => editor.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles:true, cancelable:true}));
  const tree = '<p><input type=checkbox>A</p><p data-check-depth="1"><input type=checkbox>B</p>' +
    '<p data-check-depth="2"><input type=checkbox checked><strong>C</strong></p>' +
    '<p data-check-depth="1"><input type=checkbox>D</p><p><input type=checkbox>E</p>';
  const outline = () => [...editor.children].map(r => r.textContent + (rowMark(r) ? checkDepth(r) : '-')).join(' ');
  loadNote(tree); focusCheck('B'); key('Backspace');
  check(outline() === 'A0 C1 D1 E0 B-', 'Remove nested marker and promote children: ' + editor.innerHTML);
  check(rowAtCaret() === nestedRow('B') && nestedRow('C').querySelector('strong') && rowMark(nestedRow('C')).checked,
    'Removing marker keeps caret, formatting and checked state');
  document.execCommand('undo');
  check(outline() === 'A0 B1 C2 D1 E0', 'Undo nested marker removal: ' + editor.innerHTML);
  document.execCommand('redo');
  toggle('A');
  check(outline() === 'E0 A0 C1 D1 B-', 'Remaining children move with their parent');
  loadNote(tree); focusCheck('A'); format('checklist');
  check(outline() === 'A- B0 C1 D0 E0', 'Removing root promotes its children');
  loadNote(tree + '<p>F</p>'); const all = document.createRange(); all.selectNodeContents(editor); selectForEdit(all); format('checklist');
  check(outline() === 'A0 B1 C2 D1 E0 F0' && rowMark(nestedRow('C')).checked,
    'Mixed selection preserves existing hierarchy: ' + editor.innerHTML);
  const branchRange = document.createRange();
  branchRange.setStartBefore(nestedRow('B')); branchRange.setEndAfter(nestedRow('C'));
  selectForEdit(branchRange);
  const branchCopy = new DataTransfer();
  editor.dispatchEvent(new ClipboardEvent('copy', {clipboardData:branchCopy}));
  function pasteBranch() {
    editor.dispatchEvent(new ClipboardEvent('paste', {clipboardData:branchCopy, bubbles:true}));
  }
  loadNote('<p><br></p>'); selection().collapse(editor.firstChild, 0); pasteBranch();
  check(outline() === 'B0 C1' && rowMark(nestedRow('C')).checked, 'Paste subtree as standalone checklist: ' + editor.innerHTML);
  loadNote('<p><input type=checkbox>A</p><p data-check-depth="1"><input type=checkbox>B</p>');
  const replace = document.createRange(); replace.selectNodeContents(editor.lastChild); selectForEdit(replace); pasteBranch();
  check(outline() === 'A0 B1 C2', 'Paste subtree into nested checklist: ' + editor.innerHTML);

  loadNote('<p><input type=checkbox>task</p>'.repeat(500));
  const moving = editor.children[250]; caretAfterMark(rowMark(moving));
  const originalRowMark = rowMark, originalChanged = changed;
  let lookups = 0, notifications = 0;
  try {
    rowMark = row => { lookups++; return originalRowMark(row); };
    format('checkUp');
    check(editor.children[249] === moving, 'Move checkbox up one sibling');
    format('checkDown');
    check(editor.children[250] === moving && lookups < 30, 'Manual moves inspect only adjacent branches: ' + lookups);
    changed = () => { notifications++; originalChanged(); };
    key('Enter');
    check(notifications === 1 && editor.children.length === 501 && rowMark(rowAtCaret()),
      'Return publishes one completed checklist edit: ' + notifications);
  } finally { rowMark = originalRowMark; changed = originalChanged; }
  return 'PASS';
})()
