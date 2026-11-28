const {test} = require('node:test');
const assert = require('node:assert/strict');
const {loadGovernance, parseCapital, classifyNotices, noticeUrl} = require('../electron/governance.cjs');
const {stockCode} = require('../electron/data.cjs');

test('派现募资汇总准确过滤预案、重复记录与其他公司，并包含可转债', () => {
  const stock = stockCode('600487');
  const cap = parseCapital(stock, {
    survey: {fxxg: [{SECURITY_CODE: '600487', LISTING_DATE: '2003-08-22 00:00:00', TOTAL_FUNDS: 4e8, ISSUE_PRICE: 11.2}]},
    bonus: {
      zfmx: [
        {SECURITY_CODE: '600487', LISTING_DATE: '2020-12-16 00:00:00', NET_RAISE_FUNDS: 50e8, ISSUE_PRICE: 12.31, ISSUE_WAY_EXPLAIN: '非公开发行'},
        {SECURITY_CODE: '000001', LISTING_DATE: '2020-01-01', NET_RAISE_FUNDS: 99e8}
      ],
      pgmx: [{SECURITY_CODE: '600487', NOTICE_DATE: '2012-05-01', TOTAL_RAISE_FUNDS: 6e8, ISSUE_PRICE: 10}]
    },
    dividends: [
      {SECURITY_CODE: '600487', REPORT_DATE: '2025-12-31', EX_DIVIDEND_DATE: '2026-06-29', PRETAX_BONUS_RMB: 2.5, TOTAL_SHARES: 20e8, ASSIGN_PROGRESS: '实施分配', IMPL_PLAN_PROFILE: '10派2.5元'},
      {SECURITY_CODE: '600487', REPORT_DATE: '2025-12-31', EX_DIVIDEND_DATE: '2026-06-29', PRETAX_BONUS_RMB: 2.5, TOTAL_SHARES: 20e8, ASSIGN_PROGRESS: '实施分配'},
      {SECURITY_CODE: '600487', REPORT_DATE: '2026-06-30', PRETAX_BONUS_RMB: 1.0, TOTAL_SHARES: 20e8, ASSIGN_PROGRESS: '董事会预案'},
      {SECURITY_CODE: '000001', REPORT_DATE: '2025-12-31', PRETAX_BONUS_RMB: 10, TOTAL_SHARES: 20e8, ASSIGN_PROGRESS: '实施分配'}
    ],
    convertibleBonds: [
      {CONVERT_STOCK_CODE: '600487', SECURITY_NAME_ABBR: '亨通转债', ACTUAL_ISSUE_SCALE: 17.33, PUBLIC_START_DATE: '2019-03-19'},
      {CONVERT_STOCK_CODE: '600519', SECURITY_NAME_ABBR: '其他转债', ACTUAL_ISSUE_SCALE: 50}
    ]
  });
  assert.equal(cap.available, true);
  assert.equal(cap.listedAt, '2003-08-22');
  assert.equal(cap.dividendCount, 1);
  assert.equal(cap.dividendTotal, 5e8);
  assert.equal(cap.financingCount, 4);
  assert.ok(Math.abs(cap.financingTotal - 77.33e8) < 1);
  assert.ok(Math.abs(cap.ratio - 5 / 77.33) < 1e-6);
  assert.equal(cap.events.length, 4);
});

test('公告雷达按五大主题归类，拒绝其他股票与非法公告编号', () => {
  const stock = stockCode('600487');
  const res = classifyNotices(stock, [
    {art_code: 'AN202608261828492618', notice_date: '2026-08-27', title: '关于2026年上半年度亨通财务有限公司的风险持续评估报告的公告', codes: [{stock_code: '600487'}]},
    {art_code: 'AN202607201827147230', notice_date: '2026-07-21', title: '关于分拆所属子公司至科创板上市进展公告', codes: [{stock_code: '600487'}]},
    {art_code: 'AN202609241829867513', notice_date: '2026-09-25', title: '2026年度向特定对象发行A股股票预案', codes: [{stock_code: '600487'}]},
    {art_code: 'AN202608261828492622', notice_date: '2026-08-27', title: '关于追加2026年度日常关联交易预计的公告', codes: [{stock_code: '600487'}]},
    {art_code: 'AN202608211828265645', notice_date: '2026-08-22', title: '关于控股股东部分股权解除质押及质押公告', codes: [{stock_code: '600487'}]},
    {art_code: 'AN999999999999999999', notice_date: '2026-08-22', title: '其他公司分拆上市公告', codes: [{stock_code: '000001'}]},
    {art_code: '../evil', notice_date: '2026-08-22', title: '关于财务公司金融服务协议公告', codes: [{stock_code: '600487'}]}
  ]);
  assert.equal(res.scannedCount, 6);
  assert.equal(res.groups.financeCompany.length, 2);
  assert.equal(res.groups.financeCompany[1].artCode, null);
  assert.equal(res.groups.spinoff.length, 1);
  assert.equal(res.groups.refinancing.length, 1);
  assert.equal(res.groups.relatedParty.length, 1);
  assert.equal(res.groups.pledge.length, 1);
  assert.equal(noticeUrl('600487', 'AN202608261828492618'), 'https://data.eastmoney.com/notices/detail/600487/AN202608261828492618.html');
  assert.throws(() => noticeUrl('600487', '../bad'), /公告编号无效/);
  assert.throws(() => noticeUrl('invalid', 'AN202608261828492618'), /六位/);
});

test('部分子接口失败时降级返回可用数据，不阻断整体分析', async () => {
  const data = await loadGovernance('600487', async url => {
    if (url.includes('np-anotice-stock')) throw new Error('timeout');
    if (url.includes('CompanySurvey')) return {ok: true, json: async () => ({fxxg: [{SECURITY_CODE: '600487', LISTING_DATE: '2003-08-22', TOTAL_FUNDS: 4e8}]})};
    if (url.includes('BonusFinancing')) return {ok: true, json: async () => ({zfmx: [], pgmx: []})};
    if (url.includes('RPT_SHAREBONUS_DET')) return {ok: true, json: async () => ({result: {data: [{SECURITY_CODE: '600487', REPORT_DATE: '2025-12-31', PRETAX_BONUS_RMB: 2, TOTAL_SHARES: 10e8, ASSIGN_PROGRESS: '实施分配'}]}} )};
    return {ok: true, json: async () => ({result: {data: []}})};
  });
  assert.equal(data.capital.available, true);
  assert.equal(data.capital.dividendTotal, 2e8);
  assert.equal(data.notices.available, false);
  assert.ok(data.warnings.some(w => w.includes('公告')));
});
