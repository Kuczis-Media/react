(function(root){
  'use strict';
  function editor(item,kind) {
    const group=document.createElement('details');
    group.className='contact-limits';
    const header=document.createElement('summary');
    const intro=document.createElement('p');
    intro.textContent='Ile nowych rozmów może tu rozpocząć jeden kursant? Puste pole lub 0 wyłącza dany limit przycisku. Nadal obowiązują limity ogólne.';
    group.append(header,intro);
    const keys={contactDaily:'Dziennie',contactWeekly:'Tygodniowo',contactMonthly:'Miesięcznie'};
    function update() {
      const inputs=group.querySelectorAll('input');
      const active=Object.values(keys).flatMap((label,i)=>{
        const value=inputs[i].value;
        return Number(value)>0?[label.toLowerCase()+' '+value]:[];
      });
      header.textContent='Limity pytań'+(active.length?' · '+active.join(', '):'');
    }
    for (const [key,label] of Object.entries(keys)) {
      const row=document.createElement('label');
      const control=document.createElement('input');
      Object.assign(control,{type:'number',min:0,max:9999,step:1,placeholder:'Brak',value:item[key]||''});
      control.dataset[kind+'Field']=key;
      control.addEventListener('input',()=>{
        if(control.value && !control.validity.valid) control.value=Math.max(0,Math.min(9999,Math.floor(Number(control.value))));
        update();
      });
      row.append(label,control);
      group.append(row);
    }
    update();
    return group;
  }
  root.ChemContactLimits={editor};
})(window);
