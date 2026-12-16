"""Store dated Danawa price candidates separately from verified option evidence."""
import html
import json
from pathlib import Path
from urllib.parse import urlsplit

if __package__:
    from .daily_history import KST, timestamp
else:
    from daily_history import KST, timestamp


def import_candidates(db, report, models):
    if report['source'] != 'Danawa MCP' or report['currency'] != 'KRW':
        raise ValueError('Unexpected comparison source')
    with db:
        db.execute('''CREATE TABLE IF NOT EXISTS candidates(
            sku TEXT, platform TEXT, listing TEXT, observed TEXT, price INTEGER, url TEXT,
            PRIMARY KEY(sku, platform, listing, observed))''')
        for product in report['products']:
            sku = product['sku']
            if sku not in models or product['source_model'] != sku or product['catalog_match_status'] != 'exact_brand_model':
                continue
            for offer in product['offers']:
                price = offer['price_krw']
                if offer['identity_status'] != 'title_model_candidate' or type(price) is not int or price <= 0:
                    continue
                url = urlsplit(offer['purchase_url'])
                if url.scheme != 'https' or url.netloc != 'prod.danawa.com' or not offer['listing_id']:
                    raise ValueError('Invalid Danawa listing')
                at = timestamp(offer['observed_at']).astimezone(KST).isoformat()
                db.execute('INSERT OR IGNORE INTO candidates VALUES (?,?,?,?,?,?)',
                           (sku, offer['platform'], str(offer['listing_id']), at, price, offer['purchase_url']))


def export(db, directory, watches, now):
    records = []
    for key, target in watches.items():
        for raw, in db.execute('SELECT record FROM history WHERE target=? ORDER BY rowid DESC', (key,)):
            row = json.loads(raw)
            if all(row[k] == target[k] for k in ('store', 'url', 'sku', 'color', 'size')):
                records.append(row)
                break
    candidates = []
    if db.execute("SELECT name FROM sqlite_master WHERE name='candidates'").fetchone():
        for sku in sorted({v['sku'] for v in watches.values()}):
            rows = db.execute('''SELECT platform,price,url,observed FROM candidates
                WHERE sku=? AND observed=(SELECT max(observed) FROM candidates WHERE sku=?)
                ORDER BY price,platform''', (sku, sku))
            for platform, price, url, observed in rows:
                candidates.append(dict(sku=sku, platform=platform, price_krw=price, url=url, at=observed))
    report = dict(generated_at=now.isoformat(), observations=records, candidates=candidates)
    parts = ['''<!doctype html><html lang="ko"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>아동복 관심 상품</title>
    <style>body{font:16px/1.6 system-ui;margin:4% auto;max-width:920px;padding:0 18px;color:#19312d}
    table{width:100%;text-align:left;border-collapse:collapse}td,th{border-bottom:1px solid #ddd;
    padding:8px}a{color:#006b61}small{color:#576560}section{overflow:auto}td{white-space:nowrap}
    h2{margin-top:2em;font-size:1.2em}</style><h1>아동복 관심 상품</h1>
    <small>판매처 표시 가격 · 배송비 별도 · 한국 시간</small>''']
    states = {'selectable_displayed': '판매 가능 표시', 'selection_disabled': '선택 비활성',
              'sold_out_displayed': '품절 표시', 'unknown': '확인 불가'}
    names = {'digital-ak': '디지털AK', 'happyland': '해피랜드몰'}
    stores = json.loads((Path(__file__).resolve().parents[1] / 'config/browser_stores.json').read_text())
    names.update({code: info['name'] for code, info in stores.items() if info.get('name')})
    for sku in sorted({v['sku'] for v in watches.values()}):
        title = next((r['product_name'] for r in records if r['sku'] == sku and r.get('product_name')), '')
        parts.append('<h2>' + html.escape((title + ' · ' if title else '') + sku) + '</h2><section><table><tr><th>판매처</th><th>옵션</th>'
                     '<th>표시가</th><th>판매 상태</th><th>조회 시각</th></tr>')
        for row in records + candidates:
            if row['sku'] != sku:
                continue
            option = '미확인'
            status = '다나와 후보'
            name = row.get('platform')
            price = row['price_krw']
            if 'store' in row:
                name = names.get(row['store'], row['store'])
                option = row['color'] + ' · ' + row['size']
                status = states[row['availability']]
                if row.get('method') == 'price_only':
                    status = '대표가만 갱신'
                    price = row['base_krw']
            at = timestamp(row['at']).astimezone(KST).strftime('%m/%d %H:%M')
            amount = f'{price:,}원' if price else '—'
            parts.append(f'<tr><td><a href="{html.escape(row["url"], quote=True)}">{html.escape(name)}</a></td>'
                         f'<td>{html.escape(option)}</td><td>{amount}</td><td>{status}</td><td>{at}</td></tr>')
        parts.append('</table></section>')
        for row in records:
            if row['sku'] != sku or not row.get('size_states'):
                continue
            sizes = ' · '.join(f'{size} {states[state]}' for size, state in row['size_states'].items())
            parts.append('<small>' + html.escape(names.get(row['store'], row['store']) + '  ' + sizes) + '</small>')
    for filename, content in [('latest.json', json.dumps(report, ensure_ascii=False, indent=2)),
                              ('index.html', ''.join(parts) + '</html>')]:
        temp = directory / (filename + '.tmp')
        temp.write_text(content, encoding='utf-8')
        temp.replace(directory / filename)
