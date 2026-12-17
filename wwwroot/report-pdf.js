'use strict';
(function () {
  const SPESI_NAMES = {
    'nowotwór': 'Nowotwór złośliwy',
    'serce': 'Przewlekła choroba serca',
    'płuca': 'Przewlekła choroba płuc',
    'tętno': 'Tętno ≥110/min',
    'SBP': 'SBP <100 mmHg',
    'SpO2': 'SpO2 <90%'
  };

  const RISK_NAMES = {
    'zabieg operacyjny': 'zabieg operacyjny w ostatnim czasie',
    'nowotwór': 'aktywna choroba nowotworowa',
    'niewydolność serca': 'przewlekła niewydolność serca',
    'choroba nerek': 'przewlekła choroba nerek',
    'ŻChZZ w wywiadzie': 'żylna choroba zakrzepowo-zatorowa w wywiadzie'
  };

  const showDate = iso =>
    iso ? iso.slice(0, 10).split('-').reverse().join('/') + (iso.length > 10 ? ' ' + iso.slice(11, 16) : '') : '';

  const formatUtc = iso => {
    if (!iso) return '—';
    const norm = String(iso).endsWith('Z') ? iso : iso + 'Z';
    const d = new Date(norm);
    return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('en-GB');
  };

  const formatDateOnly = iso => {
    if (!iso) return '';
    const norm = String(iso).endsWith('Z') ? iso : iso + 'Z';
    const d = new Date(norm);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-GB');
  };

  const unit = (value, text) => (value !== undefined && value !== null && String(value) !== '' ? `${value} ${text}` : '');
  const listed = (values, map = {}) => (values && values.length ? values.map(x => map[x] || x).join(', ') : 'nie zaznaczono');
  const ifFilled = value => (value !== undefined && value !== null && String(value).trim() !== '' ? String(value).trim() : null);

  function parseClinical(item) {
    if (item && item.clinical && typeof item.clinical === 'object') return item.clinical;
    if (item && typeof item.clinicalData === 'string' && item.clinicalData.trim()) {
      try { return JSON.parse(item.clinicalData); } catch { return null; }
    }
    return null;
  }

  function buildSections(item) {
    const saved = parseClinical(item);
    const c = saved || {};
    const has = (list, x) => Array.isArray(c[list]) && c[list].includes(x);

    const patient = ['Dane pacjenta', [
      ['Pacjent', `${item.firstName || ''} ${item.lastName || ''}`.trim() || '—'],
      ['Telefon', ifFilled(item.phone) || '—'],
      ['E-mail', ifFilled(item.email)],
      ...(saved ? [
        ['Płeć', ifFilled(c.sex) || '—'],
        ['Data urodzenia', showDate(c.birthDate) || '—'],
        ['Data przyjęcia', showDate(c.admissionDate) || '—']
      ] : [])
    ]];

    const description = ['Opis zgłoszenia', [['', item.description || '—']]];

    const sender = ['Osoba wypełniająca i zgłoszenie', [
      ['Imię i nazwisko', [item.senderFirst, item.senderLast].filter(Boolean).join(' ') || '—'],
      ['PWZ', ifFilled(item.senderPwz)],
      ['Ośrodek zgłaszający', saved ? ifFilled(c.senderCentre) : null],
      ['Powiadomienie e-mail', ifFilled(item.recipient)],
      ['Status powiadomienia', ifFilled(item.mailStatus)]
    ]];

    const sections = [patient];

    if (saved) {
      const gas = [c.ph, c.pco2, c.po2, c.hco3, c.bloodGasType].some(Boolean);
      const score = c.spesiScore === undefined || c.spesiScore === null
        ? 'nie policzono (brak daty urodzenia)'
        : `${c.spesiScore} pkt`;

      sections.push(
        ['AngioCT', c.ctNotDone ? [['Badanie', 'nie wykonano']] : [
          ['Data rozpoznania', showDate(c.ctDate) || '—'],
          ['Zator jeździec', c.saddleEmbolus ? 'tak' : 'nie zaznaczono'],
          ['RPA', listed(c.rpa)],
          ['LPA', listed(c.lpa)]
        ]],
        ['Echokardiografia', c.echoNotDone ? [['Badanie', 'nie wykonano']] : [
          ['Data badania', showDate(c.echoDate) || '—'],
          ['RV/LV >1', c.rvLvOver1 || '—'],
          ['Objaw McConnella', c.mcConnell || '—'],
          ['D-shape LK', c.dShape || '—'],
          ['RVID', unit(c.rvid, 'mm') || '—'],
          ['TAPSE', unit(c.tapse, 'mm') || '—'],
          ['AccT', unit(c.acct, 'ms') || '—'],
          ['LVEF', unit(c.lvef, '%') || '—']
        ]],
        ['Stan kliniczny', [
          ['Hipotensja', c.hypotension || '—'],
          ['Aminy presyjne', c.pressors || '—'],
          ...(c.pressorList || []).map((a, i) => [
            'Amina ' + (i + 1),
            [a.name || 'bez nazwy', a.concentration && 'stężenie ' + a.concentration, a.flow && 'przepływ ' + a.flow + ' ml/h'].filter(Boolean).join(', ')
          ]),
          ['HR', unit(c.heartRate, '/min') || '—'],
          ['Rytm', listed(c.heartRhythm)],
          ['Inny rytm', ifFilled(c.heartRhythmOther)],
          ['Niewydolność oddechowa', c.respiratoryFailure || '—'],
          ['Saturacja', unit(c.saturation, '%') || '—'],
          ['Wsparcie oddechowe', c.respiratorySupport || '—'],
          ['Przepływ tlenu', ifFilled(unit(c.oxygenFlow, 'l O2/min'))],
          ['FiO2', ifFilled(unit(c.fio2, '%'))]
        ]],
        ['Objawy', [
          ['Objawy', listed(c.symptoms)],
          ...(has('symptoms', 'NZK') ? [
            ['Pierwszy zarejestrowany rytm', c.arrestRhythm || '—'],
            ['Czas no flow', unit(c.noFlow, 'min') || '—'],
            ['Czas low flow', unit(c.lowFlow, 'min') || '—'],
            ['Liczba defibrylacji', c.defibrillations !== undefined && c.defibrillations !== '' ? String(c.defibrillations) : '—'],
            ['Adrenalina', unit(c.adrenaline, 'mg') || '—']
          ] : []),
          ['Inne objawy', ifFilled(c.otherSymptoms)]
        ]],
        ['Czynniki ryzyka', [
          ['Czynniki', listed(c.riskFactors, RISK_NAMES)],
          ['Rodzaj nowotworu', has('riskFactors', 'nowotwór') ? (c.cancerType || '—') : null],
          ['GFR', has('riskFactors', 'choroba nerek') ? (unit(c.gfr, 'ml/min/1,73 m²') || '—') : null],
          ['Inne czynniki', has('riskFactors', 'inne') ? (c.riskFactorOther || '—') : null]
        ]],
        ['Leki przyjmowane na stałe', [['', c.regularMedications || '—']]],
        ['Klasa ryzyka i sPESI', [
          ['Klasa ryzyka', has('riskFactors', 'Kaszub') ? 'wysokiego (Kaszub - pacjent wysokiego ryzyka)' : (c.riskClass || '—')],
          ['Wynik sPESI', score],
          ['Składowe sPESI', [c.ageOver80 && 'Wiek >80 lat', ...(c.spesi || []).map(x => SPESI_NAMES[x] || x)].filter(Boolean).join(', ') || 'nie zaznaczono']
        ]],
        ['Badania laboratoryjne', [
          ['Troponina', c.troponinValue ? [c.troponinType, c.troponinValue, c.troponinUnit || '(brak jednostki)'].filter(Boolean).join(' ') : '—'],
          ['BNP', unit(c.bnp, 'pg/ml') || '—'],
          ['NTproBNP', unit(c.ntProBnp, 'pg/ml') || '—'],
          ['Mleczany', unit(c.lactate, 'mmol/l') || '—'],
          ['Gazometria krwi', gas ? (c.bloodGasType || 'nie podano rodzaju') : '—'],
          ...(gas ? [
            ['pH', c.ph || '—'],
            ['pCO2', unit(c.pco2, 'mmHg') || '—'],
            ['pO2', unit(c.po2, 'mmHg') || '—'],
            ['HCO3-', unit(c.hco3, 'mmol/l') || '—']
          ] : [])
        ]],
        ['Zastosowane leczenie przeciwkrzepliwe', [
          ['Zastosowane', listed(c.treatment)],
          ...(has('treatment', 'HNF') ? [
            ['HNF: stężenie', c.hnfConcentration || '—'],
            ['HNF: prędkość wlewu', unit(c.hnfRate, 'ml/h') || '—'],
            ['HNF: zakończenie wlewu', c.hnfOngoing ? 'trwa' : (showDate(c.hnfInfusionEnd) || '—')]
          ] : []),
          ...(has('treatment', 'HDCz') ? [
            ['HDCz: dawka', c.hdczDose || '—'],
            ['HDCz: data ostatniej dawki', showDate(c.hdczLastDose) || '—']
          ] : []),
          ...(has('treatment', 'tromboliza') ? [
            ['Tromboliza: dawka', c.thrombolysisDose || '—'],
            ['Tromboliza: czas podaży', c.thrombolysisTime || '—'],
            ['Tromboliza: data ostatniej dawki', showDate(c.thrombolysisLastDose) || '—']
          ] : [])
        ]]
      );
    }

    sections.push(description, sender);

    if (item.consultationResponse) {
      sections.push(['Odpowiedź konsultacyjna administratora', [
        ['Data odpowiedzi', formatUtc(item.consultationUpdatedUtc)],
        ['', item.consultationResponse]
      ]]);
    }

    return sections.map(([heading, rows]) => [
      heading,
      rows.filter(([label, val]) => !(val === null && label))
    ]);
  }

  function wrapLines(ctx, text, maxWidth) {
    const paragraphs = String(text ?? '—').replace(/\r\n/g, '\n').split('\n');
    const lines = [];
    for (const para of paragraphs) {
      if (!para) {
        lines.push('');
        continue;
      }
      const words = para.split(/\s+/);
      let current = '';
      for (const word of words) {
        const candidate = current ? current + ' ' + word : word;
        if (ctx.measureText(candidate).width <= maxWidth) {
          current = candidate;
        } else {
          if (current) lines.push(current);
          if (ctx.measureText(word).width <= maxWidth) {
            current = word;
          } else {
            // Break overlong token cleanly
            let chunk = '';
            for (const ch of word) {
              if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
                lines.push(chunk);
                chunk = ch;
              } else {
                chunk += ch;
              }
            }
            current = chunk;
          }
        }
      }
      if (current) lines.push(current);
    }
    return lines.length ? lines : ['—'];
  }

  function base64ToUint8Array(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function buildPdfFromJpegs(pages) {
    const encoder = new TextEncoder();
    const parts = [];
    const offsets = {};
    let pos = 0;

    function emitBytes(arr) {
      parts.push(arr);
      pos += arr.length;
    }

    function emitAscii(str) {
      emitBytes(encoder.encode(str));
    }

    // PDF 1.4 header + binary comment
    emitBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34, 0x0A, 0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));

    const n = pages.length;
    const pageIds = [];
    for (let i = 0; i < n; i++) pageIds.push(5 + i * 3);

    offsets[1] = pos;
    emitAscii('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    offsets[2] = pos;
    emitAscii(`2 0 obj\n<< /Type /Pages /Kids [ ${pageIds.map(id => id + ' 0 R').join(' ')} ] /Count ${n} >>\nendobj\n`);

    for (let i = 0; i < n; i++) {
      const { bytes, width, height } = pages[i];
      const imgId = 3 + i * 3;
      const cntId = 4 + i * 3;
      const pagId = 5 + i * 3;

      offsets[imgId] = pos;
      emitAscii(
        `${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`
      );
      emitBytes(bytes);
      emitAscii('\nendstream\nendobj\n');

      const content = 'q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ\n';
      const contentBytes = encoder.encode(content);
      offsets[cntId] = pos;
      emitAscii(`${cntId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
      emitBytes(contentBytes);
      emitAscii('endstream\nendobj\n');

      offsets[pagId] = pos;
      emitAscii(
        `${pagId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] ` +
        `/Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${cntId} 0 R >>\nendobj\n`
      );
    }

    const totalObjs = 2 + n * 3;
    const xrefPos = pos;
    emitAscii(`xref\n0 ${totalObjs + 1}\n`);
    emitAscii('0000000000 65535 f \n');
    for (let oid = 1; oid <= totalObjs; oid++) {
      emitAscii(String(offsets[oid]).padStart(10, '0') + ' 00000 n \n');
    }
    emitAscii(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

    return new Blob(parts, { type: 'application/pdf' });
  }

  function renderReportCanvases(item) {
    // A4 at 200 DPI: 1654 x 2339 px; draw in logical units 827 x 1169.5 with scale(2, 2)
    const SCALE = 2;
    const W = 827;
    const H = 1169.5;
    const M = 46;
    const CONTENT_W = W - M * 2;
    const FOOTER_Y = H - 36;
    const BOTTOM_LIMIT = H - 56;
    const FONT_FAMILY = '"Segoe UI", Arial, Helvetica, sans-serif';
    const NAVY = '#1b2f5b';
    const TINT = '#e8edf7';
    const LINE = '#cfd6e2';
    const INK = '#1e1e1e';
    const SOFT = '#555555';

    const canvases = [];
    let ctx = null;
    let y = 0;

    function createPage(isFirst) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(W * SCALE);
      canvas.height = Math.round(H * SCALE);
      ctx = canvas.getContext('2d');
      ctx.scale(SCALE, SCALE);

      // White A4 background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);

      // Top navy accent strip
      ctx.fillStyle = NAVY;
      ctx.fillRect(0, 0, W, 8);

      if (isFirst) {
        // Title block
        ctx.fillStyle = NAVY;
        ctx.font = `700 20px ${FONT_FAMILY}`;
        ctx.fillText('RAPORT ZGŁOSZENIA PACJENTA', M, 44);

        ctx.fillStyle = SOFT;
        ctx.font = `400 11px ${FONT_FAMILY}`;
        ctx.fillText('formularz anny:) — Portal zgłoszeń (wersja testowa — dane fikcyjne)', M, 62);

        // Metadata box
        const metaY = 74;
        const metaH = 56;
        ctx.fillStyle = '#f5f7fb';
        ctx.fillRect(M, metaY, CONTENT_W, metaH);
        ctx.strokeStyle = LINE;
        ctx.lineWidth = 1;
        ctx.strokeRect(M, metaY, CONTENT_W, metaH);

        const colMid = M + CONTENT_W * 0.44;
        ctx.fillStyle = SOFT;
        ctx.font = `600 10px ${FONT_FAMILY}`;
        ctx.fillText('NUMER ZGŁOSZENIA', M + 12, metaY + 17);
        ctx.fillText('DATA UTWORZENIA', M + 12, metaY + 41);
        ctx.fillText('IDENTYFIKATOR PACJENTA (GUID)', colMid, metaY + 17);
        ctx.fillText('STATUS', colMid, metaY + 41);

        ctx.fillStyle = INK;
        ctx.font = `700 11.5px ${FONT_FAMILY}`;
        ctx.fillText(item.number || '—', M + 138, metaY + 17);
        ctx.font = `400 11px ${FONT_FAMILY}`;
        ctx.fillText(formatUtc(item.createdUtc), M + 138, metaY + 41);
        ctx.fillText(item.patientId || '—', colMid + 180, metaY + 17);
        ctx.font = `600 11px ${FONT_FAMILY}`;
        ctx.fillText(item.status || 'Nowe', colMid + 180, metaY + 41);

        y = metaY + metaH + 18;
      } else {
        ctx.fillStyle = SOFT;
        ctx.font = `600 10.5px ${FONT_FAMILY}`;
        ctx.fillText(`RAPORT ZGŁOSZENIA ${item.number || ''} — kontynuacja`, M, 34);
        ctx.fillStyle = SOFT;
        ctx.font = `400 10px ${FONT_FAMILY}`;
        const rightText = `GUID: ${item.patientId || '—'}`;
        ctx.fillText(rightText, W - M - ctx.measureText(rightText).width, 34);
        ctx.strokeStyle = LINE;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(M, 43);
        ctx.lineTo(W - M, 43);
        ctx.stroke();
        y = 58;
      }

      canvases.push(canvas);
    }

    function ensureSpace(needed) {
      if (y + needed > BOTTOM_LIMIT) {
        createPage(false);
      }
    }

    createPage(true);

    const sections = buildSections(item);
    const LABEL_W = 215;
    const VAL_W = CONTENT_W - LABEL_W - 22;
    const LINE_H = 15.5;

    for (const [heading, rows] of sections) {
      if (!rows.length) continue;

      // Ensure section header + at least first row fit on current page
      ensureSpace(58);

      // Section header bar
      ctx.fillStyle = TINT;
      ctx.fillRect(M, y, CONTENT_W, 24);
      ctx.fillStyle = NAVY;
      ctx.fillRect(M, y, 4, 24);
      ctx.font = `700 12px ${FONT_FAMILY}`;
      ctx.fillText(heading.toUpperCase(), M + 12, y + 16);
      y += 28;

      for (let r = 0; r < rows.length; r++) {
        const [label, rawValue] = rows[r];
        const valueText = rawValue !== undefined && rawValue !== null && String(rawValue).trim() !== ''
          ? String(rawValue)
          : '—';

        if (!label) {
          // Full-width wrapped text block (description, medications, consultation response)
          ctx.font = `400 11px ${FONT_FAMILY}`;
          const lines = wrapLines(ctx, valueText, CONTENT_W - 20);
          let lineIdx = 0;
          while (lineIdx < lines.length) {
            const availLines = Math.max(1, Math.floor((BOTTOM_LIMIT - y - 14) / LINE_H));
            const chunk = lines.slice(lineIdx, lineIdx + availLines);
            const blockH = chunk.length * LINE_H + 12;
            if (y + blockH > BOTTOM_LIMIT && lineIdx === 0 && lines.length <= 8) {
              createPage(false);
              continue;
            }
            ctx.fillStyle = '#fafbfd';
            ctx.fillRect(M, y, CONTENT_W, blockH);
            ctx.strokeStyle = '#e3e7ef';
            ctx.lineWidth = 0.75;
            ctx.strokeRect(M, y, CONTENT_W, blockH);
            ctx.fillStyle = INK;
            ctx.font = `400 11px ${FONT_FAMILY}`;
            for (let i = 0; i < chunk.length; i++) {
              ctx.fillText(chunk[i], M + 10, y + 15 + i * LINE_H);
            }
            y += blockH + 4;
            lineIdx += chunk.length;
            if (lineIdx < lines.length) {
              createPage(false);
            }
          }
        } else {
          ctx.font = `400 11px ${FONT_FAMILY}`;
          const valLines = wrapLines(ctx, valueText, VAL_W);
          ctx.font = `600 10.5px ${FONT_FAMILY}`;
          const lblLines = wrapLines(ctx, label, LABEL_W - 14);
          const rowLines = Math.max(valLines.length, lblLines.length);
          const rowH = rowLines * LINE_H + 8;

          ensureSpace(rowH);

          if (r % 2 === 1) {
            ctx.fillStyle = '#f7f9fc';
            ctx.fillRect(M, y, CONTENT_W, rowH);
          }

          ctx.fillStyle = SOFT;
          ctx.font = `600 10.5px ${FONT_FAMILY}`;
          for (let i = 0; i < lblLines.length; i++) {
            ctx.fillText(lblLines[i], M + 10, y + 14.5 + i * LINE_H);
          }

          ctx.fillStyle = INK;
          ctx.font = `400 11px ${FONT_FAMILY}`;
          for (let i = 0; i < valLines.length; i++) {
            ctx.fillText(valLines[i], M + LABEL_W + 10, y + 14.5 + i * LINE_H);
          }

          ctx.strokeStyle = '#e7ebf2';
          ctx.lineWidth = 0.75;
          ctx.beginPath();
          ctx.moveTo(M, y + rowH);
          ctx.lineTo(W - M, y + rowH);
          ctx.stroke();

          y += rowH;
        }
      }

      y += 10;
    }

    // Dedicated signature & stamp box at the bottom of the final page
    const SIG_H = 195;
    if (y + SIG_H + 10 > BOTTOM_LIMIT) {
      createPage(false);
    }
    const sigY = Math.max(y + 12, BOTTOM_LIMIT - SIG_H);

    // Outer frame
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(M, sigY, CONTENT_W, SIG_H);
    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(M, sigY, CONTENT_W, SIG_H);

    // Header strip of signature box
    ctx.fillStyle = TINT;
    ctx.fillRect(M + 1, sigY + 1, CONTENT_W - 2, 26);
    ctx.fillStyle = NAVY;
    ctx.font = `700 11.5px ${FONT_FAMILY}`;
    ctx.fillText('POTWIERDZENIE ZGŁOSZENIA — PODPIS I PIECZĄTKA LEKARZA ZGŁASZAJĄCEGO', M + 12, sigY + 18);

    // Vertical divider between Date/Place (left) and Stamp/Signature (right)
    const splitX = M + Math.round(CONTENT_W * 0.36);
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(splitX, sigY + 27);
    ctx.lineTo(splitX, sigY + SIG_H - 34);
    ctx.stroke();

    // Left column: Place and Date
    ctx.fillStyle = SOFT;
    ctx.font = `600 10px ${FONT_FAMILY}`;
    ctx.fillText('Miejscowość i data', M + 14, sigY + 46);

    ctx.strokeStyle = '#7e8899';
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(M + 14, sigY + 114);
    ctx.lineTo(splitX - 16, sigY + 114);
    ctx.stroke();
    ctx.setLineDash([]);

    const subDate = formatDateOnly(item.createdUtc);
    ctx.fillStyle = SOFT;
    ctx.font = `400 9.5px ${FONT_FAMILY}`;
    ctx.fillText(subDate ? `Data zgłoszenia: ${subDate}` : 'Data: ........ / ........ / ............', M + 14, sigY + 132);

    // Right column: Doctor Stamp & Handwritten Signature Box
    ctx.fillStyle = SOFT;
    ctx.font = `600 10px ${FONT_FAMILY}`;
    ctx.fillText('Pieczątka i czytelny podpis lekarza zgłaszającego', splitX + 16, sigY + 46);

    const stampX = splitX + 16;
    const stampY = sigY + 55;
    const stampW = W - M - 16 - stampX;
    const stampH = 96;
    ctx.fillStyle = '#fbfcfe';
    ctx.fillRect(stampX, stampY, stampW, stampH);
    ctx.strokeStyle = '#9aa4b5';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(stampX, stampY, stampW, stampH);
    ctx.setLineDash([]);

    ctx.fillStyle = '#a0a8b6';
    ctx.font = `italic 10px ${FONT_FAMILY}`;
    const placeholder = 'Miejsce na pieczątkę lekarską i podpis';
    ctx.fillText(placeholder, stampX + (stampW - ctx.measureText(placeholder).width) / 2, stampY + stampH / 2 + 4);

    // Bottom doctor details bar inside the signature frame
    const infoBarY = sigY + SIG_H - 34;
    ctx.fillStyle = '#f5f7fb';
    ctx.fillRect(M + 1, infoBarY, CONTENT_W - 2, 33);
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(M, infoBarY);
    ctx.lineTo(W - M, infoBarY);
    ctx.stroke();

    const clinical = parseClinical(item) || {};
    const doctorName = [item.senderFirst, item.senderLast].filter(Boolean).join(' ') || '—';
    const doctorCentre = clinical.senderCentre ? `   |   Ośrodek: ${clinical.senderCentre}` : '';
    const doctorPwz = item.senderPwz ? `   |   PWZ: ${item.senderPwz}` : '   |   PWZ: .........................';
    ctx.fillStyle = INK;
    ctx.font = `600 10px ${FONT_FAMILY}`;
    ctx.fillText(`Lekarz zgłaszający: ${doctorName}${doctorCentre}${doctorPwz}`, M + 14, infoBarY + 20);

    // Add consistent page footer with page numbers to every page
    const totalPages = canvases.length;
    for (let i = 0; i < totalPages; i++) {
      const pCtx = canvases[i].getContext('2d');
      pCtx.strokeStyle = LINE;
      pCtx.lineWidth = 0.75;
      pCtx.beginPath();
      pCtx.moveTo(M, FOOTER_Y - 12);
      pCtx.lineTo(W - M, FOOTER_Y - 12);
      pCtx.stroke();

      pCtx.fillStyle = SOFT;
      pCtx.font = `400 9.5px ${FONT_FAMILY}`;
      pCtx.fillText('Wygenerowano z portalu formularz anny:) • Dane testowe', M, FOOTER_Y + 2);
      const pageLabel = `Strona ${i + 1} z ${totalPages}`;
      pCtx.fillText(pageLabel, W - M - pCtx.measureText(pageLabel).width, FOOTER_Y + 2);
    }

    return canvases;
  }

  function generatePdfBlob(item) {
    const canvases = renderReportCanvases(item);
    const jpegPages = canvases.map(c => {
      const dataUrl = c.toDataURL('image/jpeg', 0.92);
      const b64 = dataUrl.split(',')[1];
      return {
        bytes: base64ToUint8Array(b64),
        width: c.width,
        height: c.height
      };
    });
    return buildPdfFromJpegs(jpegPages);
  }

  function safeFilename(item) {
    const raw = (item && item.number ? String(item.number) : 'raport').replace(/[^A-Za-z0-9_-]/g, '');
    return `Zgloszenie_${raw || 'raport'}.pdf`;
  }

  function download(item) {
    const blob = generatePdfBlob(item);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeFilename(item);
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function populatePrintSheet(item) {
    let sheet = document.getElementById('print-sheet');
    if (!sheet) {
      sheet = document.createElement('div');
      sheet.id = 'print-sheet';
      sheet.className = 'print-sheet';
      document.body.append(sheet);
    }
    sheet.replaceChildren();

    const header = document.createElement('div');
    header.className = 'ps-header';
    const h1 = document.createElement('h1');
    h1.textContent = 'Raport zgłoszenia pacjenta';
    const sub = document.createElement('p');
    sub.className = 'ps-sub';
    sub.textContent = 'formularz anny:) — Portal zgłoszeń (dane testowe)';
    const meta = document.createElement('div');
    meta.className = 'ps-meta';
    for (const [k, v] of [
      ['Numer zgłoszenia', item.number || '—'],
      ['Data utworzenia', formatUtc(item.createdUtc)],
      ['GUID pacjenta', item.patientId || '—'],
      ['Status', item.status || 'Nowe']
    ]) {
      const cell = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = k + ': ';
      cell.append(strong, document.createTextNode(v));
      meta.append(cell);
    }
    header.append(h1, sub, meta);
    sheet.append(header);

    for (const [heading, rows] of buildSections(item)) {
      if (!rows.length) continue;
      const sec = document.createElement('section');
      sec.className = 'ps-section';
      const h2 = document.createElement('h2');
      h2.textContent = heading;
      sec.append(h2);
      const dl = document.createElement('dl');
      for (const [label, value] of rows) {
        if (label) {
          const dt = document.createElement('dt');
          dt.textContent = label;
          dl.append(dt);
        }
        const dd = document.createElement('dd');
        dd.textContent = value !== undefined && value !== null && String(value).trim() !== '' ? String(value) : '—';
        if (!label) dd.className = 'ps-full';
        dl.append(dd);
      }
      sec.append(dl);
      sheet.append(sec);
    }

    // Doctor signature & stamp block for direct print
    const sig = document.createElement('section');
    sig.className = 'ps-signature';
    const sh = document.createElement('h2');
    sh.textContent = 'Potwierdzenie zgłoszenia — podpis i pieczątka lekarza zgłaszającego';
    const grid = document.createElement('div');
    grid.className = 'ps-sig-grid';

    const left = document.createElement('div');
    left.className = 'ps-sig-date';
    const dlbl = document.createElement('div');
    dlbl.className = 'ps-sig-label';
    dlbl.textContent = 'Miejscowość i data';
    const dline = document.createElement('div');
    dline.className = 'ps-sig-line';
    const dhint = document.createElement('small');
    const subDate = formatDateOnly(item.createdUtc);
    dhint.textContent = subDate ? `Data zgłoszenia: ${subDate}` : '';
    left.append(dlbl, dline, dhint);

    const right = document.createElement('div');
    right.className = 'ps-sig-stamp';
    const slbl = document.createElement('div');
    slbl.className = 'ps-sig-label';
    slbl.textContent = 'Pieczątka i czytelny podpis lekarza zgłaszającego';
    const box = document.createElement('div');
    box.className = 'ps-stamp-box';
    box.textContent = 'Miejsce na pieczątkę lekarską i podpis';
    right.append(slbl, box);

    grid.append(left, right);

    const clinical = parseClinical(item) || {};
    const doctorName = [item.senderFirst, item.senderLast].filter(Boolean).join(' ') || '—';
    const doctorCentre = clinical.senderCentre ? ` | Ośrodek: ${clinical.senderCentre}` : '';
    const doctorPwz = item.senderPwz ? ` | PWZ: ${item.senderPwz}` : ' | PWZ: .........................';
    const info = document.createElement('div');
    info.className = 'ps-sig-doctor';
    info.textContent = `Lekarz zgłaszający: ${doctorName}${doctorCentre}${doctorPwz}`;

    sig.append(sh, grid, info);
    sheet.append(sig);
  }

  function print(item) {
    populatePrintSheet(item);
    window.print();
  }

  window.ReportPdf = { download, print, buildSections, generatePdfBlob };
})();
