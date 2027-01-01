export const workspaceAppearanceKey='dz-workspace-appearance';

export function mountWorkspaceAppearance(select:HTMLSelectElement) {
 const root=document.documentElement;
 select.setAttribute('data-workspace-appearance-select','');
 select.value=root.dataset.workspaceAppearance ?? 'system';
 select.addEventListener('change',()=>{
  root.dataset.workspaceAppearance=select.value;
  try {localStorage.setItem(workspaceAppearanceKey,select.value);} catch {}
 });
}
