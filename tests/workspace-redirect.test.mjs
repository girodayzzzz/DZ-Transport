import test from 'node:test';
import assert from 'node:assert/strict';
import {requestWorkspaceTarget} from '../src/lib/workspace-links.mjs';

test('request sign-in accepts known payment, quote, review, booking and conversation destinations',()=>{
 const thread='chat-34000000-0000-0000-0000-000000000001';
 for(const target of ['request-payment','inquiry-revision','questions','trip-cancellation','submitMarketplaceOffer',thread,'booking-'+thread.slice(5)]) {
  assert.equal(requestWorkspaceTarget(target),target);
 }
 for(const target of ['https://outside.invalid/','//outside.invalid/','#'+thread,'chat-other','registration-'+thread.slice(5),null]) {
  assert.equal(requestWorkspaceTarget(target),'');
 }
});
