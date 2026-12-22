'use strict';
const findBar = document.querySelector('#findBar');
const query = document.querySelector('#query');
const matchCount = document.querySelector('#matchCount');
const previousMatch = document.querySelector('#previousMatch');
const nextMatch = document.querySelector('#nextMatch');
let matches = [], matchIndex = 0, findOrigin, activeMatch, lastMatch, findTimer;
let highlightedPage = -1;
const highlightLimit = 500;

// Store offsets for all hits, but only create live DOM ranges for the current
// page of highlights. WebKit updates every live range on each text edit.
function matchRange(hit) {
  const range = document.createRange();
  range.setStart(hit.startNode, hit.start);
  range.setEnd(hit.endNode, hit.end);
  return range;
}

// Join inline formatting, keeping offsets in the original text nodes. A block,
// checkbox or line break separates runs, so adjacent rows never form a word.
function findHits(term) {
  const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  const results = [];
  let text = '', nodes = [];
  function flush() {
    let i = 0;
    for (const hit of text.matchAll(pattern)) {
      const end = hit.index + hit[0].length;
      while (nodes[i].end <= hit.index) i++;
      const first = nodes[i];
      while (nodes[i].end < end) i++;
      results.push({startNode:first.node, start:hit.index - first.start,
                    endNode:nodes[i].node, end:end - nodes[i].start});
    }
    text = '';
    nodes = [];
  }
  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      nodes.push({node, start:text.length, end:text.length + node.length});
      text += node.data.replaceAll('\u00a0', ' ');
      return;
    }
    const boundary = /^(P|DIV|LI|UL|OL|BR|INPUT)$/.test(node.nodeName);
    if (boundary && text) flush();
    for (const child of node.childNodes) visit(child);
    if (boundary && text) flush();
  }
  visit(editor);
  flush();
  return results;
}

function showMatch(reveal) {
  activeMatch = matches.length ? matchRange(matches[matchIndex]) : null;
  previousMatch.disabled = nextMatch.disabled = !matches.length;
  matchCount.textContent = activeMatch ? (matchIndex + 1) + ' of ' + matches.length : query.value ? 'No matches' : '';
  const page = Math.floor(matchIndex / highlightLimit);
  if (page !== highlightedPage) {
    highlightedPage = page;
    const start = page * highlightLimit;
    CSS.highlights.set('matches', new Highlight(...matches.slice(start, start + highlightLimit).map(matchRange)));
  }
  CSS.highlights.delete('current-match');
  if (!activeMatch) return;
  CSS.highlights.set('current-match', new Highlight(activeMatch));
  if (!reveal) return;
  const rect = activeMatch.getBoundingClientRect();
  const top = findBar.offsetHeight;
  if (rect.top < top + 6 || rect.bottom > innerHeight - 6)
    window.scrollBy(0, rect.top - (top + innerHeight) / 2);
}

function scheduleFind() {
  lastMatch = null;
  if (findBar.hidden || !query.value) return;
  clearTimeout(findTimer);
  findTimer = setTimeout(() => refreshFind(false), 120);
}

function refreshFind(reveal, backward = false) {
  clearTimeout(findTimer);
  findTimer = null;
  if (findBar.hidden) return;
  matches = query.value ? findHits(query.value.replaceAll('\u00a0', ' ')) : [];
  // A live end point follows the original occurrence even when text is
  // inserted exactly at its start. Fall forward if that occurrence vanished.
  const anchor = reveal ? findOrigin : activeMatch;
  matchIndex = 0;
  if (anchor) {
    const point = anchor.cloneRange();
    point.collapse(reveal);
    const index = matches.findIndex(hit => reveal
      ? point.comparePoint(hit.startNode, hit.start) >= 0
      : point.comparePoint(hit.endNode, hit.end) >= 0);
    if (index >= 0) matchIndex = index;
  }
  if (backward && matches.length) matchIndex = (matchIndex + matches.length - 1) % matches.length;
  highlightedPage = -1;
  showMatch(reveal);
}

function findInNote(step = 0) {
  if (linkBox.open) return;
  if (!step && findBar.contains(document.activeElement)) {
    query.focus({preventScroll:true});
    query.select();
    return;
  }
  if (findBar.hidden || !step) {
    const origin = currentRange();
    if (origin && !findBar.contains(document.activeElement)) {
      findOrigin = origin.cloneRange();
      const selected = selection().toString();
      if (selected && !/[\r\n]/.test(selected)) query.value = selected;
      selection().collapseToStart();
    }
    // Escape leaves the caret at the match end. Resume from the match
    // start for Previous only if the user has left that caret untouched.
    if (step < 0 && lastMatch && origin?.collapsed &&
        origin.compareBoundaryPoints(Range.END_TO_END, lastMatch) === 0) {
      findOrigin = lastMatch;
    }
    lastMatch = null;
    bar.hidden = true;
    findBar.hidden = false;
    query.focus({preventScroll:true});
    query.select();
    refreshFind(true, step < 0);
    layout();
    return;
  }
  if (!findBar.contains(document.activeElement)) query.focus({preventScroll:true});
  if (findTimer) refreshFind(false);
  if (!matches.length) return;
  matchIndex = (matchIndex + step + matches.length) % matches.length;
  showMatch(true);
}

function closeFind() {
  if (findTimer) refreshFind(false);
  const inFind = findBar.contains(document.activeElement);
  lastMatch = inFind ? activeMatch : null;
  const destination = inFind ? activeMatch ?? findOrigin : null;
  activeMatch = null;
  findBar.hidden = true;
  CSS.highlights.delete('matches');
  CSS.highlights.delete('current-match');
  matches = [];
  findOrigin = null;
  editor.focus({preventScroll:true});
  if (destination) selection().collapse(destination.endContainer, destination.endOffset);
  layout();
}

query.onfocus = () => window.webkit?.messageHandlers?.findFocus?.postMessage('in');
query.onblur = () => window.webkit?.messageHandlers?.findFocus?.postMessage('out');
query.oninput = () => refreshFind(true);
previousMatch.onclick = () => findInNote(-1);
nextMatch.onclick = () => findInNote(1);
document.querySelector('#closeFind').onclick = closeFind;
findBar.onmousedown = event => {
  if (event.target.closest('button')) event.preventDefault();
};
