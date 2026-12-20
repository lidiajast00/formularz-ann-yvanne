'use strict';
// Shared attachment handling for both forms (PERT and Shock Team).
// Phone-friendly: reads each file as soon as it is picked (Android can withdraw access to a
// picked photo before the form is sent), gives files without an extension one from their type,
// shrinks large photos before sending, and reports upload progress and connection errors.
const Attach=(()=>{
  const MAX_FILES=5,MAX_FILE_BYTES=10*1024*1024,MAX_TOTAL_BYTES=20*1024*1024;
  const ALLOWED=new Set(['.pdf','.jpg','.jpeg','.png','.webp','.heic','.doc','.docx','.xls','.xlsx','.txt','.csv','.rtf','.dcm','.dicom','.zip']);
  const MIME_EXT={'image/jpeg':'.jpg','image/jpg':'.jpg','image/png':'.png','image/webp':'.webp','image/heic':'.heic','image/heif':'.heic',
    'application/pdf':'.pdf','text/plain':'.txt','text/csv':'.csv','application/zip':'.zip','application/dicom':'.dcm',
    'application/msword':'.doc','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'.docx',
    'application/vnd.ms-excel':'.xls','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'.xlsx'};
  const PHOTO_EXTS=new Set(['.jpg','.jpeg','.png','.webp']);
  const SHRINK_OVER=1.5*1024*1024,MAX_EDGE=2560,QUALITY=0.9;
  const ext=name=>{const i=String(name||'').lastIndexOf('.');return i>=0?String(name).slice(i).toLowerCase():'';};
  const stem=name=>{const i=name.lastIndexOf('.');return i>0?name.slice(0,i):name;};
  // Re-encode as JPEG, longest side at most MAX_EDGE. Also drops photo metadata (e.g. GPS location).
  async function toJpeg(file,name){
    const img=await createImageBitmap(file,{imageOrientation:'from-image'});
    const scale=Math.min(1,MAX_EDGE/Math.max(img.width,img.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);img.close&&img.close();
    const blob=await new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(new Error('toBlob')),'image/jpeg',QUALITY));
    return new File([blob],name,{type:'image/jpeg',lastModified:file.lastModified});
  }
  async function prepare(f){
    let name=String(f.name||'').trim()||'zalacznik';let e=ext(name);
    if(!ALLOWED.has(e)&&MIME_EXT[(f.type||'').toLowerCase()]){e=MIME_EXT[f.type.toLowerCase()];name=stem(name)+e;}
    let file;
    try{file=new File([await f.arrayBuffer()],name,{type:f.type||'',lastModified:f.lastModified});}
    catch(_){throw new Error(`Nie udało się odczytać pliku „${f.name||name}”. Wybierz go ponownie (najlepiej z pamięci telefonu, nie z chmury).`);}
    const isImage=(f.type||'').startsWith('image/')||PHOTO_EXTS.has(e)||e==='.heic';
    if(isImage&&(file.size>SHRINK_OVER||!PHOTO_EXTS.has(e))){
      try{const jpg=await toJpeg(file,stem(name)+'.jpg');if(jpg.size<file.size||!ALLOWED.has(e)){file=jpg;e='.jpg';}}
      catch(_){/* the browser cannot decode it (e.g. HEIC on Android): keep the original file */}
    }
    if(!ALLOWED.has(e))throw new Error(`Nieobsługiwany typ pliku: „${f.name||name}”.`);
    if(file.size<=0)throw new Error(`Plik „${f.name||name}” jest pusty.`);
    if(file.size>MAX_FILE_BYTES)throw new Error(`Plik „${f.name||name}” przekracza limit 10 MB.`);
    return file;
  }
  // Adds picked files to the current list; returns the new list and any messages.
  async function add(incoming,current){
    const files=current.slice(),errors=[];
    let total=files.reduce((a,f)=>a+f.size,0);
    for(const f of incoming){
      const key=`${f.name}|${f.size}|${f.lastModified}`;
      if(files.some(x=>x.sourceKey===key))continue;
      if(files.length>=MAX_FILES){errors.push(`Możesz dodać maksymalnie ${MAX_FILES} plików.`);break;}
      let file;
      try{file=await prepare(f);}catch(err){errors.push(err.message);continue;}
      if(total+file.size>MAX_TOTAL_BYTES){errors.push('Łączny rozmiar załączników nie może przekraczać 20 MB.');break;}
      file.sourceKey=key;files.push(file);total+=file.size;
    }
    return {files,errors};
  }
  // Sends the form with attachments; reports progress in % and turns connection problems into a clear message.
  function upload(formData,token,onProgress){
    return new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest();
      xhr.open('POST','/api/submissions');xhr.setRequestHeader('X-CSRF-TOKEN',token);xhr.timeout=5*60*1000;
      xhr.upload.onprogress=e=>{if(e.lengthComputable&&onProgress)onProgress(Math.min(99,Math.round(e.loaded*100/e.total)));};
      xhr.onload=()=>resolve(new Response(xhr.responseText||'{}',{status:xhr.status,headers:{'Content-Type':'application/json'}}));
      const lost=()=>reject(new Error('Nie udało się wysłać zgłoszenia — połączenie zostało przerwane. Sprawdź internet i spróbuj ponownie. Jeśli to się powtarza, wybierz mniej lub mniejsze pliki.'));
      xhr.onerror=lost;xhr.ontimeout=lost;xhr.onabort=lost;
      xhr.send(formData);
    });
  }
  return {add,upload};
})();
