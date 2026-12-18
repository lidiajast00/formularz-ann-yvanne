'use strict';
const byId=id=>document.getElementById(id);
const form=byId('submission'),recipient=byId('recipient'),notify=byId('notify');
let lastSubmittedReport=null;
let selectedFiles=[];

function message(text,error=false){
  byId('message').textContent=text;
  byId('message').classList.toggle('error',error);
}
function toggleRecipient(){
  byId('warning').hidden=!notify.checked;
  byId('submit').textContent=notify.checked?'Zapisz i wyślij kopię':'Zapisz zgłoszenie';
  recipient.disabled=!notify.checked;recipient.required=notify.checked;
  if(!notify.checked)recipient.value='';
}
notify.onchange=()=>{toggleRecipient();if(notify.checked)recipient.focus();};
toggleRecipient();

const field=name=>form.elements[name];
const ticked=name=>[...form.querySelectorAll(`input[name="${name}"]:checked`)].map(x=>x.value);
const isoToday=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const nowDateTimeDisplay=()=>{
  const d=new Date();
  const dd=String(d.getDate()).padStart(2,'0'),mm=String(d.getMonth()+1).padStart(2,'0'),yy=d.getFullYear();
  const hh=String(d.getHours()).padStart(2,'0'),mi=String(d.getMinutes()).padStart(2,'0');
  return `${dd}/${mm}/${yy} ${hh}:${mi}`;
};

// Daty w formacie dd/mm/yyyy (i gg:mm) z przyciskiem kalendarza — identycznie jak w formularzu PERT
const dateInputs=[...form.querySelectorAll('[data-date]')];
function formatDate(text,withTime){
  const d=text.replace(/(^|\D)(\d)(?=\D)/g,(m,before,digit)=>before+'0'+digit).replace(/\D/g,'').slice(0,withTime?12:8);
  const date=[d.slice(0,2),d.slice(2,4),d.slice(4,8)].filter(Boolean).join('/');
  const time=[d.slice(8,10),d.slice(10,12)].filter(Boolean).join(':');
  return time?date+' '+time:date;
}
function isoDate(el){
  const withTime=el.dataset.date==='time';
  const m=(withTime?/^(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d)$/:/^(\d\d)\/(\d\d)\/(\d{4})$/).exec(el.value.trim());
  if(!m)return '';
  const [,d,mo,y,h,mi]=m,check=new Date(Date.UTC(+y,+mo-1,+d));
  if(+y<1900||check.getUTCMonth()!==+mo-1||check.getUTCDate()!==+d)return '';
  if(withTime&&(+h>23||+mi>59))return '';
  return `${y}-${mo}-${d}`+(withTime?`T${h}:${mi}`:'');
}
function checkDate(el){
  const iso=isoDate(el);let text='';
  if(el.value&&!iso)text=el.dataset.date==='time'?'Wpisz poprawną datę i godzinę: dd/mm/yyyy gg:mm.':'Wpisz poprawną datę: dd/mm/yyyy.';
  else if(iso&&el.dataset.date==='past'&&iso>isoToday())text='Data nie może być późniejsza niż dzisiejsza.';
  el.setCustomValidity(text);
}
for(const el of dateInputs){
  const box=document.createElement('span'),button=document.createElement('button'),picker=document.createElement('input');
  box.className='datebox';button.type='button';button.setAttribute('aria-label','Otwórz kalendarz');
  picker.type='date';picker.tabIndex=-1;picker.setAttribute('aria-hidden','true');
  el.replaceWith(box);box.append(el,button,picker);
  el.addEventListener('input',()=>{
    if(el.selectionStart===el.value.length)el.value=formatDate(el.value,el.dataset.date==='time');
    syncClinical();
  });
  el.addEventListener('change',()=>{el.value=formatDate(el.value,el.dataset.date==='time');syncClinical();});
  button.onclick=()=>{
    picker.max=el.dataset.date==='past'?isoToday():'';
    picker.value=isoDate(el).slice(0,10);picker.showPicker();
  };
  picker.onchange=()=>{
    if(!picker.value)return;
    const prevTime=el.dataset.date==='time'?(el.value.slice(10)||' 00:00'):'';
    el.value=picker.value.split('-').reverse().join('/')+prevTime;
    syncClinical();
    el.focus();
  };
}

function clearInputs(box){
  for(const el of box.querySelectorAll('input,select,textarea')){
    if(el.type==='checkbox'||el.type==='radio')el.checked=false;
    else el.value='';
  }
}
function reveal(id,show){byId(id).hidden=!show;byId(id).disabled=!show;}

function pressorList(){
  if(byId('pressorDetails').disabled)return [];
  return [...byId('pressorRows').children].map(row=>Object.fromEntries([...row.querySelectorAll('[data-pressor]')].map(x=>[x.dataset.pressor,x.value.trim()]))).filter(x=>Object.values(x).some(Boolean));
}
function resetPressors(){
  while(byId('pressorRows').children.length>1)byId('pressorRows').lastElementChild.remove();
}

// Automatyczne wyliczanie BMI i MAP (z możliwością ręcznej korekty)
let bmiManual=false,mapManual=false;
byId('bmi').addEventListener('input',()=>{bmiManual=byId('bmi').value.trim()!=='';});
byId('map').addEventListener('input',()=>{mapManual=byId('map').value.trim()!=='';});
function updateAutoCalc(){
  const w=parseFloat(byId('weight').value),h=parseFloat(byId('height').value);
  if(w>0&&h>0){
    const calc=(w/((h/100)*(h/100))).toFixed(1);
    if(!bmiManual)byId('bmi').value=calc;
  }else if(!bmiManual&&byId('height').value!==''){
    byId('bmi').value='';
  }
  const sbp=parseFloat(byId('sbp').value),dbp=parseFloat(byId('dbp').value);
  if(sbp>0&&dbp>0){
    const calcMap=String(Math.round((sbp+2*dbp)/3));
    if(!mapManual)byId('map').value=calcMap;
  }
}
for(const id of ['weight','height','sbp','dbp']){
  byId(id).addEventListener('input',()=>{
    if(id==='weight'||id==='height')bmiManual=false;
    if(id==='sbp'||id==='dbp')mapManual=false;
    updateAutoCalc();
  });
}

const otherFields={etiologyOther:'etiologyOtherText',rhythmOther:'heartRhythmOther'};

function syncClinical(){
  const unknown=byId('unknownPatient').checked;
  if(unknown)clearInputs(byId('patientDetails'));
  byId('patientDetails').disabled=unknown;

  for(const [chkId,boxId] of [['echoNotDone','echoDetails'],['cathNotDone','cathDetails'],['coroNotDone','coroDetails']]){
    const notDone=byId(chkId).checked;
    if(notDone)clearInputs(byId(boxId));
    byId(boxId).disabled=notDone;
  }
  for(const [id,name] of Object.entries(otherFields)){
    field(name).disabled=!byId(id).checked;
    if(field(name).disabled)field(name).value='';
  }
  reveal('pressorDetails',field('pressors').value==='tak');
  reveal('levosimendanDetails',byId('levosimendan').checked);
  reveal('consciousnessDetails',field('consciousnessDisorders').value==='tak');
  reveal('sedationDetails',field('sedation').value==='tak');
  dateInputs.forEach(checkDate);
  updateAutoCalc();
}

form.addEventListener('change',e=>{
  // Podstawowe rytmy nadkomorowe (SR / AF / AFl) wykluczają się wzajemnie; PVC/nsVT/Inne można łączyć
  if(e.target.name==='heartRhythm'&&e.target.checked&&['SR','AF','AFl'].includes(e.target.value)){
    for(const el of field('heartRhythm'))if(el!==e.target&&['SR','AF','AFl'].includes(el.value))el.checked=false;
  }
  syncClinical();
  if(otherFields[e.target.id]&&e.target.checked)field(otherFields[e.target.id]).focus();
});

byId('addPressor').onclick=()=>{
  const row=byId('pressorRows').firstElementChild.cloneNode(true);
  for(const el of row.querySelectorAll('input'))el.value='';
  row.querySelector('[data-remove]').hidden=false;
  byId('pressorRows').append(row);row.querySelector('input').focus();
};
byId('pressorRows').onclick=e=>{
  if(e.target.matches('[data-remove]')){e.target.closest('.pressor').remove();byId('addPressor').focus();}
};

// Domyślnie wpisujemy bieżącą datę i godzinę zgłoszenia
byId('reportDateTime').value=nowDateTimeDisplay();
syncClinical();

fetch('/api/mail-mode').then(r=>r.json()).then(data=>{
  notify.disabled=!data.enabled;
  byId('mailHint').textContent=data.enabled?'Gmail. Tylko zatwierdzone adresy testowe.':'Powiadomienia e-mail są wyłączone w bieżącej konfiguracji.';
}).catch(()=>{byId('mailHint').textContent='Nie udało się sprawdzić konfiguracji poczty.';});

const MAX_FILES=5,MAX_FILE_BYTES=10*1024*1024,MAX_TOTAL_BYTES=20*1024*1024;
const ALLOWED_EXTS=new Set(['.pdf','.jpg','.jpeg','.png','.webp','.heic','.doc','.docx','.xls','.xlsx','.txt','.csv','.rtf','.dcm','.dicom','.zip']);
function formatBytes(b){
  if(b<1024)return b+' B';
  if(b<1024*1024)return (b/1024).toFixed(1).replace('.',',')+' KB';
  return (b/(1024*1024)).toFixed(2).replace('.',',')+' MB';
}
function fileExt(name){
  const idx=String(name||'').lastIndexOf('.');
  return idx>=0?name.slice(idx).toLowerCase():'';
}
function renderAttachmentList(){
  const list=byId('attachment-list');
  list.replaceChildren();
  list.hidden=!selectedFiles.length;
  selectedFiles.forEach((file,i)=>{
    const li=document.createElement('li');
    const info=document.createElement('span');
    info.className='att-name';
    info.textContent=`${file.name} (${formatBytes(file.size)})`;
    const rm=document.createElement('button');
    rm.type='button';
    rm.className='secondary att-remove';
    rm.textContent='Usuń';
    rm.onclick=()=>{
      selectedFiles.splice(i,1);
      byId('attachment-error').textContent='';
      renderAttachmentList();
    };
    li.append(info,rm);
    list.append(li);
  });
}
byId('attachments').addEventListener('change',e=>{
  const errEl=byId('attachment-error');
  errEl.textContent='';
  const incoming=Array.from(e.target.files||[]);
  e.target.value='';
  if(!incoming.length)return;
  const errors=[];
  let total=selectedFiles.reduce((acc,f)=>acc+f.size,0);
  for(const f of incoming){
    if(selectedFiles.some(x=>x.name===f.name&&x.size===f.size&&x.lastModified===f.lastModified))continue;
    if(selectedFiles.length>=MAX_FILES){errors.push(`Możesz dodać maksymalnie ${MAX_FILES} plików.`);break;}
    if(f.size<=0){errors.push(`Plik „${f.name}” jest pusty.`);continue;}
    if(f.size>MAX_FILE_BYTES){errors.push(`Plik „${f.name}” przekracza limit 10 MB.`);continue;}
    if(!ALLOWED_EXTS.has(fileExt(f.name))){errors.push(`Nieobsługiwany typ pliku: „${f.name}”.`);continue;}
    if(total+f.size>MAX_TOTAL_BYTES){errors.push('Łączny rozmiar załączników nie może przekraczać 20 MB.');break;}
    selectedFiles.push(f);
    total+=f.size;
  }
  if(errors.length)errEl.textContent=errors.join(' ');
  renderAttachmentList();
});

form.onsubmit=async e=>{
  e.preventDefault();
  const data=Object.fromEntries(new FormData(form));
  Object.assign(data,{
    reason:'Wstrząs kardiogenny',
    formType:'SHOCK',
    notify:notify.checked,
    testData:byId('test').checked,
    unknownPatient:byId('unknownPatient').checked,
    scaiArrestModifier:!!field('scaiArrestModifier').checked,
    levosimendan:byId('levosimendan').checked,
    echoNotDone:byId('echoNotDone').checked,
    cathNotDone:byId('cathNotDone').checked,
    coroNotDone:byId('coroNotDone').checked
  });
  for(const name of ['hypoperfusionSigns','etiology','heartRhythm','mcs'])data[name]=ticked(name);
  for(const el of dateInputs)if(el.name in data)data[el.name]=isoDate(el);
  data.pressorList=pressorList();
  const basic=['firstName','lastName','phone','reason','description','senderFirst','senderLast','recipient','notify','testData','unknownPatient','lookupPassword'];
  data.clinical={};
  for(const [key,value] of Object.entries(data)){
    if(basic.includes(key)||key==='clinical')continue;
    if(value!==''&&value!==null&&value!==false&&!(Array.isArray(value)&&!value.length))data.clinical[key]=value;
    delete data[key];
  }
  const btn=byId('submit');btn.disabled=true;message('Zapisuję zgłoszenie…');
  try{
    const tokenResponse=await fetch('/api/csrf',{cache:'no-store'});
    if(!tokenResponse.ok)throw new Error('Odśwież stronę.');
    const {token}=await tokenResponse.json();
    let res;
    if(selectedFiles.length){
      const fd=new FormData();
      fd.append('payload',JSON.stringify(data));
      for(const f of selectedFiles)fd.append('files',f,f.name);
      res=await fetch('/api/submissions',{method:'POST',headers:{'X-CSRF-TOKEN':token},body:fd});
    }else{
      res=await fetch('/api/submissions',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-TOKEN':token},body:JSON.stringify(data)});
    }
    const result=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(result.message||(res.status===429?'Spróbuj ponownie za minutę.':'Nie potwierdzono zapisu. Sprawdź panel przed ponowną próbą.'));
    if(Array.isArray(result.attachments)&&result.attachments.length){
      data.clinical=data.clinical||{};
      data.clinical.attachments=result.attachments;
    }
    lastSubmittedReport={
      number:result.number,
      patientId:result.patientId,
      createdUtc:result.createdUtc,
      reason:'Wstrząs kardiogenny',
      status:'Nowe',
      mailStatus:result.mailStatus,
      firstName:data.unknownPatient?'Pacjent':data.firstName,
      lastName:data.unknownPatient?'NN':data.lastName,
      phone:data.unknownPatient?'':(data.phone||''),
      email:'',
      description:data.description,
      senderFirst:data.senderFirst,
      senderLast:data.senderLast,
      senderPwz:'',
      recipient:data.notify?(data.recipient||''):'',
      clinical:data.clinical
    };
    selectedFiles=[];byId('attachment-error').textContent='';renderAttachmentList();
    form.reset();bmiManual=false;mapManual=false;resetPressors();toggleRecipient();
    byId('reportDateTime').value=nowDateTimeDisplay();syncClinical();form.hidden=true;
    byId('again').hidden=false;
    message('Zapisano '+result.number+'\n'+new Date(result.createdUtc).toLocaleString('en-GB')+'\nGUID pacjenta: '+result.patientId+'\nZapisz GUID oraz ustawione hasło — użyjesz ich w zakładce „Sprawdź status konsultacji”, aby odczytać odpowiedź zespołu Shock Team.\n'+result.mailStatus);
    byId('created-patient-id').textContent=result.patientId;
    byId('copy-feedback').textContent='';
    byId('patient-id-box').hidden=false;
  }catch(err){message(err.message,true);}
  finally{btn.disabled=false;}
};

byId('again').onclick=()=>{
  lastSubmittedReport=null;
  byId('again').hidden=true;
  byId('patient-id-box').hidden=true;
  byId('created-patient-id').textContent='';
  byId('copy-feedback').textContent='';
  message('');
  form.hidden=false;
  byId('reportDateTime').value=nowDateTimeDisplay();
  form.elements.firstName.focus();
};

byId('download-pdf-btn').onclick=()=>{
  if(lastSubmittedReport&&window.ReportPdf)window.ReportPdf.download(lastSubmittedReport);
};
byId('print-report-btn').onclick=()=>{
  if(lastSubmittedReport&&window.ReportPdf)window.ReportPdf.print(lastSubmittedReport);
};

async function copyText(text){
  if(navigator.clipboard&&window.isSecureContext){
    await navigator.clipboard.writeText(text);
    return;
  }
  const helper=document.createElement('textarea');
  helper.value=text;
  helper.setAttribute('readonly','');
  helper.style.position='fixed';
  helper.style.opacity='0';
  document.body.append(helper);
  helper.select();
  const ok=document.execCommand('copy');
  helper.remove();
  if(!ok)throw new Error('Nie udało się skopiować.');
}
byId('copy-patient-id-btn').onclick=async()=>{
  const val=byId('created-patient-id').textContent.trim();
  if(!val)return;
  try{
    await copyText(val);
    byId('copy-feedback').textContent='Skopiowano.';
  }catch{
    byId('copy-feedback').textContent='Zaznacz i skopiuj ręcznie.';
  }
};
