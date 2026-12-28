import {test} from 'node:test';
import assert from 'node:assert/strict';
import {channel,rate,isVisit,fresh} from '../lib/traffic.ts';
const site=new URL('https://test.example.org/');
test("유입 태그와 앱, 외부 경로의 우선순위",()=>{
 assert.equal(channel(new URL('?utm_source=kakao',site),'https://google.com','Instagram',false),'kakao');
 assert.equal(channel(site,'','KAKAOTALK',false),'kakao');
 assert.equal(channel(site,'https://m.search.naver.com/?q=a','',false),'naver');
 assert.equal(channel(site,'https://notgoogle.com','',false),'referral');
 assert.equal(channel(site,'','',false),'direct');
 assert.equal(channel(site,'','',true),'pwa');
 assert.equal(channel(new URL('?utm_source=unknown',site),'','',false),'campaign');
});
test("30분 경계와 분모 0, 임의 유입값 차단",()=>{
 assert.equal(fresh(10,1800009),true);
 assert.equal(fresh(10,1800010),false);
 assert.equal(rate(1,3),'33.3%');
 assert.equal(rate(0,0),'—');
 assert.ok(isVisit({id:crypto.randomUUID(),source:'push'}));
 assert.ok(!isVisit({id:crypto.randomUUID(),source:'__proto__'}));
 assert.ok(!isVisit({id:'email',source:'google'}));
});
