import test from 'node:test';
import assert from 'node:assert/strict';
import {managerRouteIssues,pickupLeadDays,postalSuggestions,readManagerStop} from '../src/lib/manager-route-review.mjs';

const review=(origin,destination)=>managerRouteIssues(readManagerStop(origin),readManagerStop(destination));

test('flags the mismatched Slovenian postcode and identifies the stop',()=>{
 assert.deepEqual(review('Golnik · 8311 · SI','Golnik · 4204 · SI'),[
  {kind:'postcode',side:'origin',postal:'8311',towns:['Kostanjevica na Krki']}
 ]);
});

test('flags a matching locality and postcode with conflicting countries',()=>{
 assert.deepEqual(review('Poljane nad Škofjo Loko · 4223 · HR','Poljane nad Skofjo Loko · 4223 · SI'),[{kind:'country'}]);
});

test('accepts known matching routes and does not infer a conflict for an unmatched settlement or other postcode systems',()=>{
 assert.deepEqual(review('Golnik · 4204 · SI','Berlin · 10115 · DE'),[]);
 assert.deepEqual(review('Example village · 4204 · SI','Golnik · 9999 · SI'),[]);
 assert.deepEqual(review('Berlin · 10115 · DE','Zagreb · 10000 · HR'),[]);
});

test('postal suggestions are confined to known towns and the matching country',()=>{
 assert.ok(postalSuggestions(readManagerStop('Golnik · 8311 · SI')).postcodes.includes('4204'));
 assert.deepEqual(postalSuggestions(readManagerStop('Poljane nad Škofjo Loko · 4223 · HR')),{towns:[],postcodes:[]});
});

test('pickup lead time uses the Slovenian calendar and rejects fabricated dates',()=>{
 const now=new Date('2026-12-20T23:10:00Z');
 assert.equal(pickupLeadDays('2026-12-20',now),-1);
 assert.equal(pickupLeadDays('2026-12-21',now),0);
 assert.equal(pickupLeadDays('2026-12-23',now),2);
 assert.equal(pickupLeadDays('2026-02-31',now),null);
 assert.equal(pickupLeadDays('',now),null);
});
