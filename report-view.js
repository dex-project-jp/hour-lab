'use strict';
const R = window.HourReport;
let reportOutput;
let fontRequest;

function reportView() {
  const journal = current(detailId);
  if (!journal) return btn('list','一覧に戻る');
  const report = R.create(journal, journal.tractorReport, journal.id);
  const {values:v} = report;
  const t = H.totals(journal);
  const input = (name,label,value,max,format,placeholder = '') => {
    const pattern = format === 'integer' ? 'inputmode="numeric" pattern="[0-9]+"' :
      format === 'decimal' ? 'inputmode="decimal" pattern="[0-9]+([.][0-9])?"' : '';
    return field('report',name,label,value,`maxlength="${max}" ${pattern} placeholder="${esc(placeholder)}"`);
  };
  const nameFields = R.fields.map(([key,label,max])=>{
    const isName = key === 'driver' || key === 'beneficiary';
    const automatic = isName ? R.commonName(journal,report.partIds,key) : '';
    const control = input(key,label,v[key],max,'',automatic);
    return isName ? `<div data-report-name>${control}</div>` : control;
  }).join('');
  const selectedParts = journal.parts.filter(part=>report.partIds.includes(part.id));
  const parts = journal.parts.map((part,i)=>{
    const selectedIndex = selectedParts.indexOf(part);
    const checked = selectedIndex !== -1;
    const row = report.rows[part.id] || {};
    return `<fieldset class="report-part">
      <legend><label class="check"><input type="checkbox" name="part" value="${esc(part.id)}" ${checked?'checked':''}>
      ${mark(i)} ${esc(part.start)}〜${esc(part.end)}</label></legend>
      <details><summary>作業の追加入力</summary><div class="report-fields">${R.rowFields
        .map(([key,label,max,format])=>input(key+'-'+part.id,label,row[key],max,format,key==='work'?R.workLabel(journal,part,selectedIndex):'')).join('')}</div></details></fieldset>`;
  }).join('');
  const missing = report.partIds.some(id=>!journal.parts.some(part=>part.id===id));
  return `<div class="between"><h1>トラクター運転日報</h1>${btn('open','日誌に戻る',idAttr(journal.id),'compact')}</div>
    <section class="card"><p>${dayLabel(journal.day)}　${esc(journal.machine)}　${esc(journal.site)}</p>
    <p class="muted">A4用紙1枚に同じ機械・作業先の作業を3件まで記載できます。</p>
    ${report.partIds.length>R.capacity?'<p role="alert">作業が4件以上あります。1枚に載せる作業を選んでください。</p>':''}
    ${missing?'<p role="alert">削除された作業があります。対象作業を選び直してください。</p>':''}
    ${t.total===null?'<p role="alert">未設定の料金と金額合計は空欄で出力します。</p>':''}</section>
    <form data-form="report" data-id="${esc(journal.id)}">
      <section class="card"><h2>記載情報</h2><div class="report-fields">
      ${nameFields}</div></section>
      <section class="card"><h2>対象作業</h2>${parts}</section>
      <section class="card"><h2>移動・料金・特記事項</h2><div class="report-fields">
      ${field('report','move','移動時間（分・別記）',v.move,'type="number" min="0" max="1440" step="1"')}
      ${field('report','extra','追加料金（円）',v.extra,'type="number" min="0" max="99999999" step="1"')}</div>
      <label class="check"><input type="checkbox" name="includeExtra" ${report.includeExtra?'checked':''}>追加料金を金額合計に含める</label>
      <p class="muted">Ⓐ オペレーター料　Ⓑ 機械使用料　Ⓒ 追加料金</p>
      ${journal.tsurui?'<p class="muted">鶴居協議会加算は、選んだ作業のアワーメーター合計から特記欄に自動記載します。</p>':''}
      <label>特記作業及修理等<textarea name="notes" rows="4">${esc(v.notes)}</textarea></label></section>
      <button class="primary wide" type="submit">PDFを確認</button>
    </form>
    ${reportPreviewMarkup()}`;
}

function reportPreviewMarkup() {
  return `<div id="report-error" role="alert"></div>
    <section id="report-preview" class="card spaced" hidden><h2>A4プレビュー</h2>
      <div class="row report-actions"><a id="report-download">PDFを保存</a>
      ${btn('report-share','PDFを共有','hidden')}${btn('report-print','印刷')}</div>
      <div id="report-sheet"></div>
    </section>`;
}

function directReportView() {
  const journal = current(detailId);
  if (!journal) return btn('list','一覧に戻る');
  return `<div class="between"><h1>トラクター運転日報</h1>
    ${btn('open','日誌に戻る',idAttr(journal.id),'compact')}</div>
    ${btn('report-open','PDFを編集',idAttr(journal.id))}
    <p id="report-loading" role="status">PDFを作成中…</p>
    ${reportPreviewMarkup()}`;
}

async function openDirectReport(journal) {
  detailId = journal.id;
  navigate('preview');
  const output = main.querySelector('#report-preview');
  const loading = main.querySelector('#report-loading');
  const errorBox = main.querySelector('#report-error');
  try {
    await generateReportPreview(journal,R.create(journal,journal.tractorReport,journal.id),output,
      ()=>current(journal.id)?.mutation === journal.mutation);
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    loading.hidden = true;
  }
}

function clearReportOutput() {
  if (reportOutput) URL.revokeObjectURL(reportOutput.url);
  reportOutput = null;
}

function renderReportSheet(items) {
  const markup = items.map(item=>item.value === undefined ?
    `<line x1="${item.x1}" x2="${item.x2}" y1="${item.y1}" y2="${item.y2}" stroke="#000" stroke-width=".22"/>` :
    `<text x="${item.x}" y="${item.y}" font-size="${item.size}">${item.emphasis
      ? `${esc(item.value.slice(0,-item.emphasis.length))}<tspan stroke="#000" stroke-width=".16" paint-order="stroke">${esc(item.emphasis)}</tspan>`
      : esc(item.value)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" role="img" aria-label="トラクター運転日報 A4プレビュー">${markup}</svg>`;
}

async function saveReport(form, fields) {
  const button = form.querySelector('[type=submit]');
  const output = main.querySelector('#report-preview');
  const errorBox = main.querySelector('#report-error');
  const journal = current(form.dataset.id);
  const report = R.create(journal, journal.tractorReport, journal.id);
  const get = key => String(fields.get(key) ?? '').trim();
  const partIds = fields.getAll('part');
  const updated = {...report, partIds, includeExtra:fields.has('includeExtra'),
    values:Object.fromEntries([...R.fields.map(([key])=>key),'move','extra','notes'].map(key=>[key,get(key)])),
    rows:Object.fromEntries(partIds.map(id=>[id,
      Object.fromEntries(R.rowFields.map(([key])=>[key,get(key+'-'+id)]))]))};
  for (const key of ['move','extra']) {
    if (updated.values[key] !== '') updated.values[key] = String(Number(updated.values[key]));
  }
  errorBox.textContent = '';
  output.hidden = true;
  clearReportOutput();
  form.dataset.changed = 'false';
  button.disabled = true;
  let saved = false;
  try {
    R.reportData(journal,updated);
    if (updated.values.notes.length > 240) throw Error('特記事項は240文字以内で入力してください。');
    for (const [key,label,max] of R.fields) {
      if (updated.values[key].length > max) throw Error(`「${label}」は${max}文字以内で入力してください。`);
    }
    for (const [partId,row] of Object.entries(updated.rows)) {
      for (const [key,label,max] of R.rowFields) {
        if (row[key].length > max) {
          const index = journal.parts.findIndex(part=>part.id===partId);
          throw Error(`作業${mark(index)}の「${label}」は${max}文字以内で入力してください。`);
        }
      }
    }
    if (JSON.stringify({...journal,tractorReport:updated}).length > 45000) {
      throw Error('同期台帳の1件あたりの容量上限を超えています。');
    }
    if (JSON.stringify(journal.tractorReport) !== JSON.stringify(updated)) {
      change(next=>{
        const target = next.journals.find(j=>j.id===journal.id);
        target.tractorReport = updated;
        touch(target);
      });
    }
    saved = true;
    const mutation = current(journal.id).mutation;
    await generateReportPreview(journal,updated,output,
      ()=>current(journal.id)?.mutation === mutation && form.dataset.changed !== 'true');
  } catch (error) {
    errorBox.textContent = (saved?'追加入力は保存済みです。':'') + error.message;
  } finally {
    button.disabled = false;
  }
}

async function generateReportPreview(journal,report,output,isCurrent) {
  const items = R.layout(journal,report);
  fontRequest ||= fetch('./vendor/NotoSansJP-Regular.ttf').then(response=>{
    if (!response.ok) throw Error('日本語フォントを読み込めませんでした。');
    return response.arrayBuffer();
  }).catch(error=>{ fontRequest = null; throw error; });
  const rendered = [];
  const bytes = await R.pdf(items, window.PDFLib, window.fontkit, await fontRequest, rendered);
  if (!output.isConnected || !isCurrent()) return;
  const site = journal.site.replace(/[\\/:*?"<>|\x00-\x1F]/g,'_').slice(0,80);
  const name = `トラクター運転日報_${journal.day}_${site}.pdf`;
  const file = new File([bytes],name,{type:'application/pdf'});
  const url = URL.createObjectURL(file);
  reportOutput = {file,url};
  const link = output.querySelector('#report-download');
  link.href = url;
  link.download = name;
  link.target = '_blank';
  link.rel = 'noopener';
  output.querySelector('[data-action=report-share]').hidden = !navigator.canShare?.({files:[file]});
  output.querySelector('#report-sheet').innerHTML = renderReportSheet(rendered);
  output.hidden = false;
  output.scrollIntoView({block:'start'});
}

main.addEventListener('input', event=>{
  const form = event.target.closest('form[data-form=report]');
  if (!form) return;
  if (event.target.name === 'part') {
    const journal = current(form.dataset.id);
    const partIds = new FormData(form).getAll('part');
    const selectedParts = journal.parts.filter(part=>partIds.includes(part.id));
    for (const part of journal.parts) {
      form.elements.namedItem('work-'+part.id).placeholder = R.workLabel(journal,part,selectedParts.indexOf(part));
    }
    for (const group of form.querySelectorAll('[data-report-name]')) {
      const input = group.querySelector('input');
      input.placeholder = R.commonName(journal,partIds,input.name);
    }
  }
  form.dataset.changed = 'true';
  main.querySelector('#report-preview').hidden = true;
  clearReportOutput();
});

async function reportAction(action) {
  if (!reportOutput) return;
  if (action === 'report-share') {
    try { await navigator.share({files:[reportOutput.file]}); }
    catch (error) { if (error.name !== 'AbortError') throw error; }
  }
  if (action === 'report-print') {
    await document.fonts.load('12px ReportJP');
    document.body.classList.add('printing-report');
    try { window.print(); }
    catch (error) {
      document.body.classList.remove('printing-report');
      throw error;
    }
  }
}
window.addEventListener('afterprint',()=>document.body.classList.remove('printing-report'));
