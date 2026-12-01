(function (root) {
  'use strict';
  const H = typeof module === 'object' ? require('./core.js') : root.Hour;
  const capacity = 3;
  const a4 = [210, 297];
  const fields = [
    ['weather', '天候', 12], ['number', '管理番号', 18], ['driver', '運転者名', 24],
    ['beneficiary', '受益者名', 36], ['association', '利用組合名', 30]
  ];
  const rowFields = [
    ['work', '作業区分', 20], ['bales', 'ベーラー梱包数', 6, 'integer'],
    ['exempt', '免税軽油（L）', 7, 'decimal'], ['taxed', '課税軽油（L）', 7, 'decimal'],
    ['implement', '作業機管理番号', 12]
  ];
  const hours = mins => [(Math.floor(mins / 60)), String(mins % 60).padStart(2, '0')];
  const decimal = tenths => (tenths / 10).toFixed(1);
  const money = value => value === null ? '' : '¥' + value.toLocaleString('ja-JP');

  function create(journal, previous, id) {
    return previous || {
      id, journalIds: [journal.id], partIds: journal.parts.map(part => part.id),
      values: {}, rows: {}, includeExtra: true
    };
  }

  function commonName(journal,partIds,key) {
    const names = new Set(journal.parts.filter(part=>partIds.includes(part.id)).map(part=>part[key] || (key === 'beneficiary' && journal.site.length <= H.partDetailLimits.beneficiary ? journal.site : '')));
    return names.size === 1 ? [...names][0] : '';
  }

  function workLabel(journal, part, index) {
    return part.work || (index === 0 ? journal.machine : '');
  }

  function reportData(journal, report) {
    if (report.journalIds.length !== 1 || report.journalIds[0] !== journal.id) {
      throw Error('対象の日誌を確認してください。');
    }
    const parts = journal.parts.filter(part => report.partIds.includes(part.id));
    if (parts.length !== report.partIds.length) throw Error('削除された作業があります。対象作業を選び直してください。');
    if (!parts.length || parts.length > capacity) throw Error('A4原本には作業を1〜3件記載できます。対象作業を選び直してください。');
    const totals = H.totals({...journal, parts});
    const extra = report.values.extra === '' || report.values.extra == null ? null : Number(report.values.extra);
    const total = totals.total === null ? null : totals.total + (report.includeExtra ? extra ?? 0 : 0);
    const rows = parts.map((part, i) => ({
      ...part, ...totals.parts[i], input: report.rows[part.id] || {}
    }));
    const tsurui = H.councilCharge(journal,totals.tenths)?.formula ?? '';
    return {rows, totals, extra, total, tsurui};
  }

  function imperialDate(day) {
    const date = new Date(day + 'T00:00:00Z');
    const formatter = new Intl.DateTimeFormat('ja-JP-u-ca-japanese', {
      timeZone:'UTC', era:'long', year:'numeric', month:'numeric', day:'numeric'
    });
    const {era,year,month,day:dateOfMonth} = Object.fromEntries(
      formatter.formatToParts(date).map(({type,value})=>[type,value]));
    return `${era}${year}年${month}月${dateOfMonth}日`;
  }

  function layout(journal, report) {
    const {rows, totals, extra, total, tsurui} = reportData(journal, report);
    const v = report.values;
    const items = [];
    const line = (x1,y1,x2,y2) => items.push({x1,y1,x2,y2});
    const text = (value,x,y,width,size=3,align='center') => {
      if (value !== '' && value != null) items.push({value:String(value),x,y,width,size,align});
    };
    const vertical = (value,x,y,step=4,size=3) =>
      Array.from(value).forEach((char,i)=>text(char,x,y+i*step,6,size));
    const horizontal = (y,from=16,to=200) => line(from,y,to,y);
    const divider = (x,from,to) => line(x,from,x,to);
    const boxText = (value,left,right,y,size,align) => text(value,left+1,y,right-left-2,size,align);
    const block = (value,left,right,top,bottom,size,label,align='center',maxLines=2) => {
      if (value) items.push({value,x:left+1,y:bottom,width:right-left-2,size,align,top,bottom,label,maxLines});
    };

    text('トラクター運転日報',16,25,184,7);
    horizontal(29,59,157);
    horizontal(30,59,157);
    vertical('①利用組合控',7,39,4.4);
    [35,48,125,143,158,173,188,203,217,231,245,282].forEach(y=>horizontal(y));
    divider(16,35,282);
    divider(200,35,282);

    [64,75,90,105,130,147].forEach(x=>divider(x,35,48));
    boxText(imperialDate(journal.day),16,64,43.5,5.5);
    [['天','候',64,75],['管理','番号',90,105],['運転','者名',130,147]].forEach(([a,b,l,r])=>{
      boxText(a,l,r,40.5);
      boxText(b,l,r,44.5);
    });
    boxText(v.weather,75,90,43);
    boxText(v.number,105,130,43);
    block(H.hasDriver(v.driver) ? v.driver : commonName(journal,report.partIds,'driver'),147,200,35.7,47.2,6,'運転者名');

    horizontal(86,29);
    divider(29,48,125);
    divider(54,48,125);
    divider(64,48,86);
    divider(112,48,86);
    divider(122,48,86);
    divider(167,48,125);
    text('時',18,67,9,4);
    text('間',18,107,9,4);
    boxText('時　計',29,54,68,4);
    boxText('アワー',29,54,101,3.5);
    boxText('メーター',29,54,114,3.5);
    vertical('始業',56,56,22,4);
    vertical('終業',114,56,22,4);
    for (let i=0; i<capacity; i++) {
      const row = rows[i];
      const y = 48 + i*38/3;
      const m = 86 + i*13;
      if (i) {
        horizontal(y,64,112);
        horizontal(y,122);
        horizontal(m,54);
      }
      for (const [x, time] of [[64,row?.start],[122,row?.end]]) {
        const afternoon = time && Number(time.slice(0,2)) >= 12;
        text(time && !afternoon ? '◯' : '',x,y+4.1,7,5);
        text(afternoon ? '◯' : '',x,y+9.5,7,5);
        text('前',x,y+3.8,7,2.7);
        text('後',x,y+9.2,7,2.7);
        const [hh,mm] = time ? time.split(':') : ['',''];
        boxText(hh,x+7,x+18,y+8.4,5.8);
        boxText('時',x+18,x+24,y+8);
        boxText(mm,x+24,x+35,y+8.4,5.8);
        boxText('分',x+35,x+43,y+8);
      }
      boxText(row ? hours(row.mins).join(':') : '',167,200,y+8.4,5.8);
      boxText('始',54,64,m+8);
      boxText(row && decimal(H.meter(row.first)),64,111,m+8.6,5.8);
      boxText('〜終',111,124,m+8);
      boxText(row && decimal(H.meter(row.last)),124,167,m+8.6,5.8);
      boxText(row && decimal(row.tenths),167,200,m+8.6,5.8);
    }

    divider(68,125,245);
    divider(96,134,231);
    divider(122,125,231);
    divider(146,125,231);
    divider(160,134,245);
    divider(174,125,245);
    divider(82,143,217);
    divider(109,143,217);
    horizontal(134,16,122);
    horizontal(134,146,174);
    line(16,125,68,143);
    boxText('区別',52,68,131);
    boxText('内訳',52,68,139);
    boxText('作業区分',16,58,141,3,'left');
    boxText('稼　　　動',68,122,131,3.6);
    boxText('時　計',68,96,140);
    boxText('アワーメーター',96,122,140,2.7);
    boxText('ベーラー',122,146,132);
    boxText('梱包数',122,146,140);
    boxText('軽　油',146,174,132);
    boxText('免税',146,160,140);
    boxText('課税',160,174,140);
    boxText('作業機',174,200,132);
    boxText('管理番号',174,200,140);
    [['時',68,82],['分',82,96],['L',146,160],['L',160,174]].forEach(([s,l,r])=>
      boxText(s,l,r,146,2.3,'right'));
    const duration = (mins,y) => {
      const [hh,mm] = hours(mins);
      boxText(hh,68,82,y,5.1);
      boxText(mm,82,96,y,5.1);
    };
    const runtime = (tenths,y) => {
      const [whole,fraction] = decimal(tenths).split('.');
      boxText(whole + '.',96,109,y,5.1,'right');
      boxText(fraction,109,122,y,5.1,'left');
    };
    const fuel = (key,l,r) => {
      const values = rows.map(row=>row.input[key]).filter(value=>value !== '' && value != null);
      if (values.length) boxText(decimal(values.reduce((sum,value)=>sum+Math.round(Number(value)*10),0)),l,r,240,3,'right');
    };
    rows.forEach((row,i)=>{
      const y = 153+i*15;
      const input = row.input;
      boxText(input.work || workLabel(journal, row, i),16,68,y,5.2);
      duration(row.mins,y);
      runtime(row.tenths,y);
      boxText(input.bales,122,146,y,3.5,'right');
      boxText(input.exempt,146,160,y,3,'right');
      boxText(input.taxed,160,174,y,3,'right');
      boxText(input.implement,174,200,y,3);
    });
    boxText('移　　　　動',16,68,198,3.6);
    if (v.move !== '' && v.move != null) duration(Number(v.move),198);
    boxText('時 間 合 計',16,68,212,3.6);
    duration(totals.mins,212);
    runtime(totals.tenths,212);

    boxText('金　　　　額',16,68,225,3.6);
    for (const [label,value,l,r] of [
      ['Ⓐ',totals.operatorFee,68,96],['Ⓑ',totals.machineFee,96,122],['Ⓒ',extra,122,146]
    ]) {
      boxText(label,l,r,221,3,'left');
      boxText(money(value),l,r,228.4,5.6,'right');
    }
    divider(134,231,282);
    divider(146,231,245);
    boxText('金 額 合 計',16,68,240,3.6);
    boxText(report.includeExtra ? 'Ⓐ＋Ⓑ＋Ⓒ' : 'Ⓐ＋Ⓑ',68,134,235,3,'left');
    boxText(money(total),68,134,242.5,6.7,'right');
    boxText('軽油',134,146,236,2.7);
    boxText('合計',134,146,241,2.7);
    fuel('exempt',146,160);
    fuel('taxed',160,174);
    boxText('特記作業及修理等',16,134,251,3.6,'left');
    if (tsurui) {
      boxText('鶴居協議会',16,134,257.1,5,'left');
      items.at(-1).emphasis = '鶴居協議会';
      boxText(tsurui,16,134,264.2,6.1,'left');
      const amount = tsurui.split(' ＝ ')[1];
      if (amount) items.at(-1).emphasis = amount;
    }
    block(v.notes,16,134,tsurui?266.3:253,281.1,4,'特記事項','left',Infinity);
    divider(146,245,282);
    horizontal(255,146);
    vertical('受益者名',137,252,7.6,3.7);
    boxText('利用組合',178,200,251,3,'right');
    boxText(v.association,146,178,251,3);
    block(v.beneficiary || commonName(journal,report.partIds,'beneficiary'),146,200,256.5,280.5,6.4,'受益者名');
    return items;
  }

  function fitBlock(item, measure) {
    const paragraphs = item.value.split(/\r?\n/);
    for (let size = item.size; size >= 2.24; size = Math.max(2.24, size - .15)) {
      const lines = [];
      for (const paragraph of paragraphs) {
        let line = '';
        for (const char of paragraph) {
          if (line && measure(line + char,size) > item.width) {
            lines.push(line);
            line = '';
          }
          line += char;
        }
        lines.push(line);
      }
      const step = size * 1.06;
      const height = size * 1.14 + step * (lines.length - 1);
      if (lines.length <= item.maxLines && height <= item.bottom - item.top) {
        const inset = item.align === 'left' ? 0 : (item.bottom - item.top - height) / 2;
        return lines.flatMap((value,index)=>value ? [{...item,value,size,
          y:item.top + inset + size*.89 + step*index}] : []);
      }
      if (size === 2.24) break;
    }
    throw Error(`${item.label}が帳票の欄に収まりません。内容を確認してください。`);
  }

  async function pdf(items, PDFLib, fontkit, fontBytes, rendered = []) {
    const doc = await PDFLib.PDFDocument.create();
    doc.setTitle('トラクター運転日報');
    doc.registerFontkit(fontkit);
    // Embed the complete font so Japanese glyphs render reliably in PDF viewers.
    const font = await doc.embedFont(fontBytes, {subset:false});
    const glyphs = new Set(font.getCharacterSet());
    const pt = mm => mm*72/25.4;
    const page = doc.addPage(a4.map(pt));
    const y = mm => pt(a4[1]-mm);
    const measure = (value,size) => font.widthOfTextAtSize(value,pt(size)) / pt(1);
    const placed = items.flatMap(item=>item.label ? fitBlock(item,measure) : [item]);
    for (const item of placed) {
      if (item.value === undefined) {
        rendered.push(item);
        page.drawLine({start:{x:pt(item.x1),y:y(item.y1)},end:{x:pt(item.x2),y:y(item.y2)},thickness:pt(0.22)});
        continue;
      }
      if (Array.from(item.value).some(char=>!glyphs.has(char.codePointAt(0)))) {
        throw Error('PDFフォントで表示できない文字があります。「' + item.value + '」を確認してください。');
      }
      const desired = pt(item.size);
      const size = Math.min(desired, desired*pt(item.width)/font.widthOfTextAtSize(item.value,desired));
      if (size < pt(item.label ? 2.24 : 2.25)) throw Error('帳票の欄に収まりません。「' + item.value + '」を短くしてください。');
      const width = font.widthOfTextAtSize(item.value,size);
      const slack = pt(item.width)-width;
      const offset = item.align === 'right' ? slack : item.align === 'center' ? slack/2 : 0;
      rendered.push({...item,x:item.x+offset/pt(1),size:size/pt(1)});
      const origin = pt(item.x)+offset;
      const prefix = item.emphasis ? item.value.slice(0,-item.emphasis.length) : item.value;
      const draw = (value,x) => page.drawText(value,{x,y:y(item.y),size,font});
      if (prefix) draw(prefix,origin);
      if (item.emphasis) {
        page.pushOperators(PDFLib.pushGraphicsState(),PDFLib.setLineWidth(pt(.16)),
          PDFLib.setTextRenderingMode(PDFLib.TextRenderingMode.FillAndOutline));
        draw(item.emphasis,origin+font.widthOfTextAtSize(prefix,size));
        page.pushOperators(PDFLib.popGraphicsState());
      }
    }
    return doc.save();
  }

  const api = {capacity,a4,fields,rowFields,create,commonName,workLabel,reportData,layout,pdf};
  if (typeof module === 'object') module.exports = api;
  else root.HourReport = api;
})(this);
