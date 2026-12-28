(async function(){
  'use strict';
  const $=id=>document.getElementById(id),form=document.querySelector('form');
  const switches=['enabled','dashboard','automatic','tests','assistant','generation'];
  const api=window.ChemNotebook;
  let revision,initial,dirty=false,request=0,busy=false;
  function notify(message,error=false){
    $('status').textContent=message;
    $('status').dataset.error=String(error);
  }
  function update(){
    $('features').disabled=!$('enabled').checked;
    $('ai').disabled=!$('assistant').checked;
    $('generation').disabled=!$('tests').checked;
    $('maxGenerated').disabled=!$('generation').checked||!$('tests').checked;
    $('txt').hidden=!/\.txt$/i.test($('file').value.trim());
    $('point').disabled=$('txt').hidden;
    $('explain').textContent=$('enabled').checked
      ? 'Kursanci mogą zapisywać materiały i wracać do nich w zeszycie.'
      : 'Po wyłączeniu zeszyt i zapisywanie znikną z platformy. Dotychczasowe wpisy zostaną zachowane.';
    $('save').disabled=busy||!dirty;
    $('reset').disabled=busy||!dirty;
  }
  function populate(config){
    initial=config;
    for(const key of switches)$(key).checked=config[key];
    for(const key of ['daily','maxGenerated'])$(key).value=config[key];
    for(const key of ['roles','courses'])$(key).value=config[key].join(', ');
    const prompt=config.prompt;
    if(prompt?.repositoryId&&![...$('repo').options].some(o=>o.value===prompt.repositoryId))
      $('repo').add(new Option(prompt.repositoryId,prompt.repositoryId));
    $('repo').value=prompt?.repositoryId||'';
    $('file').value=prompt?.filename||'';
    $('point').value=prompt?.point||'';
    $('open').hidden=!config.enabled;
    dirty=false;update();
  }
  async function load(){
    const result=await api.post({action:'config'});
    if(!result.admin){location.replace('/members/');return;}
    revision=result.revision;
    populate(result.config);
    form.hidden=false;$('loading').hidden=true;
    notify(initial.enabled?'Zeszyt jest włączony':'Zeszyt jest wyłączony');
  }
  try{
    const auth=await window.ChemAuth.ready;
    if(!auth?.authenticated||!auth.session?.ok)return location.replace('/members/');
    await load();
  }catch{
    $('loading').textContent='Nie można pobrać ustawień. Sprawdź dostęp do zapisów postępów i odśwież stronę.';
    return;
  }
  form.oninput=()=>{dirty=true;notify('Niezapisane zmiany');update();};
  $('reset').onclick=()=>{populate(initial);notify('Przywrócono zapisane ustawienia.');};
  async function prompts(){
    const ticket=++request;
    $('prompts').replaceChildren();
    $('promptStatus').textContent='Pobieranie listy…';
    try{
      const files=await ChemContentLibrary.list('prompt',{repositoryId:$('repo').value});
      if(ticket!==request)return;
      for(const row of files)$('prompts').append(new Option(row.filename,row.filename));
      $('promptStatus').textContent=files.length?'Wybierz z listy albo wpisz nazwę pliku.':'Ta biblioteka nie zawiera instrukcji.';
    }catch{if(ticket===request)$('promptStatus').textContent='Nie udało się pobrać listy. Możesz wpisać nazwę pliku.';}
  }
  $('instruction').ontoggle=async()=>{
    if(!$('instruction').open)return;
    try{
      const repositories=await ChemContentLibrary.repositories();
      for(const repo of repositories){
        const option=[...$('repo').options].find(o=>o.value===repo.id);
        if(option)option.text=repo.label;
        else $('repo').add(new Option(repo.label,repo.id));
      }
    }catch{}
    await prompts();
  };
  $('repo').onchange=()=>{$('file').value='';$('point').value='';update();void prompts();};
  window.addEventListener('beforeunload',event=>{
    if(dirty){event.preventDefault();event.returnValue='';}
  });
  form.onsubmit=async event=>{
    event.preventDefault();
    if(busy||!dirty)return;
    const config={};
    for(const key of switches)config[key]=$(key).checked;
    for(const key of ['roles','courses']){
      config[key]=$(key).value.split(',').map(s=>s.trim()).filter(Boolean);
      if(config[key].some(id=>!NotebookModel.idPattern.test(id)))return notify('Sprawdź identyfikatory kursów i role. Oddziel je przecinkiem.',true);
    }
    config.daily=+$('daily').value;config.maxGenerated=+$('maxGenerated').value;
    config.prompt=$('file').value.trim()?{filename:$('file').value.trim(),repositoryId:$('repo').value,
      ...(!$('txt').hidden&&$('point').value?{point:+$('point').value}:{})}:null;
    busy=true;form.inert=true;notify('Zapisywanie…');update();
    try{
      await api.post({action:'configure',config,revision});
      dirty=false;api.announceConfig();
      await load();
      notify(initial.enabled?'Zapisano. Zeszyt jest włączony.':'Zapisano. Zeszyt jest wyłączony.');
    }catch(error){
      if(error.code==='CONFIG_CHANGED'){
        if(confirm('Inny administrator zmienił ustawienia. Wczytać jego wersję i odrzucić lokalne zmiany?'))await load();
        else notify('Nie zapisano. Wczytaj aktualną wersję przed ponowną edycją.',true);
      }else notify(error.message,true);
    }finally{busy=false;form.inert=false;update();}
  };
})();
