'use strict';
const editor = document.querySelector('#editor'), bar = document.querySelector('#bar');
const list = bar.querySelector('select'), linkBox = document.querySelector('#linkBox');
const address = document.querySelector('#address'), selection = () => window.getSelection();
let saved, frame, loaded = false, splittingEmptyItem = false;
function safeURL(value) {
  try { const url = new URL(value); return ['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol) ? url.href : ''; }
  catch { return ''; }
}
// Convert browser and native clipboard variants to a small semantic HTML vocabulary.
function clean(source) {
  const template = document.createElement('template');
  template.innerHTML = source;
  function convert(node) {
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.data);
    const fragment = document.createDocumentFragment();
    if (node.nodeType !== Node.ELEMENT_NODE || /^(SCRIPT|STYLE|HEAD|IFRAME|OBJECT|SVG|MATH|TEMPLATE)$/.test(node.tagName)) return fragment;
    let tag = ({B:'strong', I:'em', DIV:'p'})[node.tagName] || node.localName;
    const result = ['p','br','strong','em','ul','ol','li','a'].includes(tag) ? document.createElement(tag) : fragment;
    if (tag === 'a' && safeURL(node.getAttribute('href'))) result.href = safeURL(node.getAttribute('href'));
    if (tag === 'ol' && node.hasAttribute('start')) result.start = node.start;
    if (tag === 'ol' && ['1','a','A','i','I'].includes(node.type)) result.type = node.type;
    let content = document.createDocumentFragment();
    for (const child of node.childNodes) content.append(convert(child));
    for (const [style, enabled] of [['strong', /^(bold|[6-9]00)$/.test(node.style.fontWeight)], ['em', node.style.fontStyle === 'italic']]) {
      if (enabled && style !== tag) {const wrapper = document.createElement(style); wrapper.append(content); content = wrapper;}
    }
    result.append(content);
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
function toolbar() {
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
  list.value = listAt(range)?.localName || 'none';
  for (const name of ['bold','italic']) bar.querySelector('[data-cmd='+name+']').setAttribute('aria-pressed', document.queryCommandState(name));
}
function gutter() {
  // Count logical lines, keeping each number aligned to its first visual row.
  const tops = new Set(), origin = editor.getBoundingClientRect().top;
  function mark(node, offset) {
    const r = document.createRange(); r.setStart(node, offset); r.collapse(true);
    const rect = r.getClientRects()[0];
    if (rect?.height) tops.add(Math.round(rect.top - origin));
  }
  // Inline runs on a wrapped line belong to the same logical line.
  let start = true;
  function walk(n) {
    if (n.nodeType === 3) {
      if (start && n.length) mark(n,0);
      if (n.length) start=false;
      for(let i=0;i<n.length;i++) if(n.data[i]==='\n'){if(i+1<n.length) mark(n,i+1);else start=true;}
      return;
    }
    if (n.nodeType !== 1) return;
    if (n.tagName === 'BR') {if(start) tops.add(Math.round(n.getBoundingClientRect().top-origin));start=true;return;}
    const block = /^(P|DIV|LI|UL|OL)$/.test(n.tagName);
    if(block) start=true;
    for(const child of n.childNodes) walk(child);
    if(block) start=true;
  }
  walk(editor);
  if(!tops.size) tops.add(3);
  const fragment=document.createDocumentFragment();
  [...tops].sort((a,b)=>a-b).forEach((top,i)=>{const el=document.createElement('span');el.style.top=(editor.offsetTop+top-3)+'px';el.textContent=i+1;fragment.append(el);});
  document.querySelector('#numbers').replaceChildren(fragment);
}
function layout(){ cancelAnimationFrame(frame); frame=requestAnimationFrame(()=>{gutter();toolbar();}); }
function changed(){if(loaded && !splittingEmptyItem) window.webkit?.messageHandlers.note.postMessage(editor.querySelector('li + ul, li + ol') ? clean(editor.innerHTML) : editor.innerHTML);layout();}
function loadNote(html){editor.innerHTML=clean(html);loaded=true;editor.focus();layout();}
function format(cmd) {
  const range=currentRange(); if (range) saved=range.cloneRange();
  restore();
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
  const link = event.target.closest('a[href]');
  if (!link || !event.isTrusted || event.button !== 0 || !selection().isCollapsed) return;
  const url = safeURL(link.href);
  if (url) {
    event.preventDefault();
    window.webkit.messageHandlers.openLink.postMessage(url);
  }
});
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
  if (marker !== '-' && marker !== '1.') return;
  event.preventDefault();
  for (let i = 0; i < marker.length; i++) selection().modify('extend', 'backward', 'character');
  document.execCommand('delete');
  document.execCommand(marker === '-' ? 'insertUnorderedList' : 'insertOrderedList');
});
bar.addEventListener('mousedown',e=>{if(e.target.closest('button'))e.preventDefault();});
bar.addEventListener('click',e=>{const cmd=e.target.closest('button')?.dataset.cmd;if(cmd)format(cmd);});
list.onchange=()=>format(list.value);
document.addEventListener('keydown',e=>{
  if(linkBox.open)return;
  const range=currentRange();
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
        splittingEmptyItem = true;
        const marker = document.createTextNode('\u200b');
        item.prepend(marker);
        selection().collapse(marker, 1);
        try { document.execCommand('insertParagraph'); }
        finally { marker.remove(); splittingEmptyItem = false; }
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
function clipboardHTML(range) {
  const fragment = document.createElement('div');
  fragment.append(range.cloneContents());
  const common = range.commonAncestorContainer;
  let node = common.nodeType === 1 ? common : common.parentElement;
  const enclosingList = node.closest('ul,ol');
  while (node && node !== editor) {
    const wrapper = node.cloneNode(false);
    if (node.localName === 'ol') {
      const siblings = [...node.children].filter(el => el.localName === 'li');
      const first = siblings.findIndex(li => range.intersectsNode(li));
      if (first > 0) wrapper.start = node.start + first;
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
  for (const item of fragment.querySelectorAll('li')) {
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
  if (!root.querySelector('ol,ul')) return fallback;
  const lines = [];
  function blocks(container, indent) {
    let inline = '';
    function flush() { if (inline) { lines.push(indent + inline); inline = ''; } }
    for (const child of container.childNodes) {
      if (child.nodeType === 1 && child.matches('ol,ul')) {
        flush();
        let ordinal = child.localName === 'ol' ? child.start : 1;
        for (const item of child.children) {
          const marker = child.localName === 'ol' ? (ordinal++) + '. ' : '- ';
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
  if(html) document.execCommand('insertHTML',false,clean(html));
  else document.execCommand('insertText',false,e.clipboardData.getData('text/plain'));
});
editor.addEventListener('drop',e=>e.preventDefault());
editor.oninput=changed;
document.addEventListener('selectionchange',toolbar);
window.addEventListener('resize',layout);window.addEventListener('scroll',toolbar);
document.execCommand('defaultParagraphSeparator',false,'p');
