(async function(){
  'use strict';
  const loading=document.getElementById('loading'),form=document.querySelector('form');
  const auth=await Promise.resolve(window.ChemAuth?.ready).catch(()=>null);
  const current=()=>window.ChemAuth?.getUser?.();
  const account=current()?.id;
  const authorized=()=>account && current()?.id===account && current()?.app_metadata?.roles?.includes('admin');
  if(!auth?.authenticated || !auth.session?.ok || !authorized()) {
    loading.textContent='Ustawienia wiadomości są dostępne dla administratorów.';
    return;
  }
  const limits=window.ChemMessageLimits.bind(form);
  function check(event){
    if(event.detail?.authenticated!==false && authorized())return;
    form.hidden=true;
    form.reset();
    loading.hidden=false;
    loading.textContent='Konto się zmieniło. Odśwież stronę, aby otworzyć ustawienia.';
  }
  window.addEventListener('chem-auth-user-changed',check);
  window.addEventListener('pageshow',check);
  window.addEventListener('beforeunload',event=>{
    if(!form.hidden && limits.dirty){event.preventDefault();event.returnValue='';}
  });
  form.hidden=false;
  loading.hidden=true;
  await limits.load();
})();
