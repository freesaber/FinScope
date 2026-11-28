'use strict';
// 主进程与页面共用同一套规则，旧缓存无需迁移。
const Classification = (() => {
  const fields = typeof module !== 'undefined' ? require('./fields.js') : F;
  const labels = {1:'推荐',2:'保留意见',3:'不推荐'};
  const numeric = value => value===null||value===undefined||typeof value==='boolean'||(typeof value==='string'&&!value.trim())?null:Number.isFinite(Number(value))?Number(value):null;
  function hasKey(row,key){const f=fields[key],source=row?.[f.sheet];return Boolean(source&&f.names.some(name=>Object.hasOwn(source,name)));}
  function value(row,key){const f=fields[key],source=row?.[f.sheet];const field=f.names.find(name=>source&&Object.hasOwn(source,name));return field?numeric(source[field]):null;}
  function map(rows){const result=new Map();for(const row of rows||[]){const date=String(row.REPORT_DATE||row.REPORTDATE||'').slice(0,10).replaceAll('/','-');if(!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;const old=result.get(date);if(!old||String(row.NOTICE_DATE||row.UPDATE_DATE||'')>String(old.NOTICE_DATE||old.UPDATE_DATE||''))result.set(date,row);}return result;}
  function resolveShortDebt(r){
    const rawShort=value(r,'shortDebt'),rawDue=value(r,'currentLongDebt'),liab=value(r,'liabilities');
    const shortKnown=rawShort!==null,dueKnown=rawDue!==null;
    const sheetComplete=liab!==null&&(hasKey(r,'shortDebt')||hasKey(r,'currentLongDebt'));
    if(!shortKnown&&!dueKnown){
      if(sheetComplete)return {known:true,short:0,due:0,sum:0};
      return {known:false,short:null,due:null,sum:null};
    }
    if((shortKnown&&rawShort<0)||(dueKnown&&rawDue<0))return {known:false,short:rawShort,due:rawDue,sum:null};
    if((!shortKnown||!dueKnown)&&!sheetComplete)return {known:false,short:rawShort,due:rawDue,sum:null};
    const s=shortKnown?rawShort:0,d=dueKnown?rawDue:0;
    return {known:true,short:s,due:d,sum:s+d};
  }
  function classify(data){
    const b=map(data.b),i=map(data.i),c=map(data.c);
    const dates=[...b.keys()].filter(date=>i.has(date)).sort().reverse();
    const row=date=>({date,b:b.get(date),i:i.get(date),c:c.get(date)});
    const r=dates.length?row(dates[0]):null;
    const reasons=[],missing=[];let level=1;
    const signal=(grade,text)=>{level=Math.max(level,grade);reasons.push(text);};
    if(!r)return {level:2,label:labels[2],period:null,workingPeriod:null,reasons:[],missing:['缺少按报告期配对的资产负债表与利润表']};
    const equity=value(r,'equity'),parentEquity=value(r,'parentEquity'),me=value(r,'minorityEquity'),profit=value(r,'profit'),mp=value(r,'minorityProfit');
    const noMinority=equity>0&&parentEquity!==null&&Math.abs(equity-parentEquity)<1&&(me===null||me===0)&&(mp===null||mp===0);
    const minority=equity>0&&me>0&&profit>0&&mp!==null&&mp>=0?(mp/profit)/(me/equity):null;
    if(!noMinority){
      if(minority===null||!Number.isFinite(minority))missing.push('少数股东指标缺失或不适用');
      else if(minority>1.5)signal(minority>3?3:2,`少数股东偏离 ${minority.toFixed(2)} 倍${minority>3?'，超过 3 倍':'，超过 1.5 倍'}`);
    }
    const parent=value(r,'parentProfit'),deduct=value(r,'deductProfit'),ocf=value(r,'ocf'),salesCash=value(r,'salesCash'),revNow=value(r,'revenue');
    const cash=parent>0&&ocf!==null?ocf/parent:null;
    if(cash===null||!Number.isFinite(cash))missing.push('现金兑现指标缺失或归母利润不为正');
    else if(cash<0.8)signal(cash<0?3:2,cash<0?'归母盈利但经营现金净流出':`现金兑现 ${cash.toFixed(2)} 倍，低于 0.8 倍`);
    if(parent>0&&deduct!==null&&(deduct<=0||deduct/parent<0.6)){
      signal(2,deduct<=0?`归母盈利 ${(parent/1e8).toFixed(2)} 亿但扣非亏损 ${(deduct/1e8).toFixed(2)} 亿，主业盈利偏弱`:`扣非归母净利仅占归母净利 ${(deduct/parent*100).toFixed(0)}%，非经常性损益占比高`);
    }
    if(!data.financial&&revNow>0&&salesCash!==null&&salesCash/revNow<0.8){
      signal(2,`销售收现比 ${(salesCash/revNow*100).toFixed(1)}%，低于 80%`);
    }
    const annualDate=dates.find(date=>date.endsWith('-12-31'));
    if(data.financial){missing.push('金融企业：经营占款与短债初筛不适用');}
    else{
      const money=value(r,'monetary'),assets=value(r,'assets');
      const sd=resolveShortDebt(r);
      if(money===null||money<0||!sd.known)missing.push('短债覆盖指标缺失');
      else if(sd.sum>0){
        const coverage=money/sd.sum;
        if(coverage<1)signal(2,`现金覆盖短债 ${coverage.toFixed(2)} 倍，低于 1 倍`);
      }
      const longDebt=value(r,'longDebt'),bonds=value(r,'bonds'),shortBonds=value(r,'shortBonds');
      if(assets>0&&money!==null&&money>=0&&sd.known){
        const interestDebt=sd.sum+(longDebt>0?longDebt:0)+(bonds>0?bonds:0)+(shortBonds>0?shortBonds:0);
        const cashRatio=money/assets,ibdRatio=interestDebt/assets,ibdToCash=money>0?interestDebt/money:null;
        if(cashRatio>=0.15&&ibdRatio>=0.15&&ibdToCash!==null&&ibdToCash>=0.8){
          signal(2,`存贷双高：货币资金占总资产 ${(cashRatio*100).toFixed(1)}%，有息负债占总资产 ${(ibdRatio*100).toFixed(1)}%（有息债/现金 ${ibdToCash.toFixed(2)} 倍）`);
        }
      }
      const goodwill=value(r,'goodwill');
      if(equity>0&&goodwill!==null&&goodwill/equity>=0.2){
        signal(goodwill/equity>=0.3?3:2,`商誉占净资产 ${(goodwill/equity*100).toFixed(1)}%（${(goodwill/1e8).toFixed(2)} 亿），需关注减值风险`);
      }
      const cip=value(r,'cip');
      if(assets>0&&cip!==null&&cip/assets>=0.15){
        signal(2,`在建工程占总资产 ${(cip/assets*100).toFixed(1)}%（${(cip/1e8).toFixed(2)} 亿），需关注转固进度`);
      }
      const prev=annualDate?`${Number(annualDate.slice(0,4))-1}-12-31`:null;
      if(!annualDate||!dates.includes(prev))missing.push('经营占款缺少连续两年年报');
      else{
        const a=row(annualDate),p=row(prev);
        const growth=key=>{const now=value(a,key),base=value(p,key);return now!==null&&base>0?(now-base)/base:null;};
        const revenue=growth('revenue'),receivable=growth('receivable'),inventory=growth('inventory');
        if([revenue,receivable,inventory].some(n=>n===null||!Number.isFinite(n)))missing.push('经营占款增速缺失或基数不为正');
        const aRev=value(a,'revenue'),aAssets=value(a,'assets');
        const material=key=>{
          const v=value(a,key);
          if(v===null||v<=0)return false;
          const byRev=aRev>0?v/aRev>=0.05:false;
          const byAssets=aAssets>0?v/aAssets>=0.03:false;
          return byRev||byAssets;
        };
        for(const [name,key,n] of [['应收','receivable',receivable],['存货','inventory',inventory]]){
          if(n!==null&&revenue!==null&&n-revenue>0.2&&material(key))signal(2,`${annualDate.slice(0,4)} 年报${name}增速高于营收 ${((n-revenue)*100).toFixed(1)} 个百分点`);
        }
      }
      if(!r.date.endsWith('-12-31')&&annualDate&&dates.includes(annualDate)&&assets>0){
        const arNow=value(r,'receivable'),arBase=value(row(annualDate),'receivable');
        if(arNow!==null&&arBase>0&&arNow/assets>=0.15&&parent>0){
          const arDelta=arNow-arBase,arJump=arDelta/arBase;
          if(arJump>=0.25&&arDelta/parent>=0.5){
            signal(2,`本期应收较上年末增 ${(arJump*100).toFixed(1)}%（+${(arDelta/1e8).toFixed(2)} 亿，相当于当期归母净利 ${(arDelta/parent*100).toFixed(0)}%）`);
          }
        }
      }
      const prepay=value(r,'prepayment');
      if(assets>0&&prepay!==null&&prepay/assets>=0.03){
        let prepayYoy=null,revYoy=null;
        if(r.date.endsWith('-12-31')&&prev&&dates.includes(prev)){
          const pRow=row(prev),prevPrepay=value(pRow,'prepayment'),prevRev=value(pRow,'revenue'),nowRev=value(r,'revenue');
          if(prevPrepay>0)prepayYoy=(prepay-prevPrepay)/prevPrepay;
          if(prevRev>0&&nowRev!==null)revYoy=(nowRev-prevRev)/prevRev;
        }else{
          const rawPrepayYoy=numeric(r.b?.PREPAYMENT_YOY),rawRevYoy=numeric(r.i?.OPERATE_INCOME_YOY);
          if(rawPrepayYoy!==null)prepayYoy=rawPrepayYoy/100;
          if(rawRevYoy!==null)revYoy=rawRevYoy/100;
        }
        if(prepayYoy!==null&&prepayYoy>=0.5&&(revYoy===null||prepayYoy-revYoy>=0.2)){
          signal(2,`预付款项同比大增 ${(prepayYoy*100).toFixed(1)}%（占总资产 ${(prepay/assets*100).toFixed(1)}%）`);
        }
      }
    }
    const cap=data.governance?.capital;
    if(cap?.available&&cap.financingCount>=2&&cap.financingTotal>=5e8&&cap.ratio!==null&&cap.ratio<0.3){
      const listedMs=cap.listedAt?Date.parse(cap.listedAt):NaN;
      const matured=!Number.isFinite(listedMs)||Date.now()-listedMs>=3*365*86400e3;
      if(matured)signal(2,`上市以来派现募资比 ${(cap.ratio*100).toFixed(1)}%（${cap.financingCount} 次募资 ${(cap.financingTotal/1e8).toFixed(1)} 亿，派现 ${(cap.dividendTotal/1e8).toFixed(1)} 亿）`);
    }
    if(level===1&&missing.length)level=2;
    return {level,label:labels[level],period:r.date,workingPeriod:annualDate||null,reasons,missing};
  }
  return {classify,labels,resolveShortDebt};
})();
if(typeof module!=='undefined')module.exports=Classification;
