'use strict';

// 提示线沿用产品的研究规则；1 倍是等量关系，不是行业合格标准。
const METRICS = {
  minority: {title:'少数股东利润偏离', unit:'倍', refs:[1.5,3], reference:'≤1.5 倍：未触发 · >1.5–3 倍：偏高 · >3 倍：明显偏高', note:'1 倍表示利润份额与权益份额相等。1.5 / 3 倍为本工具经验提示线，并非行业标准。'},
  cash: {title:'利润现金兑现', unit:'倍', refs:[0.8,1], reference:'<0.8 倍：偏弱 · 0.8–<1 倍：尚未覆盖 · ≥1 倍：金额覆盖', note:'0.8 倍是经验提示线，1 倍表示金额相等。合并现金流与归母利润口径不同，可结合收现比与自由现金流核查。'},
  debt: {title:'现金覆盖短债', unit:'倍', refs:[1], reference:'<1 倍：金额不足 · ≥1 倍：金额覆盖', note:'1 倍是等量参照，非偿债安全线；未剔除受限资金，也未包含长期有息债与全部短期义务。'}
};
function metricValue(key,r){
  if(!r)return null;
  if(key==='minority')return minority(r).ratio;
  if(key==='cash')return cash(r).ratio;
  return raw?.financial?null:debt(r).coverage;
}
function metricAssessment(key,n){
  if(n===null||!Number.isFinite(n))return {tone:'neutral',label:'暂不可判断',text:'数据缺失、分母为零或口径不适用；不按零值处理。'};
  if(key==='minority')return {tone:n>3?'bad':n>1.5?'watch':'neutral',label:n>3?'明显偏高':n>1.5?'偏高':'未触发提示线',text:`利润份额是权益份额的 ${fmt(n)} 倍，${n>1.5?'需核查高盈利子公司和利润分配安排。':'仍应结合子公司结构核查。'}`};
  if(key==='cash')return {tone:n<0?'bad':n<1?'watch':'good',label:n<0?'经营现金净流出':n<0.8?'现金兑现偏弱':n<1?'尚未覆盖利润':'现金金额已覆盖',text:n<0?`每 1 元归母利润对应 ${fmt(Math.abs(n))} 元经营现金净流出。`:`每 1 元归母利润对应 ${fmt(n)} 元经营现金净流入。`};
  return {tone:n<1?'watch':'good',label:n<1?'现金金额不足':'现金金额已覆盖',text:`每 1 元选定短债对应 ${fmt(n)} 元账面货币资金。${n>=1?'仍需核查资金受限与存贷双高。':''}`};
}
function metricGuide(key,n){
  const rule=METRICS[key],a=metricAssessment(key,n);
  return `<div class="metric-guide" data-tone="${a.tone}"><span class="signal ${a.tone}">${a.label}</span><p class="metric-meaning">${a.text}</p><div class="reference"><b>怎么看这个数</b><p>${rule.reference}</p><small>${rule.note}</small></div></div>`;
}
function chartNumber(n,unit){return !Number.isFinite(n)?'—':fmt(n,Math.abs(n)>=100?0:2)+unit;}

function niceScale(minVal,maxVal,steps=4){
  const rawSpan=maxVal-minVal||1;
  const rough=rawSpan/steps;
  const mag=Math.pow(10,Math.floor(Math.log10(rough)));
  const norm=rough/mag;
  const niceNorm=norm<=1?1:norm<=2?2:norm<=2.5?2.5:norm<=5?5:10;
  const step=niceNorm*mag;
  const lo=minVal<0?Math.floor(minVal/step)*step:0;
  let hi=Math.ceil(maxVal/step)*step;
  if(hi<=lo)hi=lo+step*steps;
  const ticks=[];
  const count=Math.min(6,Math.max(2,Math.round((hi-lo)/step)));
  const actualStep=(hi-lo)/count;
  for(let i=0;i<=count;i++)ticks.push(Number((lo+actualStep*i).toPrecision(10)));
  return {lo,hi,ticks};
}

let chartUid=0;
/** 缺失值断线；季度为独立点，不连接到完整年度。所有图均从零开始覆盖正负值。 */
function trendChart(title,series,{unit='倍',refs=[],quarter=true,bars=false,subtitle='',trimEmptyLeading=false}={}){
  let periods=[...annual].reverse().concat(quarter&&latest?[latest]:[]);
  if(trimEmptyLeading){
    while(periods.length>1&&series.every(s=>{const v=s.value(periods[0]);return v===null||!Number.isFinite(v);}))periods.shift();
  }
  const values=series.map(s=>periods.map(s.value));
  const valid=values.flat().filter(n=>n!==null&&Number.isFinite(n));
  if(!valid.length)return `<div class="chart-card"><h3>${E(title)}</h3><div class="chart-empty">暂无可绘制的数据，不将缺失值画成 0。</div></div>`;
  const W=600,H=244,left=56,right=20,top=24,bottom=44;
  const minimum=Math.min(0,...valid,...refs),maximum=Math.max(0,...valid,...refs);
  const padMax=maximum+(maximum-minimum||1)*0.12;
  const padMin=minimum<0?minimum-(maximum-minimum||1)*0.08:0;
  const {lo,hi,ticks}=niceScale(padMin,padMax,4);
  const y=n=>top+(hi-n)/(hi-lo)*(H-top-bottom);
  const x=i=>left+(i+.5)*(W-left-right)/Math.max(periods.length,1);
  const colors=['#186255','#3b76c4','#c48426'];
  const uid='fg-'+(++chartUid);
  let svg=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${E(title)}，单位${E(unit)}"><title>${E(title)}。${E(subtitle)}</title>`;
  if(!bars&&series.length===1){
    svg+=`<defs><linearGradient id="${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#186255" stop-opacity="0.16"/><stop offset="100%" stop-color="#186255" stop-opacity="0.01"/></linearGradient></defs>`;
  }
  const hasFrac=ticks.some(t=>!Number.isInteger(t));
  const tickDecimals=hasFrac?(Math.abs(hi-lo)<2?2:1):0;
  ticks.forEach(n=>{
    svg+=`<line x1="${left}" y1="${y(n)}" x2="${W-right}" y2="${y(n)}" class="chart-grid"/><text x="${left-9}" y="${y(n)+4}" text-anchor="end" class="axis">${fmt(n,tickDecimals)}</text>`;
  });
  if(minimum<0)svg+=`<line x1="${left}" y1="${y(0)}" x2="${W-right}" y2="${y(0)}" stroke="#91a2a0" stroke-width="1.2"/>`;
  refs.forEach(n=>{svg+=`<line x1="${left}" y1="${y(n)}" x2="${W-right}" y2="${y(n)}" class="reference-line"><title>参照线 ${n}${unit}</title></line>`;});
  if(quarter&&latest&&periods.includes(latest)){
    const q=periods.indexOf(latest);
    const bandW=(W-left-right)/periods.length;
    svg+=`<rect x="${x(q)-bandW*.44}" y="${top}" width="${bandW*.88}" height="${H-top-bottom}" rx="6" fill="#e6eff5" opacity=".62"/>`;
  }
  if(!bars&&series.length===1){
    const annualPts=[];
    values[0].forEach((n,i)=>{if(n!==null&&Number.isFinite(n)&&periods[i].date.endsWith('-12-31'))annualPts.push([x(i),y(n)]);});
    if(annualPts.length>=2){
      const baseY=y(Math.max(0,lo));
      const areaD=`M ${annualPts[0][0]} ${baseY} `+annualPts.map(p=>`L ${p[0]} ${p[1]}`).join(' ')+` L ${annualPts[annualPts.length-1][0]} ${baseY} Z`;
      svg+=`<path d="${areaD}" fill="url(#${uid})"/>`;
    }
  }
  values.forEach((nums,s)=>{
    const color=colors[s%colors.length];
    nums.forEach((n,i)=>{
      if(n===null||!Number.isFinite(n))return;
      const tooltip=`${periodName(periods[i].date)} · ${series[s].name} ${chartNumber(n,unit)}`;
      if(bars){
        const slotW=(W-left-right)/Math.max(periods.length,1);
        const width=Math.min(30,slotW/(series.length+1.6));
        const bx=x(i)+(s-(series.length-1)/2)*width-width/2+1.5;
        const bh=Math.max(2,Math.abs(y(n)-y(0)));
        svg+=`<rect class="chart-bar" tabindex="0" aria-label="${E(tooltip)}" x="${bx}" y="${Math.min(y(n),y(0))}" width="${Math.max(4,width-3)}" height="${bh}" rx="3.5" fill="${color}"><title>${E(tooltip)}</title></rect>`;
      }else{
        const prev=nums[i-1];
        if(i>0&&prev!==null&&Number.isFinite(prev)&&periods[i].date.endsWith('-12-31'))svg+=`<line x1="${x(i-1)}" y1="${y(prev)}" x2="${x(i)}" y2="${y(n)}" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/>`;
        svg+=`<circle class="chart-dot" tabindex="0" aria-label="${E(tooltip)}" cx="${x(i)}" cy="${y(n)}" r="5" fill="${color}" stroke="#ffffff" stroke-width="2.2"><title>${E(tooltip)}</title></circle>`;
        if(series.length===1)svg+=`<text x="${x(i)}" y="${y(n)-11}" text-anchor="middle" class="point-label">${chartNumber(n,unit)}</text>`;
      }
    });
  });
  periods.forEach((r,i)=>{svg+=`<text x="${x(i)}" y="${H-16}" text-anchor="middle" class="axis ${r.date===selectedPeriod?'selected-axis':''}">${r.date.slice(0,4)}${r.date.endsWith('-12-31')?'年报':({'03-31':'一季','06-30':'中报','09-30':'三季'}[r.date.slice(5)]||'季报')}</text>`;});
  svg+='</svg>';
  return `<div class="chart-card"><div class="chart-heading"><h3>${E(title)}</h3><span>单位：${unit}</span></div>${subtitle?`<p class="micro">${E(subtitle)}</p>`:''}${svg}<div class="chart-legend">${series.map((s,i)=>`<span><i style="background:${colors[i%colors.length]}"></i>${E(s.name)}</span>`).join('')}${refs.length?`<span>┄ 参照线 ${refs.join(' / ')} ${unit}</span>`:''}</div>${quarter&&latest?'<p class="micro chart-foot">浅色底纹为最新季报，单独展示，不与完整年报连线比较。</p>':''}</div>`;
}
function capitalCompareChart(cap){
  const divYi=cap?.dividendTotal>0?cap.dividendTotal/1e8:0;
  const finYi=cap?.financingTotal>0?cap.financingTotal/1e8:0;
  if(!(divYi>0)&&!(finYi>0))return '';
  const max=Math.max(divYi,finYi,1);
  const W=640,H=124,left=142,right=98,barH=26;
  const width=v=>Math.max(4,(v/max)*(W-left-right));
  const bars=[
    {label:'累计现金分红',val:divYi,color:'#186255',y:22,sub:`${cap.dividendCount||0} 次`},
    {label:'累计股权及转债募资',val:finYi,color:'#c48426',y:70,sub:`${cap.financingCount||0} 次`}
  ];
  let svg=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="上市以来累计现金分红与募资对比，单位亿元"><title>上市以来累计现金分红 ${fmt(divYi)} 亿元，累计股权与可转债募资 ${fmt(finYi)} 亿元</title>`;
  for(const b of bars){
    const w=width(b.val);
    svg+=`<text x="${left-12}" y="${b.y+17}" text-anchor="end" class="axis" style="font-size:12.5px">${b.label}</text>`;
    svg+=`<rect x="${left}" y="${b.y}" width="${W-left-right}" height="${barH}" rx="6" fill="#edf2f0"/>`;
    svg+=`<rect class="chart-bar" tabindex="0" aria-label="${b.label} ${fmt(b.val)} 亿元（${b.sub}）" x="${left}" y="${b.y}" width="${w}" height="${barH}" rx="6" fill="${b.color}"><title>${b.label} ${fmt(b.val)} 亿元（${b.sub}）</title></rect>`;
    svg+=`<text x="${left+w+10}" y="${b.y+17}" text-anchor="start" class="point-label" style="font-size:13px">${fmt(b.val)}亿</text>`;
  }
  svg+='</svg>';
  return `<div class="capital-bar-wrap">${svg}</div>`;
}
function ratioChart(key){const m=METRICS[key];return trendChart(m.title,[{name:m.title,value:r=>metricValue(key,r)}],{refs:m.refs,subtitle:key==='minority'?'1.5 / 3 倍为经验提示线':key==='cash'?'0.8 倍为经验提示线；1 倍为金额相等':'1 倍为现金与选定短债金额相等'});}
function insertCharts(id,html){const view=$(id+'-view'),slot=view?.querySelector('[data-chart-slot]');if(slot){slot.outerHTML=html;return;}const first=view?.firstElementChild;if(first)first.insertAdjacentHTML('afterend',html);}
function enhanceCharts(){
  insertCharts('overview',`<div class="chart-section"><div class="subhead"><div><div class="sectionlabel">HISTORICAL CONTEXT</div><h2>把当前值放回历史里看</h2><p>完整年度看趋势；最新季报单列。悬停或聚焦数据点查看数值。</p></div></div><div class="trend-grid">${ratioChart('minority')}${ratioChart('cash')}${raw.financial?'':ratioChart('debt')}</div></div>`);
  insertCharts('minority',ratioChart('minority'));
  insertCharts('cash',trendChart('归母净利、经营现金与自由现金流',[{name:'归母净利润',value:r=>{const v=cash(r).p;return v===null?null:v/1e8;}},{name:'经营现金净额',value:r=>{const v=cash(r).o;return v===null?null:v/1e8;}},{name:'自由现金流',value:r=>{const v=typeof cashQuality==='function'?cashQuality(r).fcf:null;return v===null?null:v/1e8;}}],{unit:'亿元',quarter:false,bars:true,subtitle:'同一完整年度并排比较；自由现金流 = 经营现金净额 − 购建长期资产支出。'})+ratioChart('cash'));
  if(!raw.financial){
    const growth=k=>r=>{const prev=annual.find(p=>Number(p.date.slice(0,4))===Number(r.date.slice(0,4))-1);const v=prev?change(val(r,k),val(prev,k)):null;return v===null?null:v*100;};
    const balanceBar=trendChart('应收、预付与其他应收余额',[{name:'应收账款',value:r=>{const v=val(r,'receivable');return v===null?null:v/1e8;}},{name:'预付款项',value:r=>{const v=val(r,'prepayment');return v===null?null:v/1e8;}},{name:'其他应收款',value:r=>{const v=val(r,'otherReceivable');return v===null?null:v/1e8;}}],{unit:'亿元',quarter:true,bars:true,subtitle:'资产负债表期末存量，可直接观察最新季报较上年末是否异常跳升。'});
    insertCharts('working',trendChart('收入、应收与存货同比增速',[{name:'营业收入',value:growth('revenue')},{name:'应收账款',value:growth('receivable')},{name:'存货',value:growth('inventory')}],{unit:'%',quarter:false,bars:true,trimEmptyLeading:true,subtitle:'应收或存货增速超过收入增速 20 个百分点（且具重要性规模）时触发提示；自动略去缺上年基数的起始年。'})+balanceBar);
    insertCharts('debt',ratioChart('debt')+trendChart('货币资金、有息负债与选定短债',[{name:'货币资金',value:r=>{const v=debt(r).m;return v===null?null:v/1e8;}},{name:'全口径有息负债',value:r=>{const v=typeof debtDetail==='function'?debtDetail(r).interestDebt:debt(r).sum;return v===null?null:v/1e8;}},{name:'选定短债',value:r=>{const v=debt(r).sum;return v===null?null:v/1e8;}}],{unit:'亿元',quarter:true,bars:true,subtitle:'同时对照货币资金与有息负债规模，排查“账面有钱却高额举债”的存贷双高特征。'}));
  }
}
