"""Read product and option evidence without evaluating shop scripts."""
import json
import re
from urllib.parse import urlsplit

if __package__:
    from .collect_happyland import parse, Tree
else:
    from collect_happyland import parse, Tree


def krw(value):
    if isinstance(value, str) and value.isdigit():
        value = int(value)
    if type(value) not in (float, int) or value <= 0 or int(value) != value:
        raise ValueError('Invalid KRW price')
    return int(value)


def one(rows):
    found = list(rows)
    if len(found) != 1:
        raise ValueError('Missing or ambiguous variant')
    return found[0]


def digital_product(body, target):
    match = re.search(r'overpass\.require\.define\("__GOODS__",\s*JSON\.parse\(\s*', body)
    if not match:
        raise ValueError('Missing goods data')
    encoded, _ = json.JSONDecoder().raw_decode(body, match.end())
    data = json.loads(encoded)
    goods = data['gdGoods']
    if (goods['modelNm'] != target['sku'] or target['color'] not in goods['goodsNm'].split()
            or goods['goodsNo'] != urlsplit(target['url']).path.split('/')[-1]):
        raise ValueError('Product identity mismatch')
    groups = data['goodsItemDetail']['goodsItemGroups']
    sizes = one(g for g in groups if g['last'] is True and '사이즈' in g['groupNm'])
    label = target.get('labels', {}).get('size', target['size'])
    if not re.fullmatch(re.escape(target['size']) + r'(?:\([^()]+\))?', label):
        raise ValueError('Size label mismatch')
    item = one(i for items in sizes['items'].values() for i in items
               if i['goodsNo'] == goods['goodsNo'] and i['optValNm'] == label)
    form = {'goodsNo': goods['goodsNo'], 'goodsTypeCd': goods['goodsTypeCd'],
            'optValNm1': item['optValNm1']}
    return {'base_krw': krw(goods['prPricemgrInfo']['customerSalePrice']),
            'form': form, 'item': item['itemNo'], 'label': label,
            'uniform_price': goods['multiPriceYn'] == 'N'}


def digital_option(product, status):
    row = status[product['item']]
    if (row['itemNo'] != product['item'] or row['goodsNo'] != product['form']['goodsNo']
            or row['optValNm1'] != product['form']['optValNm1']
            or row['optValNm2'] != product['label']):
        raise ValueError('Option identity mismatch')
    quantity = row['salePossQty']
    if type(quantity) is not int or quantity < 0:
        raise ValueError('Invalid quantity')
    state = (row['goodsStatCd'], row['goodsStatNm'])
    if state == ('30', '일시품절') and quantity == 0:
        return {'availability': 'sold_out_displayed', 'price_krw': None, 'reported_qty': 0}
    if state == ('10', '정상판매') and quantity > 0 and product['uniform_price']:
        return {'availability': 'selectable_displayed', 'price_krw': product['base_krw'],
                'reported_qty': quantity}
    raise ValueError('Inconclusive price or status')


def godomall_product(body, target):
    data = parse(body, target['url'])
    if data['sku'] != target['sku']:
        raise ValueError('Product identity mismatch')
    return {'base_krw': krw(data['sale_price_krw']), 'options': data['options']}


def godomall_option(product, target):
    item = one(o for o in product['options'] if o['color'] == target['color'] and o['size'] == target['size'])
    if item['state'] == 'sold_out_displayed':
        return {'availability': 'sold_out_displayed', 'price_krw': None}
    if item['state'] == 'selectable_displayed' and item['additional_price_krw_candidate'] == 0:
        return {'availability': 'selectable_displayed', 'price_krw': product['base_krw']}
    raise ValueError('Inconclusive option or surcharge')


def structured_product(body, target):
    """Schema.org Product / ProductGroup from a JSON response or JSON-LD blocks."""
    if body.lstrip().startswith(('{', '[')):
        blocks = [json.loads(body)]
    else:
        blocks = []
        for script in Tree(body).root.all('script', type='application/ld+json'):
            try:
                blocks.append(json.loads(''.join(script.children)))
            except ValueError:
                continue

    def variants(node, parent=None):
        if isinstance(node, list):
            for child in node:
                yield from variants(child, parent)
        elif isinstance(node, dict):
            if '@graph' in node:
                yield from variants(node['@graph'])
            if node.get('@type') == 'ProductGroup':
                yield from variants(node.get('hasVariant'), node.get('productGroupID'))
            elif node.get('@type') == 'Product':
                if target['sku'] in (node.get('sku'), node.get('mpn'), parent):
                    yield node

    item = one(v for v in variants(blocks) if v.get('color') == target['color']
               and str(v.get('size')) == target['size'])
    offers = item['offers']
    offer = one(offers if isinstance(offers, list) else [offers])
    if offer.get('@type') != 'Offer' or offer.get('priceCurrency') != 'KRW':
        raise ValueError('Expected a KRW offer')
    return {'base_krw': krw(offer['price']), 'status': offer.get('availability')}


def structured_option(product):
    state = product['status']
    if state in ('https://schema.org/InStock', 'http://schema.org/InStock'):
        return {'availability': 'selectable_displayed', 'price_krw': product['base_krw']}
    if state in ('https://schema.org/OutOfStock', 'http://schema.org/OutOfStock'):
        return {'availability': 'sold_out_displayed', 'price_krw': None}
    raise ValueError('Unrecognized availability')
