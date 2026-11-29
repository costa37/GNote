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
  return 'PASS';
})()
