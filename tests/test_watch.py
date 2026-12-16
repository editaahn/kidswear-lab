import datetime as dt
import json
import sqlite3
import unittest
from unittest.mock import patch

from scripts import watch_offers as watch, watch_sources as sources, watch_report

ORIGIN = 'https://shop.invalid'
TARGET = dict(url=ORIGIN + '/P1', sku='AB1', size='90', color='크림', store='shop')
STORE = dict(origin=ORIGIN, source='digital-ak', steps=[{'field': 'size'}])


def page():
    goods = dict(goodsNo='P1', modelNm='AB1', goodsNm='AB1 크림', goodsTypeCd='101', multiPriceYn='N',
                 prPricemgrInfo={'customerSalePrice': 10000})
    items = [dict(itemNo=size, goodsNo='P1', optValNm=size, optValNm1='사이즈', salePossQty=0)
             for size in ('80', '90')]
    group = dict(last=True, groupNm='사이즈', items={'사이즈': items})
    data = dict(gdGoods=goods, goodsItemDetail={'goodsItemGroups': [group]})
    return 'overpass.require.define("__GOODS__", JSON.parse(' + json.dumps(json.dumps(data)) + '))'


def status():
    return {size: dict(goodsNo='P1', itemNo=size, optValNm1='사이즈', optValNm2=size,
                       goodsStatCd=code, goodsStatNm=name, salePossQty=count)
            for size, code, name, count in [('80', '30', '일시품절', 0), ('90', '10', '정상판매', 3)]}


class TestWatch(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.now = watch.clock()

    def test_shared_variant_request_and_daily_guard(self):
        targets = {'a': TARGET, 'b': dict(TARGET, size='80')}
        with patch.object(watch.Shop, 'wait'), patch.object(watch, 'request',
                side_effect=[(404, ''), (200, page()), (200, json.dumps(status()))]) as fetch:
            rows, counts = watch.refresh(self.db, targets, {'shop': STORE})
            self.assertEqual(counts[ORIGIN], 3)
            self.assertEqual(rows[0]['reported_qty'], 3)
            self.assertEqual(rows[1]['availability'], 'sold_out_displayed')
            again, _ = watch.refresh(self.db, targets, {'shop': STORE})
            self.assertTrue(all(r['status'] == 'not_due' for r in again))
            self.assertEqual(fetch.call_count, 3)

    def test_price_only_and_restock(self):
        last = dict(verified_at=self.now.isoformat(), base_krw=10000)
        for expected, target, base in [(None, TARGET, 10000), ('price_drop', TARGET, 9900),
                                       ('target_price', dict(TARGET, targetKrw=10500), 10100),
                                       ('restock_watch', dict(TARGET, watchRestock=True), 10000)]:
            self.assertEqual(watch.reason_to_check(target, base, last, self.now), expected)
        self.assertEqual(watch.reason_to_check(TARGET, 10000, last, self.now + dt.timedelta(days=3)), 'periodic')
        with patch.object(watch.Shop, 'read', return_value=page()) as read:
            row = watch.observe('a', TARGET, STORE, watch.Shop(ORIGIN), last, self.now)
            self.assertEqual(row['method'], 'price_only')
            read.assert_called_once_with(TARGET['url'])

    def test_restriction_stops_only_affected_origin(self):
        other = 'https://other.invalid'
        targets = {'a': TARGET, 'b': dict(TARGET, size='80'),
                   'c': dict(TARGET, url=other + '/P1', store='other')}
        stores = {'shop': STORE, 'other': dict(STORE, origin=other)}
        with patch.object(watch.Shop, 'wait'), patch.object(watch, 'browser_check') as browser, patch.object(
                watch, 'request', side_effect=[(404, ''), (200, page()), (429, ''), (404, ''),
                                               (200, page()), (200, json.dumps(status()))]):
            rows, counts = watch.refresh(self.db, targets, stores)
            self.assertEqual(counts, {ORIGIN: 3, other: 3})
            self.assertEqual([r['availability'] for r in rows], ['unknown', 'unknown', 'selectable_displayed'])
            browser.assert_not_called()

    def test_mismatch_and_ambiguous_status(self):
        product = sources.digital_product(page(), TARGET)
        data = status()
        data['90']['goodsNo'] = 'WRONG'
        with self.assertRaises(ValueError):
            sources.digital_option(product, data)
        with patch.object(watch.Shop, 'read', side_effect=[page(), '{}']), patch.object(
                watch, 'browser_check', return_value={'availability': 'selection_disabled', 'price_krw': None}):
            row = watch.observe('a', TARGET, STORE, watch.Shop(ORIGIN), {}, self.now)
            self.assertEqual(row['method'], 'browser')
            self.assertEqual(row['availability'], 'selection_disabled')

    def test_restock_after_failed_verification_keeps_last_good_status(self):
        target = dict(TARGET, watchRestock=True, size='80')
        original = self.now - dt.timedelta(days=3)
        failed = self.now - dt.timedelta(days=2)
        current = status()
        current['80'].update(goodsStatCd='10', goodsStatNm='정상판매', salePossQty=2)
        with patch.object(watch, 'clock') as timer, patch.object(watch.Shop, 'read') as read:
            timer.return_value = original
            read.side_effect = [page(), json.dumps(status())]
            watch.refresh(self.db, {'a': target}, {'shop': STORE})
            timer.return_value = failed
            read.side_effect = [watch.StopStore('HTTP 403')]
            watch.refresh(self.db, {'a': target}, {'shop': STORE})
            timer.return_value = self.now
            read.side_effect = [page(), json.dumps(current)]
            rows, _ = watch.refresh(self.db, {'a': target}, {'shop': STORE})
            self.assertEqual(rows[0]['events'], ['restocked'])

    def test_structured_variants(self):
        offer = dict(priceCurrency='KRW', price='21000', availability='https://schema.org/InStock')
        offer['@type'] = 'Offer'
        variant = {'@type': 'Product', 'color': '크림', 'size': '90', 'offers': offer}
        body = json.dumps({'@type': 'ProductGroup', 'productGroupID': 'AB1', 'hasVariant': [variant]})
        for source in [body, '<script type="application/ld+json">' + body + '</script>']:
            product = sources.structured_product(source, TARGET)
            self.assertEqual(sources.structured_option(product)['price_krw'], 21000)
            with self.assertRaises(ValueError):
                sources.structured_product(source, dict(TARGET, size='80'))

    def test_candidate_import_is_scoped_and_idempotent(self):
        report = json.loads((watch.ROOT / 'samples/danawa_comparison_20261211.json').read_text())
        for _ in range(2):
            watch_report.import_candidates(self.db, report, {'AB2672SE05'})
        self.assertEqual(self.db.execute('SELECT count(*) FROM candidates').fetchone()[0], 5)
