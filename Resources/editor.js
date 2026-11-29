'use strict';
const editor = document.querySelector('#editor'), bar = document.querySelector('#bar');
const list = bar.querySelector('select'), linkBox = document.querySelector('#linkBox');
const address = document.querySelector('#address'), selection = () => window.getSelection();
let saved, frame, loaded = false;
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
function changed(){if(loaded) window.webkit?.messageHandlers.note.postMessage(editor.innerHTML);layout();}
function loadNote(html){editor.innerHTML=clean(html);loaded=true;editor.focus();layout();}
function format(cmd) {
  const range=currentRange(); if (range) saved=range.cloneRange();
  restore();
  if(cmd==='link') {address.value=(saved?.startContainer.parentElement?.closest('a')?.href || '');linkBox.showModal();address.focus();return;}
  if (['ul','ol','none'].includes(cmd)) {
    const type = cmd==='none' ? (currentRange() && listAt(currentRange())?.localName) : cmd;
    if(type && (cmd==='none' || type !== listAt(currentRange())?.localName)) document.execCommand(type==='ul'?'insertUnorderedList':'insertOrderedList');
  } else document.execCommand(cmd);
  toolbar();
}
linkBox.addEventListener('close',()=>{restore();if(linkBox.returnValue==='apply'){const url=safeURL(address.value);if(url)document.execCommand('createLink',false,url);else if(!address.value)document.execCommand('unlink');}toolbar();});
bar.addEventListener('mousedown',e=>{if(e.target.closest('button'))e.preventDefault();});
bar.addEventListener('click',e=>{const cmd=e.target.closest('button')?.dataset.cmd;if(cmd)format(cmd);});
list.onchange=()=>format(list.value);
document.addEventListener('keydown',e=>{
  if(linkBox.open)return;
  const range=currentRange();
  if(e.key==='Escape' && (!bar.hidden || (range && !range.collapsed))){
    e.preventDefault();restore();selection().collapseToEnd();saved=null;bar.hidden=true;
  } else if(e.key==='Tab' && !bar.hidden){
    e.preventDefault();const controls=[...bar.querySelectorAll('button,select')],idx=controls.indexOf(document.activeElement);
    controls[(idx<0?(e.shiftKey?controls.length-1:0):(idx+(e.shiftKey?-1:1)+controls.length)%controls.length)].focus();
  }
});
function clipboardHTML(r) {
  const div=document.createElement('div');div.append(r.cloneContents());
  const parent=listAt(r);
  if(parent && !div.querySelector('ul,ol')) {
    const wrap=document.createElement(parent.localName);
    if(!div.querySelector('li')) {const li=document.createElement('li');li.append(...div.childNodes);wrap.append(li);}
    else wrap.append(...div.childNodes);
    div.append(wrap);
  }
  // cloneContents omits common ancestors when copying part of a styled run.
  let n=r.commonAncestorContainer;
  for(let p=n.nodeType===1?n:n.parentElement;p && p!==editor;p=p.parentElement){
    if(/^(STRONG|B|I|EM|A|SPAN)$/.test(p.tagName)){const shell=p.cloneNode(false);shell.append(...div.childNodes);div.append(shell);}
  }
  return clean(div.innerHTML);
}
for(const event of ['copy','cut'])editor.addEventListener(event,e=>{
  const r=currentRange();if(!r || r.collapsed)return;
  e.preventDefault();e.clipboardData.setData('text/html',clipboardHTML(r));e.clipboardData.setData('text/plain',selection().toString());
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
