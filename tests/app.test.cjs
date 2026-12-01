const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const H = require('../core.js');
const R = require('../report.js');

function application(initial) {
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
    window,navigator:{},document:{querySelector:node,querySelectorAll:()=>[],
      addEventListener:(name,handler)=>{listeners[name]=handler;}},
    localStorage:{getItem:()=>stored,setItem:(key,value)=>{assert.equal(key,'hour-lab-v1');stored=value;writes++;}},
    crypto:{randomUUID:()=>String(++id)},clearTimeout(){},setTimeout(){},
    fetch:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(0)}),
    File:class {},URL:{createObjectURL:()=>'blob:report',revokeObjectURL(){}}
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
test('作業開始を復元し、終了入力から一回で保存して名前を作業先ごとに再利用する',async()=>{
  const app = application(initial);
  app.run('render()');
  assert.doesNotMatch(app.main.innerHTML,/name="end"/);
  app.run("updateDraft('site','清和'); updateDraft('first','100.0'); updateDraft('start','12:00')");
  assert.equal(app.read().draft.beneficiary,'清和');
  app.run("updateDraft('beneficiary','清和農場'); updateDraft('driver','テスト運転者'); updateDraft('tsurui',true)");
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
  assert.equal(saved.journals[0].parts[0].beneficiary,'清和農場');
  assert.equal(H.totals(saved.journals[0]).mins,120);
  assert.equal(H.totals(saved.journals[0]).tenths,37);
  assert.match(reopened.main.innerHTML,/1,800円 × 3.7h ＝ 6,660円/);
  const next = application(saved);
  next.run("updateDraft('site','清和')");
  assert.equal(next.read().draft.beneficiary,'清和農場');
  assert.equal(next.read().draft.driver,'テスト運転者');
});

test('日誌からの直接出力は保存済みの編集内容を使用し、端末のデータを書き換えない',async()=>{
  const journal = {
    id:'journal',day:'2026-12-01',machineId:'m',machine:'トラクター',site:'清和',
    rates:{machine:10000,operator:1000,extra:1800},mutation:'original',tsurui:true,
    parts:[{id:'part',start:'12:00',end:'14:00',first:'100.0',last:'103.7',driver:'テスト運転者'}],
    tractorReport:{id:'journal',journalIds:['journal'],partIds:['part'],values:{notes:'整備済み'},rows:{},includeExtra:true}
  };
  const app = application({...initial,journals:[journal]});
  await app.click('report-direct','journal');
  assert.equal(app.writes(),0);
  assert.equal(app.node('#report-preview').hidden,false);
  assert.match(app.node('#report-sheet').innerHTML,/整備済み/);
  assert.match(app.node('#report-sheet').innerHTML,/清和/);
  assert.equal(app.node('#report-download').href,'blob:report');
  await app.click('report-open','journal');
  assert.match(app.main.innerHTML,/整備済み/);
  app.node('#form').dataset.id = 'journal';
  await app.run(`saveReport(main.querySelector('#form'), {
    get:key=>key==='notes'?'追記したメモ':'',
    getAll:()=>['part'], has:key=>key==='includeExtra'
  })`);
  assert.equal(app.read().journals[0].tractorReport.values.notes,'追記したメモ');
  const reopened = application(app.read());
  await reopened.click('report-direct','journal');
  assert.match(reopened.node('#report-sheet').innerHTML,/追記したメモ/);
  assert.equal(reopened.writes(),0);
});
