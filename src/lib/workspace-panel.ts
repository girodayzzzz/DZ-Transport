export function workspacePanel(parent: HTMLElement, closeLabel: string, style: string) {
 const panel = document.createElement('dialog');
 panel.className = style;
 const header = document.createElement('header');
 const title = document.createElement('h2');
 title.id = style.replace(/\s+/g, '-') + '-title';
 panel.setAttribute('aria-labelledby', title.id);
 const close = document.createElement('button');
 close.type = 'button';
 close.className = 'button secondary';
 close.textContent = closeLabel;
 close.addEventListener('click', () => panel.close());
 header.append(title, close);
 const content = document.createElement('div');
 content.className = 'workspace-panel-content';
 panel.append(header, content);
 parent.append(panel);

 let restore: (() => void) | undefined;
 let trigger: HTMLElement | undefined;
 panel.addEventListener('close', () => {
  // A new record may have opened before the previous close event was delivered.
  if (!panel.open) {
   restore?.();
   restore = undefined;
   content.replaceChildren();
   trigger?.focus({preventScroll:true});
   trigger = undefined;
  }
 });

 return {
  content,
  open(heading: string, source?: HTMLElement, invoker?:HTMLElement) {
   restore?.();
   restore = undefined;
   trigger=invoker;
   title.textContent = heading;
   content.replaceChildren();
   if (source) {
    const marker = document.createComment('');
    source.before(marker);
    content.append(source);
    if (source instanceof HTMLDetailsElement) source.open = true;
    restore = () => marker.replaceWith(source);
   }
   if (!panel.open) panel.showModal();
   content.scrollTop = 0;
   close.focus();
  }
 };
}
