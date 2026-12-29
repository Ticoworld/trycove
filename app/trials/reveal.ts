/** How far to scroll so a box can be seen. 0 when it already is. A box taller than the screen shows its start. */
export function revealBy(box:{top:number;bottom:number},view:{top:number;bottom:number},to:'near'|'start'='near') {
  if(box.top<view.top||to==='start'&&box.top>view.bottom)return box.top-view.top;
  return to==='near'&&box.bottom>view.bottom?Math.min(box.bottom-view.bottom,box.top-view.top):0;
}

/** Bring what a tap just opened or changed into view, clear of anything pinned to the top. */
export function reveal(element:Element|null,to:'near'|'start'='near') {
  // The floating companion window has its own page and must not move this one.
  if(!element||element.ownerDocument!==document)return;
  const gap=16,pinned=document.querySelector<HTMLElement>('[data-pinned]')?.offsetHeight??0;
  const top=revealBy(element.getBoundingClientRect(),{top:pinned+gap,bottom:(window.visualViewport?.height??window.innerHeight)-gap},to);
  if(top)window.scrollBy({top,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
}

/** As a ref: for an element that only appears because of a tap. */
export const revealed=(element:Element|null)=>reveal(element);
/** For <details onToggle>. */
export const revealOpened=(event:{currentTarget:HTMLDetailsElement})=>{if(event.currentTarget.open)reveal(event.currentTarget);};

const sentId='sent-feedback';
/** Reload after feedback is sent, landing on the confirmation instead of the old scroll position. */
export function reloadToSent() {
  history.scrollRestoration='manual';
  history.replaceState(history.state,'',`#${sentId}`);
  window.location.reload();
}
export function landOnSent(element:Element|null) {
  if(window.location.hash!==`#${sentId}`)return;
  history.scrollRestoration='auto';
  history.replaceState(history.state,'',window.location.pathname+window.location.search);
  element?.scrollIntoView({block:'start'});
}
