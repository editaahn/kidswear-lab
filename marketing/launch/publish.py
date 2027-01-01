import http.client, os, json, time, re
from urllib.parse import urlencode, urlsplit
from contextlib import closing

def require(ok):
    if not ok:
        raise ValueError

def ident(row):
    value = row['id']
    require(re.fullmatch('[0-9]+',value))
    return value

def launch(ig, copy):
    host, version = ('graph.facebook.com','/v27.0/') if ig else ('graph.threads.com','/v1.0/')
    def api(path, **params):
        with closing(http.client.HTTPSConnection(host, timeout=45)) as c:
            headers = {'Authorization':'Bearer '+os.environ['META_TOKEN'].strip()}
            if params:
                headers['Content-Type']='application/x-www-form-urlencoded'
            c.request('POST' if params else 'GET',version+path,urlencode(params) if params else None,headers)
            r=c.getresponse()
            obj=json.load(r)
            if r.status!=200 or 'error' in obj:
                code=obj.get('error',{}).get('code')
                print('HTTP',r.status,'code',code if type(code) is int else '-')
                raise ValueError
            return obj

    def items(path):
        result=api(path)
        require(isinstance(result['data'],list) and 'next' not in result.get('paging',{}))
        return result['data']

    print('Account check')
    if ig:
        account, = [x for x in items('me/assigned_instagram_accounts?fields=id,username') if x['username'].lower()=='kkoma.fit']
    else:
        account=api('me?fields=id,username')
    require(account['username'].lower()=='kkoma.fit')
    owner=ident(account)
    field='caption' if ig else 'text'
    print('Duplicate check')
    posts=items(owner+('/media' if ig else '/threads')+'?fields='+field+',permalink&limit=50')
    def link(post):
        url=post['permalink']
        u=urlsplit(url)
        require(u.scheme=='https' and u.netloc in ('www.instagram.com','instagram.com','www.threads.net','threads.net','www.threads.com','threads.com'))
        print('Post',url.split('?')[0])
    for post in posts:
        if copy.splitlines()[0] in (post.get(field) or ''):
            print('Existing post')
            link(post)
            return
    if os.environ['MODE']!='publish':
        print('No match')
        return
    def ready(cid):
        for _ in range(12):
            state=api(cid+'?fields=status_code')['status_code']
            if state=='FINISHED':
                return cid
            require(state=='IN_PROGRESS')
            time.sleep(5)
        raise TimeoutError
    print('Preparing')
    if ig:
        children=[]
        for i in range(1,4):
            url='https://raw.githubusercontent.com/editaahn/kidswear-lab/'+os.environ['GITHUB_SHA']+'/marketing/launch/card'+str(i)+'.jpg'
            children.append(ready(ident(api(owner+'/media',image_url=url,is_carousel_item='true'))))
        cid=ready(ident(api(owner+'/media',media_type='CAROUSEL',children=','.join(children),caption=copy)))
    else:
        cid=ident(api(owner+'/threads',media_type='TEXT',text=copy))
        time.sleep(30)
    print('Publishing once')
    pid=ident(api(owner+('/media_publish' if ig else '/threads_publish'),creation_id=cid))
    print('Published')
    time.sleep(5)
    link(api(pid+'?fields=permalink'))

if __name__ == '__main__':
    from pathlib import Path
    channel = os.environ['CHANNEL']
    require(channel in ('instagram','threads'))
    copy = Path(__file__).with_name(channel+'.txt').read_text().strip()
    try:
        launch(channel == 'instagram', copy)
    except Exception:
        raise SystemExit('Stopped. Check post history before another attempt.') from None
