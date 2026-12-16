"""Refresh selected offers with bounded, shared requests and optional browser verification."""
import argparse
import datetime as dt
import json
import pathlib
import re
import sqlite3
import subprocess
import time
import urllib.parse
import urllib.robotparser

if __package__:
    from . import shop_options, watch_report, watch_sources as sources
    from .collect_happyland import UA
    from .daily_history import execution_lock, clock, timestamp
else:
    import shop_options, watch_report, watch_sources as sources
    from collect_happyland import UA
    from daily_history import execution_lock, clock, timestamp

ROOT = pathlib.Path(__file__).resolve().parents[1]
DIRECTORY = ROOT / 'data/watch'
DAY = dt.timedelta(days=1)
PARSERS = {'digital-ak': sources.digital_product, 'godomall': sources.godomall_product,
           'structured': sources.structured_product,
           **{name: pair[0] for name, pair in shop_options.ADAPTERS.items()}}


class PageUnavailable(Exception):
    pass


class StopStore(Exception):
    pass


def request(url, form=None):
    args = ['/usr/bin/curl', '--silent', '--show-error', '--proto', '=https', '--user-agent', UA,
            '--connect-timeout', '10', '--max-time', '25', '--max-filesize', '3000000', '--compressed',
            '--write-out', '\n%{http_code}']
    if form:
        args.extend(['--data', urllib.parse.urlencode(form)])
    result = subprocess.run(args + [url], capture_output=True)
    if result.returncode:
        raise StopStore('Transport error ' + str(result.returncode))
    payload, status = result.stdout.rsplit(b'\n', 1)
    body = payload.decode('utf-8', errors='replace')
    if re.search(r'<title[^>]*>\s*(?:Access Denied|Just a moment|Attention Required|접근 제한|로봇 확인)|'
                 r'cf-chl-platform|/cdn-cgi/challenge-platform/', body, re.I):
        raise StopStore('Access challenge')
    return int(status), body


class Shop:
    def __init__(self, origin):
        self.origin = origin
        self.cache = {}
        self.delay = 10
        self.last = None
        self.requests = 0
        self.stopped = None
        self.policy = None

    def wait(self):
        if self.last is not None:
            time.sleep(max(0, self.delay - (time.monotonic() - self.last)))
        self.last = time.monotonic()

    def fetch(self, url, form=None):
        self.wait()
        self.requests += 1
        return request(url, form)

    def read(self, url, form=None):
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme != 'https' or parsed.username or 'https://' + parsed.netloc != self.origin:
            raise ValueError('Store origin mismatch')
        if self.stopped:
            raise StopStore(self.stopped)
        key = (url, tuple(sorted((form or {}).items())))
        if key in self.cache:
            return self.cache[key]
        if self.policy is None:
            code, rules = self.fetch(self.origin + '/robots.txt')
            if code == 404:
                rules = ''
            elif code != 200 or '<html' in rules.lower():
                raise StopStore('Unavailable robots policy: ' + str(code))
            self.policy = urllib.robotparser.RobotFileParser()
            self.policy.parse(rules.splitlines())
            self.delay = max(self.delay, self.policy.crawl_delay(UA) or 0)
        if not self.policy.can_fetch(UA, url):
            raise StopStore('Disallowed path')
        code, body = self.fetch(url, form)
        if code in (404, 410):
            raise PageUnavailable('Page unavailable: ' + str(code))
        if code != 200:
            raise StopStore('HTTP ' + str(code))
        self.cache[key] = body
        return body


def reason_to_check(target, base, last, now):
    if not last:
        return 'initial'
    if target.get('watchRestock'):
        return 'restock_watch'
    if base < last['base_krw']:
        return 'price_drop'
    if base <= target.get('targetKrw', 0):
        return 'target_price'
    if last.get('verification_failed'):
        return 'retry_verification'
    if not last.get('verified_at') or now - timestamp(last['verified_at']) >= dt.timedelta(
            days=target.get('recheckDays', 3)):
        return 'periodic'
    return None


def browser_check(key, shop):
    shop.wait()
    result = subprocess.run(['node', 'scripts/probe_browser.cjs', key], cwd=ROOT,
                            capture_output=True, text=True, timeout=80)
    if not result.stdout.strip():
        raise StopStore('Browser unavailable')
    row = json.loads(result.stdout.strip().splitlines()[-1])
    if row['availability'] == 'unknown':
        raise StopStore('Browser verification failed')
    return {k: row[k] for k in ('availability', 'price_krw')}


def verify(shop, store, target, product):
    if store['source'] in shop_options.ADAPTERS:
        return shop_options.verify(shop, store['source'], target, product)
    if store['source'] == 'digital-ak':
        payload = shop.read(shop.origin + '/goods/itemStatus', product['form'])
        return sources.digital_option(product, json.loads(payload))
    if store['source'] == 'godomall':
        return sources.godomall_option(product, target)
    return sources.structured_option(product)


def observe(key, target, store, shop, last, now):
    row = {'target': key, 'at': now.isoformat(), 'availability': 'unknown', 'price_krw': None,
           **{name: target[name] for name in ('store', 'sku', 'url', 'color', 'size')}}
    try:
        body = shop.read(target['url'])
        product = PARSERS[store['source']](body, target)
        row['at'] = clock().isoformat()
        row['base_krw'] = product['base_krw']
        row['reason'] = reason_to_check(target, product['base_krw'], last, now)
        if not row['reason']:
            if store['source'] == 'digital-ak' or store['source'] in shop_options.ADAPTERS:
                row['method'] = 'price_only'
                return row
            row['reason'] = 'included_in_response'
        try:
            evidence = verify(shop, store, target, product)
            row['method'] = store['source']
        except (ValueError, KeyError, TypeError):
            if not store.get('steps') or row['reason'] == 'included_in_response':
                raise
            row['method'] = 'browser'
            evidence = browser_check(key, shop)
        row.update(evidence)
        row['verified_at'] = clock().isoformat()
    except StopStore as error:
        shop.stopped = str(error)
        row['error'] = str(error)
    except (PageUnavailable, ValueError, KeyError, TypeError, AttributeError, OSError, subprocess.TimeoutExpired) as error:
        row['error'] = str(error)[:160]
    return row


def previous(db, key, target):
    rows = db.execute('SELECT record FROM history WHERE target=? ORDER BY rowid DESC', (key,))
    last = {}
    for record, in rows:
        row = json.loads(record)
        if any(row[k] != target[k] for k in ('store', 'url', 'sku', 'color', 'size')):
            continue
        last.setdefault('at', row.get('started_at', row['at']))
        if row.get('error'):
            if 'base_krw' not in last:
                last['verification_failed'] = True
            continue
        last.setdefault('base_krw', row['base_krw'])
        if row.get('verified_at'):
            last.update(verified_at=row['verified_at'], availability=row['availability'],
                        price_krw=row['price_krw'])
            break
    return last


def refresh(db, targets, stores):
    db.execute('CREATE TABLE IF NOT EXISTS history(target TEXT, record TEXT)')
    started_at = clock()
    shops = {}
    results = []
    for key, target in targets.items():
        store = stores[target['store']]
        last = previous(db, key, target)
        now = clock()
        if last and started_at - timestamp(last['at']) < DAY:
            results.append({'target': key, 'status': 'not_due', 'previous_at': last['at']})
            continue
        shop = shops.setdefault(store['origin'], Shop(store['origin']))
        row = observe(key, target, store, shop, last if 'base_krw' in last else {}, now)
        row['started_at'] = started_at.isoformat()
        row['events'] = []
        if row['availability'] == 'selectable_displayed':
            if last.get('availability') == 'sold_out_displayed':
                row['events'].append('restocked')
            if last.get('price_krw') and row['price_krw'] < last['price_krw']:
                row['events'].append('price_drop')
        if row['availability'] == 'sold_out_displayed' and last.get('availability') == 'selectable_displayed':
            row['events'].append('sold_out')
        with db:
            db.execute('INSERT INTO history VALUES (?,?)', (key, json.dumps(row, ensure_ascii=False)))
        results.append(row)
        print(json.dumps(row, ensure_ascii=False), flush=True)
    return results, {origin: shop.requests for origin, shop in shops.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets', nargs='*', help='Target names, default all enabled watches')
    parser.add_argument('--xhr', action='store_true', help='Only watches with separate JSON option requests')
    parser.add_argument('--sku', help='Limit to one exact model')
    parser.add_argument('--danawa', type=pathlib.Path, help='Import a dated compare_danawa report')
    parser.add_argument('--report-only', action='store_true', help='Update local report without shop requests')
    args = parser.parse_args()
    targets = json.loads((ROOT / 'config/browser_targets.json').read_text())
    stores = json.loads((ROOT / 'config/browser_stores.json').read_text())
    if set(args.targets) - targets.keys():
        parser.error('Unknown target')
    watches = {k: v for k, v in targets.items() if v.get('enabled', True)
               and (not args.xhr or stores[v['store']]['source'] in {*shop_options.ADAPTERS, 'digital-ak'})
               and (not args.targets or k in args.targets) and (not args.sku or args.sku == v['sku'])}
    if not watches:
        parser.error('No matching active targets')
    for key, target in watches.items():
        store = stores.get(target.get('store'), {})
        if store.get('source') not in PARSERS or not store.get('origin'):
            parser.error(f'{key}: missing HTTP source or origin')
        for field in ('sku', 'color', 'size', 'url'):
            if not isinstance(target.get(field), str) or not target[field].strip():
                parser.error(f'{key}: invalid {field}')
        for field in ('targetKrw', 'recheckDays'):
            if field in target and (type(target[field]) is not int or target[field] <= 0):
                parser.error(f'{key}: invalid {field}')
    DIRECTORY.mkdir(parents=True, exist_ok=True)
    with execution_lock(DIRECTORY), sqlite3.connect(DIRECTORY / 'watch.sqlite3') as db:
        if args.danawa:
            watch_report.import_candidates(db, json.loads(args.danawa.read_text()),
                                           {v['sku'] for v in watches.values()})
        rows, requests = refresh(db, {} if args.report_only else watches, stores)
        watch_report.export(db, DIRECTORY, {k: v for k, v in targets.items() if v.get('enabled', True)}, clock())
        print(json.dumps({'targets': len(rows), 'http_requests': requests,
                          'browser_checks': sum(r.get('method') == 'browser' for r in rows),
                          'not_due': sum(r.get('status') == 'not_due' for r in rows)}))
        return int(any(r.get('error') for r in rows))


if __name__ == '__main__':
    raise SystemExit(main())
