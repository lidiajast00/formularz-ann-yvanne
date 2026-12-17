'use strict';
const $ = id => document.getElementById(id);
let records = [];
const statuses = ['Nowe','W trakcie','Obsłużone'];
async function request(path, method, data) {
  const r = await fetch('/api/csrf', {cache:'no-store'}); if (!r.ok) throw new Error('Nie można połączyć się z serwerem.'); const {token} = await r.json();
  return fetch(path,{method,headers:{'Content-Type':'application/json','X-CSRF-TOKEN':token},body:data===undefined?undefined:JSON.stringify(data)});
}
function showLogin(){records=[];$('rows').replaceChildren();$('login-panel').hidden=false;$('dashboard').hidden=true;$('logout').hidden=true;}
function showDashboard(){$('login-panel').hidden=true;$('dashboard').hidden=false;$('logout').hidden=false;}
function report(message){$('staff-message').textContent=message;}
// Pełne dane zgłoszenia. Każda sekcja to lista [etykieta, wartość]; null pomija pole, brak wartości daje „—”.
const openCases=new Set();
const names={
  'nowotwór':'Nowotwór złośliwy','serce':'Przewlekła choroba serca','płuca':'Przewlekła choroba płuc','tętno':'Tętno ≥110/min','SBP':'SBP <100 mmHg','SpO2':'SpO2 <90%'
};
const riskNames={
  'zabieg operacyjny':'zabieg operacyjny w ostatnim czasie','nowotwór':'aktywna choroba nowotworowa','niewydolność serca':'przewlekła niewydolność serca','choroba nerek':'przewlekła choroba nerek','ŻChZZ w wywiadzie':'żylna choroba zakrzepowo-zatorowa w wywiadzie'
};
const showDate=iso=>iso?iso.slice(0,10).split('-').reverse().join('/')+(iso.length>10?' '+iso.slice(11,16):''):'';
const unit=(value,text)=>value?value+' '+text:'';
const listed=(values,map={})=>(values||[]).map(x=>map[x]||x).join(', ')||'nie zaznaczono';
const ifFilled=value=>value||null;
function clinicalOf(item){try{return JSON.parse(item.clinicalData)||null;}catch{return null;}}
function caseSections(item){
  const saved=clinicalOf(item),c=saved||{},has=(list,x)=>(c[list]||[]).includes(x);
  const sender=['Zgłoszenie',[
    ['Wypełnia',[item.senderFirst,item.senderLast].filter(Boolean).join(' ')],['PWZ osoby wypełniającej',ifFilled(item.senderPwz)],
    ['Ośrodek zgłaszający',saved?c.senderCentre:null],['GUID pacjenta',item.patientId],
    ['Powiadomienie dla',item.recipient||''],['Status e-mail',item.mailStatus||'']]];
  const patient=['Dane pacjenta',[
    ['Pacjent',item.firstName+' '+item.lastName],['Telefon',item.phone],['E-mail',ifFilled(item.email)],
    ...(saved?[['Płeć',c.sex],['Data urodzenia',showDate(c.birthDate)],['Data przyjęcia',showDate(c.admissionDate)]]:[])]];
  const description=['Opis zgłoszenia',[['',item.description]]];
  if(!saved)return [patient,description,sender,['Dane kliniczne',[['','Brak danych klinicznych w tym zgłoszeniu.']]]];
  const gas=[c.ph,c.pco2,c.po2,c.hco3,c.bloodGasType].some(Boolean);
  const score=c.spesiScore===undefined?'nie policzono (brak daty urodzenia)':c.spesiScore+' pkt';
  return [patient,
    ['AngioCT',c.ctNotDone?[['Badanie','nie wykonano']]:[
      ['Data rozpoznania',showDate(c.ctDate)],['Zator jeździec',c.saddleEmbolus?'tak':'nie zaznaczono'],['RPA',listed(c.rpa)],['LPA',listed(c.lpa)]]],
    ['Echokardiografia',c.echoNotDone?[['Badanie','nie wykonano']]:[
      ['Data badania',showDate(c.echoDate)],['RV/LV >1',c.rvLvOver1],['Objaw McConnella',c.mcConnell],['D-shape LK',c.dShape],
      ['RVID',unit(c.rvid,'mm')],['TAPSE',unit(c.tapse,'mm')],['AccT',unit(c.acct,'ms')],['LVEF',unit(c.lvef,'%')]]],
    ['Stan kliniczny',[
      ['Hipotensja',c.hypotension],['Aminy presyjne',c.pressors],
      ...(c.pressorList||[]).map((a,i)=>['Amina '+(i+1),[a.name||'bez nazwy',a.concentration&&'stężenie '+a.concentration,a.flow&&'przepływ '+a.flow+' ml/h'].filter(Boolean).join(', ')]),
      ['HR',unit(c.heartRate,'/min')],['Rytm',listed(c.heartRhythm)],['Inny rytm',ifFilled(c.heartRhythmOther)],
      ['Niewydolność oddechowa',c.respiratoryFailure],['Saturacja',unit(c.saturation,'%')],['Wsparcie oddechowe',c.respiratorySupport],
      ['Przepływ tlenu',ifFilled(unit(c.oxygenFlow,'l O2/min'))],['FiO2',ifFilled(unit(c.fio2,'%'))]]],
    ['Objawy',[['Objawy',listed(c.symptoms)],
      ...(has('symptoms','NZK')?[['Pierwszy zarejestrowany rytm',c.arrestRhythm],['Czas no flow',unit(c.noFlow,'min')],['Czas low flow',unit(c.lowFlow,'min')],['Liczba defibrylacji',c.defibrillations],['Adrenalina',unit(c.adrenaline,'mg')]]:[]),
      ['Inne objawy',c.otherSymptoms]]],
    ['Czynniki ryzyka',[['Czynniki',listed(c.riskFactors,riskNames)],
      ['Rodzaj nowotworu',has('riskFactors','nowotwór')?c.cancerType:null],
      ['GFR',has('riskFactors','choroba nerek')?unit(c.gfr,'ml/min/1,73 m²'):null],
      ['Inne czynniki',has('riskFactors','inne')?c.riskFactorOther:null]]],
    ['Leki przyjmowane na stałe',[['',c.regularMedications]]],
    ['Klasa ryzyka i sPESI',[['Klasa ryzyka',has('riskFactors','Kaszub')?'wysokiego (Kaszub - pacjent wysokiego ryzyka)':c.riskClass],['Wynik sPESI',score],
      ['Składowe sPESI',[c.ageOver80&&'Wiek >80 lat',...(c.spesi||[]).map(x=>names[x]||x)].filter(Boolean).join(', ')||'nie zaznaczono']]],
    ['Badania laboratoryjne',[
      ['Troponina',c.troponinValue?[c.troponinType,c.troponinValue,c.troponinUnit||'(brak jednostki)'].filter(Boolean).join(' '):''],
      ['BNP',unit(c.bnp,'pg/ml')],['NTproBNP',unit(c.ntProBnp,'pg/ml')],['Mleczany',unit(c.lactate,'mmol/l')],
      ['Gazometria krwi',gas?c.bloodGasType||'nie podano rodzaju':''],
      ...(gas?[['pH',c.ph],['pCO2',unit(c.pco2,'mmHg')],['pO2',unit(c.po2,'mmHg')],['HCO3-',unit(c.hco3,'mmol/l')]]:[])]],
    ['Leczenie przeciwkrzepliwe',[['Zastosowane',listed(c.treatment)],
      ...(has('treatment','HNF')?[['HNF: stężenie',c.hnfConcentration],['HNF: prędkość wlewu',unit(c.hnfRate,'ml/h')],['HNF: zakończenie wlewu',c.hnfOngoing?'trwa':showDate(c.hnfInfusionEnd)]]:[]),
      ...(has('treatment','HDCz')?[['HDCz: dawka',c.hdczDose],['HDCz: data ostatniej dawki',showDate(c.hdczLastDose)]]:[]),
      ...(has('treatment','tromboliza')?[['Tromboliza: dawka',c.thrombolysisDose],['Tromboliza: czas podaży',c.thrombolysisTime],['Tromboliza: data ostatniej dawki',showDate(c.thrombolysisLastDose)]]:[])]],
    description,sender];
}
function consultationBox(item){
  const wrap=document.createElement('section');
  wrap.className='admin-reply-section';
  const h=document.createElement('h2');
  h.textContent='Odpowiedź dla zgłaszającego (widoczna w Intranecie)';
  const meta=document.createElement('p');
  meta.className='quiet';
  if(item.consultationUpdatedUtc){
    const iso=item.consultationUpdatedUtc.endsWith('Z')?item.consultationUpdatedUtc:item.consultationUpdatedUtc+'Z';
    meta.textContent='Ostatnia odpowiedź: '+new Date(iso).toLocaleString('en-GB')+' • GUID pacjenta: '+item.patientId;
  }else{
    meta.textContent='Brak odpowiedzi. Po zapisaniu zgłaszający zobaczy ją w Intranecie po zalogowaniu swoim GUID ('+item.patientId+') i hasłem.';
  }
  const label=document.createElement('label');
  label.textContent='Treść konsultacji / odpowiedzi';
  const area=document.createElement('textarea');
  area.rows=5;
  area.maxLength=8000;
  area.placeholder='Wpisz zalecenia lub odpowiedź konsultacyjną dla osoby zgłaszającej…';
  area.value=item.consultationResponse||'';
  label.append(area);

  const actions=document.createElement('div');
  actions.className='reply-actions';
  const btn=document.createElement('button');
  btn.type='button';
  btn.textContent='Zapisz odpowiedź';
  const btnDone=document.createElement('button');
  btnDone.type='button';
  btnDone.className='secondary';
  btnDone.textContent='Zapisz i oznacz jako Obsłużone';
  const pdfBtn=document.createElement('button');
  pdfBtn.type='button';
  pdfBtn.className='secondary';
  pdfBtn.textContent='Pobierz raport PDF';
  pdfBtn.onclick=()=>window.ReportPdf&&window.ReportPdf.download(item);
  const printBtn=document.createElement('button');
  printBtn.type='button';
  printBtn.className='secondary';
  printBtn.textContent='Drukuj raport';
  printBtn.onclick=()=>window.ReportPdf&&window.ReportPdf.print(item);
  actions.append(btn,btnDone,pdfBtn,printBtn);

  const statusMsg=document.createElement('p');
  statusMsg.className='message';
  statusMsg.setAttribute('role','status');

  async function saveReply(newStatus){
    btn.disabled=true;
    btnDone.disabled=true;
    statusMsg.textContent='';
    statusMsg.classList.remove('error');
    try{
      const res=await request('/api/staff/submissions/'+encodeURIComponent(item.id)+'/consultation','PUT',{consultationResponse:area.value,status:newStatus});
      if(res.status===401||res.status===403){showLogin();return;}
      const body=await res.json().catch(()=>({}));
      if(!res.ok)throw new Error(body.message||'Nie udało się zapisać odpowiedzi.');
      item.consultationResponse=body.consultationResponse;
      item.consultationUpdatedUtc=body.consultationUpdatedUtc;
      if(body.status)item.status=body.status;
      report('Odpowiedź dla '+item.number+' została zapisana i jest widoczna w Intranecie.');
      render();
    }catch(err){
      statusMsg.textContent=err.message;
      statusMsg.classList.add('error');
    }finally{
      btn.disabled=false;
      btnDone.disabled=false;
    }
  }

  btn.onclick=()=>saveReply(null);
  btnDone.onclick=()=>saveReply('Obsłużone');

  wrap.append(h,meta,label,actions,statusMsg);
  return {wrap,area};
}
function caseRow(item){
  const tr=document.createElement('tr'),td=document.createElement('td'),grid=document.createElement('div');
  tr.className='case-row';td.colSpan=7;grid.className='case';
  const reply=consultationBox(item);
  for(const [heading,fields] of caseSections(item)){
    const section=document.createElement('section'),h=document.createElement('h2'),dl=document.createElement('dl');
    h.textContent=heading;
    for(const [label,value] of fields){
      if(value===null&&label)continue;
      const dt=document.createElement('dt'),dd=document.createElement('dd');
      dt.textContent=label;dd.textContent=value||'—';
      if(label)dl.append(dt);else dd.className='full';
      dl.append(dd);
    }
    section.append(h,dl);grid.append(section);
  }
  td.append(reply.wrap,grid);tr.append(td);
  return {tr,replyArea:reply.area};
}
function render(){
  $('new').textContent=records.filter(r=>r.status==='Nowe').length; $('progress').textContent=records.filter(r=>r.status==='W trakcie').length; $('done').textContent=records.filter(r=>r.status==='Obsłużone').length;
  const q=$('search').value.trim().toLocaleLowerCase('pl'); const filter=$('filter').value;
  const rows=records.filter(r=>(filter==='Wszystkie'||r.status===filter)&&[r.firstName,r.lastName,r.phone,r.email,r.senderFirst,r.senderLast,r.senderPwz,r.patientId,r.number,r.recipient].join(' ').toLocaleLowerCase('pl').includes(q));
  $('rows').replaceChildren();
  if(!rows.length){const tr=document.createElement('tr');const td=document.createElement('td');td.colSpan=7;td.className='empty';td.textContent='Brak zgłoszeń.';tr.append(td);$('rows').append(tr);return;}
  for(const item of rows){
    const tr=document.createElement('tr');
    const utc=item.createdUtc.endsWith('Z')?item.createdUtc:item.createdUtc+'Z';
    const vals=[`${item.firstName} ${item.lastName}`,item.phone||'',item.email||'',item.reason||'',new Date(utc).toLocaleString('en-GB')];
    for(const val of vals){const td=document.createElement('td');td.textContent=val;tr.append(td);}
    const details=document.createElement('details');
    const head=document.createElement('summary');head.textContent='Szczegóły';details.append(head);
    const {tr:full,replyArea}=caseRow(item);
    details.open=openCases.has(item.id);full.hidden=!details.open;
    details.addEventListener('toggle',()=>{full.hidden=!details.open;if(details.open)openCases.add(item.id);else openCases.delete(item.id);});
    const number=document.createElement('small');number.textContent=item.number;tr.cells[0].prepend(number);tr.cells[0].append(details);

    const td=document.createElement('td');
    const sel=document.createElement('select');
    sel.setAttribute('aria-label','Status '+item.firstName+' '+item.lastName);
    for(const status of statuses){const opt=document.createElement('option');opt.value=status;opt.textContent=status;opt.selected=status===item.status;sel.append(opt);}
    sel.addEventListener('change',async()=>{sel.disabled=true;note.textContent='';report('');const old=item.status;try{const result=await request('/api/staff/submissions/'+encodeURIComponent(item.id),'PATCH',{status:sel.value});if(result.status===401||result.status===403){showLogin();return;}if(!result.ok)throw new Error((result.status===409&&(await result.json()).message)||'Nie udało się zmienić statusu.');item.status=(await result.json()).status;report('Status zapisany.');render();}catch(err){sel.value=old;note.textContent=err.message;}finally{sel.disabled=false;}});
    const note=document.createElement('p');note.className='message';note.setAttribute('role','alert');
    td.append(sel,note);
    tr.append(td);

    const replyTd=document.createElement('td');
    replyTd.className='reply-cell';
    const hasReply=!!item.consultationResponse;
    const badge=document.createElement('span');
    badge.className='reply-badge '+(hasReply?'answered':'pending');
    badge.textContent=hasReply?'Odpowiedziano':'Brak odpowiedzi';
    const replyBtn=document.createElement('button');
    replyBtn.type='button';
    replyBtn.className=hasReply?'secondary':'reply-cta';
    replyBtn.textContent=hasReply?'Edytuj odpowiedź':'Odpowiedz';
    replyBtn.onclick=()=>{
      details.open=true;
      full.hidden=false;
      openCases.add(item.id);
      replyArea.scrollIntoView({behavior:'smooth',block:'center'});
      replyArea.focus();
    };
    replyTd.append(badge,replyBtn);
    tr.append(replyTd);

    $('rows').append(tr,full);
  }
}
async function load(){try{const r=await fetch('/api/staff/submissions',{cache:'no-store'});if(r.status===401||r.status===403){showLogin();return;}if(!r.ok)throw new Error('Nie udało się pobrać zgłoszeń.');records=await r.json();showDashboard();render();}catch(err){if($('dashboard').hidden){showLogin();$('login-message').textContent=err.message;}else report(err.message);}}
$('login-form').addEventListener('submit',async e=>{e.preventDefault();$('login-message').textContent='';const submit=e.currentTarget.querySelector('button');submit.disabled=true;try{const r=await request('/api/login','POST',{password:$('login-form').elements.password.value});if(!r.ok)throw new Error(r.status===429?'Limit prób. Poczekaj kilka minut.':'Logowanie nie powiodło się.');$('login-form').reset();await load();}catch(err){$('login-message').textContent=err.message;}finally{submit.disabled=false;}});
$('logout').addEventListener('click',async()=>{try{const r=await request('/api/logout','POST');if(!r.ok&&r.status!==401)throw new Error('Wylogowanie nie powiodło się.');showLogin();}catch(err){report(err.message);}});
$('refresh').addEventListener('click',load);$('search').addEventListener('input',render);$('filter').addEventListener('change',render);load();
