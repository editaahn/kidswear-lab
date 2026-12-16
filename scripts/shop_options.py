"""Read size-level offers from the anonymous product data used by four storefronts."""
import json
import re
from urllib.parse import urlencode, urlsplit, parse_qs

if __package__:
    from .watch_sources import krw, one
else:
    from watch_sources import krw, one


def require(condition, message):
    if not condition:
        raise ValueError(message)


def field(pattern, body):
    match = re.search(pattern, body)
    require(match, 'Missing product field')
    return match[1]


def sizes_result(target, name, price, rows):
    states = {}
    for size, quantity, active, sold in rows:
        require(isinstance(size, str) and size and size not in states, 'Ambiguous size')
        require(type(quantity) is int and quantity >= 0, 'Invalid stock value')
        if quantity > 0 and active:
            states[size] = 'selectable_displayed'
        elif quantity == 0 and sold:
            states[size] = 'sold_out_displayed'
        else:
            states[size] = 'unknown'
    state = states.get(target['size'], 'unknown')
    require(state != 'unknown', 'Missing or inconclusive size')
    return {'product_name': name, 'size_states': states, 'availability': state,
            'price_krw': krw(price) if state == 'selectable_displayed' else None}


def fnf_product(body, target):
    # The deployment ID can change between runs. Use the current public product page.
    raw = field(r'<script[^>]+id="__NEXT_DATA__"[^>]*>([\s\S]*?)</script>', body)
    page = json.loads(raw)
    sku = target['sku']
    require(page['query']['productId'] == sku and page['page'] == '/product-detail/[productId]'
            and page['gssp'] and re.fullmatch(r'[a-zA-Z0-9_-]+', page['buildId'])
            and re.fullmatch(r'[a-zA-Z0-9-]+', sku), 'Unexpected Next product route')
    info = page['props']['pageProps']['data']
    require(info['erpGoodsNo'] == sku and info['color'] == target['color'], 'Wrong product')
    return {'base_krw': krw(info['price']['discounted']),
            'path': f"/_next/data/{page['buildId']}/product-detail/{sku}.json?productId={sku}"}


def fnf_options(payload, target):
    data = payload['pageProps']['data']
    require(data['erpGoodsNo'] == target['sku'] and data['color'] == target['color']
            and data['isKids'] is True and data['status']['code'] == 'IN_PROGRESS_SALE',
            'Unmatched or unavailable product')
    rows = [(i['size'], i['quantity'], i['status'] == 'IN_PROGRESS_SALE',
             i['status'] == 'TEMPORARILY_SOLD_OUT') for i in data['itemOptions']
            if i['skuNo'] == target['sku'] + i['size'] and i['isReservationGoods'] is False]
    return sizes_result(target, data['name']['pc'], data['price']['discounted'], rows)


def nstation_product(body, target):
    path = urlsplit(target['url']).path
    require(path == '/goods/detail/' + target['sku'] and target['url'] + '/options' in body,
            'Missing product option URL')
    info = field(r'var goodsInfo\s*=\s*\{([^}]+)\}', body)
    require(field(r"id:\s*'(\d+)'", info) == target['sku'], 'Wrong product number')
    return {'base_krw': krw(field(r'dcPrice:\s*(\d+)', info)), 'path': path + '/options'}


def nstation_options(payload, target):
    require(str(payload['goodsId']) == target['sku'] and payload['_isFunding'] is False, 'Wrong product')
    group = one(o for o in payload['options'] if o['_name'] == target['color'])
    selected = one(o for o in group['sub'] if o['_name'] == target['size'])
    return sizes_result(target, payload['_name'], selected['_price'],
                        [(o['_name'], o['_qty'], True, True) for o in group['sub']])


def newbalance_product(body, target):
    params = parse_qs(urlsplit(target['url']).query)
    require(params.get('styleCode') == [target['sku']] and params.get('colCode') == [target['colorCode']],
            'Wrong style or color')
    path = '/product/light/getOtherColorOptInfo.action'
    # Some product pages load the option request code in a separate script.
    require(target['sku'] in body and 'eg:salePrice' in body, 'Missing New Balance product')
    query = urlencode({'comStyleCode': field(r"comStyleCode\s*:\s*'([A-Z0-9]+)'", body),
                       'styleCode': target['sku'], 'colCode': target['colorCode']})
    return {'base_krw': krw(field(r'property="eg:salePrice" content="(\d+)"', body)),
            'path': path + '?' + query}


def newbalance_options(payload, target):
    items = [i for i in payload['prodOpt'] if i['StyleCode'] == target['sku']
             and i['ColCode'] == target['colorCode'] and i['ColName'] == target['color']]
    item = one(i for i in items if i['SizeCode'] == target['size'])
    rows = []
    for i in items:
        code = i['SizeCode']
        require(i['ProdCode'] == target['sku'] + target['colorCode'] + code and not i['Width'],
                'Ambiguous product code')
        qty = payload['prodStock'][target['colorCode'] + '_※_' + code]
        require(qty == i['Qty'] and i['ProdStatus'] == '210120', 'Conflicting option evidence')
        rows.append((code, qty, True, True))
    return sizes_result(target, item['DispStyleName'], item['Price'], rows)


def goodwear_product(body, target):
    require(urlsplit(target['url']).path == '/product/' + target['sku'] + '/detail'
            and target['sku'] in body, 'Wrong product')
    price = field(r'"@type"\s*:\s*"Offer"\s*,\s*"price"\s*:\s*"(\d+)(?:\.0+)?"', body)
    return {'base_krw': krw(price), 'path': '/product/api/view.json?' + urlencode({'godNo': target['sku']})}


def goodwear_options(payload, target):
    goods = payload['goods']
    item = goods['god']
    require(payload['result'] == 'Y' and item['godNo'] == target['sku']
            and item['godSaleSectCd'] == 'SALE_PROGRS' and item['colorNm'] == target['color'],
            'Unexpected product, color or sale status')
    rows = [(o['optValNm1'], o['totUsefulInvQty'], o['itmStatCd'] == 'SALE_PROGRS',
             o['itmStatCd'] == 'SLDOUT') for o in goods['cnsgnSingleGoditmList']
            if o['godNo'] == target['sku'] and o['itmNm'] == o['optValNm1']]
    return sizes_result(target, item['godNm'], goods['dspGodPrc']['salePrc'], rows)


ADAPTERS = {'fnf': (fnf_product, fnf_options), 'nstation': (nstation_product, nstation_options),
            'newbalance': (newbalance_product, newbalance_options), 'goodwear': (goodwear_product, goodwear_options)}


def verify(shop, source, target, product):
    payload = json.loads(shop.read(shop.origin + product['path']))
    result = ADAPTERS[source][1](payload, target)
    if result['price_krw'] is not None:
        require(result['price_krw'] == product['base_krw'], 'Page and JSON prices differ')
    return result
