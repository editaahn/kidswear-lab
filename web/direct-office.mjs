import fs from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
const read=f=>fs.readFileSync(f,'utf8');
export function directOffice() {
let [layout,code]=read('../admin/index.html').split('<script>');
const seed=JSON.parse(layout.split('id="seed">')[1].split('</script>')[0]);
const hosts=[...new Set([...seed.brands,...seed.events].map(x=>new URL(x.url).host))];
layout=layout.slice(layout.indexOf('<style>')).replace(/<details[\s\S]*?<\/details>/,'<p>Supabase 검수 목록 · 새로고침하면 다시 로그인합니다.</p>').replace('이 브라우저에 저장','Supabase 연동').replace('</header>','<button onclick="logout()">로그아웃</button></header>');
const key=process.env.SUPABASE_ANON_KEY;
if(!/^sb_publishable_[\w-]+$/.test(key)) throw Error('publishable key required');
const url=process.env.SUPABASE_URL;
if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url))throw Error('project');
let login=read('admin-login.html').split('<script>')[0].replace('<title>',`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'self' ${url}; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><title>`).replace('<button>로그인</button>','<button>로그인</button><button value="signup" style="background:#eee4fa">첫 계정 등록 · 인증 메일 요청</button>').replace('인증된 운영자 계정만 이용할 수 있어요.','처음이면 허용된 운영자 이메일과 새 비밀번호를 입력하고 첫 계정 등록을 선택하세요. 메일 인증 후 이 화면에서 로그인하세요.');
let domain=stripTypeScriptTypes(read('lib/domain.ts').split('export function weekly')[0]).replaceAll('export ','');
code=code.split('</script>')[0].replace('JSON.parse(seed.textContent)','cloudState.catalog').replace(/function currentCatalog[\s\S]*?let db=.*?\n/,'function currentCatalog(data){return data}\nlet db=initial,tab=0\n').replace(/async function logout[\s\S]*?function phase/, `
async function logout(){
 try{await api('/auth/v1/logout?scope=local',{},token)}finally{location.reload()}
}
async function remoteWrite(path,body){
 const op=path.slice(1)
 const payload=op==='publish'?approved(body.events,new Set(${JSON.stringify(hosts)})):body.catalog
 const result=await rpc(op,cloudState.revision,payload)
 cloudState.revision=result.revision
}
function phase`).replace(/let syncing=false[\s\S]*?publishArea.style/,'publishArea.style').replace(/ const r=await fetch\('\.\/publish'[\s\S]*?\}catch\(err\)/,' }catch(err)');
let html=login+`<template id="desk">${layout}</template>
<script>
const form=document.getElementById("login"), msg=document.getElementById("msg")
let token,cloudState
const statusLine=document.createElement('small')
form.append(statusLine)
statusLine.textContent='운영실 연결 확인 중…'
fetch('/office/',{cache:'no-store',redirect:'error'}).then(res=>{
 const fromApp=res.headers.get('X-Kkomafit-Route')==='office'
 statusLine.textContent='기존 경로 · '+(fromApp?'서버 도착':'서버 응답 표식 없음')+' ('+res.status+')'
}).catch(()=>statusLine.textContent='기존 경로 응답 없음')

async function api(path,body,bearer){
 const headers={'Content-Type':'application/json',apikey:'${key}'}
 if(bearer)headers.Authorization='Bearer '+bearer
 const r=await fetch('${url}'+path,{method:'POST',headers,body:JSON.stringify(body),credentials:'omit',redirect:'error'})
 if(!r.ok)throw Error(r.status===409?'목록이 변경됐습니다. 새로고침 후 다시 로그인하세요.':r.status===429?'요청이 많습니다. 잠시 후 다시 시도하세요.':r.status===401||r.status===403?'이메일 인증 및 운영자 권한을 확인하세요.':'요청 실패 ('+r.status+') · 계정 정보와 입력값을 확인하세요.')
 return r.status===204?null:r.json()
}
function rpc(op,expected,payload){return api('/rest/v1/rpc/review_calendar',{op,expected,payload},token)}
form.onsubmit=async e=>{
 e.preventDefault()
 const signup=e.submitter?.value==='signup'
 const data=Object.fromEntries(new FormData(form))
 if(signup&&!confirm(data.email+' 주소로 Supabase 계정 등록과 인증 메일을 요청할까요?'))return
 for(const b of form.querySelectorAll('button'))b.disabled=true
 try{
  msg.textContent='연결 중…'
  if(signup){
   await api('/auth/v1/signup',data)
   form.reset()
   msg.textContent='등록 요청을 접수했습니다. 메일 인증 후 이 파일로 돌아와 로그인하세요.'
   return
  }
  token=(await api('/auth/v1/token?grant_type=password',data)).access_token
  cloudState=await rpc('load',0,null)
  if(!cloudState.catalog)throw Error('검수 목록을 불러올 수 없습니다.')
  form.reset()
  const content=document.getElementById('desk').content.cloneNode(true)
  document.querySelector('style').remove()
  document.body.replaceChildren(content)
  document.title='꼬마핏 운영실'
  const script=document.createElement('script')
  script.textContent=${JSON.stringify(domain+'\n'+code).replaceAll('<','\\u003c')}
  document.body.append(script)
 }catch(err){token=null;msg.textContent=err.message}
 finally{for(const b of form.querySelectorAll('button'))b.disabled=false}
}
</script></html>`
return html;
}
