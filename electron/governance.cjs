'use strict';
const {stockCode} = require('./data.cjs');

const EM_DATA_API = 'https://datacenter-web.eastmoney.com/api/data/v1/get';
const EM_F10_BASE = 'https://emweb.securities.eastmoney.com/PC_HSF10/';
const EM_NOTICE_API = 'https://np-anotice-stock.eastmoney.com/api/security/ann';

const NOTICE_RULES = [
  {
    key: 'financeCompany',
    title: '财务公司与资金归集',
    hint: '核查在关联财务公司的存款占比、是否逼近协议上限，以及是否存在高息借款与低息存款倒挂。',
    pattern: /财务(?:有限(?:责任)?)?公司|风险持续评估报告|金融服务协议|资金归集/
  },
  {
    key: 'spinoff',
    title: '分拆上市线索',
    hint: '核查被分拆子公司是否为核心盈利资产，以及董监高及关联方持股是否逼近 10% 监管红线。',
    pattern: /分拆|拆分子公司/
  },
  {
    key: 'refinancing',
    title: '再融资与定增',
    hint: '核查募资必要性、实控人及关联方认购情况，以及融资前后预付款项、在建工程与关联交易变化。',
    pattern: /向特定对象发行|非公开发行|定增|配股|可转换公司债券|可转债/
  },
  {
    key: 'relatedParty',
    title: '关联交易与担保',
    hint: '核查日常关联交易是否持续追加、定价是否公允，以及对外/对关联方担保是否扩张。',
    pattern: /日常关联交易|关联交易|资金占用|违规担保|对外担保|提供担保/
  },
  {
    key: 'pledge',
    title: '控股股东质押',
    hint: '核查控股股东累计质押比例、质押资金用途及平仓/流动性压力。',
    pattern: /(?:股权|股份)(?:部分)?(?:再|补充)?质押|质押展期|解除质押(?:及|并)(?:再)?质押/
  }
];

function numeric(value) {
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function dateText(value) {
  const s = String(value || '').slice(0, 10).replaceAll('/', '-');
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function noticeUrl(input, artCode) {
  const stock = stockCode(input);
  const code = String(artCode || '').trim();
  if (!/^[A-Za-z0-9_-]{8,48}$/.test(code)) throw new Error('公告编号无效');
  return `https://data.eastmoney.com/notices/detail/${stock.code}/${code}.html`;
}

async function fetchJson(url, request, timeout = 10000) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await request(url, {cache: 'no-store', signal: AbortSignal.timeout(timeout), redirect: 'error'});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) { lastError = error; }
  }
  throw lastError;
}

function sameStock(row, stock) {
  if (!row || typeof row !== 'object') return false;
  if (row.SECURITY_CODE && String(row.SECURITY_CODE) !== stock.code) return false;
  if (row.SECUCODE && String(row.SECUCODE).toUpperCase() !== stock.secu) return false;
  return true;
}

function parseCapital(stock, {survey, bonus, dividends, convertibleBonds} = {}) {
  const ipoRow = Array.isArray(survey?.fxxg) ? survey.fxxg.find(row => sameStock(row, stock)) : null;
  const ipoTotal = numeric(ipoRow?.TOTAL_FUNDS) ?? numeric(ipoRow?.NET_RAISE_FUNDS) ?? 0;
  const listedAt = dateText(ipoRow?.LISTING_DATE);

  const zfRows = (Array.isArray(bonus?.zfmx) ? bonus.zfmx : []).filter(row => sameStock(row, stock));
  const pgRows = (Array.isArray(bonus?.pgmx) ? bonus.pgmx : []).filter(row => sameStock(row, stock));
  const cbRows = (Array.isArray(convertibleBonds) ? convertibleBonds : []).filter(
    row => !row.CONVERT_STOCK_CODE || String(row.CONVERT_STOCK_CODE) === stock.code
  );

  const divMap = new Map();
  for (const row of Array.isArray(dividends) ? dividends : []) {
    if (!sameStock(row, stock)) continue;
    const per10 = numeric(row.PRETAX_BONUS_RMB);
    const shares = numeric(row.TOTAL_SHARES);
    const progress = String(row.ASSIGN_PROGRESS || '');
    if (!(per10 > 0) || !(shares > 0)) continue;
    if (/预案|停止|不通过|取消|终止/.test(progress)) continue;
    const reportDate = dateText(row.REPORT_DATE) || '';
    const exDate = dateText(row.EX_DIVIDEND_DATE) || dateText(row.NOTICE_DATE) || '';
    const key = `${reportDate}|${exDate}|${per10}`;
    if (!divMap.has(key)) {
      divMap.set(key, {
        reportDate: reportDate || null,
        exDate: exDate || null,
        plan: String(row.IMPL_PLAN_PROFILE || `10派${per10}元`).trim(),
        progress: progress || null,
        amount: (per10 / 10) * shares
      });
    }
  }
  const divList = [...divMap.values()].sort((a, b) => String(b.reportDate || b.exDate || '').localeCompare(String(a.reportDate || a.exDate || '')));
  const dividendTotal = divList.reduce((sum, item) => sum + item.amount, 0);

  const events = [];
  if (ipoTotal > 0) {
    events.push({
      date: listedAt || dateText(ipoRow?.ONLINE_ISSUE_DATE),
      type: '首发上市 (IPO)',
      amount: ipoTotal,
      price: numeric(ipoRow?.ISSUE_PRICE),
      note: String(ipoRow?.ISSUE_WAY || '首次公开发行').trim()
    });
  }
  let seoTotal = 0;
  for (const row of zfRows) {
    const amount = numeric(row.NET_RAISE_FUNDS) ?? numeric(row.TOTAL_RAISE_FUNDS) ?? 0;
    if (!(amount > 0)) continue;
    seoTotal += amount;
    events.push({
      date: dateText(row.LISTING_DATE) || dateText(row.NOTICE_DATE) || dateText(row.REG_DATE),
      type: '增发 / 定增',
      amount,
      price: numeric(row.ISSUE_PRICE),
      note: String(row.ISSUE_WAY_EXPLAIN || '定向增发').trim()
    });
  }
  let allotmentTotal = 0;
  for (const row of pgRows) {
    const amount = numeric(row.TOTAL_RAISE_FUNDS) ?? numeric(row.NET_RAISE_FUNDS) ?? 0;
    if (!(amount > 0)) continue;
    allotmentTotal += amount;
    events.push({
      date: dateText(row.EQUITY_RECORD_DATE) || dateText(row.NOTICE_DATE),
      type: '配股',
      amount,
      price: numeric(row.ISSUE_PRICE),
      note: String(row.EVENT_EXPLAIN || '配股募资').trim()
    });
  }
  let cbTotal = 0;
  for (const row of cbRows) {
    const scaleYi = numeric(row.ACTUAL_ISSUE_SCALE);
    if (!(scaleYi > 0)) continue;
    const amount = scaleYi * 1e8;
    cbTotal += amount;
    events.push({
      date: dateText(row.PUBLIC_START_DATE) || dateText(row.LISTING_DATE),
      type: '可转债',
      amount,
      price: null,
      note: String(row.SECURITY_NAME_ABBR || '可转换公司债券').trim()
    });
  }

  events.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  const ipoCount = ipoTotal > 0 ? 1 : 0;
  const seoCount = events.filter(item => item.type === '增发 / 定增').length;
  const allotmentCount = events.filter(item => item.type === '配股').length;
  const cbCount = events.filter(item => item.type === '可转债').length;
  const financingCount = ipoCount + seoCount + allotmentCount + cbCount;
  const financingTotal = ipoTotal + seoTotal + allotmentTotal + cbTotal;
  const available = Boolean(survey || bonus || dividends || convertibleBonds);

  return {
    available,
    listedAt,
    dividendCount: divList.length,
    dividendTotal,
    financingCount,
    financingTotal,
    ratio: financingTotal > 0 ? dividendTotal / financingTotal : null,
    breakdown: {
      ipoCount, ipoTotal,
      seoCount, seoTotal,
      allotmentCount, allotmentTotal,
      cbCount, cbTotal
    },
    events: events.slice(0, 20),
    recentDividends: divList.slice(0, 8)
  };
}

function classifyNotices(stock, rows) {
  const groups = {};
  for (const rule of NOTICE_RULES) groups[rule.key] = [];
  const list = Array.isArray(rows) ? rows : [];
  let minDate = null, maxDate = null;
  let scannedCount = 0;
  for (const item of list) {
    const title = String(item?.title || '').trim();
    const artCode = String(item?.art_code || '').trim();
    if (!title) continue;
    const codes = Array.isArray(item.codes) ? item.codes : [];
    if (codes.length && !codes.some(entry => String(entry?.stock_code) === stock.code)) continue;
    scannedCount++;
    const date = dateText(item.notice_date) || dateText(item.display_time);
    if (date) {
      if (!minDate || date < minDate) minDate = date;
      if (!maxDate || date > maxDate) maxDate = date;
    }
    for (const rule of NOTICE_RULES) {
      if (!rule.pattern.test(title)) continue;
      const bucket = groups[rule.key];
      if (bucket.length < 6 && (!artCode || !bucket.some(existing => existing.artCode === artCode))) {
        bucket.push({
          date,
          title,
          artCode: /^[A-Za-z0-9_-]{8,48}$/.test(artCode) ? artCode : null
        });
      }
    }
  }
  return {
    available: Array.isArray(rows),
    scannedCount,
    dateRange: minDate && maxDate ? {from: minDate, to: maxDate} : null,
    groups
  };
}

async function loadGovernance(input, request = fetch) {
  const stock = stockCode(input);
  const emCode = stock.secu.split('.')[1] + stock.code;
  const divParams = new URLSearchParams({
    reportName: 'RPT_SHAREBONUS_DET',
    columns: 'SECUCODE,SECURITY_CODE,REPORT_DATE,ASSIGN_PROGRESS,PRETAX_BONUS_RMB,TOTAL_SHARES,IMPL_PLAN_PROFILE,EX_DIVIDEND_DATE,NOTICE_DATE',
    filter: `(SECUCODE="${stock.secu}")`,
    pageNumber: '1',
    pageSize: '200',
    sortColumns: 'REPORT_DATE',
    sortTypes: '-1',
    source: 'WEB',
    client: 'WEB'
  });
  const cbParams = new URLSearchParams({
    reportName: 'RPT_BOND_CB_LIST',
    columns: 'SECURITY_CODE,SECURITY_NAME_ABBR,CONVERT_STOCK_CODE,ACTUAL_ISSUE_SCALE,PUBLIC_START_DATE,LISTING_DATE',
    filter: `(CONVERT_STOCK_CODE="${stock.code}")`,
    pageNumber: '1',
    pageSize: '50',
    source: 'WEB',
    client: 'WEB'
  });
  const noticeParams = new URLSearchParams({
    sr: '-1',
    page_size: '100',
    page_index: '1',
    ann_type: 'A',
    client_source: 'web',
    stock_list: stock.code,
    f_node: '0',
    s_node: '0'
  });

  const [surveyRes, bonusRes, divRes, cbRes, noticeRes] = await Promise.allSettled([
    fetchJson(`${EM_F10_BASE}CompanySurvey/PageAjax?code=${emCode}`, request, 10000),
    fetchJson(`${EM_F10_BASE}BonusFinancing/PageAjax?code=${emCode}`, request, 10000),
    fetchJson(`${EM_DATA_API}?${divParams}`, request, 10000),
    fetchJson(`${EM_DATA_API}?${cbParams}`, request, 10000),
    fetchJson(`${EM_NOTICE_API}?${noticeParams}`, request, 10000)
  ]);

  const warnings = [];
  const survey = surveyRes.status === 'fulfilled' ? surveyRes.value : null;
  const bonus = bonusRes.status === 'fulfilled' ? bonusRes.value : null;
  const dividends = divRes.status === 'fulfilled' && divRes.value?.success !== false ? (divRes.value?.result?.data || []) : null;
  const convertibleBonds = cbRes.status === 'fulfilled' && cbRes.value?.success !== false ? (cbRes.value?.result?.data || []) : null;
  const noticeRows = noticeRes.status === 'fulfilled' && Array.isArray(noticeRes.value?.data?.list) ? noticeRes.value.data.list : null;

  if (!dividends && !bonus) warnings.push('历年派现与股权募资数据暂未获取。');
  if (!noticeRows) warnings.push('公开公告列表暂未获取。');

  const capital = parseCapital(stock, {survey, bonus, dividends, convertibleBonds});
  const notices = classifyNotices(stock, noticeRows);

  return {
    stock,
    capital,
    notices,
    source: '东方财富 F10 分红融资与公开公告接口',
    fetchedAt: new Date().toISOString(),
    warnings
  };
}

module.exports = {loadGovernance, parseCapital, classifyNotices, noticeUrl, NOTICE_RULES};
