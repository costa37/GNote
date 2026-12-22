(() => {
  function check(ok, message) { if (!ok) throw Error(message); }
  function search(value) {
    query.value = value;
    query.dispatchEvent(new Event('input'));
  }
  function key(key, shiftKey = false) {
    query.dispatchEvent(new KeyboardEvent('keydown', {key, shiftKey, bubbles:true, cancelable:true}));
  }
  loadNote('<p>Fi<b>sh</b> [.*] 🐟</p><ul><li>FISH</li><li>fi</li><li>sh</li></ul><p><input type="checkbox">fish</p>');
  const html = editor.innerHTML;
  selection().collapse(editor, 0);
  findInNote();
  check(document.activeElement === query && !findBar.hidden, 'Find field focus');
  search('fish');
  check(matchCount.textContent === '1 of 3' && activeMatch.toString() === 'Fish', 'Mixed formatting and case');
  check(CSS.highlights.get('matches').size === 3, 'All matches highlighted');
  key('Enter', true);
  check(matchCount.textContent === '3 of 3', 'Wrap backward');
  key('Enter');
  check(matchCount.textContent === '1 of 3', 'Wrap forward');
  nextMatch.click();
  check(matchIndex === 1, 'Next button');
  previousMatch.click();
  check(matchIndex === 0, 'Previous button');
  search('[.*] 🐟');
  check(matches.length === 1 && activeMatch.toString() === query.value, 'Literal punctuation and emoji');
  search('missing');
  check(matchCount.textContent === 'No matches' && nextMatch.disabled, 'No matches');
  search('');
  check(!matchCount.textContent && !matches.length, 'Cleared');
  key('Escape');
  check(findBar.hidden && document.activeElement === editor && !CSS.highlights.size, 'Escape');
  check(editor.innerHTML === html, 'Note unchanged');
  selection().selectAllChildren(editor.querySelector('li'));
  findInNote();
  check(query.value === 'FISH' && matchIndex === 1, 'Selection starts at selected occurrence');
  closeFind();
  selection().collapse(editor, 0);
  findInNote(-1);
  check(matchIndex === 2, 'Previous from start with Find closed');
  findInNote();
  check(matchIndex === 2, 'Refocus preserves match');
  editor.lastChild.append(' fish');
  changed();
  findInNote(1);
  check(matches.length === 4 && matchIndex === 3, 'Navigation flushes pending edits');
  loadNote('<p>cat cat cat</p>');
  selection().collapse(editor, 0);
  findInNote();
  search('cat');
  findInNote(1);
  key('Escape');
  findInNote(-1);
  check(matchIndex === 0, 'Previous skips the last visited match after Escape');
  findInNote(1);
  editor.focus();
  selection().collapse(editor.firstChild.firstChild, 0);
  document.execCommand('insertText', false, 'cat ');
  check(!!findTimer, 'Coalesce edits');
  refreshFind(false);
  check(matchIndex === 2 && activeMatch.startOffset === 8, 'Keep the original match after insertion');
  loadNote('<p>' + 'cat '.repeat(1100) + '</p>');
  selection().collapse(editor, 0);
  findInNote();
  search('cat');
  findInNote(-1);
  check(matchCount.textContent === '1100 of 1100' && activeMatch.startOffset === 4396, 'Navigate beyond highlight limit');
  check(CSS.highlights.get('matches').size <= 500, 'Bound live highlights');
  loadNote('<p>start</p>'.repeat(80) + '<p>end</p>');
  findInNote();
  search('end');
  const rect = activeMatch.getBoundingClientRect();
  check(rect.top >= findBar.offsetHeight && rect.bottom <= innerHeight, 'Scroll to match');
  return 'PASS';
})()
