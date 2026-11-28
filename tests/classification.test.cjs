const {test}=require('node:test');
const assert=require('node:assert/strict');
const {classify}=require('../src/classification.js');
function fixture(){return {b:['2026-09-30','2025-12-31','2024-12-31'].map(REPORT_DATE=>({REPORT_DATE,TOTAL_EQUITY:100,MINORITY_EQUITY:10,MONETARYFUNDS:100,SHORT_LOAN:10,NONCURRENT_LIAB_1YEAR:10,ACCOUNTS_RECE:10,INVENTORY:10})),i:['2026-09-30','2025-12-31','2024-12-31'].map(REPORT_DATE=>({REPORT_DATE,NETPROFIT:100,MINORITY_INTEREST:10,PARENT_NETPROFIT:90,OPERATE_INCOME:100})),c:[{REPORT_DATE:'2026-09-30',NETCASH_OPERATE:100}]};}
test('三类标签、阈值边界和重点线索优先',()=>{
  const d=fixture();assert.equal(classify(d).label,'推荐');
  d.i[0].MINORITY_INTEREST=15;assert.equal(classify(d).level,1);
  d.i[0].MINORITY_INTEREST=30;assert.equal(classify(d).label,'保留意见');
  d.i[0].MINORITY_INTEREST=31;assert.equal(classify(d).label,'不推荐');
  d.i[0].MINORITY_INTEREST=10;d.c[0].NETCASH_OPERATE=72;assert.equal(classify(d).level,1);
  d.c[0].NETCASH_OPERATE=71;assert.equal(classify(d).level,2);
  d.c[0].NETCASH_OPERATE=-1;assert.equal(classify(d).level,3);
});
test('数据缺失和金融企业保留意见，已知重点线索不被缺失项掩盖',()=>{
  const d=fixture();d.c=[];assert.equal(classify(d).level,2);assert.ok(classify(d).missing.length);
  d.i[0].MINORITY_INTEREST=40;assert.equal(classify(d).level,3);
  const f=fixture();f.financial=true;assert.equal(classify(f).level,2);
  assert.equal(classify({}).level,2);
  f.i[0].PARENT_NETPROFIT=-1;assert.match(classify(f).missing.join('；'),/归母利润不为正/);
});
test('季度不用于经营占款增速，年报线索和来源日期明确',()=>{
  const d=fixture();d.b[0].ACCOUNTS_RECE=1000;assert.equal(classify(d).level,1);
  d.b[1].ACCOUNTS_RECE=20;const r=classify(d);assert.equal(r.level,2);assert.equal(r.period,'2026-09-30');assert.equal(r.workingPeriod,'2025-12-31');assert.match(r.reasons.join('；'),/2025 年报应收/);
});
test('重复公告选新版，缺失短债不按零处理，旧缓存直接可分类',()=>{
  const d=fixture();d.b[0].SHORT_LOAN=null;assert.equal(classify(d).level,2);
  const newer={...d.i[0],NOTICE_DATE:'2026-11-01',MINORITY_INTEREST:40};d.i.push(newer);assert.equal(classify(d).level,3);
});
test('存贷双高、季报应收激增、预付异常与低派现募资比精准触发且不误杀低息杠杆',()=>{
  const d=fixture();
  d.b.forEach(r=>{r.TOTAL_ASSETS=800;r.MONETARYFUNDS=130;r.SHORT_LOAN=120;r.NONCURRENT_LIAB_1YEAR=15;r.LONG_LOAN=40;});
  const twin=classify(d);
  assert.equal(twin.level,2);
  assert.match(twin.reasons.join('；'),/存贷双高/);

  const catl=fixture();
  catl.b.forEach(r=>{r.TOTAL_ASSETS=1000;r.MONETARYFUNDS=310;r.SHORT_LOAN=50;r.NONCURRENT_LIAB_1YEAR=20;r.LONG_LOAN=85;});
  assert.equal(classify(catl).level,1);

  const arJump=fixture();
  arJump.b.forEach(r=>{r.TOTAL_ASSETS=1000;r.MONETARYFUNDS=100;r.SHORT_LOAN=10;r.NONCURRENT_LIAB_1YEAR=10;r.ACCOUNTS_RECE=170;});
  arJump.b[0].ACCOUNTS_RECE=240;
  arJump.i[0].PARENT_NETPROFIT=90;
  const arRes=classify(arJump);
  assert.equal(arRes.level,2);
  assert.match(arRes.reasons.join('；'),/本期应收较上年末增/);

  const prepay=fixture();
  prepay.b.forEach(r=>{r.TOTAL_ASSETS=1000;r.PREPAYMENT=40;});
  prepay.b[0].PREPAYMENT_YOY=60;prepay.i[0].OPERATE_INCOME_YOY=20;
  const prepayRes=classify(prepay);
  assert.equal(prepayRes.level,2);
  assert.match(prepayRes.reasons.join('；'),/预付款项同比大增/);

  const capLow=fixture();
  capLow.governance={capital:{available:true,listedAt:'2003-08-22',financingCount:8,financingTotal:128e8,dividendTotal:33e8,ratio:33/128}};
  const capRes=classify(capLow);
  assert.equal(capRes.level,2);
  assert.match(capRes.reasons.join('；'),/派现募资比/);
});
test('无短债蓝筹与无少数股东纯母公司不误报缺失，低基数存货不误报，商誉/在建/扣非/收现比准确触发',()=>{
  const moutai=fixture();
  moutai.b.forEach(r=>{r.TOTAL_LIABILITIES=500;r.TOTAL_ASSETS=2000;r.MONETARYFUNDS=500;r.SHORT_LOAN=null;r.NONCURRENT_LIAB_1YEAR=1;});
  assert.equal(classify(moutai).level,1);
  assert.deepEqual(classify(moutai).missing,[]);

  const zeroDebt=fixture();
  zeroDebt.b.forEach(r=>{r.TOTAL_LIABILITIES=500;r.TOTAL_ASSETS=2000;r.MONETARYFUNDS=500;r.SHORT_LOAN=null;r.NONCURRENT_LIAB_1YEAR=null;});
  assert.equal(classify(zeroDebt).level,1);

  const pureParent=fixture();
  pureParent.b.forEach(r=>{r.TOTAL_PARENT_EQUITY=100;r.MINORITY_EQUITY=0;});
  pureParent.i.forEach(r=>{r.MINORITY_INTEREST=0;});
  assert.equal(classify(pureParent).level,1);

  const utility=fixture();
  utility.b[1].INVENTORY=2;utility.b[2].INVENTORY=1;utility.b.forEach(r=>{r.TOTAL_ASSETS=1000;});
  assert.equal(classify(utility).level,1);

  const gw=fixture();
  gw.b[0].GOODWILL=35;
  const gwRes=classify(gw);
  assert.equal(gwRes.level,3);
  assert.match(gwRes.reasons.join('；'),/商誉占净资产/);

  const cip=fixture();
  cip.b[0].TOTAL_ASSETS=1000;cip.b[0].CIP=180;
  assert.match(classify(cip).reasons.join('；'),/在建工程/);

  const nonRec=fixture();
  nonRec.i[0].DEDUCT_PARENT_NETPROFIT=30;
  assert.match(classify(nonRec).reasons.join('；'),/扣非归母净利/);

  const lowCollect=fixture();
  lowCollect.c[0].SALES_SERVICES=65;
  assert.match(classify(lowCollect).reasons.join('；'),/销售收现比/);
});
module.exports={fixture};
