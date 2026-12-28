import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {countries} from '../src/lib/form-schema.mjs';
import {indexInquiryDirectory,inquiryDirectoryPoint,inquiryDirectorySearch} from '../src/lib/inquiry-directory.mjs';

const read=country=>indexInquiryDirectory(JSON.parse(gunzipSync(readFileSync(
 new URL('../public/inquiry-directory/'+country+'.json.gz',import.meta.url)))));

test('each form country has a versioned local directory',()=>{
 for(const country of countries) assert.ok(read(country).length,country);
});

test('postal lookup preserves leading zeros and full alphanumeric postcodes',()=>{
 assert.ok(inquiryDirectorySearch(read('DE'),{country:'DE',town:'',postal:'01067'},'postal')
  .some(entry=>entry.town==='Dresden' && entry.postal==='01067'));
 assert.ok(inquiryDirectorySearch(read('IT'),{country:'IT',town:'',postal:'00144'},'postal')
  .some(entry=>entry.postal==='00144'));
 const london={country:'GB',town:'London',postal:'SW1A 1AA'};
 assert.ok(inquiryDirectorySearch(read('GB'),london,'town').some(entry=>entry.postal===london.postal));
 const postalResults=inquiryDirectorySearch(read('GB'),{country:'GB',town:'',postal:'SW1A 1AA'},'postal');
 assert.ok(postalResults.length && postalResults.every(entry=>entry.postal==='SW1A 1AA'));
});

test('locality lookup handles accents, missing postcodes and ambiguous names',()=>{
 const rows=indexInquiryDirectory([['001','Šentjur',15,46],['002','Šentjur',16,46],['','Αθήνα',24,38,'Athina']]);
 assert.equal(inquiryDirectorySearch(rows,{country:'SI',town:'sentjur',postal:''},'town').length,2);
 assert.equal(inquiryDirectoryPoint(rows,{country:'SI',town:'Šentjur',postal:''}),undefined);
 assert.deepEqual(inquiryDirectoryPoint(rows,{country:'SI',town:'Šentjur',postal:'002'}),[16,46]);
 assert.deepEqual(inquiryDirectoryPoint(rows,{country:'GR',town:'Athina',postal:'12345'}),[24,38]);
 assert.equal(inquiryDirectoryPoint(read('SI'),{country:'SI',town:'Golnik',postal:'8311'}),undefined);
 assert.ok(inquiryDirectoryPoint(read('SI'),{country:'SI',town:'Golnik',postal:'4204'}));
 assert.equal(inquiryDirectoryPoint(read('HR'),{country:'HR',town:'Poljane nad Škofjo Loko',postal:'4223'}),undefined);
});
