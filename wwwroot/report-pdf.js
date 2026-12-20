'use strict';
(function () {
  const SPESI_NAMES = {
    'nowotwór': 'Nowotwór złośliwy',
    'serce': 'Przewlekła choroba serca',
    'płuca': 'Przewlekła choroba płuc',
    'tętno': 'Tętno ≥110/min',
    'SBP': 'SBP <100 mmHg',
    'SpO2': 'SpO₂ <90%'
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

  function isShockReport(item) {
    const saved = parseClinical(item);
    return (saved && saved.formType === 'SHOCK') || (item && item.reason === 'Wstrząs kardiogenny');
  }

  function buildShockSections(item, c) {
    const bp = (c.sbp || c.dbp) ? `${c.sbp || '—'}/${c.dbp || '—'} mmHg` : '—';
    const scaiText = c.scaiStage
      ? `${c.scaiStage}${c.scaiArrestModifier ? ' + modyfikator A (Arrest / RKO)' : ''}`
      : (c.scaiArrestModifier ? 'Modyfikator A (Arrest / RKO)' : '—');

    const sections = [
      ['Dane pacjenta', [
        ['Pacjent', `${item.firstName || ''} ${item.lastName || ''}`.trim() || '—'],
        ['PESEL', ifFilled(c.pesel)],
        ['Telefon pacjenta', ifFilled(item.phone)],
        ['Data i godzina zgłoszenia', showDate(c.reportDateTime) || '—'],
        ['Masa ciała', unit(c.weight, 'kg') || '—'],
        ['Wzrost', ifFilled(unit(c.height, 'cm'))],
        ['BMI', unit(c.bmi, 'kg/m²') || '—']
      ]],
      ['Rozpoznanie wstrząsu', [
        ['Od kiedy?', c.shockSince || '—'],
        ['SBP <90 mmHg lub aminy', c.sbpUnder90OrPressors || '—'],
        ['Cechy hipoperfuzji narządowej', listed(c.hypoperfusionSigns)],
        ['Powrót włośniczkowy >3 s (starsze zgłoszenie)', ifFilled(c.capillaryRefillOver3s)]
      ]],
      ['Etiologia i faza wstrząsu wg SCAI', [
        ['Wstępna etiologia', listed(c.etiology)],
        ['Inna etiologia', ifFilled(c.etiologyOtherText)],
        ['Faza wstrząsu wg SCAI', scaiText]
      ]],
      ['Stan kliniczny', [
        ['Data oceny', showDate(c.clinicalDate) || '—'],
        ['SBP / DBP', bp],
        ['MAP', unit(c.map, 'mmHg') || '—'],
        ['HR', unit(c.heartRate, '/min') || '—'],
        ['Rytm', listed(c.heartRhythm)],
        ['Inny rytm', ifFilled(c.heartRhythmOther)],
        ['Diureza godzinowa', unit(c.hourlyDiuresis, 'ml/h') || '—'],
        ['Skóra', c.skinTemp || '—'],
        ['Zastój nad płucami', c.lungCongestion || '—'],
        ['Zaburzenia świadomości', c.consciousnessDisorders === 'tak' && c.consciousnessNote ? `tak (${c.consciousnessNote})` : (c.consciousnessDisorders || '—')],
        ['Sedacja', c.sedation === 'tak' && c.sedationNote ? `tak (${c.sedationNote})` : (c.sedation || '—')]
      ]],
      ['Badania laboratoryjne', [
        ['Data badań', showDate(c.labDate) || '—'],
        ['Morfologia', [c.hb && 'Hb ' + c.hb + ' g/dl', c.htk && 'Htk ' + c.htk + '%', c.rbc && 'RBC ' + c.rbc + ' mln/µl', c.wbc && 'WBC ' + c.wbc + ' tys./µl', c.plt && 'Plt ' + c.plt + ' tys./µl'].filter(Boolean).join(', ') || '—'],
        ['Krzepnięcie', [c.aptt && 'APTT ' + c.aptt + ' s', c.inr && 'INR ' + c.inr].filter(Boolean).join(', ') || '—'],
        ['Gazometria', [c.ph && 'pH ' + c.ph, c.po2 && 'pO₂ ' + c.po2 + ' mmHg', c.pco2 && 'pCO₂ ' + c.pco2 + ' mmHg', c.lactate && 'Mleczany ' + c.lactate + ' mmol/l', c.svo2 && 'SvO₂ ' + c.svo2 + '%'].filter(Boolean).join(', ') || '—'],
        ['Biochemia', [c.potassium && 'K⁺ ' + c.potassium + ' mmol/l', c.glucose && 'Glukoza ' + c.glucose + ' mg/dl', c.crp && 'CRP ' + c.crp + ' mg/l', c.creatinine && 'Kreatynina ' + c.creatinine + ' mg/dl', c.gfr && 'GFR ' + c.gfr + ' ml/min/1,73 m²'].filter(Boolean).join(', ') || '—'],
        ['Próby wątrobowe', [c.ast && 'AST ' + c.ast + ' U/l', c.alt && 'ALT ' + c.alt + ' U/l', c.ggtp && 'GGTP ' + c.ggtp + ' U/l'].filter(Boolean).join(', ') || '—'],
        ['Inne badania lab.', ifFilled(c.labOther)]
      ]],
      ['Aktualne stosowane leczenie', [
        ['Wentylacja mechaniczna', c.mechanicalVentilation || '—'],
        ['CVVHDF', c.cvvhdf || '—'],
        ['MCS', listed(c.mcs)],
        ['Aminy presyjne / inotropowe', c.pressors || '—'],
        ...(c.pressorList || []).map((a, i) => [
          'Amina ' + (i + 1),
          [a.name || 'bez nazwy', a.concentration && 'stężenie ' + a.concentration, a.flow && 'przepływ ' + a.flow + ' ml/h'].filter(Boolean).join(', ')
        ]),
        ['Eskalacja dawek w ciągu 24 godz.', ifFilled(c.pressorEscalation24h)],
        ['Levosimendan', c.levosimendan ? ['tak', c.levosimendanFlow && c.levosimendanFlow + ' ml/h', c.levosimendanDate && 'data podania ' + showDate(c.levosimendanDate)].filter(Boolean).join(', ') : 'nie zaznaczono'],
        ['Inne leczenie', ifFilled(c.otherTreatment)]
      ]],
      ['Echokardiografia', c.echoNotDone ? [['Badanie', 'nie wykonano']] : [
        ['Data badania', showDate(c.echoDate) || '—'],
        ['Lewa komora', ifFilled(c.echoLk)],
        ['Prawa komora', ifFilled(c.echoPk)],
        ['Prawy przedsionek', ifFilled(c.echoPp)],
        ['Lewy przedsionek', ifFilled(c.echoLp)],
        ['Zastawka mitralna', ifFilled(c.echoMitral)],
        ['Zastawka aortalna', ifFilled(c.echoAortic)],
        ['Zastawka trójdzielna', ifFilled(c.echoTricuspid)],
        ['Zastawka tętnicy płucnej', ifFilled(c.echoPulmonary)],
        ['Frakcja wyrzutowa lewej komory (EF)', ifFilled(unit(c.echoEf, '%'))],
        ['Frakcjonalna zmiana powierzchni prawej komory (FAC)', ifFilled(unit(c.echoFac, '%'))],
        ['Skurczowe ciśnienie w prawej komorze (RVSP)', ifFilled(unit(c.echoRvsp, 'mmHg'))],
        ['Skurczowe przemieszczenie pierścienia trójdzielnego (TAPSE)', ifFilled(unit(c.echoTapse, 'mm'))],
        ['LVSI', ifFilled(c.echoLvsi)],
        ['Osierdzie', ifFilled(c.echoPericardium)]
      ]],
      ['Cewnikowanie', c.cathNotDone ? [['Badanie', 'nie wykonano']] : [
        ['Data cewnikowania', showDate(c.cathDate) || '—'],
        ['Hemodynamika', [c.cathCo && 'CO ' + c.cathCo + ' l/min', c.cathCi && 'CI ' + c.cathCi + ' l/min/m²', c.cathPcwp && 'PCWP ' + c.cathPcwp + ' mmHg', c.cathSv && 'SV ' + c.cathSv + ' ml', c.cathMpap && 'mPAP ' + c.cathMpap + ' mmHg', c.cathPvr && 'PVR ' + c.cathPvr + ' WU', c.cathPapi && 'PAPi ' + c.cathPapi].filter(Boolean).join(', ') || '—']
      ]],
      ['Koronarografia i AngioTK', [
        ...(c.coroNotDone ? [['Koronarografia', 'nie wykonano']] : [
          ['Data koronarografii', showDate(c.coroDate) || '—'],
          ['% zwężenia', [c.coroLm && 'Pień lewej tętnicy wieńcowej: ' + c.coroLm, c.coroLad && 'Gałąź przednia zstępująca: ' + c.coroLad, c.coroCx && 'Gałąź okalająca: ' + c.coroCx, c.coroRca && 'Prawa tętnica wieńcowa: ' + c.coroRca].filter(Boolean).join(', ') || '—'],
          ['Inne (koronarografia)', ifFilled(c.coroOther)]
        ]),
        ['AngioTK', ifFilled(c.angioCt)]
      ]],
      ['Dostępy naczyniowe', [['', c.vascularAccess || '—']]],
      ['Opis zgłoszenia', [['', item.description || '—']]],
      ['Lekarz kierujący i zgłoszenie', [
        ['Lekarz kierujący', [item.senderFirst, item.senderLast].filter(Boolean).join(' ') || '—'],
        ['Ośrodek zgłaszający', ifFilled(c.senderCentre)],
        ['Telefon kontaktowy', ifFilled(c.senderPhone)],
        ['E-mail kontaktowy', ifFilled(c.senderEmail)],
        ['Powiadomienie e-mail', ifFilled(item.recipient)],
        ['Status powiadomienia', ifFilled(item.mailStatus)]
      ]]
    ];

    if (Array.isArray(c.attachments) && c.attachments.length) {
      const fmtSize = b => {
        if (!b && b !== 0) return '';
        if (b < 1024) return b + ' B';
        if (b < 1024 * 1024) return (b / 1024).toFixed(1).replace('.', ',') + ' KB';
        return (b / (1024 * 1024)).toFixed(2).replace('.', ',') + ' MB';
      };
      sections.push(['Załączone pliki', c.attachments.map((a, idx) => [
        'Plik ' + (idx + 1),
        a.sizeBytes ? `${a.fileName} (${fmtSize(a.sizeBytes)})` : (a.fileName || '—')
      ])]);
    }

    if (item.consultationResponse) {
      sections.push(['Odpowiedź konsultacyjna zespołu', [
        ['Data odpowiedzi', formatUtc(item.consultationUpdatedUtc)],
        ['Odpowiedź wpisał(a)', item.consultationAuthorName || null],
        ['', item.consultationResponse]
      ]]);
    }

    return sections.map(([heading, rows]) => [
      heading,
      rows.filter(([label, val]) => !(val === null && label))
    ]);
  }

  function buildSections(item) {
    const saved = parseClinical(item);
    const c = saved || {};
    if (saved && isShockReport(item)) return buildShockSections(item, c);
    const has = (list, x) => Array.isArray(c[list]) && c[list].includes(x);

    const patient = ['Dane pacjenta', [
      ['Pacjent', `${item.firstName || ''} ${item.lastName || ''}`.trim() || '—'],
      ['Telefon pacjenta', ifFilled(item.phone)],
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
      ['Telefon kontaktowy', saved ? ifFilled(c.senderPhone) : null],
      ['E-mail kontaktowy', saved ? ifFilled(c.senderEmail) : null],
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
          ['Stosunek prawej do lewej komory (RV/LV) >1', c.rvLvOver1 || '—'],
          ['Objaw McConnella', c.mcConnell || '—'],
          ['D-shape lewej komory', c.dShape || '—'],
          ['Wymiar prawej komory (RVID)', unit(c.rvid, 'mm') || '—'],
          ['Skurczowe przemieszczenie pierścienia trójdzielnego (TAPSE)', unit(c.tapse, 'mm') || '—'],
          ['Czas akceleracji w tętnicy płucnej (AccT)', unit(c.acct, 'ms') || '—'],
          ['Frakcja wyrzutowa lewej komory (LVEF)', unit(c.lvef, '%') || '—']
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
          ['Przepływ tlenu', ifFilled(unit(c.oxygenFlow, 'l O₂/min'))],
          ['FiO₂', ifFilled(unit(c.fio2, '%'))]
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
          ['Klasa ryzyka', c.riskClass || '—'],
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
            ['pCO₂', unit(c.pco2, 'mmHg') || '—'],
            ['pO₂', unit(c.po2, 'mmHg') || '—'],
            ['HCO₃⁻', unit(c.hco3, 'mmol/l') || '—']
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

    if (saved && Array.isArray(saved.attachments) && saved.attachments.length) {
      const fmtSize = b => {
        if (!b && b !== 0) return '';
        if (b < 1024) return b + ' B';
        if (b < 1024 * 1024) return (b / 1024).toFixed(1).replace('.', ',') + ' KB';
        return (b / (1024 * 1024)).toFixed(2).replace('.', ',') + ' MB';
      };
      sections.push(['Załączone pliki', saved.attachments.map((a, idx) => [
        'Plik ' + (idx + 1),
        a.sizeBytes ? `${a.fileName} (${fmtSize(a.sizeBytes)})` : (a.fileName || '—')
      ])]);
    }

    if (item.consultationResponse) {
      sections.push(['Odpowiedź konsultacyjna zespołu', [
        ['Data odpowiedzi', formatUtc(item.consultationUpdatedUtc)],
        ['Odpowiedź wpisał(a)', item.consultationAuthorName || null],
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
    // A4 at 200 DPI: 1654 x 2339 px; logical coordinates 827 x 1169.5 (~1.389 px = 1 pt on A4)
    const SCALE = 2;
    const W = 827;
    const H = 1169.5;
    const M = 48;
    const CONTENT_W = W - M * 2;
    const FOOTER_Y = H - 34;
    const BOTTOM_LIMIT = H - 58;
    const FONT_FAMILY = 'Arial, "Segoe UI", Helvetica, sans-serif';
    const BLACK = '#000000';
    const DARK = '#1a1a1a';
    const MUTED = '#333333';
    const RULE = '#000000';
    const SUBRULE = '#777777';

    const canvases = [];
    let ctx = null;
    let y = 0;

    function createPage(isFirst) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(W * SCALE);
      canvas.height = Math.round(H * SCALE);
      ctx = canvas.getContext('2d');
      ctx.scale(SCALE, SCALE);

      // Pure white A4 background (no colored bars or tinted boxes for crisp B&W printing)
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);

      if (isFirst) {
        const shock = isShockReport(item);
        // Document title
        ctx.fillStyle = BLACK;
        ctx.font = shock ? `700 20px ${FONT_FAMILY}` : `700 23px ${FONT_FAMILY}`;
        ctx.fillText(shock ? 'WSTRZĄS KARDIOGENNY — KARTA ZGŁOSZENIA CHOREGO' : 'RAPORT ZGŁOSZENIA PACJENTA — PERT', M, 54);

        ctx.fillStyle = MUTED;
        ctx.font = `400 13px ${FONT_FAMILY}`;
        ctx.fillText(
          shock
            ? 'I Klinika Kardiologii UCK Gdańsk • Shock Team, tel.: 693 260 264 (dane testowe)'
            : 'I Klinika Kardiologii UCK Gdańsk — Portal zgłoszeń PERT (dane testowe)',
          M, 75
        );

        // Clean horizontal rule under title
        ctx.strokeStyle = RULE;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(M, 88);
        ctx.lineTo(W - M, 88);
        ctx.stroke();

        // Frameless, high-contrast metadata block (2 rows, zero overlap)
        const row1Y = 110;
        const row2Y = 134;

        ctx.fillStyle = BLACK;
        ctx.font = `700 14px ${FONT_FAMILY}`;
        const l1 = 'Nr zgłoszenia: ';
        ctx.fillText(l1, M, row1Y);
        const l1w = ctx.measureText(l1).width;
        ctx.font = `400 14.5px ${FONT_FAMILY}`;
        ctx.fillText(item.number || '—', M + l1w, row1Y);

        const midX = M + 250;
        ctx.font = `700 14px ${FONT_FAMILY}`;
        const l2 = 'Data utworzenia: ';
        ctx.fillText(l2, midX, row1Y);
        const l2w = ctx.measureText(l2).width;
        ctx.font = `400 14.5px ${FONT_FAMILY}`;
        ctx.fillText(formatUtc(item.createdUtc), midX + l2w, row1Y);

        const rightX = M + 565;
        ctx.font = `700 14px ${FONT_FAMILY}`;
        const l3 = 'Status: ';
        ctx.fillText(l3, rightX, row1Y);
        const l3w = ctx.measureText(l3).width;
        ctx.font = `400 14.5px ${FONT_FAMILY}`;
        ctx.fillText(item.status || 'Nowe', rightX + l3w, row1Y);

        ctx.font = `700 14px ${FONT_FAMILY}`;
        const l4 = 'Identyfikator pacjenta (GUID): ';
        ctx.fillText(l4, M, row2Y);
        const l4w = ctx.measureText(l4).width;
        ctx.font = `400 14.5px ${FONT_FAMILY}`;
        ctx.fillText(item.patientId || '—', M + l4w, row2Y);

        // Subtle separator below metadata
        ctx.strokeStyle = SUBRULE;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(M, 148);
        ctx.lineTo(W - M, 148);
        ctx.stroke();

        y = 172;
      } else {
        ctx.fillStyle = BLACK;
        ctx.font = `700 13px ${FONT_FAMILY}`;
        ctx.fillText(`RAPORT ZGŁOSZENIA ${item.number || ''} — ciąg dalszy`, M, 40);
        ctx.fillStyle = MUTED;
        ctx.font = `400 12px ${FONT_FAMILY}`;
        const rightText = `GUID: ${item.patientId || '—'}`;
        ctx.fillText(rightText, W - M - ctx.measureText(rightText).width, 40);

        ctx.strokeStyle = RULE;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(M, 50);
        ctx.lineTo(W - M, 50);
        ctx.stroke();
        y = 74;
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
    const LABEL_W = 245;
    const GAP_X = 16;
    const VAL_W = CONTENT_W - LABEL_W - GAP_X;
    const LINE_H = 21;

    for (const [heading, rows] of sections) {
      if (!rows.length) continue;

      // Ensure section heading + at least first row stay together
      ensureSpace(64);

      // Clean B&W section header: bold uppercase text + thin black underline (no box, no fill)
      ctx.fillStyle = BLACK;
      ctx.font = `700 15.5px ${FONT_FAMILY}`;
      ctx.fillText(heading.toUpperCase(), M, y + 16);

      ctx.strokeStyle = RULE;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(M, y + 23);
      ctx.lineTo(W - M, y + 23);
      ctx.stroke();

      y += 32;

      for (let r = 0; r < rows.length; r++) {
        const [label, rawValue] = rows[r];
        const valueText = rawValue !== undefined && rawValue !== null && String(rawValue).trim() !== ''
          ? String(rawValue)
          : '—';

        if (!label) {
          // Full-width wrapped text (description, medications, consultation response) — no box/frame
          ctx.font = `400 15px ${FONT_FAMILY}`;
          const lines = wrapLines(ctx, valueText, CONTENT_W);
          let lineIdx = 0;
          while (lineIdx < lines.length) {
            const availLines = Math.max(1, Math.floor((BOTTOM_LIMIT - y - 8) / LINE_H));
            const chunk = lines.slice(lineIdx, lineIdx + availLines);
            const blockH = chunk.length * LINE_H + 6;
            if (y + blockH > BOTTOM_LIMIT && lineIdx === 0 && lines.length <= 6) {
              createPage(false);
              continue;
            }
            ctx.fillStyle = BLACK;
            ctx.font = `400 15px ${FONT_FAMILY}`;
            for (let i = 0; i < chunk.length; i++) {
              ctx.fillText(chunk[i], M, y + 16 + i * LINE_H);
            }
            y += blockH + 4;
            lineIdx += chunk.length;
            if (lineIdx < lines.length) {
              createPage(false);
            }
          }
        } else {
          ctx.font = `400 15px ${FONT_FAMILY}`;
          const valLines = wrapLines(ctx, valueText, VAL_W);
          ctx.font = `700 14.5px ${FONT_FAMILY}`;
          const lblLines = wrapLines(ctx, label + ':', LABEL_W - 6);
          const rowLines = Math.max(valLines.length, lblLines.length);
          const rowH = rowLines * LINE_H + 5;

          ensureSpace(rowH);

          ctx.fillStyle = DARK;
          ctx.font = `700 14.5px ${FONT_FAMILY}`;
          for (let i = 0; i < lblLines.length; i++) {
            ctx.fillText(lblLines[i], M, y + 16 + i * LINE_H);
          }

          ctx.fillStyle = BLACK;
          ctx.font = `400 15px ${FONT_FAMILY}`;
          for (let i = 0; i < valLines.length; i++) {
            ctx.fillText(valLines[i], M + LABEL_W + GAP_X, y + 16 + i * LINE_H);
          }

          y += rowH;
        }
      }

      y += 14;
    }

    // Minimalist medical-documentation signature & stamp area directly below end of text
    const SIG_H = 124;
    if (y + SIG_H + 14 > BOTTOM_LIMIT) {
      createPage(false);
    }
    const sigY = y + 14;
    const lineY = sigY + 76;

    // Left: Place & Date dotted line
    const leftX1 = M;
    const leftW = 225;
    const leftX2 = leftX1 + leftW;

    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(leftX1, lineY);
    ctx.lineTo(leftX2, lineY);
    ctx.stroke();

    // Right: Doctor stamp & signature dotted line
    const rightW = 310;
    const rightX2 = W - M;
    const rightX1 = rightX2 - rightW;

    ctx.beginPath();
    ctx.moveTo(rightX1, lineY);
    ctx.lineTo(rightX2, lineY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Crisp captions underneath each line
    ctx.fillStyle = DARK;
    ctx.font = `400 12px ${FONT_FAMILY}`;
    const leftCaption = 'miejscowość, data';
    ctx.fillText(leftCaption, leftX1 + (leftW - ctx.measureText(leftCaption).width) / 2, lineY + 17);

    const rightCaption = 'pieczątka i podpis lekarza';
    ctx.fillText(rightCaption, rightX1 + (rightW - ctx.measureText(rightCaption).width) / 2, lineY + 17);

    const doctorParts = [
      [item.senderFirst, item.senderLast].filter(Boolean).join(' '),
      item.senderPwz ? `PWZ ${item.senderPwz}` : ''
    ].filter(Boolean);
    if (doctorParts.length) {
      const docLine = doctorParts.join(', ');
      ctx.fillStyle = MUTED;
      ctx.font = `400 11.5px ${FONT_FAMILY}`;
      ctx.fillText(docLine, rightX1 + (rightW - ctx.measureText(docLine).width) / 2, lineY + 34);
    }

    // Consistent black-and-white page footer on every page
    const totalPages = canvases.length;
    for (let i = 0; i < totalPages; i++) {
      const pCtx = canvases[i].getContext('2d');
      pCtx.strokeStyle = SUBRULE;
      pCtx.lineWidth = 0.75;
      pCtx.beginPath();
      pCtx.moveTo(M, FOOTER_Y - 14);
      pCtx.lineTo(W - M, FOOTER_Y - 14);
      pCtx.stroke();

      pCtx.fillStyle = MUTED;
      pCtx.font = `400 11.5px ${FONT_FAMILY}`;
      pCtx.fillText('Wygenerowano z portalu I Klinika Kardiologii UCK Gdańsk • Dane testowe', M, FOOTER_Y + 2);
      const pageLabel = `Strona ${i + 1} z ${totalPages}`;
      pCtx.fillText(pageLabel, W - M - pCtx.measureText(pageLabel).width, FOOTER_Y + 2);
    }

    return canvases;
  }

  function generatePdfBlob(item) {
    const canvases = renderReportCanvases(item);
    const jpegPages = canvases.map(c => {
      const dataUrl = c.toDataURL('image/jpeg', 0.95);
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
    const shock = isShockReport(item);
    const h1 = document.createElement('h1');
    h1.textContent = shock ? 'Wstrząs kardiogenny — Karta zgłoszenia chorego' : 'Raport zgłoszenia pacjenta — PERT';
    const sub = document.createElement('p');
    sub.className = 'ps-sub';
    sub.textContent = shock
      ? 'I Klinika Kardiologii UCK Gdańsk • Shock Team, tel.: 693 260 264 (dane testowe)'
      : 'I Klinika Kardiologii UCK Gdańsk — Portal zgłoszeń PERT (dane testowe)';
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

    // Minimalist medical-documentation signature & stamp area for direct print
    const sig = document.createElement('section');
    sig.className = 'ps-signature';

    const left = document.createElement('div');
    left.className = 'ps-sig-left';
    const dline = document.createElement('div');
    dline.className = 'ps-sig-line';
    const dcap = document.createElement('div');
    dcap.className = 'ps-sig-caption';
    dcap.textContent = 'miejscowość, data';
    left.append(dline, dcap);

    const right = document.createElement('div');
    right.className = 'ps-sig-right';
    const sline = document.createElement('div');
    sline.className = 'ps-sig-line';
    const scap = document.createElement('div');
    scap.className = 'ps-sig-caption';
    scap.textContent = 'pieczątka i podpis lekarza';
    right.append(sline, scap);

    const doctorParts = [
      [item.senderFirst, item.senderLast].filter(Boolean).join(' '),
      item.senderPwz ? `PWZ ${item.senderPwz}` : ''
    ].filter(Boolean);
    if (doctorParts.length) {
      const sub = document.createElement('div');
      sub.className = 'ps-sig-sub';
      sub.textContent = doctorParts.join(', ');
      right.append(sub);
    }

    sig.append(left, right);
    sheet.append(sig);
  }

  function print(item) {
    populatePrintSheet(item);
    window.print();
  }

  window.ReportPdf = { download, print, buildSections, generatePdfBlob };
})();
