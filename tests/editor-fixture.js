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
  return 'PASS';
})()
