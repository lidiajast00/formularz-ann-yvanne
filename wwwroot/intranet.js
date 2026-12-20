'use strict';
const $ = id => document.getElementById(id);
let currentRole = null;
let currentCases = [];
const editingCases = new Set();

async function apiRequest(path, method, data) {
  const r = await fetch('/api/csrf', { cache: 'no-store' });
  if (!r.ok) throw new Error('Nie można połączyć się z serwerem.');
  const { token } = await r.json();
  return fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': token },
    body: data === undefined ? undefined : JSON.stringify(data)
  });
}

function formatUtc(iso) {
  if (!iso) return '—';
  const normalized = iso.endsWith('Z') ? iso : iso + 'Z';
  return new Date(normalized).toLocaleString('en-GB');
}

function showLogin() {
  currentRole = null;
  currentCases = [];
  editingCases.clear();
  $('intranet-cases').replaceChildren();
  $('intranet-login-panel').hidden = false;
  $('intranet-dashboard').hidden = true;
  $('intranet-logout').hidden = true;
}

function showDashboard(role) {
  currentRole = role;
  $('intranet-login-panel').hidden = true;
  $('intranet-dashboard').hidden = false;
  $('intranet-logout').hidden = false;
  const isAdmin = role === 'Admin';
  $('unlock-panel').hidden = isAdmin;
  $('admin-panel-shortcut').hidden = !isAdmin;
  $('intranet-role-note').textContent = isAdmin
    ? 'Zalogowano jako Administrator — masz dostęp do wszystkich zgłoszeń i możesz odpowiadać zgłaszającym.'
    : 'Widok zgłaszającego (RLS) — widzisz wyłącznie odblokowane przez siebie zgłoszenia (tylko do odczytu).';
}

function renderCases() {
  const host = $('intranet-cases');
  host.replaceChildren();
  if (!currentCases.length) {
    const empty = document.createElement('p');
    empty.className = 'quiet';
    empty.textContent = 'Brak zgłoszeń do wyświetlenia.';
    host.append(empty);
    return;
  }

  for (const c of currentCases) {
    const card = document.createElement('article');
    card.className = 'intranet-card';

    const top = document.createElement('div');
    top.className = 'card-head';

    const titleWrap = document.createElement('div');
    const title = document.createElement('h2');
    title.textContent = `${c.number} — ${[c.firstName, c.lastName].filter(Boolean).join(' ')}`;
    const sub = document.createElement('p');
    sub.className = 'quiet';
    sub.textContent = `GUID: ${c.patientId} • Zgłoszono: ${formatUtc(c.createdUtc)}`;
    titleWrap.append(title, sub);

    let isShock = c.reason === 'Wstrząs kardiogenny';
    if (!isShock && c.clinicalData) {
      try { isShock = JSON.parse(c.clinicalData)?.formType === 'SHOCK'; } catch {}
    }
    const badges = document.createElement('div');
    badges.className = 'card-badges';
    const kind = document.createElement('span');
    kind.className = 'kind-badge ' + (isShock ? 'shock' : 'pert');
    kind.textContent = isShock ? 'Wstrząs kardiogenny' : 'PERT';
    const badge = document.createElement('span');
    badge.className = 'status-pill';
    badge.textContent = c.status;
    badges.append(kind, badge);

    top.append(titleWrap, badges);

    const responseBox = document.createElement('div');
    responseBox.className = 'response-box ' + (c.consultationResponse ? 'answered' : 'pending');

    const rHeading = document.createElement('h3');
    rHeading.textContent = currentRole === 'Admin'
      ? 'Odpowiedź dla zgłaszającego (Intranet)'
      : 'Odpowiedź administratora (tylko do odczytu)';
    responseBox.append(rHeading);

    if (c.consultationResponse) {
      const rMeta = document.createElement('p');
      rMeta.className = 'quiet';
      rMeta.textContent = 'Zaktualizowano: ' + formatUtc(c.consultationUpdatedUtc) +
        (c.consultationAuthorName ? ' • Odpowiedź wpisał(a): ' + c.consultationAuthorName : '');
      const rText = document.createElement('div');
      rText.className = 'response-text';
      rText.textContent = c.consultationResponse;
      responseBox.append(rMeta, rText);
    } else {
      const wait = document.createElement('p');
      wait.className = 'quiet';
      wait.textContent = 'Oczekuje na odpowiedź administratora.';
      responseBox.append(wait);
    }

    // Reporters have strictly read-only access; only Admins can write/edit a response
    if (currentRole === 'Admin' && c.id) {
      const editor = document.createElement('div');
      editor.className = 'admin-inline-reply';
      if (!editingCases.has(c.id)) {
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = c.consultationResponse ? 'secondary' : '';
        editBtn.textContent = c.consultationResponse ? 'Edytuj odpowiedź' : 'Dodaj odpowiedź';
        editBtn.onclick = () => {
          editingCases.add(c.id);
          renderCases();
          const target = document.querySelector(`textarea[data-intranet-reply="${c.id}"]`);
          if (target) target.focus();
        };
        const actions = document.createElement('div');
        actions.className = 'reply-actions';
        actions.append(editBtn);
        editor.append(actions);
      } else {
        const area = document.createElement('textarea');
        area.rows = 4;
        area.maxLength = 8000;
        area.dataset.intranetReply = c.id;
        area.placeholder = 'Wpisz odpowiedź dla osoby zgłaszającej…';
        area.value = c.consultationResponse || '';
        const actions = document.createElement('div');
        actions.className = 'reply-actions';
        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.textContent = 'Zapisz odpowiedź';
        const saveDoneBtn = document.createElement('button');
        saveDoneBtn.type = 'button';
        saveDoneBtn.className = 'secondary';
        saveDoneBtn.textContent = 'Zapisz i oznacz jako Obsłużone';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'secondary';
        cancelBtn.textContent = 'Anuluj';
        cancelBtn.onclick = () => {
          editingCases.delete(c.id);
          renderCases();
        };
        const msg = document.createElement('p');
        msg.className = 'message';
        msg.setAttribute('role', 'status');

        async function saveReply(newStatus) {
          saveBtn.disabled = true;
          saveDoneBtn.disabled = true;
          cancelBtn.disabled = true;
          msg.textContent = '';
          msg.classList.remove('error');
          try {
            const res = await apiRequest(
              '/api/staff/submissions/' + encodeURIComponent(c.id) + '/consultation',
              'PUT',
              { consultationResponse: area.value, status: newStatus }
            );
            if (res.status === 401 || res.status === 403) { showLogin(); return; }
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.message || 'Nie udało się zapisać odpowiedzi.');
            c.consultationResponse = body.consultationResponse;
            c.consultationUpdatedUtc = body.consultationUpdatedUtc;
            c.consultationAuthorName = body.consultationAuthorName;
            c.status = body.status || c.status;
            editingCases.delete(c.id);
            renderCases();
          } catch (err) {
            msg.textContent = err.message;
            msg.classList.add('error');
          } finally {
            saveBtn.disabled = false;
            saveDoneBtn.disabled = false;
            cancelBtn.disabled = false;
          }
        }

        saveBtn.onclick = () => saveReply(null);
        saveDoneBtn.onclick = () => saveReply('Obsłużone');
        actions.append(saveBtn, saveDoneBtn, cancelBtn);
        editor.append(area, actions, msg);
      }
      responseBox.append(editor);
    }

    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'Podgląd treści zgłoszenia';
    const desc = document.createElement('div');
    desc.className = 'reported-desc';
    const senderLine = [c.senderFirst, c.senderLast].filter(Boolean).join(' ');
    desc.textContent = (senderLine ? `Zgłaszający: ${senderLine}

` : '') + (c.description || '—');
    details.append(summary, desc);

    const cardActions = document.createElement('div');
    cardActions.className = 'reply-actions';
    const pdfBtn = document.createElement('button');
    pdfBtn.type = 'button';
    pdfBtn.className = 'secondary';
    pdfBtn.textContent = 'Pobierz raport PDF';
    pdfBtn.onclick = () => window.ReportPdf && window.ReportPdf.download(c);
    const printBtn = document.createElement('button');
    printBtn.type = 'button';
    printBtn.className = 'secondary';
    printBtn.textContent = 'Drukuj raport';
    printBtn.onclick = () => window.ReportPdf && window.ReportPdf.print(c);
    cardActions.append(pdfBtn, printBtn);

    let attEl = null;
    try {
      const clin = c.clinicalData ? JSON.parse(c.clinicalData) : null;
      const atts = Array.isArray(clin && clin.attachments) ? clin.attachments : [];
      if (atts.length) {
        attEl = document.createElement('div');
        attEl.className = 'attachments-box';
        const ah = document.createElement('h3');
        ah.textContent = `Załączniki (${atts.length})`;
        const ul = document.createElement('ul');
        ul.className = 'attachment-download-list';
        for (const a of atts) {
          const li = document.createElement('li');
          const name = document.createElement('span');
          const sz = a.sizeBytes >= 1024 * 1024
            ? (a.sizeBytes / (1024 * 1024)).toFixed(2).replace('.', ',') + ' MB'
            : (a.sizeBytes ? (a.sizeBytes / 1024).toFixed(1).replace('.', ',') + ' KB' : '');
          name.textContent = sz ? `${a.fileName} (${sz})` : a.fileName;
          const dl = document.createElement('a');
          dl.className = 'link intranet-link att-dl-link';
          dl.href = `/api/submissions/${encodeURIComponent(c.patientId)}/attachments/${encodeURIComponent(a.id)}`;
          dl.setAttribute('download', a.fileName || 'zalacznik');
          dl.textContent = 'Pobierz';
          li.append(name, dl);
          ul.append(li);
        }
        attEl.append(ah, ul);
      }
    } catch {}

    if (attEl) card.append(top, responseBox, attEl, cardActions, details);
    else card.append(top, responseBox, cardActions, details);
    host.append(card);
  }
}

async function loadCases() {
  $('intranet-message').textContent = '';
  $('intranet-message').classList.remove('error');
  try {
    const r = await fetch('/api/intranet/cases', { cache: 'no-store' });
    if (r.status === 401 || r.status === 403) {
      showLogin();
      return;
    }
    if (!r.ok) throw new Error('Nie udało się pobrać zgłoszeń z Intranetu.');
    const data = await r.json();
    currentCases = data.cases || [];
    showDashboard(data.role);
    renderCases();
  } catch (err) {
    if ($('intranet-dashboard').hidden) {
      showLogin();
      $('intranet-login-message').textContent = err.message;
    } else {
      $('intranet-message').textContent = err.message;
      $('intranet-message').classList.add('error');
    }
  }
}

$('intranet-login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const msg = $('intranet-login-message');
  msg.textContent = '';
  msg.classList.remove('error');
  const btn = $('intranet-login-btn');
  btn.disabled = true;
  try {
    const f = e.currentTarget;
    const r = await apiRequest('/api/intranet/login', 'POST', {
      patientId: f.elements.patientId.value.trim(),
      password: f.elements.password.value
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) {
      throw new Error(r.status === 429
        ? 'Za dużo prób logowania. Poczekaj minutę.'
        : (body.message || 'Nieprawidłowy GUID pacjenta lub hasło.'));
    }
    f.reset();
    await loadCases();
  } catch (err) {
    msg.textContent = err.message;
    msg.classList.add('error');
  } finally {
    btn.disabled = false;
  }
});

$('unlock-form').addEventListener('submit', async e => {
  e.preventDefault();
  const msg = $('unlock-message');
  msg.textContent = '';
  msg.classList.remove('error');
  const btn = $('unlock-btn');
  btn.disabled = true;
  try {
    const f = e.currentTarget;
    const r = await apiRequest('/api/intranet/unlock', 'POST', {
      patientId: f.elements.patientId.value.trim(),
      password: f.elements.password.value
    });
    if (r.status === 401 && !currentRole) { showLogin(); return; }
    const body = await r.json().catch(() => ({}));
    if (!r.ok) {
      throw new Error(r.status === 429
        ? 'Za dużo prób. Poczekaj minutę.'
        : (body.message || 'Nieprawidłowy GUID pacjenta lub hasło.'));
    }
    f.reset();
    msg.textContent = `Odblokowano zgłoszenie ${body.number || ''}.`.trim();
    await loadCases();
  } catch (err) {
    msg.textContent = err.message;
    msg.classList.add('error');
  } finally {
    btn.disabled = false;
  }
});

$('intranet-logout').addEventListener('click', async () => {
  try {
    await apiRequest('/api/logout', 'POST');
  } catch {}
  showLogin();
});

$('intranet-refresh').addEventListener('click', loadCases);
loadCases();
