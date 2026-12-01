const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const H = require('../core.js');
const R = require('../report.js');

function application(initial,confirm = ()=>true,fetch = async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(0)})) {
  let stored = JSON.stringify(initial), writes = 0, id = 0;
  const nodes = new Map(), listeners = {};
  const node = key => {
    if (!nodes.has(key)) nodes.set(key,{
      hidden:true,isConnected:true,dataset:{},scrollIntoView(){},setAttribute(){},
      removeAttribute(){},querySelector:node
    });
    return nodes.get(key);
  };
  const main = node('#main');
  main.addEventListener = ()=>{};
  const source = name => fs.readFileSync(require.resolve('../'+name),'utf8');
  const window = {
    Hour:{...H,clock:()=>({day:'2026-12-01',time:'17:00'})},
    HourReport:{...R,pdf:async(items,pdf,kit,font,rendered)=>{
      rendered.push(...items);
      return new Uint8Array([37,80,68,70,45]);
    }},
    scrollTo(){},addEventListener(){}
  };
  const ctx = vm.createContext({
    window,confirm,navigator:{},document:{querySelector:node,querySelectorAll:()=>[],
      addEventListener:(name,handler)=>{listeners[name]=handler;}},
    localStorage:{getItem:()=>stored,setItem:(key,value)=>{assert.equal(key,'hour-lab-v1');stored=value;writes++;}},
    crypto:{randomUUID:()=>String(++id)},clearTimeout(){},setTimeout(){},
    fetch,AbortController,
    File:class {},URL:class extends URL { static createObjectURL(){return 'blob:report';} static revokeObjectURL(){} }
  });
  const run = code=>vm.runInContext(code,ctx);
  run(source('app.js'));
  run(source('report-view.js'));
  return {
    run,node,main,writes:()=>writes,read:()=>JSON.parse(stored),
    click:(action,id)=>listeners.click({target:{closest:()=>({dataset:{action,id}})}})
  };
}

const initial = {
  journals:[],sites:[],machines:[{id:'m',name:'トラクター',rate:10000}],
  operator:1000,extra:1800,draft:null
};
test('作業開始を復元し、終了入力から一回で保存して運転者名を再利用する',async()=>{
  const app = application(initial);
  app.run('render()');
  assert.doesNotMatch(app.main.innerHTML,/name="end"|name="beneficiary"|rememberBeneficiary/);
  app.run("updateDraft('site','清和'); updateDraft('first','100.0'); updateDraft('start','12:00')");
  assert.equal(app.read().draft.beneficiary,'清和');
  app.run("updateDraft('driver','テスト運転者'); updateDraft('tsurui',true)");
  await app.click('begin');
  assert.match(app.main.innerHTML,/name="end"/);
  const reopened = application(app.read());
  reopened.run('render()');
  assert.match(reopened.main.innerHTML,/作業中/);
  reopened.run("updateDraft('end','14:00'); updateDraft('last','103.7')");
  await reopened.click('save');
  const saved = reopened.read();
  assert.equal(saved.draft,null);
  assert.equal(saved.journals.length,1);
  assert.equal(saved.journals[0].parts[0].beneficiary,'清和');
  assert.equal(H.totals(saved.journals[0]).mins,120);
  assert.equal(H.totals(saved.journals[0]).tenths,37);
  assert.match(reopened.main.innerHTML,/1,800円 × 3.7時間 ＝ 6,660円/);
  const next = application(saved);
  next.run("updateDraft('site','清和')");
  assert.equal(next.read().draft.beneficiary,'清和');
  assert.equal(next.read().draft.driver,'テスト運転者');
  assert.deepEqual(saved.driverNames,['テスト運転者']);
});

test('日誌からの直接出力は保存済みの編集内容を使用し、端末のデータを書き換えない',async()=>{
  const journal = {
    id:'journal',day:'2026-12-01',machineId:'m',machine:'トラクター',site:'清和',
    rates:{machine:10000,operator:1000,extra:1800},mutation:'original',tsurui:true,
    parts:[{id:'part',start:'12:00',end:'14:00',first:'100.0',last:'103.7',driver:'テスト運転者'}],
    tractorReport:{id:'journal',journalIds:['journal'],partIds:['part'],values:{notes:'整備済み',beneficiary:'保存済み受益者'},rows:{},includeExtra:true}
  };
  const app = application({...initial,journals:[journal]});
  await app.click('report-direct','journal');
  assert.equal(app.writes(),0);
  assert.equal(app.node('#report-preview').hidden,false);
  assert.match(app.node('#report-sheet').innerHTML,/整備済み/);
  assert.match(app.node('#report-sheet').innerHTML,/保存済み受益者/);
  assert.equal(app.node('#report-download').href,'blob:report');
  await app.click('report-open','journal');
  assert.match(app.main.innerHTML,/整備済み/);
  assert.match(app.main.innerHTML,/name="beneficiary" value="保存済み受益者"/);
  assert.match(app.main.innerHTML,/name="driver" value=""[^>]*placeholder="テスト運転者"/);
  app.node('#form').dataset.id = 'journal';
  await app.run(`saveReport(main.querySelector('#form'), {
    get:key=>({notes:'追記したメモ',beneficiary:'提出用農場',driver:'提出用運転者'})[key] || '',
    getAll:()=>['part'], has:key=>key==='includeExtra'
  })`);
  assert.equal(app.read().journals[0].tractorReport.values.notes,'追記したメモ');
  assert.deepEqual(app.read().journals[0].parts,journal.parts);
  assert.deepEqual(app.read().journals[0].rates,journal.rates);
  const reopened = application(app.read());
  await reopened.click('report-direct','journal');
  assert.match(reopened.node('#report-sheet').innerHTML,/追記したメモ/);
  assert.match(reopened.node('#report-sheet').innerHTML,/提出用農場/);
  assert.equal(reopened.writes(),0);
});

test('候補の削除は確認を求め、旧日誌・PDF・紐づけを保持して再収集を防ぐ',async()=>{
  const journal = {
    id:'old',day:'2026-10-31',machineId:'m',machine:'トラクター',site:'清和',
    tsurui:false,deleted:false,created:1,version:1,rates:{machine:10000,operator:1000,extra:2000},
    mutation:'saved',parts:[{id:'p',start:'12:00',end:'14:00',first:'100.0',last:'103.7'}],
    tractorReport:{id:'old',journalIds:['old'],partIds:['p'],values:{beneficiary:'以前の表記'},rows:{},includeExtra:true}
  };
  const previous = {...initial,sites:['清和','清和農場'],journals:[journal],
    beneficiaryLinks:[{site:'清和',name:'以前の表記'}]};
  let confirmDelete = false;
  const app = application(previous,()=>confirmDelete);
  await app.click('settings');
  assert.match(app.main.innerHTML,/清和を候補から削除/);
  await app.click('hide-site','清和');
  assert.equal(app.writes(),0);
  confirmDelete = true;
  await app.click('hide-site','清和');
  const saved = app.read();
  assert.deepEqual(saved.journals,previous.journals);
  assert.deepEqual(saved.beneficiaryLinks,previous.beneficiaryLinks);
  const reopened = application(saved);
  reopened.run('render()');
  assert.doesNotMatch(reopened.main.innerHTML,/<option value="清和">/);
  assert.match(reopened.main.innerHTML,/<option value="清和農場">清和農場<\/option>/);
  await reopened.click('list');
  assert.match(reopened.main.innerHTML,/<small>2026年10月31日<\/small><strong>トラクター<\/strong><span class="journal-site">清和<\/span>/);
  assert.doesNotMatch(reopened.main.innerHTML,/<span class="number">/);
  await reopened.click('open','old');
  assert.doesNotMatch(reopened.main.innerHTML,/<h2>鶴居協議会<\/h2>/);
  await reopened.click('report-direct','old');
  assert.match(reopened.node('#report-sheet').innerHTML,/以前の表記/);
});

test('既存日誌の空欄を一括補完し、登録済みの名前と明細、途中編集を保持する',async()=>{
  const first = {id:'a',start:'08:00',end:'09:00',first:'100',last:'101.7'};
  const second = {id:'b',start:'10:00',end:'11:00',first:'101.7',last:'102.7',driver:'登録済み運転者'};
  const journal = {
    id:'old',day:'2026-10-31',machineId:'m',machine:'トラクター',site:'清和',
    tsurui:true,created:1,version:4,rates:{machine:10000,operator:1000,extra:2000},
    mutation:'saved',parts:[first,second]
  };
  const archived = {...journal,id:'archived',deleted:true,parts:[]};
  const report = {id:'other',journalIds:['other'],partIds:['a'],includeExtra:true,values:{driver:'帳票に登録した運転者'},rows:{}};
  const other = {...journal,id:'other',site:'旭丘',parts:[{...first,driver:'  '}],tractorReport:report};
  let accept = false;
  const app = application({...initial,journals:[journal,archived,other],lastDriver:'直近の運転者',
    draft:{...first,day:journal.day,machineId:'m',site:journal.site,editId:journal.id,partId:first.id,finished:true}},()=>accept);
  await app.click('settings');
  assert.match(app.main.innerHTML,/空欄に「菊地 大輔」を設定/);
  await app.click('fill-drivers');
  assert.equal(app.writes(),0);
  accept = true;
  await app.click('fill-drivers');
  const saved = app.read();
  assert.equal(saved.lastDriver,'直近の運転者');
  assert.equal(saved.draft.driver,'菊地 大輔');
  assert.equal(saved.journals.length,3);
  const [updated,unchanged,savedOther] = saved.journals;
  assert.deepEqual(updated.parts,[{...first,driver:'菊地 大輔'},second]);
  assert.deepEqual(H.totals(updated),H.totals(journal));
  assert.deepEqual(unchanged,archived);
  assert.deepEqual(savedOther.tractorReport,report);
  assert.equal(savedOther.parts[0].driver,report.values.driver);
  assert.equal(updated.version,4);
  assert.equal(updated.dirty,true);
  const reopened = application(saved);
  await reopened.click('fill-drivers');
  assert.equal(reopened.writes(),0);
  await reopened.click('report-direct','old');
  assert.match(reopened.node('#report-sheet').innerHTML,/鶴居協議会/);
  const single = {...updated,parts:[updated.parts[0]]};
  const pdf = application({...saved,journals:[single]});
  await pdf.click('report-direct','old');
  assert.match(pdf.node('#report-sheet').innerHTML,/菊地 大輔/);
  assert.match(pdf.node('#report-sheet').innerHTML.replace(/<[^>]+>/g,''),/2,000円 × 1.7時間 ＝ 3,400円/);
  assert.doesNotMatch(pdf.node('#report-sheet').innerHTML,/作業機械　|作業先　/);
  await pdf.click('open','old');
  assert.match(pdf.main.innerHTML,/2,000円 × 1.7時間 ＝ 3,400円/);
});

test('一括補完を同期しても日誌IDは増えず、空欄の応答で運転者名が消えない',async()=>{
  const code = fs.readFileSync(require.resolve('../Code.gs'),'utf8');
  const apply = vm.runInNewContext(code+'\napply_');
  const old = {id:'old',day:'2026-10-31',machineId:'m',machine:'トラクター',site:'清和',
    tsurui:false,deleted:false,created:1,version:1,rates:{machine:10000,operator:1000,extra:2000},
    mutation:'saved',parts:[{id:'a',start:'08:00',end:'09:00',first:'100',last:'101.7',driver:''}]};
  const records = [structuredClone(old)];
  const fetch = async(url,request)=>{
    const result = apply(records,JSON.parse(request.body).changes);
    return {ok:true,json:async()=>({ok:true,workDetails:true,tractorReports:true,
      ...result,records:structuredClone(records)})};
  };
  const app = application({...initial,journals:[old],url:'https://script.google.com/macros/s/test/exec',key:'key'},()=>true,fetch);
  await app.click('fill-drivers');
  await app.click('sync');
  assert.equal(records.length,1);
  assert.equal(records[0].id,old.id);
  assert.equal(records[0].parts[0].driver,'菊地 大輔');
  assert.equal(app.read().journals[0].dirty,false);
  records[0].parts[0].driver = '';
  await app.click('sync');
  assert.equal(app.read().journals[0].parts[0].driver,'菊地 大輔');
  assert.equal(app.read().journals[0].dirty,true);
  await app.click('sync');
  assert.equal(records[0].parts[0].driver,'菊地 大輔');
  assert.equal(records.length,1);
  assert.equal(app.read().journals.length,1);
});
