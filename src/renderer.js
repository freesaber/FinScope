
'use strict';
const $=id=>document.getElementById(id), E=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let raw=null, reports=[], latest=null, annual=[], chosen={}, selectedPeriod='', activeTab='overview';

const RADAR_META=[
  {key:'financeCompany',title:'财务公司与资金归集',urgentWhenTwinHigh:true,hint:'核查在集团财务公司的存款占比、是否逼近协议上限，以及是否伴随高额有息借款与低存款收益。'},
  {key:'spinoff',title:'子公司分拆上市',urgent:true,hint:'核查被分拆子公司是否为核心盈利资产，以及控股股东/董监高及关联方持股是否逼近 10% 监管红线。'},
  {key:'refinancing',title:'再融资 / 定增预案',hint:'核查募资必要性、实控人及关联方认购比例，并对照融资年度预付款项与关联交易是否同步激增。'},
  {key:'relatedParty',title:'关联交易与担保',hint:'核查日常关联交易是否持续追加、定价公允性及对外担保规模变化。'},
  {key:'pledge',title:'控股股东股权质押',hint:'核查控股股东累计质押比例及资金链压力。'}
];

function number(v){if(v===null||v===undefined||v==='--'||(typeof v==='string'&&!v.trim())||typeof v==='boolean')return null;const n=Number(v);return Number.isFinite(n)?n:null}
function hasField(r,k){const d=F[k],source=r?.[d.sheet];return Boolean(source&&((chosen[k]&&Object.hasOwn(source,chosen[k]))||d.names.some(n=>Object.hasOwn(source,n))));}
function field(r,k){const d=F[k],source=r?.[d.sheet];if(!source)return null;const keys=Object.keys(source);return (chosen[k]&&keys.includes(chosen[k])?chosen[k]:d.names.find(n=>keys.includes(n)))||null}
function val(r,k){const key=field(r,k);return key?number(r[F[k].sheet]?.[key]):null}
function div(a,b){return a!==null&&b!==null&&b!==0? a/b :null}
function fmt(n,d=2){return n===null||!Number.isFinite(n)?'—':n.toFixed(d)}
function billion(n){return n===null?'—':fmt(n/1e8)+'亿'}
function signedBillion(n){return n===null?'—':`${n>0?'+':''}${fmt(n/1e8)}亿`}
function pct(n){return n===null?'—':fmt(n*100)+'%'}
function signedPct(n){return n===null?'—':`${n>0?'+':''}${fmt(n*100)}%`}
function times(n){return n===null?'—':fmt(n)+' 倍'}
function change(n,base){return base>0&&n!==null?div(n-base,base):null}
function periodName(d){return !d?'—':d.slice(0,4)+({'12-31':' 年报','09-30':' 三季报','06-30':' 中报','03-31':' 一季报'}[d.slice(5)]||' 报告')}
function codeOf(str){const match=String(str).trim().toUpperCase().match(/^(\d{6})(?:\.(SH|SZ|BJ))?$/);if(!match)return null;return {code:match[1],secu:match[1]+'.'+(match[2]||(/^[56]/.test(match[1])?'SH':/^(?:[48]|92)/.test(match[1])?'BJ':'SZ'))}}
function buildMap(rows){const m=new Map();for(const r of rows||[]){let date=String(r.REPORT_DATE||r.REPORTDATE||'').slice(0,10).replaceAll('/','-');if(!/^\d{4}-\d\d-\d\d$/.test(date))continue;let old=m.get(date);if(!old||String(r.NOTICE_DATE||r.UPDATE_DATE||'')>String(old.NOTICE_DATE||old.UPDATE_DATE||''))m.set(date,r)}return m}
function merge(){const bm=buildMap(raw.b),im=buildMap(raw.i),cm=buildMap(raw.c),dates=[...new Set([...bm.keys(),...im.keys(),...cm.keys()])].sort().reverse();reports=dates.filter(d=>bm.has(d)&&im.has(d)).map(d=>({date:d,b:bm.get(d),i:im.get(d),c:cm.get(d)||null}));annual=reports.filter(r=>r.date.endsWith('-12-31')).slice(0,3);latest=reports.find(r=>!r.date.endsWith('-12-31')&&Number(r.date.slice(0,4))>Number(annual[0]?.date.slice(0,4)||0))||null;selectedPeriod=latest?.date||annual[0]?.date||''}
function priorYearEnd(r){
  if(!r)return null;
  if(r.date.endsWith('-12-31'))return annual.find(x=>Number(x.date.slice(0,4))===Number(r.date.slice(0,4))-1)||null;
  return annual.find(x=>x.date<r.date)||null;
}
function isNoMinority(r){
  const e=val(r,'minorityEquity'),t=val(r,'equity'),pe=val(r,'parentEquity'),mp=val(r,'minorityProfit');
  return t>0&&pe!==null&&Math.abs(t-pe)<1&&(e===null||e===0)&&(mp===null||mp===0);
}
function minority(r){const e=val(r,'minorityEquity'),t=val(r,'equity'),mp=val(r,'minorityProfit'),p=val(r,'profit');const er=e!==null&&e>=0&&t>0?div(e,t):null,pr=mp!==null&&mp>=0&&p>0?div(mp,p):null;return {er,pr,ratio:er>0&&pr!==null?pr/er:null,noMinority:isNoMinority(r)}}
function minorityUnavailable(r){
  if(isNoMinority(r))return {tone:'good',label:'无少数股东',text:'归母权益等于所有者权益合计，利润全额归属母公司股东，不存在少数股东分流。'};
  const keys=['minorityEquity','equity','minorityProfit','profit'];
  const missing=keys.filter(k=>val(r,k)===null);
  if(missing.length)return {tone:'neutral',label:'数据缺失',text:`缺少：${missing.map(k=>F[k].label).join('、')}。已有金额仍展示；不参与偏离倍数评级。`};
  const mp=val(r,'minorityProfit'),p=val(r,'profit');
  const reasons=[];
  if(p<0)reasons.push(mp>0?'合并亏损，少数股东应占盈利':mp<0?'合并亏损，少数股东应占亏损':'合并亏损，少数股东损益为零');
  else if(mp<0)reasons.push(p>0?'合并盈利，少数股东应占亏损':'少数股东应占亏损');
  if(p===0)reasons.push('合并净利润为零');
  if(val(r,'minorityEquity')<=0)reasons.push('少数股东权益不大于零');
  if(val(r,'equity')<=0)reasons.push('所有者权益合计不大于零');
  return {tone:'neutral',label:mp<0?'少数股东应占亏损':'偏离倍数不适用',text:`${reasons.join('；')}。保留原始损益金额，不参与偏离倍数评级。负值表示会计上归属于少数股东的亏损，不代表实际现金支付。`};
}
function minorityKpi(name,r){
  const m=minority(r);
  if(m.ratio!==null)return kpi(name,times(m.ratio),'利润份额 ÷ 权益份额');
  const a=minorityUnavailable(r);
  if(m.noMinority)return kpi(name,'无少数股东','利润 100% 归属母公司',`<div class="metric-guide" data-tone="good"><span class="signal good">${E(a.label)}</span><p class="metric-meaning">${E(a.text)}</p></div>`);
  return kpi('少数股东损益',billion(val(r,'minorityProfit')),'原始损益金额 · 负值为应占亏损',`<div class="metric-guide" data-tone="${a.tone}"><span class="signal ${a.tone}">${E(a.label)}</span><p class="metric-meaning">${E(a.text)}</p></div>`);
}
function cash(r){const p=val(r,'parentProfit'),o=val(r,'ocf');return {o,p,ratio:p>0&&o!==null?o/p:null}}
function cashQuality(r){
  const c=cash(r),rev=val(r,'revenue'),cost=val(r,'operateCost'),salesCash=val(r,'salesCash'),capex=val(r,'capex'),deduct=val(r,'deductProfit');
  const salesCashRatio=rev>0&&salesCash!==null?salesCash/rev:null;
  const fcf=c.o!==null&&capex!==null?c.o-capex:null;
  const grossMargin=rev>0&&cost!==null?(rev-cost)/rev:null;
  const deductShare=c.p>0&&deduct!==null?deduct/c.p:null;
  const deductAlert=c.p>0&&deduct!==null&&(deduct<=0||deductShare<0.6);
  const salesCashAlert=!raw?.financial&&salesCashRatio!==null&&salesCashRatio<0.8;
  return {...c,rev,cost,salesCash,salesCashRatio,capex,fcf,grossMargin,deduct,deductShare,deductAlert,salesCashAlert};
}
function working(r){const ar=val(r,'receivable'),iv=val(r,'inventory'),rev=val(r,'revenue');return {ar,iv,rev,arRatio:rev>0&&ar!==null?ar/rev:null,invRatio:rev>0&&iv!==null?iv/rev:null}}
function assetQuality(r){
  const assets=val(r,'assets'),equity=val(r,'equity'),goodwill=val(r,'goodwill'),cip=val(r,'cip'),fixedAsset=val(r,'fixedAsset'),money=val(r,'monetary'),tradingAssets=val(r,'tradingAssets');
  const goodwillRatio=equity>0&&goodwill!==null&&goodwill>0?goodwill/equity:null;
  const cipAssetsRatio=assets>0&&cip!==null&&cip>0?cip/assets:null;
  const cipToFixed=fixedAsset>0&&cip!==null&&cip>0?cip/fixedAsset:null;
  const broadCash=money!==null?money+(tradingAssets>0?tradingAssets:0):null;
  const goodwillLevel=goodwillRatio!==null?(goodwillRatio>=0.3?'bad':goodwillRatio>=0.2?'watch':''):'';
  const cipAlert=cipAssetsRatio!==null&&cipAssetsRatio>=0.15;
  return {goodwill,goodwillRatio,goodwillLevel,cip,fixedAsset,cipAssetsRatio,cipToFixed,cipAlert,tradingAssets,broadCash};
}
function isMaterialWorkingItem(r,key){
  const v=val(r,key),rev=val(r,'revenue'),assets=val(r,'assets');
  if(v===null||v<=0)return false;
  return (rev>0&&v/rev>=0.05)||(assets>0&&v/assets>=0.03);
}
function workingExtra(r){
  const w=working(r),assets=val(r,'assets'),parent=val(r,'parentProfit');
  const noteRec=val(r,'noteReceivable'),finRec=val(r,'financeReceivable'),contractAsset=val(r,'contractAsset');
  const prepay=val(r,'prepayment'),otherRec=val(r,'otherReceivable');
  const broadAr=w.ar===null?null:w.ar+(noteRec>0?noteRec:0)+(finRec>0?finRec:0)+(contractAsset>0?contractAsset:0);
  const base=priorYearEnd(r);
  const baseAr=base?val(base,'receivable'):null,baseIv=base?val(base,'inventory'):null,basePrepay=base?val(base,'prepayment'):null;
  const arDelta=w.ar!==null&&baseAr!==null?w.ar-baseAr:null;
  const invDelta=w.iv!==null&&baseIv!==null?w.iv-baseIv:null;
  const prepayDelta=prepay!==null&&basePrepay!==null?prepay-basePrepay:null;
  const arJump=baseAr>0&&w.ar!==null?(w.ar-baseAr)/baseAr:null;
  const invJump=baseIv>0&&w.iv!==null?(w.iv-baseIv)/baseIv:null;
  const prepayJump=basePrepay>0&&prepay!==null?(prepay-basePrepay)/basePrepay:null;
  const isAnnual=Boolean(r?.date?.endsWith('-12-31'));
  const yoyOf=(calc,sheet,rawKey)=>{
    if(isAnnual)return calc;
    const n=number(r?.[sheet]?.[rawKey]);
    return n===null?null:n/100;
  };
  const revYoy=yoyOf(base?change(w.rev,val(base,'revenue')):null,'i','OPERATE_INCOME_YOY');
  const arYoy=yoyOf(arJump,'b','ACCOUNTS_RECE_YOY');
  const invYoy=yoyOf(invJump,'b','INVENTORY_YOY');
  const prepayYoy=yoyOf(prepayJump,'b','PREPAYMENT_YOY');
  const prepayRatio=assets>0&&prepay!==null?prepay/assets:null;
  const otherRecRatio=assets>0&&otherRec!==null?otherRec/assets:null;
  const arAssetsRatio=assets>0&&w.ar!==null?w.ar/assets:null;
  const arDeltaToProfit=parent>0&&arDelta!==null?arDelta/parent:null;
  const prepayAlert=prepayRatio!==null&&prepayRatio>=0.03&&prepayYoy!==null&&prepayYoy>=0.5&&(revYoy===null||prepayYoy-revYoy>=0.2);
  const interimArAlert=!isAnnual&&arAssetsRatio!==null&&arAssetsRatio>=0.15&&arJump!==null&&arJump>=0.25&&arDeltaToProfit!==null&&arDeltaToProfit>=0.5;
  return {
    ...w,assets,noteRec,finRec,contractAsset,broadAr,prepay,otherRec,
    prepayRatio,otherRecRatio,arAssetsRatio,
    baseDate:base?.date||null,arDelta,arJump,invDelta,invJump,prepayDelta,prepayJump,arDeltaToProfit,
    revYoy,arYoy,invYoy,prepayYoy,prepayAlert,interimArAlert
  };
}
function debt(r){
  const m=val(r,'monetary'),rawS=val(r,'shortDebt'),rawDue=val(r,'currentLongDebt'),liab=val(r,'liabilities');
  const sheetComplete=liab!==null&&(hasField(r,'shortDebt')||hasField(r,'currentLongDebt'));
  let s=rawS,due=rawDue,sum=null,known=false;
  if(rawS!==null&&rawDue!==null&&rawS>=0&&rawDue>=0){sum=rawS+rawDue;known=true;}
  else if(sheetComplete&&(rawS===null||rawS>=0)&&(rawDue===null||rawDue>=0)){s=rawS??0;due=rawDue??0;sum=s+due;known=true;}
  const zeroDebt=known&&sum===0&&m!==null&&m>=0;
  return {m,s,due,sum,known,zeroDebt,coverage:m!==null&&m>=0&&known&&sum>0?m/sum:null};
}
function debtKpi(name,r){
  if(raw?.financial)return kpi(name,'—','金融企业不适用短债初筛');
  const d=debt(r);
  if(d.zeroDebt)return kpi(name,'无短债','短期借款与一年内到期均归零',`<div class="metric-guide" data-tone="good"><span class="signal good">无选定短债</span><p class="metric-meaning">本期无短期借款及一年内到期非流动负债，账面货币资金 ${billion(d.m)}。</p><div class="reference"><b>怎么看这个数</b><p>无选定短债不视为缺失；仍建议核查长期借款、应付票据及受限资金。</p></div></div>`);
  return kpi(name,times(d.coverage),'货币资金 ÷ 选定短债');
}
function debtDetail(r){
  const d=debt(r),longDebt=val(r,'longDebt'),bonds=val(r,'bonds'),shortBonds=val(r,'shortBonds'),assets=val(r,'assets');
  const interestDebt=d.known?d.sum+(longDebt>0?longDebt:0)+(bonds>0?bonds:0)+(shortBonds>0?shortBonds:0):null;
  const cashToAssets=assets>0&&d.m!==null?d.m/assets:null;
  const ibdToAssets=assets>0&&interestDebt!==null?interestDebt/assets:null;
  const ibdToCash=d.m>0&&interestDebt!==null?interestDebt/d.m:null;
  const twinHigh=cashToAssets!==null&&ibdToAssets!==null&&ibdToCash!==null&&cashToAssets>=0.15&&ibdToAssets>=0.15&&ibdToCash>=0.8;
  const intInc=val(r,'interestIncome'),intExp=val(r,'interestExpense'),finExp=val(r,'financeExpense');
  const depositYield=d.m>=1e8&&intInc!==null&&intInc>=0?intInc/d.m:null;
  const debtRate=interestDebt>=1e8&&ibdToAssets!==null&&ibdToAssets>=0.05&&intExp!==null&&intExp>=0?intExp/interestDebt:null;
  const rateInverted=depositYield!==null&&debtRate!==null&&debtRate>depositYield*1.3&&(debtRate-depositYield)>=0.003;
  const tradingAssets=val(r,'tradingAssets'),broadCash=d.m!==null?d.m+(tradingAssets>0?tradingAssets:0):null;
  const broadCoverage=broadCash!==null&&d.sum>0?broadCash/d.sum:null;
  const ocf=val(r,'ocf'),ocfToIbd=interestDebt>0&&ocf!==null?ocf/interestDebt:null;
  const base=priorYearEnd(r);
  let baseIbd=null;
  if(base){
    const bd=debt(base),bl=val(base,'longDebt'),bb=val(base,'bonds'),bsb=val(base,'shortBonds');
    if(bd.known)baseIbd=bd.sum+(bl>0?bl:0)+(bb>0?bb:0)+(bsb>0?bsb:0);
  }
  const ibdDelta=interestDebt!==null&&baseIbd!==null?interestDebt-baseIbd:null;
  const ibdJump=baseIbd>0&&interestDebt!==null?(interestDebt-baseIbd)/baseIbd:null;
  const debtSurge=!r?.date?.endsWith('-12-31')&&ibdJump!==null&&ibdJump>=0.2&&ibdDelta!==null&&ibdDelta>=5e8;
  return {
    ...d,longDebt,bonds,shortBonds,interestDebt,assets,
    cashToAssets,ibdToAssets,ibdToCash,twinHigh,
    intInc,intExp,finExp,depositYield,debtRate,rateInverted,
    tradingAssets,broadCash,broadCoverage,ocfToIbd,
    baseDate:base?.date||null,ibdDelta,ibdJump,debtSurge
  };
}
function capitalAssessment(cap){
  if(!cap?.available||cap.ratio===null)return {tone:'neutral',label:'暂不可判断',text:'缺少累计股权募资基数或分红数据。'};
  if(cap.ratio<0.3&&cap.financingCount>=2&&cap.financingTotal>=5e8)return {tone:'bad',label:'重融资轻回报',text:`累计现金分红仅为累计募资的 ${pct(cap.ratio)}，长期向市场净融资特征明显。`};
  if(cap.ratio<0.5)return {tone:'watch',label:'派现回报偏低',text:`累计现金分红约为累计募资的 ${pct(cap.ratio)}，建议结合募投项目效益核查。`};
  if(cap.ratio<1)return {tone:'watch',label:'回馈尚未覆盖募资',text:`累计分红已达募资额的 ${pct(cap.ratio)}，逐步接近平衡。`};
  return {tone:'good',label:'累计分红高于募资',text:`上市以来累计现金分红已达到累计募资的 ${pct(cap.ratio)}。`};
}
function diagnosticQuestions(r){
  const m=minority(r),c=cash(r),cq=cashQuality(r),w=working(r),wx=raw?.financial?null:workingExtra(r),aq=raw?.financial?null:assetQuality(r),dd=raw?.financial?null:debtDetail(r);
  const gov=raw?.governance,cap=gov?.capital,groups=gov?.notices?.groups||{};
  const items=[];
  if(m.ratio!==null&&m.ratio>1.5){
    items.push({
      title:'少数股东为何分走了远高于出资份额的利润？',
      badge:m.ratio>3?'重点核查':'需要关注',
      level:m.ratio>3?'bad':'watch',
      evidence:`本期少数股东利润份额为 ${pct(m.pr)}，权益份额为 ${pct(m.er)}，偏离倍数达 ${times(m.ratio)}。`,
      verify:'核查高盈利子公司股权结构、是否由关联方共同持股，以及是否存在优先分红或回购承诺。',
      tab:'minority'
    });
  }
  if(c.ratio!==null&&c.ratio<0.8){
    const arHint=wx?.arDelta>0?`；同期应收账款变动 ${signedBillion(wx.arDelta)}`:'';
    items.push({
      title:c.ratio<0?'利润表盈利，为何经营活动现金流反而净流出？':'净利润增长，为何没有同步变成经营现金？',
      badge:c.ratio<0?'重点核查':'需要关注',
      level:c.ratio<0?'bad':'watch',
      evidence:`本期归母净利润 ${billion(c.p)}，经营现金流净额 ${billion(c.o)}，现金兑现比仅 ${times(c.ratio)}${arHint}。`,
      verify:'联动核查销售收现比、应收账款回款周期与存货备货，区分季节性扩张与纸面利润。',
      tab:'cash'
    });
  }
  if(cq.deductAlert){
    items.push({
      title:'盈利是否高度依赖非经常性损益而非主营业务？',
      badge:cq.deduct<=0?'重点核查':'需要关注',
      level:cq.deduct<=0?'bad':'watch',
      evidence:`本期归母净利润 ${billion(cq.p)}，但扣非归母净利润仅 ${billion(cq.deduct)}（占归母净利 ${pct(cq.deductShare)}）。`,
      verify:'核查政府补助、资产处置收益、公允价值变动或投资收益是否占主要利润来源。',
      tab:'cash'
    });
  }
  if(cq.salesCashAlert){
    items.push({
      title:'销售商品收到的现金为何明显低于确认的营业收入？',
      badge:'需要关注',level:'watch',
      evidence:`本期营业收入 ${billion(cq.rev)}，销售商品提供劳务收到现金 ${billion(cq.salesCash)}，收现比仅 ${pct(cq.salesCashRatio)}（低于 80%）。`,
      verify:'含增值税口径下正常收现比常接近或高于 100%，偏低时应重点排查赊销放宽、票据贴现或收入提前确认。',
      tab:'cash'
    });
  }
  const prev=annual.find(x=>x.date!==r.date&&Number(x.date.slice(0,4))===Number(r.date.slice(0,4))-1);
  if(!raw?.financial&&prev&&r.date.endsWith('-12-31')){
    const old=working(prev);
    const arGrowth=change(w.ar,old.ar),revGrowth=change(w.rev,old.rev),invGrowth=change(w.iv,old.iv);
    if(arGrowth!==null&&revGrowth!==null&&arGrowth-revGrowth>0.2&&isMaterialWorkingItem(r,'receivable')){
      items.push({
        title:'应收账款为何明显跑赢营收增速？',
        badge:'需要关注',level:'watch',
        evidence:`本期应收账款同比 ${signedPct(arGrowth)}，显著高于营业收入同比 ${signedPct(revGrowth)}（剪刀差 ${fmt((arGrowth-revGrowth)*100,1)} 个百分点）。`,
        verify:'核查前五大客户回款、信用账期是否放宽以及长账龄应收账款坏账计提比例。',
        tab:'working'
      });
    }
    if(invGrowth!==null&&revGrowth!==null&&invGrowth-revGrowth>0.2&&isMaterialWorkingItem(r,'inventory')){
      items.push({
        title:'存货规模为何显著快于营收增长？',
        badge:'需要关注',level:'watch',
        evidence:`本期存货同比 ${signedPct(invGrowth)}，高于营业收入同比 ${signedPct(revGrowth)}（剪刀差 ${fmt((invGrowth-revGrowth)*100,1)} 个百分点）。`,
        verify:'区分在手订单主动备货与滞销积压，核查存货跌价准备计提是否充分。',
        tab:'working'
      });
    }
  }
  if(!raw?.financial&&wx?.interimArAlert){
    items.push({
      title:'应收账款年内激增：赚的利润是否大比例挂在客户欠条上？',
      badge:'需要关注',level:'watch',
      evidence:`期末应收账款 ${billion(wx.ar)}（占总资产 ${pct(wx.arAssetsRatio)}），较 ${periodName(wx.baseDate)} 净增 ${signedBillion(wx.arDelta)}（${signedPct(wx.arJump)}），增量相当于当期归母净利润的 ${pct(wx.arDeltaToProfit)}。`,
      verify:'重点查阅中报/季报应收账款前五名欠款方、账龄分布与期后回款情况。',
      tab:'working'
    });
  }
  if(!raw?.financial&&wx?.prepayAlert){
    items.push({
      title:'预付款项为何逆势大增，是否存在资金借预付流向关联方？',
      badge:'需要关注',level:'watch',
      evidence:`期末预付款项达 ${billion(wx.prepay)}（占总资产 ${pct(wx.prepayRatio)}），同比大增 ${signedPct(wx.prepayYoy)}${wx.revYoy!==null?`，高于同期营收增速 ${signedPct(wx.revYoy)}`:''}。`,
      verify:'核查预付对象集中度、是否流向关联方或非主业方，并对照同期是否有定增/再融资资金进出。',
      tab:'working'
    });
  }
  if(!raw?.financial&&aq?.goodwillLevel){
    items.push({
      title:'高额商誉压顶：并购标的业绩若不及预期是否触发减值冲击？',
      badge:aq.goodwillLevel==='bad'?'重点核查':'需要关注',
      level:aq.goodwillLevel,
      evidence:`期末商誉达 ${billion(aq.goodwill)}，占所有者权益合计 ${pct(aq.goodwillRatio)}。`,
      verify:'核查高溢价并购标的的业绩承诺完成度、商誉减值测试假设（折现率/增长率）与历史计提记录。',
      tab:'working'
    });
  }
  if(!raw?.financial&&aq?.cipAlert){
    items.push({
      title:'在建工程占总资产偏高：是否存在延迟转固或大额资本化支出？',
      badge:'需要关注',level:'watch',
      evidence:`期末在建工程 ${billion(aq.cip)}，占总资产 ${pct(aq.cipAssetsRatio)}${aq.cipToFixed!==null?`（相当于固定资产的 ${pct(aq.cipToFixed)}）`:''}。`,
      verify:'核查重大在建项目完工进度与预算超支情况，警惕长期不转固逃避折旧或资金借工程流出。',
      tab:'working'
    });
  }
  if(!raw?.financial&&dd?.twinHigh){
    const finCoCount=(groups.financeCompany||[]).length;
    const rateNote=dd.rateInverted?`；且同期存款隐含收益率（${pct(dd.depositYield)}）低于债务隐含成本（${pct(dd.debtRate)}）`:'';
    const finCoNote=finCoCount?`；同时近期披露 ${finCoCount} 条财务公司相关公告`:'';
    items.push({
      title:'账面有大额货币资金，为何仍背负更高规模的有息负债？',
      badge:dd.rateInverted||finCoCount?'重点核查':'需要关注',
      level:dd.rateInverted&&finCoCount?'bad':'watch',
      evidence:`货币资金 ${billion(dd.m)}（占总资产 ${pct(dd.cashToAssets)}），全口径有息负债达 ${billion(dd.interestDebt)}（占总资产 ${pct(dd.ibdToAssets)}，有息债为现金的 ${times(dd.ibdToCash)}）${rateNote}${finCoNote}。`,
      verify:'核查货币资金受限明细、是否存在期末时点过桥资金，以及集团财务公司存款占比是否逼近协议上限。',
      tab:'debt'
    });
  }else if(!raw?.financial&&dd?.debtSurge){
    items.push({
      title:'有息负债为何在年内快速攀升？',
      badge:'需要关注',level:'watch',
      evidence:`全口径有息负债 ${billion(dd.interestDebt)}，较 ${periodName(dd.baseDate)} 净增 ${signedBillion(dd.ibdDelta)}（${signedPct(dd.ibdJump)}）。`,
      verify:'核查新增借款的投向、短期到期集中度以及利息费用压力。',
      tab:'debt'
    });
  }
  if(!raw?.financial&&dd?.coverage!==null&&dd.coverage<1){
    const fcfHint=cq.fcf>0?`（同期自由现金流 ${billion(cq.fcf)}，需结合经营造血能力综合评估）`:'';
    items.push({
      title:'账面货币资金为何不足以覆盖一年内到期短期债务？',
      badge:'需要关注',level:'watch',
      evidence:`货币资金 ${billion(dd.m)}，选定短债 ${billion(dd.sum)}，现金覆盖短债仅 ${times(dd.coverage)}${fcfHint}。`,
      verify:'核查广义类现金（交易性金融资产）、未使用银行授信额度、经营现金流偿债能力与债务续期安排。',
      tab:'debt'
    });
  }
  if(cap?.available&&cap.financingCount>=2&&cap.financingTotal>=5e8&&cap.ratio!==null&&cap.ratio<0.3){
    const listedMs=cap.listedAt?Date.parse(cap.listedAt):NaN;
    if(!Number.isFinite(listedMs)||Date.now()-listedMs>=3*365*86400e3){
      items.push({
        title:'上市以来累计募资远高于分红，为何长期重融资轻回报？',
        badge:'需要关注',level:'watch',
        evidence:`累计股权及可转债募资 ${cap.financingCount} 次共 ${billion(cap.financingTotal)}，累计现金分红 ${cap.dividendCount} 次共 ${billion(cap.dividendTotal)}，派现募资比仅 ${pct(cap.ratio)}。`,
        verify:'逐笔核对历次定增/可转债募投项目效益，排查募集资金使用与预付款项变动的时间相关性。',
        tab:'capital'
      });
    }
  }
  if((groups.spinoff||[]).length){
    items.push({
      title:'公司推进子公司分拆上市：是否切分核心盈利资产或触及关联持股红线？',
      badge:'治理关注',level:'watch',
      evidence:`近期公开公告检出 ${groups.spinoff.length} 条分拆上市相关披露（最新：${groups.spinoff[0].date||'近期'}）。`,
      verify:'查阅分拆预案，重点核查被分拆子公司的利润贡献占比，以及控股股东/董监高及关联方持股是否卡线逼近 10% 上限。',
      tab:'capital'
    });
  }else if((groups.refinancing||[]).length&&(wx?.prepayAlert||(cap?.ratio!==null&&cap.ratio<0.5))){
    items.push({
      title:'近期披露再融资预案：结合资金去向与历史回报，募资是否具备充分必要性？',
      badge:'治理关注',level:'watch',
      evidence:`近期公告检出 ${groups.refinancing.length} 条定增/再融资相关披露，且同时存在预付款偏高或历史派现募资比较低特征。`,
      verify:'核查发行预案中的认购对象、补流比例以及历史定增前后预付款项的异常波动。',
      tab:'capital'
    });
  }
  return items;
}
function updateTabBadges(questions){
  if(typeof document?.querySelectorAll!=='function')return;
  const counts={},severe={};
  for(const q of questions||[]){
    counts[q.tab]=(counts[q.tab]||0)+1;
    if(q.level==='bad')severe[q.tab]=true;
  }
  if(questions?.length){
    counts.overview=questions.length;
    if(questions.some(q=>q.level==='bad'))severe.overview=true;
  }
  document.querySelectorAll('[data-tab-badge]').forEach(el=>{
    const tab=el.dataset.tabBadge,n=counts[tab]||0;
    el.textContent=n?String(n):'';
    el.classList.toggle('hidden',!n);
    el.classList.toggle('bad',Boolean(severe[tab]));
  });
}
function updateVerdictBadge(){
  const el=$('verdict');
  if(!el||!raw||typeof Classification==='undefined')return;
  const cls=Classification.classify(raw);
  const map={1:'未触发提示',2:'需要关注',3:'重点核查'};
  el.textContent=map[cls.level]||'';
  el.className=`verdict-pill level-${cls.level}`;
}
function currently(){return reports.find(r=>r.date===selectedPeriod)||latest||annual[0]||null}
function periodOptions(){return [...(latest?[latest]:[]),...annual].map(r=>`<option value="${r.date}" ${selectedPeriod===r.date?'selected':''}>${periodName(r.date)}</option>`).join('')}
function selectPeriod(){return `<select class="yearselect" data-period aria-label="报告期">${periodOptions()}</select>`}
function card(title,subtitle,content,extra=''){return `<div class="card"><div class="subhead"><div><h2>${title}</h2>${subtitle?`<p>${subtitle}</p>`:''}</div>${extra}</div>${content}</div>`}
function kpi(name,value,desc,guideOverride){
  const key=({'少数股东利润偏离':'minority','份额偏离倍数':'minority','利润现金兑现':'cash','现金兑现比':'cash','现金覆盖短债':'debt','现金覆盖倍数':'debt'})[name];
  const guide=guideOverride??(key?metricGuide(key,metricValue(key,currently())):'');
  const toneMatch=guide.match(/data-tone="(good|watch|bad|neutral)"/)||guide.match(/class="signal (good|watch|bad|neutral)"/);
  const toneClass=toneMatch?` tone-${toneMatch[1]}`:'';
  return `<div class="kpi${toneClass}"><label>${name}</label><div class="value">${value}</div><small>${desc||' '}</small>${guide}</div>`;
}
function statusClass(s){return s==='bad'?'bad':s==='watch'?'warning':''}
function insight(title,detail,level=''){return `<div class="insight ${statusClass(level)}"><strong>${title}</strong><p>${detail}</p></div>`}
function table(head,rows){return `<div class="tablebox"><table><thead><tr>${head.map(v=>`<th>${v}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map((v,i)=>`<td>${i===0?`<b>${v}</b>`:v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`}
function empty(reason){return `<div class="alert">${reason}。该项不作风险判断，请核对字段与财报原文。</div>`}
function dataNote(r){return `<div class="micro data-note">${periodName(r.date)} · ${r.date.endsWith('-12-31')?'12个月累计利润/现金流，年末资产负债':'年初至报告期累计利润/现金流，期末资产负债'} · 原始金额按“元”读取</div>`}
function reportLabel(){return `<span class="chip">近3份年报 + 最新季报</span>`}

function overview(){
  if(!reports.length){$('overview-view').innerHTML=empty('没有找到完整的年报日期');return}
  const r=currently(),m=minority(r),c=cash(r),d=raw.financial?{coverage:null,zeroDebt:false}:debt(r);
  const questions=diagnosticQuestions(r);
  updateTabBadges(questions);
  updateVerdictBadge();
  const hasUnresolved=(m.ratio===null&&!m.noMinority)||c.ratio===null||(!raw.financial&&d.coverage===null&&!d.zeroDebt);
  let summary=questions.length?`${questions.length} 个待核查疑点值得深挖`:(hasUnresolved?'可计算指标未触发初筛线索；部分指标不适用或缺失':'本期没有触发已启用的初筛线索');
  let out=`<div class="card brief-card"><div class="subhead"><div><div class="sectionlabel">RESEARCH BRIEF</div><h2>${summary}</h2><p>只基于公开财报与公告提出查证问题，不提供“安全/造假”的武断结论。</p></div>${selectPeriod()}</div><div class="kpis">${minorityKpi('少数股东利润偏离',r)}${kpi('利润现金兑现',c.ratio===null?'—':times(c.ratio),'经营现金 ÷ 归母净利润')}${debtKpi('现金覆盖短债',r)}</div>${dataNote(r)}</div>`;
  const qHtml=questions.length?`<div class="question-list ${questions.length>1?'two-col':''}">${questions.map(q=>`<div class="question-item ${statusClass(q.level)}"><div class="question-head"><strong>${E(q.title)}</strong><span class="question-badge">${E(q.badge)}</span></div><p class="question-evidence">${E(q.evidence)}</p><p class="question-verify">核查方向：${E(q.verify)}</p><div class="question-foot"><button class="smallbtn" data-jump="${q.tab}">查看证据 →</button></div></div>`).join('')}</div>`:insight('暂无触发的待核查疑点','请继续查看各分析页的原始数据、自由现金流、存贷结构、预付款项与公告雷达；缺失数据不会被视为正常。');
  out+=card('待核查疑点清单（疑问句式拆解）','结合三张报表、收现比、扣非占比、商誉与在建工程、存贷双高、预付款项、派现募资与近期公告自动生成。',qHtml);
  out+='<div data-chart-slot></div>';
  out+=card('三年趋势速览','仅完整年报之间直接比较；当年季报另列。',table(['报告期','少数股东损益','少数股东偏离','经营现金/归母净利','销售收现比','货币资金/选定短债','有息负债/货币资金'],[...annual].reverse().map(x=>{const dx=raw.financial?null:debtDetail(x);return [periodName(x.date),billion(val(x,'minorityProfit')),times(minority(x).ratio),times(cash(x).ratio),pct(cashQuality(x).salesCashRatio),dx?.zeroDebt?'无短债':times(dx?.coverage??null),times(dx?.ibdToCash??null)];})));
  $('overview-view').innerHTML=out;
}
function minorityPage(){
  const r=currently();if(!r)return;
  const m=minority(r);
  let review;
  if(m.ratio===null){const a=minorityUnavailable(r);review=insight(a.label,a.text);}
  else if(m.ratio>3)review=insight('利润归属与净资产份额差距很大','请先确认是否由少数股东持股的高盈利子公司驱动，再查重大子公司名单、股权协议、关联方共投、利润分配和回购安排；不能直接推定明股实债。','bad');
  else if(m.ratio>1.5)review=insight('少数股东利润份额高于权益份额','这可能是部分子公司盈利能力更高，也可能是权益结构或关联方共投差异。优先看连续三年是否都存在，并关注是否有子公司分拆计划。','watch');
  else review=insight('当前偏离倍数不高','这只能说明此筛查项未出现明显偏离，不表示不存在其他财务问题。');
  const metrics=[['少数股东权益',val(r,'minorityEquity')],['所有者权益合计',val(r,'equity')],['归母所有者权益',val(r,'parentEquity')],['少数股东损益',val(r,'minorityProfit')],['合并净利润',val(r,'profit')]];
  let out=card('少数股东：谁真正分享了利润？','比起直接看“少数股东损益”金额，更值得看其利润份额是否长期大于权益份额。',`<div class="kpis">${kpi('权益份额',m.noMinority?'0.00%':pct(m.er),'少数股东权益 / 总权益')}${kpi('利润份额',m.noMinority?'0.00%':pct(m.pr),'少数股东损益 / 净利润')}${minorityKpi('份额偏离倍数',r)}</div>${review}${dataNote(r)}`,selectPeriod());
  out+='<div data-chart-slot></div>';
  out+=card('历史趋势 · 完整年报','看看是偶发偏离，还是持续结构性现象。',table(['报告期','少数股东损益','权益份额','利润份额','偏离倍数'],[...annual].reverse().map(x=>{const v=minority(x);return [periodName(x.date),billion(val(x,'minorityProfit')),v.noMinority?'0.00%':pct(v.er),v.noMinority?'0.00%':pct(v.pr),v.noMinority?'无少数股东':times(v.ratio)]}).concat(latest?[[periodName(latest.date)+'*',billion(val(latest,'minorityProfit')),minority(latest).noMinority?'0.00%':pct(minority(latest).er),minority(latest).noMinority?'0.00%':pct(minority(latest).pr),minority(latest).noMinority?'无少数股东':times(minority(latest).ratio)]]:[]))+'<p class="micro">* 季报为年内累计利润，不参与完整年度趋势判断。</p>');
  out+=`<div class="grid2">${card('公式为什么这样设计？','两个比例的比较，不是“少数股东收益率”。',`<div class="formula"><code>权益份额</code> = 少数股东权益 ÷ 所有者权益合计<br><code>利润份额</code> = 少数股东损益 ÷ 合并净利润<br><code>偏离倍数</code> = 利润份额 ÷ 权益份额</div><p class="micro">1.5 倍 / 3 倍是本工具沿用的经验提示阈值，并非会计或监管认定标准。无少数股东时自动识别为利润全额归母；少数股东损益＜0或合并净利润≤0时改为展示原始金额。</p>`)}${card('先核查这三个问题','这是线索，不是结论。',`<div class="faq"><details open><summary>高利润子公司是否由关联方共同持股或拟分拆？</summary><p>优质业务若由上市公司与实控人共同出资孵化，不仅会拉高少数股东利润份额，后续分拆时还需核查关联方持股是否卡线逼近 10% 监管红线。</p></details><details><summary>少数股东是否有约定回购/保底收益？</summary><p>若要判断明股实债，应进一步查看融资协议、优先分配权、回购承诺与债务披露。</p></details><details><summary>连续三年是否偏高且逐年加重？</summary><p>持续趋势比某一个季度的数值更有研究价值。</p></details></div>` )}</div>`;
  out+=card('本期原始数据','资产负债表与利润表的关键数，单位亿元。',table(['字段','金额'],metrics.map(v=>[v[0],billion(v[1])])));
  $('minority-view').innerHTML=out;
}

function cashPage(){
  const r=currently();if(!r)return;
  const c=cash(r),cq=cashQuality(r);
  const wx=raw?.financial?null:workingExtra(r);
  let finding=c.ratio===null?empty('归母净利润不大于零，或经营现金流字段缺失'):c.ratio<0?insight('有利润，但经营现金净流出','优先检查销售收现比、应收增长、营运资本变化和经营性支付。还要排除扩张期与行业季节性影响。','bad'):c.ratio<0.8?insight('利润兑现为现金的能力偏弱','这个口径比较粗略，不能只凭一期数据判断；连续三年偏弱或伴随应收激增时更值得深入研究。','watch'):c.ratio<1?insight('经营现金尚未完全覆盖归母利润','高于0.8倍经验提示线，但仍低于1倍金额相等参照。应结合全年及历史趋势核查。','watch'):insight('本期经营现金覆盖归母利润','现金流较强是积极信号，可结合自由现金流确认是否存在高资本开支消耗。');
  let rows=[...annual].reverse().map(x=>{const q=cashQuality(x);return [periodName(x.date),billion(q.p),billion(q.deduct),pct(q.grossMargin),billion(q.o),billion(q.fcf),pct(q.salesCashRatio),times(q.ratio)]});
  if(latest){const q=cashQuality(latest);rows.push([periodName(latest.date)+'*',billion(q.p),billion(q.deduct),pct(q.grossMargin),billion(q.o),billion(q.fcf),pct(q.salesCashRatio),times(q.ratio)]);}
  let out=card('利润到账了吗？','把净现比、销售收现比、自由现金流、扣非盈利与营运资本变动合在一起看。',`<div class="kpis">${kpi('经营现金流净额',billion(c.o),'公司经营活动产生的现金')}${kpi('归母净利润',billion(c.p),'归属于母公司的利润')}${kpi('现金兑现比',times(c.ratio),'经营现金 / 归母净利润')}</div>${finding}${dataNote(r)}`,selectPeriod());
  const qualityAlerts=[];
  if(cq.deductAlert)qualityAlerts.push(insight('利润含金量提示：非经常性损益占比高',`本期归母净利润 ${billion(cq.p)}，扣非归母净利润 ${billion(cq.deduct)}（占归母净利 ${pct(cq.deductShare)}），需核查政府补助、资产处置或投资收益对当期盈利的支撑程度。`,cq.deduct<=0?'bad':'watch'));
  if(cq.salesCashAlert)qualityAlerts.push(insight('销售收现比偏低（低于 80%）',`销售商品、提供劳务收到现金 ${billion(cq.salesCash)}，仅相当于当期营业收入的 ${pct(cq.salesCashRatio)}，需核查赊销比例扩大或票据结算增加。`,'watch'));
  if(wx?.arDelta>0&&c.ratio!==null&&c.ratio<0.8)qualityAlerts.push(insight('现金流去哪了？先对照应收账款增量',`本期归母净利润 ${billion(c.p)}，经营现金仅 ${billion(c.o)}，而同期应收账款净增加 ${signedBillion(wx.arDelta)}${wx.arDeltaToProfit!==null?`（相当于当期归母净利润的 ${pct(wx.arDeltaToProfit)}）`:''}，大量盈利仍停留在客户欠条上。`,'watch'));
  const qualityGrid=`<div class="kpis4">${kpi('销售收现比',pct(cq.salesCashRatio),cq.salesCash!==null?`销售收现 ${billion(cq.salesCash)} ÷ 营收`:'销售商品收到现金 ÷ 营业收入')}${kpi('自由现金流 (FCF)',billion(cq.fcf),cq.capex!==null?`经营现金 − 资本开支 ${billion(cq.capex)}`:'经营现金净额 − 购建长期资产支出')}${kpi('扣非归母净利润',billion(cq.deduct),cq.deductShare!==null?`占归母净利润 ${pct(cq.deductShare)}`:'剔除非经常性损益后的主业利润')}${kpi('销售毛利率',pct(cq.grossMargin),wx?.baseDate?`同期应收变动 ${signedBillion(wx.arDelta)}`:'（营收 − 营业成本）÷ 营收')}</div>`;
  out+=card('盈利质量、自由现金流与收现校验','区分“真金白银的自由现金牛”与“高资本开支 / 非经常性损益 / 纸面营收”。',qualityGrid+qualityAlerts.join(''));
  out+='<div data-chart-slot></div>';
  out+=card('连续三年是否“赚利润不赚钱”？','应优先观察完整年度，季报现金流的季节性可能较大。',table(['报告期','归母净利润','扣非归母净利','毛利率','经营现金','自由现金流','收现比','净现比'],rows)+'<p class="micro">* 最新季报单列，不能将年内累计金额与12个月金额直接比较。</p>');
  out+=`<div class="grid2">${card('核心指标怎么算？','净现比看利润到账，收现比看收入真实度，自由现金流看扣完资本开支后剩多少钱。',`<div class="formula"><code>现金兑现比</code> = 经营活动现金流量净额 ÷ 归母净利润<br><code>销售收现比</code> = 销售商品、提供劳务收到的现金 ÷ 营业收入<br><code>自由现金流</code> = 经营活动现金流量净额 − 购建固定资产等长期资产支付的现金</div><p class="micro">经营现金是全集团合并口径，归母净利润剔除了少数股东损益；含增值税下正常收现比通常接近或高于 100%。</p>`)}${card('看到偏低，先查什么？','这比直接打分更实用。',`<div class="faq"><details open><summary>收现比高但净现比低，和两者都低有什么区别？</summary><p>收现比接近 100% 说明货款实际收回了，净现比低多由税费集中缴纳、备货采购或季节性付款引起；若收现比也低于 80%，则需高度警惕收入真实性与回款困难。</p></details><details><summary>经营现金流很好，为什么自由现金流常年为负？</summary><p>重资产扩张型企业赚的经营现金不断砸入新厂房设备（CAPEX），若同时伴随在建工程高企与高额再融资，股东往往难以真正分到钱。</p></details><details><summary>扣非净利润远低于归母净利润？</summary><p>说明当期账面盈利很大程度来自政府补助、卖资产或金融资产公允价值变动，可持续性偏弱。</p></details></div>` )}</div>`;
  $('cash-view').innerHTML=out;
}

function workingPage(){
  if(raw?.financial){$('working-view').innerHTML=card('金融企业不适用此初筛','银行、证券、保险公司的经营资产结构不同。',empty('请直接核对金融行业财报附注，不套用工业企业应收与存货指标'));return;}
  const r=currently();if(!r)return;
  const w=working(r),wx=workingExtra(r),aq=assetQuality(r);
  const prev=annual.find(x=>Number(x.date.slice(0,4))===Number(r.date.slice(0,4))-1&&r.date.endsWith('-12-31'));
  const w0=prev?working(prev):null;
  let rows=[...annual].reverse().map(x=>{const v=working(x);return [periodName(x.date),billion(v.rev),billion(v.ar),billion(v.iv),pct(v.arRatio)]});
  if(latest)rows.push([periodName(latest.date)+'*',billion(working(latest).rev),billion(working(latest).ar),billion(working(latest).iv),'不横比']);
  const ag=w0?change(w.ar,w0.ar):null,rg=w0?change(w.rev,w0.rev):null,ig=w0?change(w.iv,w0.iv):null;
  const arMat=isMaterialWorkingItem(r,'receivable'),invMat=isMaterialWorkingItem(r,'inventory');
  let comment;
  if(!r.date.endsWith('-12-31')){
    comment=wx.interimArAlert?insight('季报应收较上年末大幅膨化',`期末应收账款 ${billion(wx.ar)}，较 ${periodName(wx.baseDate)} 净增 ${signedBillion(wx.arDelta)}（${signedPct(wx.arJump)}），增量相当于当期归母净利润的 ${pct(wx.arDeltaToProfit)}。季报不以累计营收做周转分母，但期末存量较上年末同口径比较已出现明显占款抬头。`,'watch'):insight('季报收入为累计值，资产负债科目为期末存量','避免把期末应收直接除以年内累计营收与年报横比；下方单独展示期末存量较上年末变动及广义应收/预付款/商誉排查。');
  }else if(ag!==null&&rg!==null&&ag-rg>0.2&&arMat){
    comment=insight('应收增长比收入快得多','关注客户信用政策、应收账龄、坏账准备和前五大客户变化。','watch');
  }else if(ig!==null&&rg!==null&&ig-rg>0.2&&invMat){
    comment=insight('存货增长比收入快得多','关注产成品积压风险、订单交付节奏与存货跌价准备。','watch');
  }else{
    comment=insight('可先观察收入、应收与存货三条线','单一余额高低无法直接判定问题，主要看具规模科目的增长是否持续背离，以及预付款、商誉与在建工程是否潜藏暗雷。');
  }
  let out=card('增长是销售，还是占款？','除具备重要性门限的应收/存货剪刀差外，同步追踪季报存量跳升、广义应收、预付款项与商誉/在建工程潜亏。',`<div class="kpis">${kpi('营业收入',billion(w.rev),'年初至报告期累计')}${kpi('应收账款',billion(w.ar),'报告期末余额')}${kpi('存货',billion(w.iv),'报告期末余额')}</div>${comment}${dataNote(r)}`,selectPeriod());
  if(prev){
    out+=card('与上年同期年报比较','增长差异比单独看应收金额更有解释力（应收或存货占营收不足 5% 且占总资产不足 3% 时不触发低基数剪刀差告警）。',`<div class="kpis">${kpi('收入同比',pct(rg),'完整年度')}${kpi('应收同比',pct(ag),arMat?'期末对期末':'基数较小，不触发剪刀差告警')}${kpi('存货同比',pct(ig),invMat?'期末对期末':'基数较小，不触发剪刀差告警')}</div>`);
  }else if(!r.date.endsWith('-12-31')&&wx.baseDate){
    const yoyHint=[wx.revYoy!==null?`营收同比 ${signedPct(wx.revYoy)}`:null,wx.arYoy!==null?`应收同比 ${signedPct(wx.arYoy)}`:null,wx.invYoy!==null?`存货同比 ${signedPct(wx.invYoy)}`:null,wx.prepayYoy!==null?`预付同比 ${signedPct(wx.prepayYoy)}`:null].filter(Boolean).join(' · ');
    out+=card(`本期存量较 ${periodName(wx.baseDate)} 变动`,'资产负债表期末存量与上年末存量可直接同口径比较增减额，弥补季报窗口盲区。',`<div class="kpis">${kpi('应收账款变动',signedBillion(wx.arDelta),`${signedPct(wx.arJump)}${wx.arDeltaToProfit!==null?` · 占当期归母净利 ${pct(wx.arDeltaToProfit)}`:''}`)}${kpi('存货变动',signedBillion(wx.invDelta),`较上年末 ${signedPct(wx.invJump)}`)}${kpi('预付款项变动',signedBillion(wx.prepayDelta),`较上年末 ${signedPct(wx.prepayJump)}${wx.prepayYoy!==null?` · 披露同比 ${signedPct(wx.prepayYoy)}`:''}`)}</div>${yoyHint?`<p class="micro" style="margin-top:10px">公开披露同比参考（同期季报口径）：${E(yoyHint)}</p>`:''}`);
  }
  out+='<div data-chart-slot></div>';
  const prepayComment=wx.prepayAlert?insight('预付款项同比显著激增',`期末预付款项 ${billion(wx.prepay)}（占总资产 ${pct(wx.prepayRatio)}），同比大增 ${signedPct(wx.prepayYoy)}。需核查大额预付对象是否涉及关联方，或与定向增发/融资时点形成“前门进、后门出”闭环。`,'watch'):wx.otherRecRatio!==null&&wx.otherRecRatio>=0.05?insight('其他应收款占总资产偏高',`期末其他应收款 ${billion(wx.otherRec)}，占总资产 ${pct(wx.otherRecRatio)}，建议核查是否存在关联方非经营性往来或资金拆借。`,'watch'):'';
  const hiddenRows=[...annual].reverse().concat(latest?[latest]:[]).map(x=>{
    const e=workingExtra(x);
    return [periodName(x.date)+(x===latest?'*':''),billion(e.ar),billion(e.noteRec),billion(e.finRec),billion(e.contractAsset),billion(e.broadAr),billion(e.prepay),billion(e.otherRec)];
  });
  out+=card('广义应收与预付 / 其他应收排查','把藏在票据、合同资产里的经营占款，以及可能成为关联资金出口的预付款项一并摊开看。',`<div class="kpis">${kpi('广义应收合计',billion(wx.broadAr),'应收账款 + 票据 + 款项融资 + 合同资产')}${kpi('预付款项',billion(wx.prepay),`占总资产 ${pct(wx.prepayRatio)}${wx.prepayYoy!==null?` · 同比 ${signedPct(wx.prepayYoy)}`:''}`)}${kpi('其他应收款',billion(wx.otherRec),`占总资产 ${pct(wx.otherRecRatio)}`)}</div>${prepayComment}${table(['报告期','应收账款','应收票据','款项融资','合同资产','广义应收合计','预付款项','其他应收款'],hiddenRows)}`);
  const assetNotes=[];
  if(aq.goodwillLevel)assetNotes.push(insight(aq.goodwillLevel==='bad'?'商誉占净资产超过 30%，减值风险突出':'商誉占净资产超过 20%，需持续跟踪',`期末商誉 ${billion(aq.goodwill)}，占所有者权益合计 ${pct(aq.goodwillRatio)}。建议核查被并购子公司业绩承诺兑现情况及减值测试参数。`,aq.goodwillLevel));
  if(aq.cipAlert)assetNotes.push(insight('在建工程占总资产偏高（≥ 15%）',`期末在建工程 ${billion(aq.cip)}，占总资产 ${pct(aq.cipAssetsRatio)}${aq.cipToFixed!==null?`，相当于固定资产的 ${pct(aq.cipToFixed)}`:''}。需核查重点工程长期未转固原因，防范延迟折旧或资金借工程体外流出。`,'watch'));
  out+=card('资产潜亏排查：商誉与在建工程','商誉暴雷与在建工程延迟转固是 A 股资产负债表最常见的两类非流动资产隐患。',`<div class="kpis">${kpi('商誉余额',billion(aq.goodwill),aq.goodwillRatio!==null?`占净资产 ${pct(aq.goodwillRatio)}（≥ 20% 关注 / ≥ 30% 重点）`:'未披露或无商誉')}${kpi('在建工程',billion(aq.cip),aq.cipAssetsRatio!==null?`占总资产 ${pct(aq.cipAssetsRatio)}（≥ 15% 关注）`:'未披露或余额为零')}${kpi('固定资产',billion(aq.fixedAsset),aq.cipToFixed!==null?`在建工程 ÷ 固定资产 = ${pct(aq.cipToFixed)}`:'期末账面净值')}</div>${assetNotes.join('')||insight('商誉与在建工程未触发高危门限','本期商誉占净资产低于 20%，在建工程占总资产低于 15%；如曾有重大外延并购仍建议查阅附注。')}`);
  out+=card('完整年报趋势','应收、存货是时点余额；营收为全年累计额。',table(['报告期','营业收入','应收账款','存货','应收/年收入'],rows)+'<p class="micro">* 季报不计算应收/收入比，避免期间长度导致的误读。</p>');
  out+=`<div class="grid2">${card('为什么看增长背离与预付款？','营收没变成回款、或资金借预付流出，往往会先在资产负债表留痕。',`<div class="formula"><code>应收增速</code> = 本年末应收 ÷ 上年末应收 − 1<br><code>应收增量占利润比</code> = (期末应收 − 上年末应收) ÷ 当期归母净利润<br><code>广义应收</code> = 应收账款 + 应收票据 + 应收款项融资 + 合同资产</div><p class="micro">当预付款项占总资产 ≥ 3% 且同比增速 ≥ 50%（高于营收增速 ≥ 20 个百分点）时自动提示；商誉/净资产 ≥ 20% 或在建工程/总资产 ≥ 15% 时同步提示。</p>`)}${card('排查资金异常出口的三个问题','结合“回报与治理”中的定增记录交叉看更有价值。',`<div class="faq"><details open><summary>大额预付款有没有和定增/融资时间重叠？</summary><p>若融资落地当年预付款项突然成倍跳升，需重点翻阅附注中前五大预付对象与关联关系，排查“前门定增、后门预付”闭环。</p></details><details><summary>应收账款增量是不是吃掉了大部分利润？</summary><p>中报或三季报净利高增时，把应收较上年末增量与当期归母净利润一比，就能看出利润含金量。</p></details><details><summary>高商誉或常年在建工程该怎么核查？</summary><p>高商誉重点看并购标的近年净利是否下滑；在建工程重点看“完工进度”是否常年停在 80%–95% 却迟迟不转固定资产折旧。</p></details></div>` )}</div>`;
  $('working-view').innerHTML=out;
}

function debtPage(){
  if(raw?.financial){$('debt-view').innerHTML=card('金融企业不适用此初筛','存款与同业融资不能套用普通企业短债指标。',empty('请结合资本充足率、流动性覆盖率等行业指标研究'));return;}
  const r=currently();if(!r)return;
  const d=debt(r),dd=debtDetail(r),assets=val(r,'assets'),liab=val(r,'liabilities'),lev=assets>0&&liab!==null?liab/assets:null;
  const finCoHits=(raw?.governance?.notices?.groups?.financeCompany||[]).length;
  let finding;
  if(d.zeroDebt)finding=insight('无选定短期有息债务','本期短期借款及一年内到期非流动负债合计为零，账面货币资金充裕；仍建议核查应付票据、长期借款及资金受限情况。');
  else if(d.coverage===null)finding=empty('短期债务字段缺失，无法计算现金覆盖倍数');
  else if(d.coverage<1)finding=insight('货币资金小于选定短期债务',`属于需要核查的偿债缓冲信号${dd.tradingAssets>0?`；若计入交易性金融资产（${billion(dd.tradingAssets)}），广义类现金对短债覆盖为 ${times(dd.broadCoverage)}`:''}${dd.ocfToIbd!==null&&dd.ocfToIbd>0.15?`，且当期经营现金流对有息负债覆盖达 ${pct(dd.ocfToIbd)}`:''}。企业亦可通过续贷或经营造血偿付，不能据此直接判断违约。`,'watch');
  else if(dd.twinHigh)finding=insight('选定短债表面覆盖，但存在“存贷双高”疑点','单看现金覆盖短债容易漏掉存贷双高：账面留存高比例货币资金的同时背负更高规模的有息负债，需重点核查受限资金、时点过桥或财务公司归集。','watch');
  else finding=insight('货币资金对选定短债覆盖较充足','仍需关注现金是否受限、短债披露是否完整和经营现金流变化。');

  let twinNote;
  if(dd.twinHigh){
    const parts=[`货币资金占总资产 ${pct(dd.cashToAssets)}，全口径有息负债占总资产 ${pct(dd.ibdToAssets)}（有息负债为货币资金的 ${times(dd.ibdToCash)}）`];
    if(dd.rateInverted)parts.push(`且同期利息收入/货币资金（${pct(dd.depositYield)}）显著低于利息费用/有息负债（${pct(dd.debtRate)}），存在存贷息差倒挂`);
    if(finCoHits)parts.push(`近期公告检出 ${finCoHits} 条财务公司风险持续评估/金融服务公告，需重点核查资金归集比例与协议存款上限`);
    twinNote=insight('触发“存贷双高”体检提示',parts.join('；')+'。建议立即翻查财报附注“使用权受到限制的资产”、存款存放地点及日均存款余额，排查受限资金或期末过桥资金。',dd.rateInverted||finCoHits?'bad':'watch');
  }else if(dd.cashToAssets!==null&&dd.ibdToAssets!==null&&dd.cashToAssets>=0.15&&dd.ibdToAssets>=0.15){
    twinNote=insight('现金与有息负债均不低，但现金明显多于负债',`货币资金占总资产 ${pct(dd.cashToAssets)}，有息负债占总资产 ${pct(dd.ibdToAssets)}（有息债/现金仅 ${times(dd.ibdToCash)}）${dd.depositYield!==null&&dd.debtRate!==null?`；同期存款隐含收益率 ${pct(dd.depositYield)} vs 债务隐含利率 ${pct(dd.debtRate)}`:''}。更接近低息融资/资金套利结构，仍建议留意受限现金明细。`);
  }else if(dd.debtSurge){
    twinNote=insight('有息负债年内增幅较快',`全口径有息负债较 ${periodName(dd.baseDate)} 净增 ${signedBillion(dd.ibdDelta)}（${signedPct(dd.ibdJump)}），请关注新增债务用途与到期分布。`,'watch');
  }else{
    twinNote=insight('当前未触发存贷双高提示线','账面货币资金与有息负债结构未同时处于高位且倒挂；仍应结合历史走势观察短期借款变化。');
  }
  const spreadVal=dd.depositYield!==null||dd.debtRate!==null?`${pct(dd.depositYield)} / ${pct(dd.debtRate)}`:'—';
  const spreadDesc=r.date.endsWith('-12-31')?'存款隐含收益 / 债务隐含利率（年度口径）':'存款收益 / 债务成本（同期间累计，未年化）';
  let rows=[...annual].reverse().concat(latest?[latest]:[]).map(x=>{
    const v=debtDetail(x);
    return [periodName(x.date)+(x===latest?'*':''),billion(v.m),billion(v.sum),billion(v.longDebt),billion(v.bonds),billion(v.interestDebt),v.zeroDebt?'无短债':times(v.coverage),times(v.ibdToCash),billion(v.intInc),billion(v.intExp)];
  });
  let out=card('账上现金，能覆盖近债吗？','兼顾“短期偿债覆盖”“存贷双高 / 息差校验”与“广义类现金 / 经营造血缓冲”三重维度。',`<div class="kpis">${kpi('货币资金',billion(d.m),dd.tradingAssets>0?`含理财广义类现金 ${billion(dd.broadCash)}`:'可能存在受限现金')}${kpi('选定短债',billion(d.sum),'短期借款 + 一年内到期非流动负债')}${debtKpi('现金覆盖倍数',r)}</div>${finding}${dataNote(r)}`,selectPeriod());
  out+=card('存贷双高与存贷息差体检（全口径有息负债）','账上躺着大额现金却同时大额借钱付息，是财报排雷的核心核查点。',`<div class="kpis4">${kpi('全口径有息负债',billion(dd.interestDebt),dd.baseDate?`较 ${periodName(dd.baseDate)} ${signedBillion(dd.ibdDelta)}（${signedPct(dd.ibdJump)}）`:'短债 + 长期借款 + 应付债券')}${kpi('现金 / 总资产',pct(dd.cashToAssets),'≥ 15% 视为账面高现金')}${kpi('有息负债 / 总资产',pct(dd.ibdToAssets),dd.ibdToCash!==null?`有息债为现金的 ${times(dd.ibdToCash)}`:'≥ 15% 且 ≥ 0.8 倍现金触发提示')}${kpi('存贷隐含收益率',spreadVal,spreadDesc)}</div>${twinNote}`);
  out+='<div data-chart-slot></div>';
  out+=card('全口径有息负债与利息收支明细','横向观察货币资金、长短期有息债及利息收入/费用是否匹配。',table(['报告期','货币资金','选定短债','长期借款','应付债券','有息负债合计','现金/短债','有息债/现金','利息收入','利息费用'],rows)+`<div class="micro" style="margin-top:10px">本期资产负债率（简化）：${pct(lev)}${dd.finExp!==null?` · 本期财务费用：${billion(dd.finExp)}`:''}${dd.ocfToIbd!==null?` · 当期经营现金流/有息负债：${pct(dd.ocfToIbd)}`:''}。* 季报利息收支为年内累计额，不直接与完整年度绝对额横比。</div>`);
  out+=`<div class="grid2">${card('存贷双高为什么这么判断？','区分“高危存贷双高”与“正常低息套利”。',`<div class="formula"><code>全口径有息负债</code> = 短期借款 + 一年内到期非流动负债 + 长期借款 + 应付债券 (+ 应付短期债券)<br><code>存贷双高提示线</code> = 货币资金/总资产 ≥ 15% 且 有息负债/总资产 ≥ 15% 且 有息负债/货币资金 ≥ 0.8<br><code>息差对照</code> = (利息收入 ÷ 货币资金) vs (利息费用 ÷ 有息负债)</div><p class="micro">当账面现金远高于有息债（如 2 倍以上）且存款收益率高于融资利率时，往往属于低息政策贷或资金套利，不误判为高危存贷双高。</p>`)}${card('存贷双高时，立刻查这三件事','比单看资产负债率更有穿透力。',`<div class="faq"><details open><summary>钱是不是存在集团财务公司？</summary><p>查阅《财务公司风险持续评估报告》：如果上市公司大比例存款顶着协议上限存入控股股东旗下的财务公司，自身又对外高息借款，需高度警惕资金归集与变相占用。</p></details><details><summary>是不是“审计日过桥资金”或受限资金？</summary><p>资产负债表是时点快照。如果期末账面躺着百亿现金但全年利息收入极低（隐含年化收益率不到 1%），需核查保证金、质押冻结或报告期末临时拆入资金。</p></details><details><summary>短期借款是不是在半年内突然激增？</summary><p>结合“利润与现金”看：若利润高增但现金流为负，同时短期借款大幅攀升，说明企业正靠借新债维持营运周转。</p></details></div>` )}</div>`;
  $('debt-view').innerHTML=out;
}

function capitalPage(){
  const gov=raw?.governance,cap=gov?.capital,notices=gov?.notices;
  const dd=raw&&!raw.financial&&currently()?debtDetail(currently()):null;
  let out='';
  if(cap?.available){
    const assess=capitalAssessment(cap);
    const breakdownParts=[
      cap.breakdown.ipoCount?`IPO ${billion(cap.breakdown.ipoTotal)}`:null,
      cap.breakdown.seoCount?`定增/增发 ${cap.breakdown.seoCount} 次 ${billion(cap.breakdown.seoTotal)}`:null,
      cap.breakdown.allotmentCount?`配股 ${cap.breakdown.allotmentCount} 次 ${billion(cap.breakdown.allotmentTotal)}`:null,
      cap.breakdown.cbCount?`可转债 ${cap.breakdown.cbCount} 次 ${billion(cap.breakdown.cbTotal)}`:null
    ].filter(Boolean).join(' · ')||'暂无公开股权/转债募资记录';
    const ratioGuide=`<div class="metric-guide" data-tone="${assess.tone}"><span class="signal ${assess.tone}">${E(assess.label)}</span><p class="metric-meaning">${E(assess.text)}</p><div class="reference"><b>参考口径</b><p>&lt;30%：重融资轻回报 · 30%–&lt;100%：尚未覆盖 · ≥100%：分红高于募资</p><small>按上市以来已实施/决议现金分红总额 ÷ 累计股权与可转债募资总额估算；不含公司债/短融等纯债券融资。</small></div></div>`;
    const chartHtml=typeof capitalCompareChart==='function'?capitalCompareChart(cap):'';
    out+=card(
      '派现募资对比：长期回馈股东，还是持续抽血？',
      `${cap.listedAt?`上市日期 ${cap.listedAt} · `:''}汇总上市以来公开现金分红与股权/可转债募资记录。`,
      `<div class="kpis">${kpi('累计现金分红',billion(cap.dividendTotal),`共 ${cap.dividendCount} 次现金分红`)}${kpi('累计股权及转债募资',billion(cap.financingTotal),`共 ${cap.financingCount} 次募资`)}${kpi('派现募资比',pct(cap.ratio),'累计派现 ÷ 累计募资',ratioGuide)}</div>${chartHtml}<p class="micro">募资构成：${E(breakdownParts)}</p>`
    );
    const eventTable=cap.events.length?table(['日期','募资方式','募资金额','发行价','说明'],cap.events.map(ev=>[ev.date||'—',ev.type,billion(ev.amount),ev.price!==null?fmt(ev.price)+' 元':'—',E(ev.note||'—')])):'<p class="micro">未检索到公开增发、配股或可转债记录。</p>';
    const divTable=cap.recentDividends.length?table(['报告期','除权/公告日','分红方案','估算派现'],cap.recentDividends.map(dv=>[dv.reportDate||'—',dv.exDate||'—',E(dv.plan),billion(dv.amount)])):'<p class="micro">未检索到历史现金分红实施记录。</p>';
    out+=`<div class="grid2">${card('历次股权与可转债募资明细','对照定增落地的年份，可在“经营占款”核查同期预付款项是否异常跳涨。',eventTable)}${card('近年现金分红记录','按每股税前分红与基准总股本估算实施派现额，以公告原文为准。',divTable)}</div>`;
  }else{
    out+=card('派现募资对比','汇总上市以来累计现金分红与股权/可转债募资记录。',empty(raw?.governanceError||'当前未获取到历年分红与股权募资数据（离线测试数据或公开接口暂不可用）'));
  }

  if(notices?.available){
    const groups=notices.groups||{};
    const hitCards=[],clearTitles=[];
    for(const meta of RADAR_META){
      const list=groups[meta.key]||[];
      if(!list.length){clearTitles.push(meta.title);continue;}
      const urgent=Boolean(meta.urgent||(meta.urgentWhenTwinHigh&&dd?.twinHigh));
      const rows=list.map(item=>`<li><span class="notice-date">${E(item.date||'—')}</span>${item.artCode?`<button type="button" class="notice-link" data-open-notice="${E(item.artCode)}" title="在默认浏览器打开东方财富公告原文">${E(item.title)} ↗</button>`:`<span class="notice-plain">${E(item.title)}</span>`}</li>`).join('');
      hitCards.push(`<div class="radar-card ${urgent?'urgent':'hit'}"><div class="radar-head"><strong>${E(meta.title)}</strong><span class="radar-count">命中 ${list.length} 条</span></div><p class="radar-hint">${E(meta.hint)}</p><ul class="notice-list">${rows}</ul></div>`);
    }
    const rangeText=notices.dateRange?`${notices.dateRange.from} 至 ${notices.dateRange.to}`:'近期';
    const body=(hitCards.length?`<div class="radar-grid">${hitCards.join('')}</div>`:insight('扫描范围内未命中高敏治理主题','近 100 条公告标题未出现财务公司、分拆、定增、关联担保或股权质押关键词；重要历史事项仍建议翻阅年度报告。'))+(clearTitles.length?`<div class="radar-clear">本批扫描未检出：${E(clearTitles.join('、'))}。</div>`:'');
    out+=card('关键治理公告雷达',`自动扫描最新 ${notices.scannedCount} 条公开公告（${rangeText}），点击公告标题可直达东方财富原文核查。`,body);
  }else{
    out+=card('关键治理公告雷达','自动检索财务公司风险评估、子公司分拆上市、定增预案、关联交易担保与控股股东质押公告。',empty('当前未获取到公开公告列表，请联网重新查询后查看公告雷达'));
  }
  $('capital-view').innerHTML=out;
}

function debugPage(){
  if(!raw){$('debug-view').innerHTML='<p class="muted">获取财报后可查看字段映射和数据核验。</p>';return}
  const r=currently();
  let mapping='<div class="mapping">';
  for(const [k,info] of Object.entries(F)){
    const source=r?.[info.sheet]||{};
    let fields=Object.keys(source).filter(x=>source[x]===null||typeof source[x]==='number');
    let current=field(r,k);
    mapping+=`<label>${info.label}${info.optional?' <span class="micro">(扩展)</span>':''}<select data-map="${k}"><option value="">自动匹配${current?' · '+E(current):' · 未找到'}</option>${fields.map(f=>`<option ${chosen[k]===f?'selected':''} value="${E(f)}">${E(f)}</option>`).join('')}</select></label>`;
  }
  mapping+='</div>';
  const missingCore=Object.keys(F).filter(k=>!F[k].optional&&!field(r,k));
  const missingOpt=Object.keys(F).filter(k=>F[k].optional&&!field(r,k));
  $('debug-view').innerHTML=`<div class="flex" style="justify-content:space-between;margin-bottom:12px"><strong>字段校验 · ${periodName(r?.date)}</strong><button class="smallbtn" id="apply-map">应用字段映射</button></div><p class="micro">字段未识别时不计算；如接口字段调整，可手动选择对应字段。确认字段的语义后再应用，避免错误结论。</p>${missingCore.length?`<div class="alert" style="margin-bottom:10px">核心字段未自动找到：${missingCore.map(x=>F[x].label).join('、')}。相关指标将显示“—”。</div>`:''}${missingOpt.length?`<p class="micro" style="margin-bottom:10px">扩展字段未披露或为空（常见于无发债/无商誉/无合同资产企业）：${missingOpt.map(x=>F[x].label).join('、')}。</p>`:''}${mapping}<details style="margin-top:15px"><summary>查看接口原始字段和样例 JSON</summary><pre class="debug">${E(JSON.stringify({b:r?.b,i:r?.i,c:r?.c},null,2))}</pre></details>`;
  document.getElementById('apply-map').onclick=()=>{document.querySelectorAll('[data-map]').forEach(el=>chosen[el.dataset.map]=el.value||'');renderAll()};
}
function renderAll(){
  if(!raw)return;
  overview();minorityPage();cashPage();workingPage();debtPage();capitalPage();debugPage();enhanceCharts();
  document.querySelectorAll('[data-period]').forEach(el=>el.onchange=e=>{selectedPeriod=e.target.value;renderAll()});
  document.querySelectorAll('[data-jump]').forEach(el=>el.onclick=()=>switchTab(el.dataset.jump));
  document.querySelectorAll('[data-open-notice]').forEach(el=>el.onclick=async()=>{
    if(!raw||el.disabled||typeof window.finscope?.openNotice!=='function')return;
    el.disabled=true;
    try{await window.finscope.openNotice(raw.stock.code,el.dataset.openNotice);}
    catch(error){$('status').textContent='打开公告失败：'+error.message;$('status').classList.add('err');}
    finally{el.disabled=false;}
  });
}
function switchTab(tab){activeTab=tab;document.querySelectorAll('.tab').forEach(x=>{x.classList.toggle('active',x.dataset.tab===tab);x.setAttribute('aria-selected',x.dataset.tab===tab?'true':'false')});document.querySelectorAll('.panel').forEach(x=>x.classList.toggle('active',x.id==='panel-'+tab))}
document.querySelectorAll('.tab').forEach(el=>el.onclick=()=>switchTab(el.dataset.tab));

function csvContent(){
  const keys=Object.keys(F),head=['报告期',...keys.map(k=>F[k].label),'少数股东权益份额','少数股东利润份额','份额偏离倍数','经营现金/归母净利','销售收现比','自由现金流','毛利率','现金/选定短债','全口径有息负债','有息负债/货币资金','广义类现金','广义应收合计','商誉/净资产','在建工程/总资产'];
  const rows=reports.map(r=>{const m=minority(r),cq=cashQuality(r),dd=raw.financial?null:debtDetail(r),wx=raw.financial?null:workingExtra(r),aq=raw.financial?null:assetQuality(r);return [r.date,...keys.map(k=>val(r,k)),m.er,m.pr,m.ratio,cq.ratio,cq.salesCashRatio,cq.fcf,cq.grossMargin,dd?.coverage??null,dd?.interestDebt??null,dd?.ibdToCash??null,dd?.broadCash??null,wx?.broadAr??null,aq?.goodwillRatio??null,aq?.cipAssetsRatio??null].map(v=>v??'')});
  return '\ufeff'+[head,...rows].map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
}
$('export').onclick=async()=>{
  if(!raw)return;
  try {if(await window.finscope.exportCSV(raw.stock.code,csvContent())) $('status').textContent='CSV 已保存。金额单位为元，比值为小数，缺失字段留空。';}
  catch(error){$('status').textContent='导出失败：'+error.message;}
};
function clearResults(){
  raw=null;reports=[];annual=[];latest=null;chosen={};
  $('ticker').classList.add('hidden');
  $('verdict')?.classList.add('hidden');
  $('company-profile').classList.add('hidden');
  $('company-profile').innerHTML='';
  updateTabBadges([]);
  for(const id of ['overview','minority','cash','working','debt','capital']) $(id+'-view').innerHTML='<div class="empty">暂无本次查询结果，请联网重新获取。</div>';
  debugPage();
}
function renderCompanyProfile(){
  const view=$('company-profile'),m=raw?.market;
  view.classList.remove('hidden');
  const amount=n=>n===null||n===undefined?'—':n>=1e12?fmt(n/1e12)+' 万亿':fmt(n/1e8)+' 亿';
  const multiple=n=>n===null||n===undefined||n===0?'—':fmt(n)+' 倍';
  const metric=(label,value,note='',tone='')=>`<div class="profile-metric"><span>${label}</span><strong class="${tone}">${E(value)}</strong><small>${E(note)}</small></div>`;
  const pe=m?.peTTM,pb=m?.pb,change=m?.changePercent;
  const stamp=value=>new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
  const timestamp=m?(m.quotedAt?`行情时间 ${stamp(m.quotedAt)}`:`行情时间未提供 · 获取于 ${stamp(m.fetchedAt)}`):'';
  view.innerHTML=`<div class="profile-top"><strong>行情与估值</strong><span>${E(timestamp)}</span></div><div class="profile-metrics">${metric('最新价（元）',m?.price>0?fmt(m.price):'—','查询时的最新报价')}${metric('涨跌幅',change===null||change===undefined?'—':`${change>0?'+':''}${fmt(change)}%`,'相对上一交易日收盘',change>0?'red':change<0?'green':'')}${metric('市盈率（TTM）',multiple(pe),pe<0?'亏损，估值比较不适用':'最近四个季度盈利口径')}${metric('市净率（PB）',multiple(pb),pb<0?'净资产为负，比较不适用':'股价 / 每股净资产')}${metric('总市值',amount(m?.marketCap),'人民币')}${metric('流通市值',amount(m?.floatMarketCap),'人民币')}</div><div class="profile-basics"><span>行业 <b>${E(m?.industry||'—')}</b></span><span>地区 <b>${E(m?.region||'—')}</b></span><span>上市日期 <b>${E(m?.listedAt||raw?.governance?.capital?.listedAt||'—')}</b></span><span>交易所 <b>${E(raw.stock.secu.endsWith('.SH')?'上交所':raw.stock.secu.endsWith('.SZ')?'深交所':'北交所')}</b></span></div><div class="profile-note">${m?`来源：${E(m.source||'行情接口')} · 随查询更新，可能存在行情延迟；非交易时段通常为最近交易报价。`:'行情与基本信息暂不可用，财报分析仍可正常使用。'}${m?' 市盈率仅供估值参考，不参与上方财务分类。':''}${m&&!m.industry?' 当前数据源未提供行业、地区或上市日期。':''}</div>`;
}
function showData(data){
  raw=data;chosen={};merge();
  if(!reports.length)throw Error('资产负债表和利润表无法按报告日期匹配');
  $('ticker').classList.remove('hidden');
  $('symbol').textContent=data.stock.secu;
  $('company').textContent=data.b[0]?.SECURITY_NAME_ABBR||data.i[0]?.SECURITY_NAME_ABBR||'上市公司';
  $('coverage').textContent=`${annual.length} 份年报${latest?' · 最新'+periodName(latest.date):''}`;
  const stamp=new Date(data.fetchedAt).toLocaleString('zh-CN',{hour12:false});
  const noticeCount=data.governance?.notices?.available?` · 公告雷达 ${data.governance.notices.scannedCount} 条`:'';
  $('status').textContent=`联网查询成功 · 获取于 ${stamp} · ${reports.length} 期配对财报${noticeCount}。${(data.warnings||[]).join('')}`;
  $('status').classList.remove('err');
  if(typeof rememberCardQuote==='function')rememberCardQuote(data);
  renderCompanyProfile();renderAll();
}
async function showHistory(revealCode=''){
  try {
    const list=await window.finscope.history();
    const item=list.find(item=>item.code===revealCode);
    if(item){
      historySelection=item.code;
      if(historyFilter&&historyFilter!==item.classification.level)historyFilter=0;
      const query=historyQuery.trim().toLowerCase();
      if(query&&!`${item.name} ${item.code}`.toLowerCase().includes(query))historyQuery='';
    }
    renderHistory(list);
    if(item)selectHistoryCompany(item.code);
    if(item)$('history-map').querySelector(`[data-tile="${item.code}"]`)?.scrollIntoView({block:'nearest'});
  }
  catch{ $('history').textContent='财务地图暂不可用'; }
}
function setQueryLoading(active,code){
  $('query-loading').classList.toggle('hidden',!active);
  if(active)$('query-loading-text').textContent=`正在查询 ${code} · 获取最新财报、分红融资与公告…`;
  $('history').querySelectorAll('[data-tile]').forEach(tile=>tile.setAttribute('aria-busy',String(active&&tile.dataset.tile===code)));
  for(const id of ['overview','minority','cash','working','debt','capital']){
    const view=$(id+'-view');view.setAttribute('aria-busy',String(active));
    if(active)view.innerHTML='<div class="query-placeholder" aria-hidden="true"></div>';
  }
}
async function search(options={}){
  const stock=codeOf($('stock').value),status=$('status');
  if(!stock){status.textContent='请输入合法的六位A股代码，例如 600519、300750 或 000001。';status.classList.add('err');return}
  if($('search').disabled)return;
  clearResults();status.classList.remove('err');
  $('search').disabled=true;$('stock').disabled=true;$('search').textContent='分析中…';
  status.textContent='正在获取资产负债表、利润表、现金流量表及分红融资与公告…';
  historyFetch={code:stock.code,state:'loading'};selectHistoryCompany(stock.code);
  setQueryLoading(true,stock.code);
  try {showData(await window.finscope.analyze(stock.secu));historyFetch={code:stock.code,state:'success'};await showHistory(stock.code);if(options.scroll){switchTab('overview');$('ticker').scrollIntoView({block:'start'});}return true;}
  catch(error){
    clearResults();status.classList.add('err');
    historyFetch={code:stock.code,state:'failed',error:error.message};
    status.textContent='获取失败：'+error.message+'。请检查股票代码、网络连接或稍后重试。';
    return false;
  }finally{setQueryLoading(false,stock.code);$('search').disabled=false;$('stock').disabled=false;$('search').textContent='分析财报';drawHistoryDetail();}
}
$('search').onclick=search;
$('stock').onkeydown=e=>{if(e.key==='Enter')search()};
for(const id of ['minority','cash','working','debt','capital']) $(id+'-view').innerHTML='<div class="empty">输入股票代码后，查看该模块的分析、公式与核查线索。</div>';
switchTab('overview');debugPage();showHistory();
