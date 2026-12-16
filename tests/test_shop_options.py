import json
import unittest
from unittest.mock import Mock

from scripts import shop_options as shops


class ShopOptionTests(unittest.TestCase):
    def test_next_public_build_route_and_sale_price(self):
        target = dict(sku='K-BK', color='BLACK', size='130')
        product = dict(erpGoodsNo='K-BK', color='BLACK', name={'pc': '키즈 다운'}, isKids=True,
                       status={'code': 'IN_PROGRESS_SALE'}, price={'discounted': 12000, 'coupon': 9000},
                       itemOptions=[dict(skuNo='K-BK130', size='130', status='IN_PROGRESS_SALE',
                                         quantity=2, isReservationGoods=False),
                                    dict(skuNo='K-BK140', size='140', status='TEMPORARILY_SOLD_OUT',
                                         quantity=0, isReservationGoods=False)])
        payload = {'pageProps': {'data': product}}
        page = dict(page='/product-detail/[productId]', query={'productId': 'K-BK'},
                    buildId='new-release', gssp=True, props=payload)
        html = '<script id="__NEXT_DATA__" type="application/json">' + json.dumps(page) + '</script>'
        first = shops.fnf_product(html, target)
        self.assertEqual(first['path'], '/_next/data/new-release/product-detail/K-BK.json?productId=K-BK')
        result = shops.fnf_options(payload, target)
        self.assertEqual(result['price_krw'], 12000)
        self.assertEqual(result['size_states']['140'], 'sold_out_displayed')
        product['itemOptions'][0]['quantity'] = 0
        with self.assertRaises(ValueError):
            shops.fnf_options(payload, target)

    def test_new_balance_independent_stock_evidence(self):
        target = dict(sku='K', colorCode='19', color='(19)Black', size='110')
        item = dict(StyleCode='K', ColCode='19', ColName='(19)Black', ProdCode='K19110',
                    SizeCode='110', Width='', ProdStatus='210120', Qty=1, Price=59900, DispStyleName='팬츠')
        response = dict(prodOpt=[item], prodStock={'19_※_110': 1})
        self.assertEqual(shops.newbalance_options(response, target)['price_krw'], 59900)
        item['Qty'] = 0
        with self.assertRaises(ValueError):
            shops.newbalance_options(response, target)

    def test_nstation_exact_color_and_price(self):
        data = {'goodsId': 123, '_name': '키즈', '_isFunding': False, 'options': [
            {'_name': 'BLACK', 'sub': [{'_name': '130', '_qty': 1, '_price': 30000}]}]}
        shop = Mock(origin='https://mall.invalid')
        shop.read.return_value = json.dumps(data)
        target = dict(sku='123', size='130', color='BLACK')
        first = {'path': '/goods/detail/123/options', 'base_krw': 30000}
        self.assertEqual(shops.verify(shop, 'nstation', target, first)['price_krw'], 30000)
        with self.assertRaises(ValueError):
            shops.verify(shop, 'nstation', target, dict(first, base_krw=20000))
        with self.assertRaises(ValueError):
            shops.nstation_options(data, dict(target, color='BLUE'))

    def test_goodwear_distinguishes_missing_and_sold_out(self):
        target = dict(sku='K', size='120', color='그린')
        goods = dict(god=dict(godNo='K', godSaleSectCd='SALE_PROGRS', colorNm='그린', godNm='파자마'),
                     dspGodPrc=dict(salePrc=39900), cnsgnSingleGoditmList=[
                         dict(godNo='K', optValNm1='120', itmNm='120', totUsefulInvQty=0, itmStatCd='SLDOUT')])
        payload = dict(goods=goods, result='Y')
        outcome = shops.goodwear_options(payload, target)
        self.assertIsNone(outcome['price_krw'])
        self.assertEqual(outcome['availability'], 'sold_out_displayed')
        with self.assertRaises(ValueError):
            shops.goodwear_options(payload, dict(target, size='110'))
