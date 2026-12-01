const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const H = require('../core.js');
const R = require('../report.js');
const PDFLib = require('../vendor/pdf-lib.min.js');
const fontkit = require('../vendor/fontkit.umd.min.js');
const base = {
  id:'journal', machineId:'mania', machine:'マニア', site:'清水農場', day:'2026-10-20',
  parts:[
    {id:'a', start:'10:00',end:'12:30',first:'4742.9',last:'4745.6'},
    {id:'b', start:'13:30',end:'15:00',first:'4745.6',last:'4747.2'}
  ], rates:{machine:10001,operator:1201,extra:2000},
  created:1, version:0, mutation:'first', deleted:false, tsurui:false
};
const report = () => {
  const draft = R.create(base,null,base.id);
  draft.values = {weather:'晴れ', number:'123', driver:'菊地 大輔', beneficiary:base.site,
    association:'鶴居村', move:'10', extra:'800', notes:'点検済み\n給油あり'};
  draft.rows = {
    a:{work:'マニア', bales:'2', exempt:'0.1', taxed:'', implement:'作業機１'},
    b:{work:'', bales:'0', exempt:'0.2', taxed:'3', implement:''}
  };
  return draft;
};
test('既存の計算で時間とメーター差分を集計し、料金を個別に丸める',()=>{
  const out = R.reportData(base,report());
  assert.deepEqual(out.rows.map(({mins,tenths})=>[mins,tenths]),[[150,27],[90,16]]);
  assert.deepEqual([out.totals.mins,out.totals.tenths,out.totals.operatorFee,
    out.totals.machineFee,out.total],[240,43,4804,43004,48608]);
  const subset = {...report(),partIds:['a'],includeExtra:false};
  assert.equal(R.reportData(base,subset).total,30006);
  assert.equal(R.reportData({...base,tsurui:true},report()).totals.machineFee,51604);
});
test('未設定料金は空欄、設定済み0円は有効',()=>{
  const journal = {...base,rates:{...base.rates,machine:null,operator:0}};
  const {totals,total} = R.reportData(journal,report());
  assert.equal(totals.machineFee,null);
  assert.equal(totals.operatorFee,0);
  assert.equal(total,null);
  assert.ok(R.layout(journal,report()).some(item=>item.value==='¥0'));
});
test('旧日誌から初期化し、同じ日報IDで最新の明細を再出力する',()=>{
  const stored = JSON.parse(JSON.stringify({journals:[base]}));
  assert.equal(H.findJournal(stored.journals,base).id,base.id);
  const first = report();
  const journal = {...base,parts:[{...base.parts[0],end:'12:45'},base.parts[1]]};
  const recreated = R.create(journal,JSON.parse(JSON.stringify(first)),'other');
  assert.equal(recreated.id,first.id);
  assert.deepEqual(recreated.journalIds,[base.id]);
  assert.equal(R.reportData(journal,recreated).totals.mins,255);
  assert.equal(R.reportData(base,first).totals.mins,240);
  assert.throws(()=>R.reportData({...journal,parts:[base.parts[0]]},recreated),/削除/);
  assert.throws(()=>R.reportData({...journal,id:'other'},recreated),/対象の日誌/);
});
test('4件以上と空の選択は出力を止める',()=>{
  const journal = {...base,parts:[...base.parts,{...base.parts[1],id:'c'},{...base.parts[1],id:'d'}]};
  const draft = R.create(journal,null,journal.id);
  assert.throws(()=>R.reportData(journal,draft),/1〜3件/);
  assert.throws(()=>R.reportData(journal,{...draft,partIds:[]}),/1〜3件/);
});
test('同期は旧データを読み込み、旧クライアントの編集・再送・競合で日報を保持する',()=>{
  const code = fs.readFileSync(path.join(__dirname,'../Code.gs'),'utf8');
  const {apply} = vm.runInNewContext(code+'\n({apply:apply_})');
  const records = [];
  assert.equal(apply(records,[base]).ack[0].version,1);
  assert.equal(records[0].tractorReport,undefined);
  const record = {...base,version:1,mutation:'report',tractorReport:report()};
  assert.equal(apply(records,[record]).ack[0].version,2);
  assert.equal(apply(records,[record]).ack[0].version,2);
  assert.equal(apply(records,[{...base,version:1,mutation:'outdated'}]).conflicts.length,1);
  assert.equal(apply(records,[{...base,version:2,mutation:'oldClient',site:'別の作業先'}]).ack[0].version,3);
  assert.equal(records[0].tractorReport.values.beneficiary,'清水農場');
  const invalid = report();
  invalid.values.extra = '-25';
  assert.throws(()=>apply(records,[{...record,version:3,tractorReport:invalid}]),/INVALID/);
});
test('PDFにA4の1ページ、日本語フォント、原本の項目を収める',async()=>{
  const items = R.layout(base,report());
  const text = items.map(item=>item.value);
  for (const label of ['トラクター運転日報','令和8年10月20日','4747.2','特記作業及修理等','清水農場','0.3','¥48,608']) {
    assert.ok(text.includes(label),label);
  }
  const font = fs.readFileSync(path.join(__dirname,'../vendor/NotoSansJP-Regular.ttf'));
  const rendered = [];
  const bytes = await R.pdf(items,PDFLib,fontkit,font,rendered);
  const doc = await PDFLib.PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(),1);
  const {width,height} = doc.getPage(0).getSize();
  assert.ok(Math.abs(width-210*72/25.4)<.01);
  assert.ok(Math.abs(height-297*72/25.4)<.01);
  const resources = doc.getPage(0).node.Resources();
  const fonts = resources.lookup(PDFLib.PDFName.of('Font'),PDFLib.PDFDict);
  const fontDict = fonts.lookup(fonts.keys()[0],PDFLib.PDFDict);
  assert.ok(fontDict.has(PDFLib.PDFName.of('ToUnicode')));
  assert.ok(rendered.length >= items.length);
  assert.ok(rendered.every(item=>item.value===undefined || item.y<=282 && item.x>=7 && item.x<=200));
  await assert.rejects(R.pdf(R.layout(base,{...report(),values:{...report().values,weather:'☀️'}}),
    PDFLib,fontkit,font),/表示できない文字/);
});

test('選択した作業の氏名・区分と協議会の式を未入力の帳票に反映する', async()=>{
  const journal = {...base,tsurui:true,parts:[
    {...base.parts[0],start:'09:00',end:'10:00',first:'4742.9',last:'4746.6',
      driver:'菊地 大輔',beneficiary:'清和 農場',work:'牧草収穫'},
    {...base.parts[1],driver:'別の運転者',beneficiary:'別の農場'}
  ]};
  const draft = R.create(journal,null,journal.id);
  assert.equal(R.commonName(journal,draft.partIds,'driver'),'');
  draft.partIds = ['a'];
  draft.values.notes = '点検済み\n給油あり\n確認済み\n整備済み\n異常なし\n記録済み';
  const items = R.layout(journal,draft);
  const text = items.map(item=>item.value);
  for (const value of ['菊地 大輔','清和 農場','牧草収穫','鶴居協議会','¥2,000 × 3.7時間 ＝ ¥7,400',draft.values.notes]) {
    assert.ok(text.includes(value),value);
  }
  assert.equal(R.reportData(journal,draft).total,H.totals({...journal,parts:[journal.parts[0]]}).total);
  const unchecked = R.layout({...journal,tsurui:false},draft).map(item=>item.value);
  assert.ok(!unchecked.includes('鶴居協議会') && unchecked.includes(draft.values.notes));
  const updated = {...journal,parts:[{...journal.parts[0],last:'4746.7'},journal.parts[1]]};
  assert.equal(R.reportData(updated,draft).tsurui,'¥2,000 × 3.8時間 ＝ ¥7,600');
  const font = fs.readFileSync(path.join(__dirname,'../vendor/NotoSansJP-Regular.ttf'));
  const rendered = [];
  const bytes = await R.pdf(items,PDFLib,fontkit,font,rendered);
  assert.equal((await PDFLib.PDFDocument.load(bytes)).getPageCount(),1);
  const amount = rendered.find(item=>item.emphasis==='¥7,400');
  assert.ok(amount.size>=5 && amount.y<265);
  assert.equal(rendered.filter(item=>item.label==='特記事項').map(item=>item.value).join('\n'),draft.values.notes);
  assert.ok(rendered.filter(item=>item.y>=257 && item.x<134).every(item=>item.y<=281.1));
});

test('旧日誌の受益者は作業先を使い、先頭行の作業区分に機械名を使い、v1.3の日報に保存済みの名前は保持する',()=>{
  const empty = R.layout(base,R.create(base,null,base.id)).map(item=>item.value);
  assert.ok(empty.includes(base.site));
  assert.ok(!empty.includes('作業機械　' + base.machine));
  assert.ok(!empty.includes('作業先　' + base.site));
  assert.equal(empty.filter(value=>value===base.machine).length,1);
  const updated = {...base,parts:base.parts.map(part=>({...part,beneficiary:'新しい受益者'}))};
  const saved = R.layout(updated,report()).map(item=>item.value);
  assert.ok(saved.includes(base.site));
  assert.ok(!saved.includes('新しい受益者'));
});

test('追加の明細情報を同期でき、旧アプリの編集と旧同期先の応答でも保持する',()=>{
  const code = fs.readFileSync(path.join(__dirname,'../Code.gs'),'utf8');
  const {apply} = vm.runInNewContext(code+'\n({apply:apply_})');
  const records = [];
  const part = {...base.parts[0],driver:'菊地 大輔',beneficiary:'清和 農場',work:'牧草収穫'};
  const journal = {...base,parts:[part,base.parts[1]]};
  assert.equal(apply(records,[journal]).ack[0].version,1);
  assert.equal(records[0].parts[0].beneficiary,'清和 農場');
  const older = {...base,version:1,mutation:'older'};
  assert.equal(apply(records,[older]).ack[0].version,2);
  assert.deepEqual({...records[0].parts[0]},part);
  const response = structuredClone(base.parts);
  assert.ok(H.retainPartDetails(response,journal.parts));
  assert.deepEqual(response[0],part);
  assert.ok(!H.retainPartDetails(response,journal.parts));
  response[0].beneficiary = '';
  assert.ok(!H.retainPartDetails(response,journal.parts));
  assert.equal(response[0].beneficiary,'');
  assert.throws(()=>apply(records,[{...journal,parts:[{...part,driver:'長'.repeat(25)}]}]),/INVALID/);
});

test('協議会明細は保存単価を優先し、機械使用料と合計を二重に増やさない',()=>{
  const journal = {...base,tsurui:true,rates:{...base.rates,extra:1800}};
  const before = H.totals(journal);
  const charge = H.councilCharge(journal,37);
  assert.deepEqual(charge,{amount:6660,formula:'¥1,800 × 3.7時間 ＝ ¥6,660'});
  assert.equal(R.reportData(journal,report()).totals.total,before.total);
  assert.equal(H.councilCharge({...journal,tsurui:false},37),null);
  assert.equal(H.councilCharge({...journal,rates:{...journal.rates,extra:0}},37).amount,0);
  for (const extra of [undefined,null]) {
    const unset = {...journal,rates:{...journal.rates,extra}};
    assert.equal(H.councilCharge(unset,37).amount,null);
    assert.equal(H.totals(unset).total,null);
    const pdf = R.reportData(unset,report());
    assert.equal(pdf.tsurui,'加算単価が未設定です。');
    assert.equal(pdf.total,null);
  }
});

test('長い氏名を罫線内で折り返し、収まらないメモは省略せず警告する',async()=>{
  const font = fs.readFileSync(path.join(__dirname,'../vendor/NotoSansJP-Regular.ttf'));
  const draft = report();
  draft.values.driver = '北海道農業共同作業機械運転担当代表菊地大輔';
  draft.values.beneficiary = '北海道東部地域農業機械共同利用事業組合清水農場作業受益者代表';
  draft.values.notes = '作業機を点検した後、各部を清掃し、燃料を補給して格納しました。'.repeat(4);
  const rendered = [];
  await R.pdf(R.layout({...base,tsurui:true},draft),PDFLib,fontkit,font,rendered);
  for (const [label,key] of [['運転者名','driver'],['受益者名','beneficiary'],['特記事項','notes']]) {
    const lines = rendered.filter(item=>item.label===label);
    assert.ok(lines.length>1,label);
    assert.equal(lines.map(item=>item.value).join(''),draft.values[key]);
    assert.ok(lines.every(item=>item.y>item.top && item.y<item.bottom));
  }
  draft.values.notes = Array(15).fill('点検').join('\n');
  await assert.rejects(R.pdf(R.layout({...base,tsurui:true},draft),PDFLib,fontkit,font),/特記事項が帳票の欄に収まりません/);
});
