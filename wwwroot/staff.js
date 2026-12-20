'use strict';
const $ = id => document.getElementById(id);
let records = [];
const statuses = ['Nowe','W trakcie','Obsłużone','Archiwalne'];
async function request(path, method, data) {
  const r = await fetch('/api/csrf', {cache:'no-store'}); if (!r.ok) throw new Error('Nie można połączyć się z serwerem.'); const {token} = await r.json();
  return fetch(path,{method,headers:{'Content-Type':'application/json','X-CSRF-TOKEN':token},body:data===undefined?undefined:JSON.stringify(data)});
}
function showLogin(){$('signed-in').hidden=true;records=[];openCases.clear();editingCases.clear();$('rows').replaceChildren();$('login-panel').hidden=false;$('dashboard').hidden=true;$('logout').hidden=true;}
function showDashboard(){$('login-panel').hidden=true;$('dashboard').hidden=false;$('logout').hidden=false;}
function report(message){$('staff-message').textContent=message;}
// Pełne dane zgłoszenia. Każda sekcja to lista [etykieta, wartość]; null pomija pole, brak wartości daje „—”.
const openCases=new Set();
const editingCases=new Set();
const names={
  'nowotwór':'Nowotwór złośliwy','serce':'Przewlekła choroba serca','płuca':'Przewlekła choroba płuc','tętno':'Tętno ≥110/min','SBP':'SBP <100 mmHg','SpO2':'SpO₂ <90%'
};
const riskNames={
  'zabieg operacyjny':'zabieg operacyjny w ostatnim czasie','nowotwór':'aktywna choroba nowotworowa','niewydolność serca':'przewlekła niewydolność serca','choroba nerek':'przewlekła choroba nerek','ŻChZZ w wywiadzie':'żylna choroba zakrzepowo-zatorowa w wywiadzie'
};
const showDate=iso=>iso?iso.slice(0,10).split('-').reverse().join('/')+(iso.length>10?' '+iso.slice(11,16):''):'';
const unit=(value,text)=>value?value+' '+text:'';
const listed=(values,map={})=>(values||[]).map(x=>map[x]||x).join(', ')||'nie zaznaczono';
const ifFilled=value=>value||null;
function clinicalOf(item){try{return JSON.parse(item.clinicalData)||null;}catch{return null;}}
function patientName(item){return [item.firstName,item.lastName].filter(Boolean).join(' ');}
function attachmentsOf(item){const c=clinicalOf(item);return Array.isArray(c&&c.attachments)?c.attachments:[];}
function formatBytes(b){
  if(!b&&b!==0)return '';
  if(b<1024)return b+' B';
  if(b<1024*1024)return (b/1024).toFixed(1).replace('.',',')+' KB';
  return (b/(1024*1024)).toFixed(2).replace('.',',')+' MB';
}
// Images the browser can show (HEIC is left as download only: most browsers cannot display it).
const VIEWABLE_TYPES=['image/png','image/jpeg','image/webp'];
function isViewable(a){return VIEWABLE_TYPES.includes(String(a.contentType||'').toLowerCase());}
function attachmentUrl(item,a){return `/api/submissions/${encodeURIComponent(item.patientId)}/attachments/${encodeURIComponent(a.id)}`;}
// Full-screen image viewer: native <dialog> (Esc closes, focus stays inside), arrows switch images, click zooms.
const viewer={dialog:null,images:[],index:0};
function buildViewer(){
  const d=document.createElement('dialog');d.className='image-viewer';d.setAttribute('aria-label','Podgląd załącznika');
  d.innerHTML='<div class="viewer-bar"><span class="viewer-title"></span><span class="viewer-count"></span>'+
    '<button type="button" class="secondary viewer-zoom">Rzeczywisty rozmiar</button>'+
    '<a class="link intranet-link viewer-download">Pobierz</a>'+
    '<button type="button" class="secondary viewer-close" aria-label="Zamknij podgląd">✕</button></div>'+
    '<div class="viewer-stage"><button type="button" class="viewer-nav viewer-prev" aria-label="Poprzedni obraz">‹</button>'+
    '<div class="viewer-frame"><img alt=""></div>'+
    '<button type="button" class="viewer-nav viewer-next" aria-label="Następny obraz">›</button></div>'+
    '<p class="viewer-error" role="alert" hidden>Nie udało się wyświetlić obrazu. Pobierz plik, aby go otworzyć.</p>';
  const img=d.querySelector('img'),frame=d.querySelector('.viewer-frame');
  const zoom=()=>{const on=!frame.classList.contains('zoomed');frame.classList.toggle('zoomed',on);d.querySelector('.viewer-zoom').textContent=on?'Dopasuj do ekranu':'Rzeczywisty rozmiar';};
  img.onclick=zoom;d.querySelector('.viewer-zoom').onclick=zoom;
  img.onerror=()=>{d.querySelector('.viewer-error').hidden=false;img.hidden=true;};
  img.onload=()=>{d.querySelector('.viewer-error').hidden=true;img.hidden=false;};
  d.querySelector('.viewer-close').onclick=()=>d.close();
  d.querySelector('.viewer-prev').onclick=()=>showImage(viewer.index-1);
  d.querySelector('.viewer-next').onclick=()=>showImage(viewer.index+1);
  d.addEventListener('click',e=>{if(e.target===d||e.target.classList.contains('viewer-stage'))d.close();});
  d.addEventListener('keydown',e=>{if(e.key==='ArrowLeft')showImage(viewer.index-1);if(e.key==='ArrowRight')showImage(viewer.index+1);});
  d.addEventListener('close',()=>{img.removeAttribute('src');});
  document.body.append(d);return d;
}
function showImage(i){
  const n=viewer.images.length;if(!n)return;
  viewer.index=(i+n)%n;const {url,name}=viewer.images[viewer.index],d=viewer.dialog;
  const frame=d.querySelector('.viewer-frame');frame.classList.remove('zoomed');frame.scrollTop=frame.scrollLeft=0;
  d.querySelector('.viewer-zoom').textContent='Rzeczywisty rozmiar';
  const img=d.querySelector('img');img.alt=name;img.src=url;
  d.querySelector('.viewer-title').textContent=name;
  d.querySelector('.viewer-count').textContent=n>1?`${viewer.index+1} / ${n}`:'';
  const dl=d.querySelector('.viewer-download');dl.href=url;dl.setAttribute('download',name);
  for(const b of d.querySelectorAll('.viewer-nav'))b.hidden=n<2;
}
function openViewer(images,index){
  viewer.dialog=viewer.dialog||buildViewer();viewer.images=images;
  showImage(index);if(!viewer.dialog.open)viewer.dialog.showModal();
}
function attachmentsBox(item){
  const atts=attachmentsOf(item);
  if(!atts.length)return null;
  const images=atts.filter(isViewable).map(a=>({url:attachmentUrl(item,a),name:a.fileName||'obraz'}));
  const sec=document.createElement('section');
  sec.className='attachments-box';
  const h=document.createElement('h2');
  h.textContent=`Załączniki (${atts.length})`;
  const ul=document.createElement('ul');
  ul.className='attachment-download-list';
  for(const a of atts){
    const li=document.createElement('li');
    const name=document.createElement('span');
    name.textContent=a.sizeBytes?`${a.fileName} (${formatBytes(a.sizeBytes)})`:a.fileName;
    const dl=document.createElement('a');
    dl.className='link intranet-link att-dl-link';
    dl.href=attachmentUrl(item,a);
    dl.setAttribute('download',a.fileName||'zalacznik');
    dl.textContent='Pobierz';
    if(isViewable(a)){
      // Thumbnail loads only when the details row is opened (lazy loading skips hidden rows).
      const at=images.findIndex(x=>x.url===attachmentUrl(item,a));
      const thumb=document.createElement('button');thumb.type='button';thumb.className='att-thumb';
      thumb.setAttribute('aria-label','Podgląd: '+(a.fileName||'obraz'));
      const ti=document.createElement('img');ti.loading='lazy';ti.alt='';ti.src=attachmentUrl(item,a);
      ti.onerror=()=>thumb.classList.add('broken');
      thumb.append(ti);thumb.onclick=()=>openViewer(images,at);
      const view=document.createElement('button');view.type='button';view.className='secondary att-view';
      view.textContent='Podgląd';view.onclick=()=>openViewer(images,at);
      const actions=document.createElement('span');actions.className='att-actions';actions.append(view,dl);
      li.classList.add('has-thumb');li.append(thumb,name,actions);
    }else li.append(name,dl);
    ul.append(li);
  }
  sec.append(h,ul);
  return sec;
}
function isShockCase(item){
  const c=clinicalOf(item);
  return (c&&c.formType==='SHOCK')||item.reason==='Wstrząs kardiogenny';
}
function formLabelOf(item){
  return isShockCase(item)?'Wstrząs kardiogenny':'PERT';
}
function shockSections(item,c){
  const bp=(c.sbp||c.dbp)?`${c.sbp||'—'}/${c.dbp||'—'} mmHg`:'';
  const scaiText=c.scaiStage?(`${c.scaiStage}${c.scaiArrestModifier?' + Arrest (RKO)':''}`):(c.scaiArrestModifier?'Modyfikator Arrest (RKO)':'');
  const patient=['Dane pacjenta',[
    ['Pacjent',patientName(item)],
    ['PESEL',ifFilled(c.pesel)],
    ['Telefon pacjenta',ifFilled(item.phone)],
    ['Data i godzina zgłoszenia',showDate(c.reportDateTime)],
    ['Masa ciała',unit(c.weight,'kg')],
    ['Wzrost',unit(c.height,'cm')],
    ['BMI',unit(c.bmi,'kg/m²')]
  ]];
  const sender=['Lekarz kierujący i zgłoszenie',[
    ['Lekarz kierujący',[item.senderFirst,item.senderLast].filter(Boolean).join(' ')],
    ['Ośrodek zgłaszający',c.senderCentre||''],
    ['Telefon kontaktowy',ifFilled(c.senderPhone)],
    ['E-mail kontaktowy',ifFilled(c.senderEmail)],
    ['GUID pacjenta',item.patientId],
    ['Powiadomienie dla',item.recipient||''],
    ['Status e-mail',item.mailStatus||'']
  ]];
  const description=['Opis zgłoszenia',[['',item.description]]];
  return [
    patient,
    ['Rozpoznanie wstrząsu',[
      ['Od kiedy?',c.shockSince],
      ['SBP <90 mmHg lub aminy',c.sbpUnder90OrPressors],
      ['Cechy hipoperfuzji',listed(c.hypoperfusionSigns)],
      ['Powrót włośniczkowy >3 s (starsze zgłoszenie)',ifFilled(c.capillaryRefillOver3s)]
    ]],
    ['Etiologia i faza SCAI',[
      ['Wstępna etiologia',listed(c.etiology)],
      ['Inna etiologia',ifFilled(c.etiologyOtherText)],
      ['Faza wstrząsu wg SCAI',scaiText]
    ]],
    ['Stan kliniczny',[
      ['Data oceny',showDate(c.clinicalDate)],
      ['SBP / DBP',bp],
      ['MAP',unit(c.map,'mmHg')],
      ['HR',unit(c.heartRate,'/min')],
      ['Rytm',listed(c.heartRhythm)],
      ['Inny rytm',ifFilled(c.heartRhythmOther)],
      ['Diureza godzinowa',unit(c.hourlyDiuresis,'ml/h')],
      ['Skóra',c.skinTemp],
      ['Zastój nad płucami',c.lungCongestion],
      ['Zaburzenia świadomości',c.consciousnessDisorders==='tak'&&c.consciousnessNote?`tak (${c.consciousnessNote})`:c.consciousnessDisorders],
      ['Sedacja',c.sedation==='tak'&&c.sedationNote?`tak (${c.sedationNote})`:c.sedation]
    ]],
    ['Badania laboratoryjne',[
      ['Data badań',showDate(c.labDate)],
      ['Hb / Htk / RBC',[c.hb&&'Hb '+c.hb+' g/dl',c.htk&&'Htk '+c.htk+'%',c.rbc&&'RBC '+c.rbc+' mln/µl'].filter(Boolean).join(' • ')],
      ['WBC / Plt',[c.wbc&&'WBC '+c.wbc+' tys./µl',c.plt&&'Plt '+c.plt+' tys./µl'].filter(Boolean).join(' • ')],
      ['APTT / INR',[c.aptt&&'APTT '+c.aptt+' s',c.inr&&'INR '+c.inr].filter(Boolean).join(' • ')],
      ['Gazometria',[c.ph&&'pH '+c.ph,c.po2&&'pO₂ '+c.po2+' mmHg',c.pco2&&'pCO₂ '+c.pco2+' mmHg',c.lactate&&'Mleczany '+c.lactate+' mmol/l',c.svo2&&'SvO₂ '+c.svo2+'%'].filter(Boolean).join(' • ')],
      ['K⁺ / Glukoza / CRP',[c.potassium&&'K⁺ '+c.potassium+' mmol/l',c.glucose&&'Glu '+c.glucose+' mg/dl',c.crp&&'CRP '+c.crp+' mg/l'].filter(Boolean).join(' • ')],
      ['Kreatynina / GFR',[c.creatinine&&'Kreatynina '+c.creatinine+' mg/dl',c.gfr&&'GFR '+c.gfr+' ml/min/1,73 m²'].filter(Boolean).join(' • ')],
      ['AST / ALT / GGTP',[c.ast&&'AST '+c.ast+' U/l',c.alt&&'ALT '+c.alt+' U/l',c.ggtp&&'GGTP '+c.ggtp+' U/l'].filter(Boolean).join(' • ')],
      ['Inne badania lab.',ifFilled(c.labOther)]
    ]],
    ['Aktualne leczenie',[
      ['Wentylacja mechaniczna',c.mechanicalVentilation],
      ['CVVHDF',c.cvvhdf],
      ['MCS',listed(c.mcs)],
      ['Aminy presyjne / inotropowe',c.pressors],
      ...(c.pressorList||[]).map((a,i)=>['Amina '+(i+1),[a.name||'bez nazwy',a.concentration&&'stężenie '+a.concentration,a.flow&&'przepływ '+a.flow+' ml/h'].filter(Boolean).join(', ')]),
      ['Eskalacja dawek w ciągu 24 godz.',ifFilled(c.pressorEscalation24h)],
      ['Levosimendan',c.levosimendan?['tak',c.levosimendanFlow&&c.levosimendanFlow+' ml/h',c.levosimendanDate&&'data '+showDate(c.levosimendanDate)].filter(Boolean).join(', '):'nie zaznaczono'],
      ['Inne leczenie',ifFilled(c.otherTreatment)]
    ]],
    ['Echokardiografia',c.echoNotDone?[['Badanie','nie wykonano']]:[
      ['Data badania',showDate(c.echoDate)],
      ['Lewa komora',ifFilled(c.echoLk)],['Prawa komora',ifFilled(c.echoPk)],
      ['Prawy przedsionek',ifFilled(c.echoPp)],['Lewy przedsionek',ifFilled(c.echoLp)],
      ['Zastawka mitralna',ifFilled(c.echoMitral)],
      ['Zastawka aortalna',ifFilled(c.echoAortic)],
      ['Zastawka trójdzielna',ifFilled(c.echoTricuspid)],
      ['Zastawka tętnicy płucnej',ifFilled(c.echoPulmonary)],
      ['Frakcja wyrzutowa lewej komory (EF)',ifFilled(unit(c.echoEf,'%'))],['Frakcjonalna zmiana powierzchni prawej komory (FAC)',ifFilled(unit(c.echoFac,'%'))],
      ['Skurczowe ciśnienie w prawej komorze (RVSP)',ifFilled(unit(c.echoRvsp,'mmHg'))],['Skurczowe przemieszczenie pierścienia trójdzielnego (TAPSE)',ifFilled(unit(c.echoTapse,'mm'))],
      ['LVSI',ifFilled(c.echoLvsi)],
      ['Osierdzie',ifFilled(c.echoPericardium)]
    ]],
    ['Cewnikowanie',c.cathNotDone?[['Badanie','nie wykonano']]:[
      ['Data cewnikowania',showDate(c.cathDate)],
      ['CO / CI',[c.cathCo&&'CO '+c.cathCo+' l/min',c.cathCi&&'CI '+c.cathCi+' l/min/m²'].filter(Boolean).join(' • ')],
      ['PCWP / SV',[c.cathPcwp&&'PCWP '+c.cathPcwp+' mmHg',c.cathSv&&'SV '+c.cathSv+' ml'].filter(Boolean).join(' • ')],
      ['mPAP / PVR / PAPi',[c.cathMpap&&'mPAP '+c.cathMpap+' mmHg',c.cathPvr&&'PVR '+c.cathPvr+' WU',c.cathPapi&&'PAPi '+c.cathPapi].filter(Boolean).join(' • ')]
    ]],
    ['Koronarografia i AngioTK',[
      ...(c.coroNotDone?[['Koronarografia','nie wykonano']]:[
        ['Data koronarografii',showDate(c.coroDate)],
        ['Pień lewej tętnicy wieńcowej',ifFilled(c.coroLm)],
        ['Gałąź przednia zstępująca',ifFilled(c.coroLad)],
        ['Gałąź okalająca',ifFilled(c.coroCx)],
        ['Prawa tętnica wieńcowa',ifFilled(c.coroRca)],
        ['Inne (koronarografia)',ifFilled(c.coroOther)]
      ]),
      ['AngioTK',ifFilled(c.angioCt)]
    ]],
    ['Dostępy naczyniowe',[['',c.vascularAccess||'—']]],
    description,
    sender
  ];
}
function caseSections(item){
  const saved=clinicalOf(item),c=saved||{},has=(list,x)=>(c[list]||[]).includes(x);
  if(saved&&isShockCase(item))return shockSections(item,c);
  const sender=['Zgłoszenie',[
    ['Wypełnia',[item.senderFirst,item.senderLast].filter(Boolean).join(' ')],['PWZ osoby wypełniającej',ifFilled(item.senderPwz)],
    ['Ośrodek zgłaszający',saved?c.senderCentre:null],['Telefon kontaktowy',saved?ifFilled(c.senderPhone):null],['E-mail kontaktowy',saved?ifFilled(c.senderEmail):null],['GUID pacjenta',item.patientId],
    ['Powiadomienie dla',item.recipient||''],['Status e-mail',item.mailStatus||'']]];
  const patient=['Dane pacjenta',[
    ['Pacjent',patientName(item)],['Telefon pacjenta',ifFilled(item.phone)],['E-mail',ifFilled(item.email)],
    ...(saved?[['Płeć',c.sex],['Data urodzenia',showDate(c.birthDate)],['Data przyjęcia',showDate(c.admissionDate)]]:[])]];
  const description=['Opis zgłoszenia',[['',item.description]]];
  if(!saved)return [patient,description,sender,['Dane kliniczne',[['','Brak danych klinicznych w tym zgłoszeniu.']]]];
  const gas=[c.ph,c.pco2,c.po2,c.hco3,c.bloodGasType].some(Boolean);
  const score=c.spesiScore===undefined?'nie policzono (brak daty urodzenia)':c.spesiScore+' pkt';
  return [patient,
    ['AngioCT',c.ctNotDone?[['Badanie','nie wykonano']]:[
      ['Data rozpoznania',showDate(c.ctDate)],['Zator jeździec',c.saddleEmbolus?'tak':'nie zaznaczono'],['RPA',listed(c.rpa)],['LPA',listed(c.lpa)]]],
    ['Echokardiografia',c.echoNotDone?[['Badanie','nie wykonano']]:[
      ['Data badania',showDate(c.echoDate)],['Stosunek prawej do lewej komory (RV/LV) >1',c.rvLvOver1],['Objaw McConnella',c.mcConnell],['D-shape lewej komory',c.dShape],
      ['Wymiar prawej komory (RVID)',unit(c.rvid,'mm')],['Skurczowe przemieszczenie pierścienia trójdzielnego (TAPSE)',unit(c.tapse,'mm')],['Czas akceleracji w tętnicy płucnej (AccT)',unit(c.acct,'ms')],['Frakcja wyrzutowa lewej komory (LVEF)',unit(c.lvef,'%')]]],
    ['Stan kliniczny',[
      ['Hipotensja',c.hypotension],['Aminy presyjne',c.pressors],
      ...(c.pressorList||[]).map((a,i)=>['Amina '+(i+1),[a.name||'bez nazwy',a.concentration&&'stężenie '+a.concentration,a.flow&&'przepływ '+a.flow+' ml/h'].filter(Boolean).join(', ')]),
      ['HR',unit(c.heartRate,'/min')],['Rytm',listed(c.heartRhythm)],['Inny rytm',ifFilled(c.heartRhythmOther)],
      ['Niewydolność oddechowa',c.respiratoryFailure],['Saturacja',unit(c.saturation,'%')],['Wsparcie oddechowe',c.respiratorySupport],
      ['Przepływ tlenu',ifFilled(unit(c.oxygenFlow,'l O₂/min'))],['FiO₂',ifFilled(unit(c.fio2,'%'))]]],
    ['Objawy',[['Objawy',listed(c.symptoms)],
      ...(has('symptoms','NZK')?[['Pierwszy zarejestrowany rytm',c.arrestRhythm],['Czas no flow',unit(c.noFlow,'min')],['Czas low flow',unit(c.lowFlow,'min')],['Liczba defibrylacji',c.defibrillations],['Adrenalina',unit(c.adrenaline,'mg')]]:[]),
      ['Inne objawy',c.otherSymptoms]]],
    ['Czynniki ryzyka',[['Czynniki',listed(c.riskFactors,riskNames)],
      ['Rodzaj nowotworu',has('riskFactors','nowotwór')?c.cancerType:null],
      ['GFR',has('riskFactors','choroba nerek')?unit(c.gfr,'ml/min/1,73 m²'):null],
      ['Inne czynniki',has('riskFactors','inne')?c.riskFactorOther:null]]],
    ['Leki przyjmowane na stałe',[['',c.regularMedications]]],
    ['Klasa ryzyka i sPESI',[['Klasa ryzyka',c.riskClass],['Wynik sPESI',score],
      ['Składowe sPESI',[c.ageOver80&&'Wiek >80 lat',...(c.spesi||[]).map(x=>names[x]||x)].filter(Boolean).join(', ')||'nie zaznaczono']]],
    ['Badania laboratoryjne',[
      ['Troponina',c.troponinValue?[c.troponinType,c.troponinValue,c.troponinUnit||'(brak jednostki)'].filter(Boolean).join(' '):''],
      ['BNP',unit(c.bnp,'pg/ml')],['NTproBNP',unit(c.ntProBnp,'pg/ml')],['Mleczany',unit(c.lactate,'mmol/l')],
      ['Gazometria krwi',gas?c.bloodGasType||'nie podano rodzaju':''],
      ...(gas?[['pH',c.ph],['pCO₂',unit(c.pco2,'mmHg')],['pO₂',unit(c.po2,'mmHg')],['HCO₃⁻',unit(c.hco3,'mmol/l')]]:[])]],
    ['Leczenie przeciwkrzepliwe',[['Zastosowane',listed(c.treatment)],
      ...(has('treatment','HNF')?[['HNF: stężenie',c.hnfConcentration],['HNF: prędkość wlewu',unit(c.hnfRate,'ml/h')],['HNF: zakończenie wlewu',c.hnfOngoing?'trwa':showDate(c.hnfInfusionEnd)]]:[]),
      ...(has('treatment','HDCz')?[['HDCz: dawka',c.hdczDose],['HDCz: data ostatniej dawki',showDate(c.hdczLastDose)]]:[]),
      ...(has('treatment','tromboliza')?[['Tromboliza: dawka',c.thrombolysisDose],['Tromboliza: czas podaży',c.thrombolysisTime],['Tromboliza: data ostatniej dawki',showDate(c.thrombolysisLastDose)]]:[])]],
    description,sender];
}
async function updateItemStatus(item,newStatus,onError){
  report('');
  try{
    const result=await request('/api/staff/submissions/'+encodeURIComponent(item.id),'PATCH',{status:newStatus});
    if(result.status===401||result.status===403){showLogin();return false;}
    const body=await result.json().catch(()=>({}));
    if(!result.ok)throw new Error((result.status===409&&body.message)||body.message||'Nie udało się zmienić statusu.');
    item.status=body.status||newStatus;
    if(item.status==='Archiwalne'){
      openCases.delete(item.id);
      editingCases.delete(item.id);
      report('Zgłoszenie '+item.number+' przeniesiono do archiwum.');
    }else{
      report('Status zgłoszenia '+item.number+' zmieniono na: '+item.status+'.');
    }
    render();
    return true;
  }catch(err){
    if(onError)onError(err.message);
    else report(err.message);
    return false;
  }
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
    const who=personLabel(item.consultationAuthorName,item.consultationAuthorEmail);
    meta.textContent='Ostatnia odpowiedź: '+new Date(iso).toLocaleString('en-GB')+(who?' • wpisał(a): '+who:'')+' • GUID pacjenta: '+item.patientId;
  }else{
    meta.textContent='Brak odpowiedzi. Po zapisaniu zgłaszający zobaczy ją po zalogowaniu swoim GUID ('+item.patientId+') i hasłem.';
  }

  const actions=document.createElement('div');
  actions.className='reply-actions';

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

  const isArchived=item.status==='Archiwalne';
  const archiveBtn=document.createElement('button');
  archiveBtn.type='button';
  archiveBtn.className='secondary';
  archiveBtn.textContent=isArchived?'Przywróć z archiwum':'Archiwizuj zgłoszenie';

  const statusMsg=document.createElement('p');
  statusMsg.className='message';
  statusMsg.setAttribute('role','status');

  archiveBtn.onclick=async()=>{
    archiveBtn.disabled=true;
    statusMsg.textContent='';
    statusMsg.classList.remove('error');
    const ok=await updateItemStatus(item,isArchived?'Obsłużone':'Archiwalne',msg=>{
      statusMsg.textContent=msg;
      statusMsg.classList.add('error');
    });
    if(!ok)archiveBtn.disabled=false;
  };

  const isEditing=editingCases.has(item.id);
  const hasReply=!!item.consultationResponse;

  if(!isEditing){
    wrap.append(h,meta);
    if(hasReply){
      const preview=document.createElement('div');
      preview.className='saved-reply-preview';
      preview.textContent=item.consultationResponse;
      wrap.append(preview);
    }
    const editBtn=document.createElement('button');
    editBtn.type='button';
    editBtn.textContent=hasReply?'Edytuj odpowiedź':'Dodaj odpowiedź';
    editBtn.onclick=()=>{
      editingCases.add(item.id);
      render();
      const target=document.querySelector(`textarea[data-reply-for="${item.id}"]`);
      if(target){
        target.scrollIntoView({behavior:'smooth',block:'center'});
        target.focus();
      }
    };
    actions.append(editBtn,pdfBtn,printBtn,archiveBtn);
    wrap.append(actions,statusMsg);
    return {wrap};
  }

  const label=document.createElement('label');
  label.textContent='Treść konsultacji / odpowiedzi';
  const area=document.createElement('textarea');
  area.rows=5;
  area.maxLength=8000;
  area.dataset.replyFor=item.id;
  area.placeholder='Wpisz zalecenia lub odpowiedź konsultacyjną dla osoby zgłaszającej…';
  area.value=item.consultationResponse||'';
  label.append(area);

  const btn=document.createElement('button');
  btn.type='button';
  btn.textContent='Zapisz odpowiedź';
  const btnDone=document.createElement('button');
  btnDone.type='button';
  btnDone.className='secondary';
  btnDone.textContent='Zapisz i oznacz jako Obsłużone';
  const cancelBtn=document.createElement('button');
  cancelBtn.type='button';
  cancelBtn.className='secondary';
  cancelBtn.textContent='Anuluj';
  cancelBtn.onclick=()=>{
    editingCases.delete(item.id);
    render();
  };
  actions.append(btn,btnDone,cancelBtn,pdfBtn,printBtn,archiveBtn);

  async function saveReply(newStatus){
    btn.disabled=true;
    btnDone.disabled=true;
    cancelBtn.disabled=true;
    archiveBtn.disabled=true;
    statusMsg.textContent='';
    statusMsg.classList.remove('error');
    try{
      const res=await request('/api/staff/submissions/'+encodeURIComponent(item.id)+'/consultation','PUT',{consultationResponse:area.value,status:newStatus});
      if(res.status===401||res.status===403){showLogin();return;}
      const body=await res.json().catch(()=>({}));
      if(!res.ok)throw new Error(body.message||'Nie udało się zapisać odpowiedzi.');
      item.consultationResponse=body.consultationResponse;
      item.consultationUpdatedUtc=body.consultationUpdatedUtc;
      item.consultationAuthorName=body.consultationAuthorName;
      item.consultationAuthorEmail=body.consultationAuthorEmail;
      if(body.status)item.status=body.status;
      editingCases.delete(item.id);
      report('Odpowiedź dla '+item.number+' została zapisana i zamknięta do podglądu.');
      render();
    }catch(err){
      statusMsg.textContent=err.message;
      statusMsg.classList.add('error');
    }finally{
      btn.disabled=false;
      btnDone.disabled=false;
      cancelBtn.disabled=false;
      archiveBtn.disabled=false;
    }
  }

  btn.onclick=()=>saveReply(null);
  btnDone.onclick=()=>saveReply('Obsłużone');

  wrap.append(h,meta,label,actions,statusMsg);
  return {wrap};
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
  const attBox=attachmentsBox(item);if(attBox)td.append(reply.wrap,attBox,grid);else td.append(reply.wrap,grid);tr.append(td);
  return {tr};
}
function localIsoDate(utcStr){
  if(!utcStr)return '';
  const norm=utcStr.endsWith('Z')?utcStr:utcStr+'Z';
  const d=new Date(norm);
  if(Number.isNaN(d.getTime()))return '';
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function render(){
  $('new').textContent=records.filter(r=>r.status==='Nowe').length;
  $('progress').textContent=records.filter(r=>r.status==='W trakcie').length;
  $('done').textContent=records.filter(r=>r.status==='Obsłużone').length;
  $('archived').textContent=records.filter(r=>r.status==='Archiwalne').length;
  const q=$('search').value.trim().toLocaleLowerCase('pl');
  const typeFilter=$('type-filter').value;
  const filter=$('filter').value;
  const dateFrom=$('date-from').value;
  const dateTo=$('date-to').value;
  $('date-to').min=dateFrom||'';
  $('date-from').max=dateTo||'';
  $('clear-filters').hidden=!(q||dateFrom||dateTo||filter!=='Aktywne'||typeFilter!=='Wszystkie');
  const rows=records.filter(r=>{
    if(typeFilter!=='Wszystkie'&&formLabelOf(r)!==typeFilter)return false;
    const matchesStatus=filter==='Wszystkie'?true:(filter==='Aktywne'?r.status!=='Archiwalne':r.status===filter);
    if(!matchesStatus)return false;
    if(dateFrom||dateTo){
      const day=localIsoDate(r.createdUtc);
      if(!day)return false;
      if(dateFrom&&day<dateFrom)return false;
      if(dateTo&&day>dateTo)return false;
    }
    return [r.firstName,r.lastName,r.phone,r.email,r.senderFirst,r.senderLast,(clinicalOf(r)||{}).senderPhone,(clinicalOf(r)||{}).senderEmail,r.senderPwz,r.patientId,r.number,r.recipient,formLabelOf(r)].join(' ').toLocaleLowerCase('pl').includes(q);
  });
  $('rows').replaceChildren();
  if(!rows.length){
    const tr=document.createElement('tr');const td=document.createElement('td');
    td.colSpan=7;td.className='empty';
    td.textContent=(dateFrom&&dateTo&&dateFrom>dateTo)
      ?'Data „od” nie może być późniejsza niż data „do”.'
      :(filter==='Archiwalne'&&!dateFrom&&!dateTo&&!q?'Brak zarchiwizowanych zgłoszeń.':'Brak zgłoszeń dla wybranego filtra.');
    tr.append(td);$('rows').append(tr);return;
  }
  for(const item of rows){
    const tr=document.createElement('tr');
    const isArchived=item.status==='Archiwalne';
    if(isArchived)tr.className='archived-row';
    const utc=item.createdUtc.endsWith('Z')?item.createdUtc:item.createdUtc+'Z';
    const reporterPhone=(clinicalOf(item)||{}).senderPhone||'';
    const vals=[patientName(item),[item.senderFirst,item.senderLast].filter(Boolean).join(' '),reporterPhone,null,new Date(utc).toLocaleString('en-GB')];
    const cellLabels=[null,'Zgłaszający','Telefon'];
    for(let ci=0;ci<vals.length;ci++){
      const td=document.createElement('td');
      if(ci===3){
        const kind=document.createElement('span');
        const shock=isShockCase(item);
        kind.className='kind-badge '+(shock?'shock':'pert');
        kind.textContent=shock?'Wstrząs kardiogenny':'PERT';
        td.append(kind);
      }else td.textContent=vals[ci];
      if(cellLabels[ci]&&vals[ci])td.dataset.label=cellLabels[ci];
      tr.append(td);
    }
    const details=document.createElement('details');
    const head=document.createElement('summary');head.textContent='Szczegóły';details.append(head);
    const {tr:full}=caseRow(item);
    details.open=openCases.has(item.id);full.hidden=!details.open;
    details.addEventListener('toggle',()=>{
      full.hidden=!details.open;
      if(details.open){
        openCases.add(item.id);
      }else{
        openCases.delete(item.id);
        if(editingCases.delete(item.id))render();
      }
    });
    const number=document.createElement('small');number.textContent=item.number;tr.cells[0].prepend(number);
    const attCount=attachmentsOf(item).length;
    if(attCount){const pill=document.createElement('span');pill.className='att-pill';pill.textContent=`Załączniki: ${attCount}`;tr.cells[0].append(pill);}
    tr.cells[0].append(details);

    const td=document.createElement('td');
    td.className='status-cell';
    const sel=document.createElement('select');
    sel.setAttribute('aria-label','Status '+patientName(item));
    for(const status of statuses){const opt=document.createElement('option');opt.value=status;opt.textContent=status;opt.selected=status===item.status;sel.append(opt);}
    const note=document.createElement('p');note.className='message';note.setAttribute('role','alert');
    const quickArchive=document.createElement('button');
    quickArchive.type='button';
    quickArchive.className='secondary archive-btn';
    quickArchive.textContent=isArchived?'Przywróć':'Archiwizuj';

    sel.addEventListener('change',async()=>{
      sel.disabled=true;quickArchive.disabled=true;note.textContent='';
      const old=item.status;
      const ok=await updateItemStatus(item,sel.value,msg=>{sel.value=old;note.textContent=msg;});
      if(!ok){sel.disabled=false;quickArchive.disabled=false;}
    });
    quickArchive.addEventListener('click',async()=>{
      sel.disabled=true;quickArchive.disabled=true;note.textContent='';
      const target=isArchived?'Obsłużone':'Archiwalne';
      const ok=await updateItemStatus(item,target,msg=>{note.textContent=msg;});
      if(!ok){sel.disabled=false;quickArchive.disabled=false;}
    });

    td.append(sel,quickArchive,note);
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
      openCases.add(item.id);
      editingCases.add(item.id);
      render();
      const target=document.querySelector(`textarea[data-reply-for="${item.id}"]`);
      if(target){
        target.scrollIntoView({behavior:'smooth',block:'center'});
        target.focus();
      }
    };
    replyTd.append(badge,replyBtn);
    tr.append(replyTd);

    $('rows').append(tr,full);
  }
}
// Logowanie: na stronie w Azure kontem Microsoft (lista personelu), na własnym komputerze hasłem.
let authMode='password';
const loginError=new URLSearchParams(location.search).get('blad');
if(loginError)history.replaceState(null,'',location.pathname);
async function authInfo(){try{const r=await fetch('/api/staff/auth-mode',{cache:'no-store'});return r.ok?await r.json():null;}catch{return null;}}
async function setupLogin(){
  const info=await authInfo();
  authMode=info&&info.mode==='microsoft'?'microsoft':'password';
  $('login-form').hidden=authMode!=='password';
  $('ms-login').hidden=authMode!=='microsoft';
  const msg=loginError==='brak-dostepu'?'To konto Microsoft nie ma dostępu do panelu. Poproś o dopisanie Twojego adresu do listy personelu albo zaloguj się innym kontem.'
    :(loginError==='konfiguracja'||(info&&authMode==='microsoft'&&!info.ready))?'Logowanie kontem Microsoft nie jest jeszcze włączone dla tej strony.':'';
  $('ms-message').textContent=msg;$('ms-message').hidden=!msg;$('ms-switch').hidden=loginError!=='brak-dostepu';
}
function personLabel(name,email){return name&&email&&name!==email?name+' ('+email+')':(name||email||'');}
async function showUser(){const info=await authInfo();const email=info&&info.user;$('signed-in').textContent=email?'Zalogowano: '+personLabel(info.displayName,email):'';$('signed-in').hidden=!email||email==='demo-staff';}
async function load(){try{const r=await fetch('/api/staff/submissions',{cache:'no-store'});if(r.status===401||r.status===403){showLogin();return;}if(!r.ok)throw new Error('Nie udało się pobrać zgłoszeń.');records=await r.json();showDashboard();render();showUser();}catch(err){if($('dashboard').hidden){showLogin();$('login-message').textContent=err.message;}else report(err.message);}}
$('login-form').addEventListener('submit',async e=>{e.preventDefault();$('login-message').textContent='';const submit=e.currentTarget.querySelector('button');submit.disabled=true;try{const r=await request('/api/login','POST',{password:$('login-form').elements.password.value});if(!r.ok)throw new Error(r.status===429?'Limit prób. Poczekaj kilka minut.':'Logowanie nie powiodło się.');$('login-form').reset();await load();}catch(err){$('login-message').textContent=err.message;}finally{submit.disabled=false;}});
$('logout').addEventListener('click',async()=>{try{const r=await request('/api/logout','POST');if(!r.ok&&r.status!==401)throw new Error('Wylogowanie nie powiodło się.');if(authMode==='microsoft'){location.href='/.auth/logout?post_logout_redirect_uri=/staff.html';return;}showLogin();}catch(err){report(err.message);}});
$('refresh').addEventListener('click',load);$('search').addEventListener('input',render);$('type-filter').addEventListener('change',render);$('filter').addEventListener('change',render);$('date-from').addEventListener('change',render);$('date-to').addEventListener('change',render);$('clear-filters').addEventListener('click',()=>{$('search').value='';$('type-filter').value='Wszystkie';$('filter').value='Aktywne';$('date-from').value='';$('date-to').value='';render();});setupLogin().then(load);
