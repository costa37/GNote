// Run in a WKWebView after editor.html loads.
(() => {
  const check = (value, message) => {if (!value) throw Error(message);};
  loadNote('<p></p>');
  function selectContents(node) {
    const range=document.createRange();range.selectNodeContents(node);
    editor.focus();selection().removeAllRanges();selection().addRange(range);
    toolbar();
  }
  selectContents(editor);
  const fixture='<p><b>Bold</b> and <i>italic</i> <a href="https://example.org/">link</a></p><ul><li>one</li></ul><ol><li>two</li></ol>';
  const incoming=new DataTransfer();
  incoming.setData('text/html',fixture);
  editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:incoming}));
  selectContents(editor);
  const outgoing=new DataTransfer();
  editor.dispatchEvent(new ClipboardEvent('copy',{clipboardData:outgoing}));
  const result=document.createElement('div');result.innerHTML=outgoing.getData('text/html');
  for (const [tag,text] of [['strong','Bold'],['em','italic'],['ul li','one'],['ol li','two']]) check(result.querySelector(tag)?.textContent===text,'Clipboard '+tag);
  check(result.querySelector('a')?.href==='https://example.org/','Clipboard link');
  check(!bar.hidden,'Selection toolbar');
  for (const control of bar.querySelectorAll('button,select')) {
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}));
    check(document.activeElement===control,'Tab focus '+control.outerHTML);
  }
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  check(selection().isCollapsed && bar.hidden,'Escape');
  selectContents(editor.querySelector('b,strong'));
  format('italic');
  check(document.queryCommandState('italic'),'Format selection');
  gutter();
  check(document.querySelector('#numbers').childElementCount===3,'Logical lines');
  check(!clean('<img src=x><a href="javascript:alert(1)">x</a>').includes('javascript'),'Pasted links');
  for (const [input, expected] of [
    ['example.org', 'https://www.example.org/'],
    ['www.example.org/docs', 'https://www.example.org/docs'],
    ['docs.example.org/help', 'https://docs.example.org/help'],
    ['http://example.org/a', 'http://example.org/a'],
    ['javascript:alert(1)', '']
  ]) check(enteredURL(input) === expected, 'Link address ' + input);
  loadNote('<p>Website</p>');
  selectContents(editor.querySelector('p'));
  format('link');
  address.value = 'example.org';
  address.form.requestSubmit();
  check(editor.querySelector('a')?.href === 'https://www.example.org/', 'Save selected link');
  check(editor.textContent === 'Website', 'Preserve link label');
  for (const [prefix, tag] of [['-', 'ul'], ['1.', 'ol'], ['text -', null]]) {
    loadNote('<p>' + prefix + '</p>');
    selectContents(editor.querySelector('p'));
    selection().collapseToEnd();
    editor.dispatchEvent(new InputEvent('beforeinput', {inputType:'insertText', data:' ', cancelable:true}));
    if (tag) check(editor.querySelector(tag + ' li') && editor.textContent.trim() === '', 'List shortcut ' + prefix);
    else check(!editor.querySelector('li'), 'Skip inline marker');
  }
  function key(key, shiftKey = false) {
    editor.dispatchEvent(new KeyboardEvent('keydown', {key, shiftKey, bubbles:true, cancelable:true}));
  }
  for(const tag of ['ol','ul']){
 loadNote('<'+tag+'><li>Parent</li><li><br></li></'+tag+'>');
 selection().collapse(editor.querySelectorAll('li')[1],0);
 key('Enter');check(editor.querySelectorAll('li').length===3 && editor.textContent === 'Parent','empty Enter');
 document.execCommand('insertText',false,'child');check(editor.querySelectorAll('li')[2].textContent==='child','caret after Enter');
 key('Tab');const copy=document.createElement('div');copy.innerHTML=clean(editor.innerHTML);check(copy.querySelector('li > '+tag+' > li')?.textContent==='child','nested');
 key('Tab',true);check(editor.querySelectorAll(tag+' > li').length===3 && !editor.querySelector(tag+' '+tag),'outdent');
 selection().collapse(editor.querySelectorAll('li')[1],0);key('Backspace');check(editor.querySelectorAll('li').length===2,'delete');
 loadNote('<p>line</p>');selection().collapse(editor.firstChild.firstChild,1);format(tag);check(!!editor.querySelector(tag),'menu on');format(tag);check(!editor.querySelector(tag),'menu off');
}
  function copyRange(range) {
    selection().removeAllRanges();
    selection().addRange(range);
    const data = new DataTransfer();
    editor.dispatchEvent(new ClipboardEvent('copy', {clipboardData:data}));
    return data;
  }
  for (const tags of [['ul','ul','ul'], ['ol','ol','ol'], ['ol','ul','ol']]) {
    const [a,b,c] = tags;
    // The actual DOM from WebKit's indent command before saving/reopening.
    editor.innerHTML = `<${a}><li>Ccssc</li><${b}><li>Ccc</li><${c}><li>Xwcsc</li></${c}></${b}></${a}>`;
    const range = document.createRange();
    const items = editor.querySelectorAll('li');
    range.setStart(items[0].firstChild, 0);
    range.setEnd(items[2].firstChild, 5);
    const data = copyRange(range);
    const html = data.getData('text/html');
    const result = document.createElement('div');
    result.innerHTML = html;
    const hierarchy = `:scope > ${a} > li > ${b} > li > ${c} > li`;
    check(result.querySelector(hierarchy)?.textContent === 'Xwcsc', 'Selected nested list HTML ' + html);
    if (a === 'ol' && b === 'ol') {
      check(result.querySelector('ol ol')?.type === 'a' && result.querySelector('ol ol ol')?.type === 'i', 'Ordered marker styles');
    }
    let indent = '';
    const expected = tags.map((tag,i) => {
      const marker = tag === 'ol' ? '1. ' : '- ';
      const line = indent + marker + ['Ccssc','Ccc','Xwcsc'][i];
      indent += ' '.repeat(marker.length);
      return line;
    }).join('\n');
    check(data.getData('text/plain') === expected, 'Plain text hierarchy');
    loadNote('');
    selection().collapse(editor,0);
    editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data}));
    result.innerHTML = clean(editor.innerHTML);
    check(result.querySelector(hierarchy)?.textContent === 'Xwcsc', 'Round trip ' + result.innerHTML);
  }
  loadNote('<ol start="4"><li>previous</li><li>selected</li></ol>');
  const partial = document.createRange();
  partial.selectNodeContents(editor.querySelectorAll('li')[1]);
  check(copyRange(partial).getData('text/plain') === '5. selected', 'Partial numbering');
  for (const tag of ['ul', 'ol']) {
    loadNote(`<${tag}><li>Before</li><li><strong>Keep me</strong></li><li>After</li></${tag}>`);
    let text = editor.querySelector('strong').firstChild;
    selection().collapse(text, 1);
    const mid = new KeyboardEvent('keydown', {key:'Backspace', bubbles:true, cancelable:true});
    editor.dispatchEvent(mid);
    check(!mid.defaultPrevented, 'Inside item uses ordinary character deletion');
    selection().collapse(text, 0);
    key('Backspace');
    check(editor.querySelector('strong')?.textContent === 'Keep me' && !editor.querySelector('strong').closest('li'), 'Remove marker, preserve formatted text');
    check([...editor.querySelectorAll('li')].map(li => li.textContent).join('|') === 'Before|After', 'Sibling markers remain');
    document.execCommand('undo');
    check(editor.querySelector('strong')?.closest('li'), 'Undo restores marker');
    loadNote(`<${tag}><li>Parent<${tag}><li>Child</li></${tag}></li></${tag}>`);
    selection().collapse(editor.querySelector('li li').firstChild,0);
    key('Backspace');
    check([...editor.querySelectorAll(':scope > '+tag+' > li')].map(li => li.textContent).join('|') === 'Parent|Child', 'Promote nested item with text');
  }
  loadNote('<ol reversed><li value="9"><b>nine words</b></li><li>eight</li></ol>');
  const word = document.createRange(), bold = editor.querySelector('strong').firstChild;
  word.setStart(bold, 0); word.setEnd(bold, 4);
  const copiedWord = copyRange(word);
  check(copiedWord.getData('text/plain') === 'nine' && copiedWord.getData('text/html') === '<strong>nine</strong>', 'Inline list selection');
  word.selectNodeContents(editor);
  check(copyRange(word).getData('text/plain') === '9. nine words\n8. eight', 'Descending explicit ordinals');
  check(clean('<div><p>a</p><p>b</p></div>') === '<p>a</p><p>b</p>', 'Block wrapper import');
  loadNote('<p>line</p>'.repeat(1000));
  window.scrollTo(0, document.body.scrollHeight / 2);
  gutter();
  const labels = document.querySelectorAll('#numbers span');
  check(labels.length > 0 && labels.length < 100 && Number(labels[0].textContent) > 100, 'Scrolled gutter is windowed and correctly numbered');
  for (const tag of ['ul', 'ol']) {
    const legacy = '<p>Two issues:</p><p><' + tag + '><li>First</li><li>Second</li></' + tag + '></p>';
    loadNote(legacy);
    check(editor.querySelectorAll(':scope > p').length === 1, 'Legacy wrapper on reopen');
    const all = document.createRange(); all.selectNodeContents(editor);
    const data = copyRange(all);
    const marker = tag === 'ul' ? ['- ', '- '] : ['1. ', '2. '];
    check(data.getData('text/plain') === 'Two issues:\n' + marker[0] + 'First\n' + marker[1] + 'Second', 'Tight paragraph/list plain clipboard');
    check(!data.getData('text/html').includes('<p></p>'), 'Tight rich clipboard');
  }
  // WebKit keeps a caret BR after the text in list items made from selected lines.
  for (const tag of ['ul', 'ol']) {
    const source = 'Intro:<p><' + tag + '><li>First<br></li><li><strong>Second</strong><br></li><li>Third<br></li></' + tag + '></p>';
    loadNote(source);
    const range = document.createRange();
    range.selectNodeContents(editor);
    const data = copyRange(range);
    const expected = ['First', 'Second', 'Third'].map((text, index) => (tag === 'ul' ? '- ' : (index + 1) + '. ') + text);
    check(data.getData('text/plain') === ['Intro:', ...expected].join('\n'), 'One line per copied list item: ' + JSON.stringify(data.getData('text/plain')));
    const rich = document.createElement('div');
    rich.innerHTML = data.getData('text/html');
    check(rich.querySelectorAll(tag + ' > li').length === 3 && !rich.querySelector('li br') &&
          rich.querySelector('strong')?.textContent === 'Second', 'Rich paste keeps three tight, formatted list items');
    check(editor.querySelectorAll('li > br').length === 3, 'Copy leaves editor caret placeholders intact');
  }
  loadNote('<ul><li>A<br>B<br><br></li><li><br></li><li>C<br>D</li></ul>');
  const breaks = document.createRange();
  breaks.selectNodeContents(editor);
  check(copyRange(breaks).getData('text/plain') === '- A\n  B\n  \n- \n- C\n  D', 'Keep deliberate breaks and empty list items');
  breaks.setEnd(editor.querySelector('li:last-child'), 2);
  check(copyRange(breaks).getData('text/plain').endsWith('- C\n  '), 'Keep a selected soft break before unselected text');
  check(clean('<p>Intro</p><p><br></p><ul><li>A</li></ul>').includes('<p><br></p>'), 'Intentional blank line survives');
  autoSortCheckboxes = false;
  loadNote('<p>First</p><p><strong>Second</strong></p>');
  selection().collapse(editor.firstChild.firstChild, 0); format('checklist');
  selection().collapse(editor.lastChild.querySelector('strong').firstChild, 0); format('checklist');
  check(editor.querySelectorAll(checkSelector).length === 2, 'Create checklist rows');
  format('check');
  check(editor.lastChild.querySelector('input:checked'), 'Keyboard toggle');
  const checklistRange = document.createRange(); checklistRange.selectNodeContents(editor);
  const checklistCopy = copyRange(checklistRange);
  check(checklistCopy.getData('text/plain') === '[ ] First\n[x] Second', 'Plain clipboard preserves checked state');
  selection().collapse(editor.lastChild, 1);
  format('checkUp');
  check(editor.firstChild.querySelector('strong')?.textContent === 'Second', 'Move formatted item up');
  format('checkDown');
  loadNote(editor.innerHTML);
  check(editor.lastChild.querySelector('input:checked'), 'Moved state survives reopening');
  editor.lastChild.querySelector(checkSelector).click();
  check(editor.lastChild.querySelector('input:not(:checked)'), 'Click to uncheck');
  selection().collapse(editor.lastChild.querySelector('strong').firstChild,6);
  key('Enter');
  check(editor.children.length === 3 && rowMark(editor.lastChild)?.checked === false, 'Continue checklist');
  loadNote(''); selection().collapse(editor,0); format('checklist');
  check(editor.querySelector(checkSelector), 'Start empty checklist');
  loadNote('<p>+</p><ul><li>bullet</li></ul><ol><li>number</li></ol>');
  selection().collapse(editor.firstChild.firstChild, 1);
  editor.dispatchEvent(new InputEvent('beforeinput', {inputType:'insertText', data:' ', cancelable:true}));
  check(rowMark(editor.firstChild) && !editor.textContent.includes('+'), 'Plus and space makes checkbox');
  document.execCommand('insertText', false, 'task');
  check(editor.firstChild.textContent === 'task' && editor.firstChild.firstChild.matches(checkSelector), 'Typing after checkbox');
  const label = editor.firstChild.querySelector('input').nextSibling;
  selection().collapse(label, 2);
  editor.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter',metaKey:true,altKey:true,bubbles:true,cancelable:true}));
  check(rowMark(editor.firstChild).checked && selection().anchorNode === label && selection().anchorOffset === 2, 'Toggle keeps text caret');
  for (const size of [12,24,48]) {
    editor.style.fontSize = size+'px';
    check(Math.abs(rowMark(editor.firstChild).getBoundingClientRect().width - size*1.03) < 1, 'Checkbox scales with text');
    for (const li of editor.querySelectorAll('li')) check(parseFloat(getComputedStyle(li,'::marker').fontSize) === size, 'List marker size');
  }
  loadNote('<p><input type="checkbox">A</p><p><input type="checkbox" checked>B</p>');
  editor.setPointerCapture = () => {};
  editor.releasePointerCapture = () => editor.dispatchEvent(new Event('lostpointercapture'));
  const first = editor.firstChild, last = editor.lastChild;
  const rect = first.getBoundingClientRect();
  first.dispatchEvent(new PointerEvent('pointerdown',{pointerId:1,clientX:rect.left+2,clientY:rect.top+5,bubbles:true,cancelable:true}));
  editor.dispatchEvent(new PointerEvent('pointerup',{pointerId:1,clientY:last.getBoundingClientRect().bottom,bubbles:true}));
  check(editor.lastChild === first && rowMark(editor.firstChild).checked, 'Drag grip reorders rows with state');
  loadNote('<p>Text</p>');selection().collapse(editor.firstChild.firstChild, 0);
  for (const cmd of ['ul','ol','checklist','ul','checklist']) {
    format(cmd);
    check(styleAtCaret() === cmd, 'Switch style to ' + cmd + ' in ' + editor.innerHTML);
    check(!(editor.querySelector('li') && editor.querySelector(checkSelector)), 'Avoid mixed markers');
  }
  format('checklist');
  check(styleAtCaret() === 'none' && editor.textContent === 'Text', 'Toggle off without changing text');
  for (const size of [12, 16, 32]) {
    editor.style.fontSize = size + 'px';
    editor.style.setProperty('--document-font-size', size + 'px');
    loadNote('<p>+</p>');
    selection().collapse(editor.firstChild.firstChild, 1);
    editor.dispatchEvent(new InputEvent('beforeinput', {inputType:'insertText', data:' ', cancelable:true}));
    key('Enter');
    loadNote(editor.innerHTML + '<p><br></p>');
    selection().collapse(editor.lastChild, 0);
    format('checklist');
    const rows = [...editor.children];
    check(rows.length === 3 && rows.every(row => rowMark(row)), 'Shortcut, Return and menu create checkboxes');
    const grips = rows.map(row => {
      const style = getComputedStyle(row, '::before');
      return [style.width, style.height, style.backgroundSize, style.fontSize].join('|');
    });
    check(new Set(grips).size === 1, 'Same six-dot grip geometry across entry points');
    check(rows.every(row => getComputedStyle(rowMark(row)).position === 'absolute' && row.querySelector('br')), 'Empty text line is independent of marker baseline');
  }
  loadNote('<p><input type="checkbox">one</p><p><input type="checkbox" checked><br></p><p><input type="checkbox"><b>two</b></p>');
  caretAfterMark(rowMark(editor.lastChild));
  for (const [arrow, index] of [['ArrowUp',1],['ArrowUp',0],['ArrowDown',1],['ArrowDown',2],['ArrowLeft',1]]) {
    key(arrow); check(rowAtCaret() === editor.children[index], 'Single arrow press ' + arrow);
  }
  key('Backspace');
  check(!rowMark(editor.children[1]) && editor.querySelectorAll(checkSelector).length === 2, 'Remove empty checkbox on first Delete');
  caretAfterMark(rowMark(editor.lastChild));
  key('Backspace');
  check(editor.querySelector('strong')?.textContent === 'two' && !rowMark(editor.lastChild), 'One Delete keeps formatted text');
  document.execCommand('undo');
  check(rowMark(editor.lastChild), 'Undo restores the checkbox');
  autoSortCheckboxes = true;
  loadNote('<p><input type=checkbox>Other</p><p><br></p><p><input type=checkbox>A</p><p><input type=checkbox>B</p><p><input type=checkbox><strong>C</strong></p><p><input type=checkbox>D</p><p>Heading</p><p><input type=checkbox>Separate</p>');
  const rows = () => [...editor.children].slice(2,6);
  const order = () => rows().map(r=>r.textContent).join('');
  caretAfterMark(rowMark(rows()[2]));
  format('check');
  check(order()==='ABDC' && rowAtCaret()===rows()[2] && rowMark(rows()[3]).checked, 'Check moves third row to bottom with caret on D');
  document.execCommand('undo');
  check(order()==='ABCD' && !rowMark(rows()[2]).checked,'Undo restores position and state');
  document.execCommand('redo');
  check(order()==='ABDC' && rowMark(rows()[3]).checked,'Redo restores sorted position and state');
  rowMark(rows()[3]).click();
  check(order()==='CABD' && rowAtCaret()===rows()[0] && !rowMark(rows()[0]).checked, 'Uncheck moves to top with focus');
  check(rows()[0].querySelector('strong')?.textContent==='C' && editor.lastChild.textContent==='Separate', 'Formatting and checklist boundaries');
  caretAfterMark(rowMark(rows()[3])); format('check');
  check(order()==='CABD' && rowAtCaret()===rows()[3], 'Checking last row retains focus');
  loadNote(editor.innerHTML);
  check(order()==='CABD' && rowMark(rows()[3]).checked, 'Saved order and checked state survive reopening');
  caretAfterMark(rowMark(rows()[3])); format('checkUp');
  check(order()==='CADB' && rowMark(rows()[2]).checked, 'Manual move overrides automatic position');
  loadNote(editor.innerHTML);
  check(order()==='CADB' && rowMark(rows()[2]).checked, 'Manual position survives reopening with sorting on');
  autoSortCheckboxes = false; autoSortCheckboxes = true;
  check(order()==='CADB', 'Enabling sorting leaves manual order alone');
  caretAfterMark(rowMark(rows()[2])); format('check');
  check(order()==='DCAB' && rowAtCaret()===rows()[0], 'Next change of status moves the manually positioned row');
  loadNote(['A','B','C','D','E'].map(t => '<p><input type=checkbox>' + t + '</p>').join(''));
  const nestedRow = t => [...editor.children].find(el => el.textContent === t);
  const focusCheck = t => caretAfterMark(rowMark(nestedRow(t)));
  const nest = t => { focusCheck(t); key('Tab'); };
  const toggle = t => rowMark(nestedRow(t)).click();
  nest('A');
  check(checkDepth(nestedRow('A')) === 0, 'First checkbox needs a parent to indent');
  nest('B'); nest('C'); nest('C'); nest('D');
  check(checkDepth(nestedRow('C')) === 2, 'Tab creates grandchildren');
  check(rowMark(nestedRow('B')).getBoundingClientRect().left > rowMark(nestedRow('A')).getBoundingClientRect().left, 'Nested checkbox is indented');
  toggle('B');
  check(editor.textContent === 'ADBCE' && !rowMark(nestedRow('C')).checked, 'Check a child with its subtree within its parent');
  toggle('A');
  check(editor.textContent === 'EADBC', 'Check parent moves entire branch');
  document.execCommand('undo');
  check(!rowMark(nestedRow('A')).checked && editor.firstChild === nestedRow('A'), 'Undo parent move');
  document.execCommand('redo');
  check(editor.textContent === 'EADBC', 'Redo parent move');
  toggle('A');
  check(editor.textContent === 'ADBCE' && rowMark(nestedRow('B')).checked && !rowMark(nestedRow('C')).checked, 'Uncheck parent preserves child states');
  loadNote(editor.innerHTML);
  check(checkDepth(nestedRow('C')) === 2 && rowMark(nestedRow('B')).checked, 'Reopen nested checklist');
  focusCheck('D'); key('Tab', true);
  check(editor.textContent === 'ABCDE' && checkDepth(nestedRow('D')) === 0, 'Outdent keeps following children under their parent');
  document.execCommand('undo');
  check(editor.textContent === 'ADBCE' && checkDepth(nestedRow('D')) === 1, 'Undo outdent restores depth and order');
  focusCheck('B'); format('checkUp');
  check(editor.textContent === 'ABCDE', 'Manual move carries descendants');
  autoSortCheckboxes = false;
  toggle('A');
  check(editor.textContent === 'ABCDE' && !rowMark(nestedRow('C')).checked, 'Sorting off keeps the branch in place');
  autoSortCheckboxes = true;
  const nestedCopy = document.createRange();
  nestedCopy.selectNodeContents(editor);
  check(copyRange(nestedCopy).getData('text/plain').includes('  [x] B\n    [ ] C'), 'Copy preserves nested checkbox indentation');
  focusCheck('C'); key('Enter');
  check(checkDepth(rowAtCaret()) === 2 && !rowMark(rowAtCaret()).checked, 'Enter continues nested level');
  for (const cmd of ['checklist', 'ol', 'ul']) {
    loadNote('<p>Before</p><p>First</p><p><br></p><p><strong>Last</strong></p><p>After</p>');
    selection().setBaseAndExtent(editor.children[3].firstChild.firstChild, 2, editor.children[1].firstChild, 2);
    format(cmd);
    const items = cmd === 'checklist' ? [...editor.children].filter(rowMark) : [...editor.querySelectorAll(cmd + ' > li')];
    check(items.map(row => row.textContent).join('|') === 'First||Last', cmd + ' formats each selected line: ' + editor.innerHTML);
    check(items[2].querySelector('strong,b') && editor.firstChild.textContent === 'Before' && editor.lastChild.textContent === 'After', cmd + ' keeps formatting and neighboring lines');
    if (cmd === 'checklist') {
      document.execCommand('undo');
      check(!editor.querySelector(checkSelector) && editor.children.length === 5, 'Undo the entire checklist selection');
      document.execCommand('redo');
      selectContents(editor);
      format('ol');
      check(editor.querySelectorAll('ol > li').length === 5 && !editor.querySelector(checkSelector), 'Number every selected line including former checkboxes: ' + editor.innerHTML);
    }
  }
  for (const html of ['A<br>B<br>C', '<p>A<br>B<br>C</p>', '<ol><li>A</li><li>B</li><li>C</li></ol>', '<p><input type="checkbox" checked>A</p><p>B</p><p>C</p>']) {
    loadNote(html);
    selectContents(editor);
    format('checklist');
    check([...editor.children].filter(rowMark).map(row => row.textContent).join('|') === 'A|B|C', 'Checklist conversion: ' + editor.innerHTML);
    check(!!editor.querySelector('input:checked') === html.includes('checked'), 'Preserve existing check state');
    format('checklist');
    check(!editor.querySelector(checkSelector) && editor.textContent === 'ABC', 'Remove selected checkboxes: ' + editor.innerHTML);
  }
  loadNote('<p>One</p><p>Two</p><p><em>Three</em></p>');
  selection().setBaseAndExtent(editor.firstChild.firstChild, 1, editor.lastChild.firstChild.firstChild, 0);
  format('checklist');
  check(editor.querySelectorAll(checkSelector).length === 2 && !rowMark(editor.lastChild), 'Exclude the row where selection ends at offset zero');
  loadNote('<p><strong>One<br>Two<br>Three</strong></p>');
  selectContents(editor);
  format('checklist');
  check([...editor.children].every(row => rowMark(row) && row.querySelector('b,strong')?.textContent === row.textContent) && editor.children.length === 3, 'Keep rich text across soft breaks: ' + editor.innerHTML);
  loadNote('<p>A\n\nB</p>');
  selectContents(editor);
  format('checklist');
  check([...editor.children].filter(rowMark).map(row => row.textContent).join('|') === 'A||B', 'Preserve blank lines in plain text');
  return 'PASS';
})()
