import assert from 'node:assert/strict';
import test from 'node:test';
import {offerScheduleDate} from '../src/lib/offer-schedule.mjs';

test('offer dates sort by an explicit calendar day',()=>{
 assert.equal(offerScheduleDate(' 2028-02-29 '),'2028-02-29');
 assert.equal(offerScheduleDate('2028-02-29T23:59'),'2028-02-29');
 assert.equal(offerScheduleDate('2028-02-29 08:15'),'2028-02-29');
});

test('missing, approximate and impossible offer dates stay unsorted',()=>{
 for(const value of [null,'','Monday','20–22 May','2028-02-29 or later','2027-02-29','2028-04-31','2028-02-29 24:00']) {
  assert.equal(offerScheduleDate(value),null);
 }
});
