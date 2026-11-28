const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync('src/fields.js','utf8')+'\n'+fs.readFileSync('src/insights.js','utf8')+'\n'+fs.readFileSync('src/renderer.js','utf8').split('document.querySelectorAll(\'.tab\').forEach(el=>el.onclick=')[0];
function run(code){return vm.runInNewContext(source+'\n'+code);}
test('少数股东倍数不适用时，总览和详情保留带符号金额并说明原因',()=>{
  const html=JSON.parse(run(`
    const views={'overview-view':{},'minority-view':{}};
    globalThis.document={getElementById:id=>views[id]};
    raw={financial:false};
    reports=annual=[{date:'2025-12-31',b:{TOTAL_EQUITY:12821134446.31,MINORITY_EQUITY:852490976.62},i:{NETPROFIT:138194736.58,MINORITY_INTEREST:-260356103.45},c:null}];
    selectedPeriod='2025-12-31';overview();minorityPage();
    JSON.stringify([views['overview-view'].innerHTML,views['minority-view'].innerHTML])`));
  for(const page of html){
    assert.match(page,/少数股东损益<\/label><div class="value">-2.60亿/);
    assert.match(page,/少数股东应占亏损/);
    assert.match(page,/不参与偏离倍数评级/);
    assert.doesNotMatch(page,/少数股东权益或利润缺失、为零或口径异常/);
  }
  assert.match(html[0],/可计算指标未触发初筛线索/);
});
test('少数股东金额展示区分亏损、缺字段、零分母，正常倍数仍沿用阈值',()=>{
  const render=(b,i)=>run(`const r={b:${JSON.stringify(b)},i:${JSON.stringify(i)}};reports=[r];selectedPeriod='';minorityKpi('份额偏离倍数',r)`);
  assert.match(render({TOTAL_EQUITY:100,MINORITY_EQUITY:10},{NETPROFIT:-1,MINORITY_INTEREST:1e8}),/合并亏损，少数股东应占盈利/);
  assert.match(render({TOTAL_EQUITY:100,MINORITY_EQUITY:10},{NETPROFIT:0,MINORITY_INTEREST:0}),/合并净利润为零/);
  assert.match(render({TOTAL_EQUITY:100,MINORITY_EQUITY:0},{NETPROFIT:10,MINORITY_INTEREST:0}),/少数股东权益不大于零/);
  assert.match(render({TOTAL_EQUITY:100,MINORITY_EQUITY:10},{NETPROFIT:10}),/缺少：少数股东损益/);
  assert.match(render({TOTAL_EQUITY:100},{NETPROFIT:10,MINORITY_INTEREST:-1e8}),/-1.00亿/);
  assert.match(render({TOTAL_EQUITY:100},{NETPROFIT:10,MINORITY_INTEREST:-1e8}),/缺少：少数股东权益/);
  assert.match(render({TOTAL_EQUITY:100,MINORITY_EQUITY:10},{NETPROFIT:100,MINORITY_INTEREST:40}),/4.00 倍/);
  assert.match(render({TOTAL_EQUITY:100,MINORITY_EQUITY:10},{NETPROFIT:100,MINORITY_INTEREST:40}),/明显偏高/);
  assert.match(render({TOTAL_EQUITY:100,MINORITY_EQUITY:10},{NETPROFIT:100,MINORITY_INTEREST:0}),/0.00 倍/);
});
test('参考分区边界与白话解读准确，倍数和缺失值清楚显示',()=>{
  assert.equal(run('times(4.18)'), '4.18 倍');
  assert.equal(run('metricAssessment("minority",1.5).label'),'未触发提示线');
  assert.equal(run('metricAssessment("minority",3).label'),'偏高');
  assert.equal(run('metricAssessment("minority",4.18).label'),'明显偏高');
  assert.equal(run('metricAssessment("cash",0.8).label'),'尚未覆盖利润');
  assert.equal(run('metricAssessment("cash",1).label'),'现金金额已覆盖');
  assert.match(run('metricAssessment("cash",-2).text'),/净流出/);
  assert.match(run('metricAssessment("debt",15.12).text'),/每 1 元选定短债对应 15.12 元/);
  assert.equal(run('metricAssessment("debt",null).label'),'暂不可判断');
});
test('图表缺失值不填零，季报独立，负值坐标有限',()=>{
  const chart=run(`annual=[{date:'2025-12-31'},{date:'2024-12-31'},{date:'2023-12-31'}];latest={date:'2026-09-30'};
    trendChart('测试',[{name:'数据',value:r=>({'2023-12-31':2,'2024-12-31':null,'2025-12-31':-2,'2026-09-30':4})[r.date]}],{refs:[1]})`);
  assert.equal((chart.match(/<circle /g)||[]).length,3);
  assert.equal((chart.match(/stroke-width="2.5"/g)||[]).length,0);
  assert.doesNotMatch(chart,/NaN|Infinity/);
  assert.match(chart,/季报，单独展示/);
  assert.match(run(`annual=[{date:'2025-12-31'}];trendChart('无数据',[{name:'数据',value:()=>null}])`),/暂无可绘制/);
});
test('缺失和非法数值不作为零，负利润不触发现金比值',()=>{
  assert.equal(run("number('  ')"),null);
  assert.equal(run('number(false)'),null);
  assert.equal(run('number(0)'),0);
  assert.equal(run('minority({b:{TOTAL_EQUITY:100},i:{NETPROFIT:20}}).ratio'),null);
  assert.equal(run('cash({i:{PARENT_NETPROFIT:-1},c:{NETCASH_OPERATE:20}}).ratio'),null);
  assert.equal(run('debt({b:{MONETARYFUNDS:100,SHORT_LOAN:0,NONCURRENT_LIAB_1YEAR:0}}).coverage'),null);
});
test('偏离倍数公式与营收优先使用营业收入',()=>{
  assert.ok(Math.abs(run('minority({b:{TOTAL_EQUITY:100,MINORITY_EQUITY:10},i:{NETPROFIT:100,MINORITY_NETPROFIT:30}}).ratio')-3)<1e-10);
  assert.equal(run('val({i:{OPERATE_INCOME:10,TOTAL_OPERATE_INCOME:20}},"revenue")'),10);
  assert.equal(run('val({i:{MINORITY_INTEREST:2249717236.09}},"minorityProfit")'),2249717236.09);
});
test('最新三年年报与当年季报单列，修订报表取最新公告',()=>{
  const result=JSON.parse(run(`
    const dates=['2026-09-30','2025-12-31','2024-12-31','2023-12-31','2022-12-31'];
    raw={b:dates.map(REPORT_DATE=>({REPORT_DATE})),i:dates.map(REPORT_DATE=>({REPORT_DATE})),c:[]};merge();
    JSON.stringify({annual:annual.map(x=>x.date),latest:latest.date})`));
  assert.deepEqual(result.annual,['2025-12-31','2024-12-31','2023-12-31']);
  assert.equal(result.latest,'2026-09-30');
  assert.equal(run("buildMap([{REPORT_DATE:'2025-12-31',NOTICE_DATE:'2026-01-01',v:1},{REPORT_DATE:'2025-12-31',NOTICE_DATE:'2026-02-01',v:2}]).get('2025-12-31').v"),2);
});
test('存贷双高、息差倒挂、广义应收与疑问句式疑点清单正确生成且不含乘号',()=>{
  const out=JSON.parse(run(`
    const views={'overview-view':{},'working-view':{},'debt-view':{},'capital-view':{},'cash-view':{}};
    globalThis.document={getElementById:id=>views[id]};
    raw={
      financial:false,
      b:[
        {REPORT_DATE:'2026-09-30',TOTAL_ASSETS:838e8,TOTAL_EQUITY:404e8,MINORITY_EQUITY:35e8,MONETARYFUNDS:132e8,SHORT_LOAN:123e8,NONCURRENT_LIAB_1YEAR:15e8,LONG_LOAN:41e8,ACCOUNTS_RECE:239e8,NOTE_RECE:33e8,FINANCE_RECE:2e8,CONTRACT_ASSET:20e8,INVENTORY:122e8,PREPAYMENT:35e8,PREPAYMENT_YOY:55,TOTAL_OTHER_RECE:8e8},
        {REPORT_DATE:'2025-12-31',TOTAL_ASSETS:723e8,TOTAL_EQUITY:333e8,MINORITY_EQUITY:25e8,MONETARYFUNDS:133e8,SHORT_LOAN:95e8,NONCURRENT_LIAB_1YEAR:27e8,LONG_LOAN:27e8,ACCOUNTS_RECE:173e8,INVENTORY:95e8,PREPAYMENT:25e8}
      ],
      i:[
        {REPORT_DATE:'2026-09-30',OPERATE_INCOME:643e8,OPERATE_INCOME_YOY:29,NETPROFIT:64e8,PARENT_NETPROFIT:61e8,DEDUCT_PARENT_NETPROFIT:60e8,MINORITY_INTEREST:2.3e8,FE_INTEREST_INCOME:1.0e8,FE_INTEREST_EXPENSE:2.2e8,FINANCE_EXPENSE:4.5e8},
        {REPORT_DATE:'2025-12-31',OPERATE_INCOME:600e8,NETPROFIT:28e8,PARENT_NETPROFIT:26e8,MINORITY_INTEREST:2e8}
      ],
      c:[
        {REPORT_DATE:'2026-09-30',NETCASH_OPERATE:8.4e8},
        {REPORT_DATE:'2025-12-31',NETCASH_OPERATE:30e8}
      ],
      governance:{
        capital:{available:true,listedAt:'2003-08-22',dividendCount:24,dividendTotal:33e8,financingCount:8,financingTotal:128e8,ratio:33/128,breakdown:{ipoCount:1,ipoTotal:4e8,seoCount:6,seoTotal:107e8,allotmentCount:0,allotmentTotal:0,cbCount:1,cbTotal:17e8},events:[{date:'2020-12-16',type:'增发 / 定增',amount:50e8,price:12.31,note:'非公开发行'}],recentDividends:[{reportDate:'2025-12-31',exDate:'2026-06-29',plan:'10派2.75元',amount:6.7e8}]},
        notices:{available:true,scannedCount:100,dateRange:{from:'2026-01-01',to:'2026-11-28'},groups:{financeCompany:[{date:'2026-08-27',title:'亨通财务有限公司风险持续评估报告',artCode:'AN202608261828492618'}],spinoff:[{date:'2026-07-21',title:'关于分拆所属子公司至科创板上市进展公告',artCode:'AN202607201827147230'}],refinancing:[],relatedParty:[],pledge:[]}}
      }
    };
    merge();overview();cashPage();workingPage();debtPage();capitalPage();
    const dd=debtDetail(currently()),wx=workingExtra(currently()),qs=diagnosticQuestions(currently());
    JSON.stringify({twinHigh:dd.twinHigh,rateInverted:dd.rateInverted,interestDebt:dd.interestDebt,broadAr:wx.broadAr,interimArAlert:wx.interimArAlert,prepayAlert:wx.prepayAlert,qCount:qs.length,overview:views['overview-view'].innerHTML,debt:views['debt-view'].innerHTML,working:views['working-view'].innerHTML,capital:views['capital-view'].innerHTML})
  `));
  assert.equal(out.twinHigh,true);
  assert.equal(out.rateInverted,true);
  assert.equal(out.interestDebt,179e8);
  assert.equal(out.broadAr,294e8);
  assert.equal(out.interimArAlert,true);
  assert.equal(out.prepayAlert,true);
  assert.ok(out.qCount>=6);
  assert.doesNotMatch(out.overview,/×/);
  assert.match(out.overview,/待核查疑点清单/);
  assert.match(out.overview,/有息负债/);
  assert.match(out.overview,/分拆上市/);
  assert.match(out.debt,/存贷双高/);
  assert.match(out.debt,/存贷息差倒挂/);
  assert.match(out.working,/广义应收合计/);
  assert.match(out.working,/294\.00亿/);
  assert.match(out.capital,/派现募资对比/);
  assert.match(out.capital,/亨通财务有限公司风险持续评估报告/);
  assert.match(out.capital,/<svg /);
});
test('无短债与无少数股东识别、自由现金流/收现比/毛利率/商誉/在建工程与整洁图表刻度准确',()=>{
  const res=JSON.parse(run(`
    const views={'overview-view':{},'cash-view':{},'working-view':{},'debt-view':{},'minority-view':{}};
    globalThis.document={getElementById:id=>views[id]};
    raw={
      financial:false,
      b:[
        {REPORT_DATE:'2026-09-30',TOTAL_ASSETS:1000e8,TOTAL_LIABILITIES:200e8,TOTAL_EQUITY:800e8,TOTAL_PARENT_EQUITY:800e8,MINORITY_EQUITY:0,MONETARYFUNDS:300e8,TRADE_FINASSET_NOTFVTPL:50e8,SHORT_LOAN:null,NONCURRENT_LIAB_1YEAR:null,ACCOUNTS_RECE:20e8,INVENTORY:30e8,GOODWILL:260e8,CIP:160e8,FIXED_ASSET:200e8},
        {REPORT_DATE:'2025-12-31',TOTAL_ASSETS:900e8,TOTAL_LIABILITIES:180e8,TOTAL_EQUITY:720e8,TOTAL_PARENT_EQUITY:720e8,MINORITY_EQUITY:0,MONETARYFUNDS:260e8,SHORT_LOAN:null,NONCURRENT_LIAB_1YEAR:null,ACCOUNTS_RECE:18e8,INVENTORY:28e8}
      ],
      i:[
        {REPORT_DATE:'2026-09-30',OPERATE_INCOME:400e8,OPERATE_COST:240e8,NETPROFIT:100e8,PARENT_NETPROFIT:100e8,DEDUCT_PARENT_NETPROFIT:45e8,MINORITY_INTEREST:0},
        {REPORT_DATE:'2025-12-31',OPERATE_INCOME:380e8,OPERATE_COST:228e8,NETPROFIT:90e8,PARENT_NETPROFIT:90e8,DEDUCT_PARENT_NETPROFIT:85e8,MINORITY_INTEREST:0}
      ],
      c:[
        {REPORT_DATE:'2026-09-30',NETCASH_OPERATE:120e8,SALES_SERVICES:300e8,CONSTRUCT_LONG_ASSET:30e8},
        {REPORT_DATE:'2025-12-31',NETCASH_OPERATE:110e8,SALES_SERVICES:390e8,CONSTRUCT_LONG_ASSET:20e8}
      ]
    };
    merge();overview();minorityPage();cashPage();workingPage();debtPage();
    const d=debt(currently()),cq=cashQuality(currently()),aq=assetQuality(currently()),scale=niceScale(0,30.6,4);
    JSON.stringify({zeroDebt:d.zeroDebt,fcf:cq.fcf,salesCashRatio:cq.salesCashRatio,grossMargin:cq.grossMargin,deductAlert:cq.deductAlert,goodwillLevel:aq.goodwillLevel,cipAlert:aq.cipAlert,broadCash:aq.broadCash,ticks:scale.ticks,overview:views['overview-view'].innerHTML,debt:views['debt-view'].innerHTML,working:views['working-view'].innerHTML,cash:views['cash-view'].innerHTML})
  `));
  assert.equal(res.zeroDebt,true);
  assert.equal(res.fcf,90e8);
  assert.equal(res.salesCashRatio,0.75);
  assert.equal(res.grossMargin,0.4);
  assert.equal(res.deductAlert,true);
  assert.equal(res.goodwillLevel,'bad');
  assert.equal(res.cipAlert,true);
  assert.equal(res.broadCash,350e8);
  assert.ok(res.ticks.every(t=>Number.isInteger(t)));
  assert.match(res.overview,/无短债/);
  assert.match(res.overview,/无少数股东/);
  assert.match(res.overview,/商誉/);
  assert.match(res.overview,/在建工程/);
  assert.match(res.overview,/非经常性损益/);
  assert.match(res.overview,/收到的现金/);
  assert.doesNotMatch(res.overview,/×/);
  assert.match(res.debt,/广义类现金/);
  assert.match(res.working,/资产潜亏排查/);
  assert.match(res.cash,/自由现金流/);
});
