(function(root){
  'use strict';
  const keys=['daily','weekly','monthly'];
  // The Studio page and the quick editor in the staff inbox share a revision.
  function bind(form,{onSave,onBusy}={}) {
    const fields=form.querySelector('fieldset'),submit=form.querySelector('[type=submit]');
    const reload=form.querySelector('#reload-settings'),notice=form.querySelector('[role=alert]');
    const status=form.querySelector('[role=status]');
    let revision=null,busy=false,dirty=false;
    const report=text=>{if(status)status.textContent=text;};
    function sync(){
      fields.disabled=busy||revision===null;
      reload.disabled=busy;
      submit.disabled=fields.disabled || !dirty;
      onBusy?.(busy);
    }
    async function update(save) {
      if(busy || (save && (revision===null || !dirty)))return;
      busy=true;
      sync();
      notice.textContent='';
      report(save?'Zapisywanie…':'Wczytywanie…');
      const label=submit.textContent;
      submit.textContent=save?'Zapisywanie…':'Wczytywanie…';
      try {
        const limits=Object.fromEntries(keys.map(key=>[key,Number(form.elements[key].value)]));
        const result=await root.ChemMessages.post(save?{action:'configure',staff:true,limits,revision}:{action:'settings',staff:true});
        revision=result.revision;
        for(const key of keys)form.elements[key].value=result.limits[key]||'';
        dirty=false;
        report(save?'Zapisano zmiany.':'');
        if(save)onSave?.();
      } catch(error) {
        if(error.code==='SETTINGS_CHANGED')revision=null;
        notice.textContent=error.message;
        report('');
      } finally {
        busy=false;
        submit.textContent=label;
        sync();
      }
    }
    const load=()=>{
      if(busy)return;
      revision=null;
      dirty=false;
      form.reset();
      return update(false);
    };
    form.oninput=()=>{
      dirty=true;
      report('Niezapisane zmiany');
      notice.textContent='';
      sync();
    };
    reload.onclick=()=>update(false);
    form.onsubmit=event=>{event.preventDefault();void update(true);};
    return {load,get dirty(){return dirty;}};
  }
  root.ChemMessageLimits={bind};
})(window);
