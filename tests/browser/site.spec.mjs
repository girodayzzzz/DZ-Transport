import {test,expect} from '@playwright/test';
import {AxeBuilder} from '@axe-core/playwright';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {grouping} from '../../src/lib/form-schema.mjs';
import {copy,steps,summaryLabels} from '../../src/lib/form-copy.ts';

const pilotBuild=process.env.DZ_PILOT_TEST_DIR;
const origin=pilotBuild ? (process.env.SITE_URL || 'https://codex-production-portal-readiness.dz-transport.pages.dev') : 'https://dz-transport.test';
const root=(process.env.BASE_PATH || '/').replace(/\/$/,'');
const path = suffix => origin+root+suffix;
const mime={css:'text/css',js:'text/javascript',html:'text/html',jpg:'image/jpeg',webp:'image/webp',svg:'image/svg+xml'};
const fixture='https://intake.test/inquiry';
const partnerFixture='https://intake.test/partners';
const endpointHeaders={'access-control-allow-origin':origin,'access-control-allow-headers':'content-type,accept','access-control-allow-methods':'POST, OPTIONS'};

async function useFiles(page,{configured=false,guestPartner=false,buildDir=pilotBuild || process.env.DZ_ROUTE_TEST_DIR || 'dist'}={}) {
 await page.route(origin+'/**',async route=>{
  try {
   const uri=new URL(route.request().url()).pathname;
   const file=uri.slice(root.length).replace(/^\//,'')+(uri.endsWith('/')?'index.html':'');
   const location=resolve(buildDir,file);
   if (!location.startsWith(resolve(buildDir)+'/')) return route.abort();
   const content=await readFile(location);
   const extension=location.split('.').pop();
   let body=configured&&extension==='html'
    ? content.toString().replace(/data-endpoint(?:="[^"]*")?(?=\s|>)/g,'data-endpoint="'+(uri.includes('/partners/')?partnerFixture:fixture)+'"')
    : content;
   if(guestPartner && uri.endsWith('/en/partners/') && extension==='html') {
    body=content.toString()
     .replace(/data-endpoint(?:="[^"]*")?(?=\s|>)/,'data-endpoint="'+origin+'/api/partner-application" data-turnstile="fixture_site_key"')
     .replace('</form>','<div data-human-check></div></form>');
   }
   await route.fulfill({body,contentType:mime[extension] || 'application/octet-stream'});
  } catch {await route.fulfill({status:404,body:'Not found'});}
 });
}

const byName=(page,name)=>page.locator('[name="'+name+'"]:visible');
const quickStop=(page,side)=>page.locator('[data-quick-place="'+side+'Place"]');
async function chooseQuickStop(page,side,query,known) {
 const input=quickStop(page,side);
 await input.fill(query);
 const option=page.locator('#quick-'+side+'-suggestions option').filter({hasText:known}).first();
 await expect(option).toHaveAttribute('value',new RegExp(known));
 await input.fill(await option.getAttribute('value'));
}
const btn=(page,name)=>page.getByRole('button',{name,exact:true});
async function fillRequired(page) {
 const inputs=page.locator('form :is(input,textarea,select):required:visible');
 const ids=await inputs.evaluateAll(elements=>elements.map(element=>element.id));
 for(const id of ids){
  const input=inputs.and(page.locator('[id="'+id+'"]'));
  if(!await input.isVisible()) continue;
  if(await input.inputValue()) {
   if(await input.getAttribute('type')==='checkbox') await input.check();
   continue;
  }
  const tag=await input.evaluate(node=>node.tagName);
  const type=await input.getAttribute('type');
  if(tag==='SELECT') await input.selectOption({index:1});
  else if(type==='checkbox') await input.check();
  else if(type==='number') await input.fill((await input.getAttribute('name'))==='year'?'2018':'2');
  else if(type==='email') await input.fill('transport@example.invalid');
  else if(type==='tel') await input.fill('+386 40 123 456');
  else await input.fill('Sample for testing');
 }
}

async function routeAndCargo(page,category,cities) {
 await fillRequired(page);
 if(cities) {await byName(page,'pickupCity').fill(cities[0]);await byName(page,'deliveryCity').fill(cities[1]);}
 await btn(page,'Next').click();
 await byName(page,'transportCategory').selectOption(category);
 await expect(page.locator('[data-cargo]:visible')).toHaveAttribute('data-cargo',grouping[category]);
}

for(const [locale,route,width] of [['sl','/povprasevanje/',320],['en','/en/inquiry/',390],['de','/de/anfrage/',1366]]) {
 test('workspace screenshot · inquiry route review · '+locale,async({page},info)=>{
  await useFiles(page,{configured:!pilotBuild});
  await page.setViewportSize({width,height:900});
  await page.goto(path(route));
  await fillRequired(page);
  for(const stop of ['pickup','delivery']) {
   await byName(page,stop+'Country').selectOption('SI');
   await byName(page,stop+'City').fill('Golnik');
   await byName(page,stop+'Postal').fill(stop==='pickup'?'8311':'4204');
  }
  await expect(page.locator('[data-group=pickup] .notice')).toContainText('Kostanjevica na Krki');
  await expect(page.locator('[data-group=pickup] datalist option[value="4204"]')).toHaveCount(1);
  await page.locator('[data-next]').click();
  const confirm=byName(page,'routeConfirmed');
  await expect(confirm).toBeFocused();
  await page.screenshot({path:info.outputPath('portal-inquiry-route-'+locale+'.png'),fullPage:true});
  await page.keyboard.press('Space');
  await expect(confirm).toBeChecked();
  await byName(page,'deliveryCity').fill('Maribor');
  await expect(confirm).not.toBeChecked();
  await byName(page,'deliveryPostal').fill('2000');
  await page.reload();
  await expect(byName(page,'pickupPostal')).toHaveValue('8311');
  await expect(confirm).not.toBeChecked();
  await page.locator('[data-group=pickup] .route-field-review button').click();
  await expect(byName(page,'pickupPostal')).toHaveValue('4204');
  await expect(confirm).toBeHidden();
  await page.locator('[data-next]').click();
  await byName(page,'transportCategory').selectOption('car');
  await expect(page.locator('[data-cargo]:visible')).toHaveAttribute('data-cargo','vehicle');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 });
}

test('localized desktop, tablet and mobile menus and quick quote transfer',async({page})=>{
 await useFiles(page);
 for(const width of [1440,1200,1024,768,430,390,375,320]){
  await page.setViewportSize({width,height:900});
  await page.goto(path('/'));
  await expect(page.getByRole('heading',{level:1})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  if(width<1280){
   const menu=page.getByRole('button',{name:'Meni',exact:true});
   await menu.click();
   await expect(page.getByRole('navigation',{name:'Glavna navigacija'})).toBeVisible();
   await page.keyboard.press('Escape');
   await expect(menu).toHaveAttribute('aria-expanded','false');
   await page.locator('[data-quick]').scrollIntoViewIfNeeded();
   await expect(page.locator('.mobile-quote')).toBeHidden();
  }
 }
 await page.getByLabel('Jezik',{exact:true}).click();
 await page.getByRole('link',{name:'English',exact:true}).click();
 await expect(page).toHaveURL(path('/en/'));
 await page.goto(path('/'));
 await expect(page).toHaveURL(path('/en/'));
 await page.getByLabel('Language',{exact:true}).click();
 await page.getByRole('link',{name:'Deutsch',exact:true}).click();
 await expect(page.locator('html')).toHaveAttribute('lang','de');
 await page.goto(path('/en/'));
 await chooseQuickStop(page,'pickup','Ljubljana','Ljubljana · 1000');
 await quickStop(page,'delivery').fill('10115');
 await page.locator('[data-quick-submit]').click();
 await expect(page.locator('select[name=transportCategory]')).toHaveValue('');
 await expect(page.getByRole('status').filter({hasText:'Step 1 of 4'})).toBeVisible();
 await expect(byName(page,'pickupCountry')).toHaveValue('SI');
 await expect(byName(page,'pickupCity')).toHaveValue('Ljubljana');
 await expect(byName(page,'pickupPostal')).toHaveValue('1000');
 await expect(byName(page,'deliveryCountry')).toHaveValue('');
 await expect(byName(page,'deliveryPostal')).toHaveValue('10115');
});

test('the homepage header quote action focuses pickup, with a direct inquiry link elsewhere',async({page})=>{
 await useFiles(page);
 await page.setViewportSize({width:1366,height:850});
 await page.goto(path('/en/'));
 const quote=page.locator('.header-quote');
 await quote.press('Enter');
 await expect(quickStop(page,'pickup')).toBeFocused();
 await expect(page).toHaveURL(path('/en/'));
 await page.goto(path('/en/faq/'));
 await expect(page.locator('.header-quote')).toHaveAttribute('href',root+'/en/inquiry/');
 await expect(page.locator('.header-quote')).not.toHaveAttribute('data-home-quote');
});

for(const [prefix,inquiry,faq] of [
 ['', 'povprasevanje', 'pogosta-vprasanja'],
 ['/en', 'inquiry', 'faq'],
 ['/de', 'anfrage', 'haeufige-fragen']
]) for(const width of [320,390,1440]) test('workspace screenshot · public quote entry · '+prefix+' '+width,async({page},info)=>{
 await useFiles(page);
 await page.setViewportSize({width,height:900});
 await page.goto(path(prefix+'/'));
 await expect(page.locator('.hero form[data-quick]')).toBeVisible();
 await expect(page.locator('.home-carrier .button')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await expect(quickStop(page,'pickup')).toBeInViewport();
 if(prefix==='/en') await page.screenshot({path:info.outputPath('portal-homepage-'+width+'.png'),fullPage:true});

 await page.goto(path(prefix+'/'+inquiry+'/'));
 await fillRequired(page);
 await page.locator('[data-next]').click();
 const choices=page.locator('.transport-choice');
 await expect(choices).toHaveCount(4);
 const category=byName(page,'transportCategory');
 for(const [index,value] of ['car','pallet','moving','other'].entries()){
  const choice=choices.nth(index);
  await choice.focus();
  await choice.press('Enter');
  await expect(category).toHaveValue(value);
  await expect(choice).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.transport-choice[aria-pressed="true"]')).toHaveCount(1);
 }
 await category.selectOption('machinery');
 await expect(page.locator('.transport-choice[aria-pressed="true"]')).toHaveCount(0);
 await choices.first().click();
 if(prefix==='/en') await page.screenshot({path:info.outputPath('portal-inquiry-category-'+width+'.png'),fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.locator('.quote-help a[href$="#quote-price"]').click();
 await expect(page).toHaveURL(path(prefix+'/'+faq+'/#quote-price'));
 await expect(page.locator('#quote-price')).toBeVisible();
});

test('workspace screenshot · mobile service quote shortcut stays below content and clear of the menu',async({page},info)=>{
 await useFiles(page);
 await page.setViewportSize({width:390,height:600});
 await page.goto(path('/en/vehicle-transport/'));
 const shortcut=page.locator('.mobile-quote');
 const scroller=page.locator('[data-site-flow]');
 await expect(shortcut).toBeHidden();
 await page.screenshot({path:info.outputPath('portal-vehicle-service-mobile.png')});
 const primary=page.locator('[data-primary-quote]');
 const threshold=await primary.evaluate(node=>node.getBoundingClientRect().bottom+24);
 await scroller.evaluate((node,y)=>node.scrollTop=y,threshold);
 await expect(shortcut).toBeVisible();
 await expect(shortcut).toHaveAttribute('href',origin+root+'/en/inquiry/?transportCategory=car');
 expect(await scroller.evaluate(node=>node.getBoundingClientRect().bottom)).toBeLessThanOrEqual((await shortcut.boundingBox()).y);
 await shortcut.focus();
 await expect(shortcut).toBeFocused();
 const menu=page.getByRole('button',{name:'Menu',exact:true});
 await menu.evaluate(node=>node.click());
 await expect(shortcut).toBeHidden();
 await menu.evaluate(node=>node.click());
 await expect(shortcut).toBeVisible();
 await page.locator('footer').scrollIntoViewIfNeeded();
 await expect(shortcut).toBeHidden();
 await scroller.evaluate(node=>node.scrollTop=0);
 await expect(shortcut).toBeHidden();
 for(const legal of ['privacy','terms','cookies']) {
  await page.goto(path('/en/'+legal+'/'));
  await expect(page.locator('.mobile-quote')).toHaveCount(0);
 }
});

test('long German footer labels fit on narrow pages',async({page})=>{
 await useFiles(page);
 await page.setViewportSize({width:320,height:880});
 for (const suffix of ['/de/leistungen/','/de/partner/']) {
  await page.goto(path(suffix));
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 }
});

for (const category of Object.keys(grouping)) {
 test(category+' selects the right conditional fields and shows validation',async({page})=>{
  await useFiles(page);
  await page.goto(path('/en/inquiry/'));
  await btn(page,'Next').click();
  await expect(page.locator('#pickupCountry-error')).toHaveText('Complete this field.');
  await routeAndCargo(page,category);
  await fillRequired(page);
  if(category==='nonRunning') await byName(page,'running').selectOption('no');
  await byName(page,'regulated').selectOption('yes');
  await expect(page.locator('[data-regulated]')).toBeVisible();
  await btn(page,'Next').click();
  await byName(page,'pickupDate').fill('2000-01-01');
  await btn(page,'Next').click();
  await expect(page.getByText('The pickup date cannot be in the past.')).toBeVisible();
  await byName(page,'pickupDate').fill('');
  await byName(page,'flexible').check();
  await fillRequired(page);
  await btn(page,'Next').click();
  await expect(page.getByRole('heading',{name:'Review and submit'})).toBeVisible();
 });
}

test('a failed inquiry retains data, retry retains the reference, accepted inquiry redirects once',async({page})=>{
 await useFiles(page,{configured:true});
 const requests=[];
 await page.route(fixture,async route=>{
  if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:endpointHeaders});
  requests.push(route.request().postDataJSON());
  if(requests.length===1) return route.abort('failed');
  await route.fulfill({status:200,headers:endpointHeaders,json:{ok:true}});
 });
 await page.goto(path('/en/inquiry/?customerType=business'));
 await routeAndCargo(page,'car');
 await fillRequired(page);
 await byName(page,'regulated').selectOption('yes');
 await btn(page,'Next').click();
 await byName(page,'flexible').check();
 await expect(byName(page,'customerType')).toHaveValue('business');
 await expect(byName(page,'company')).toBeVisible();
 await fillRequired(page);
 await btn(page,'Next').click();
 await expect(page.locator('[data-summary]')).toContainText('Sample for testing');
 await page.getByRole('button',{name:'Edit Shipment contact'}).click();
 await expect(byName(page,'company')).toHaveValue('Sample for testing');
 await btn(page,'Review and submit').click();
 await btn(page,'Submit inquiry').click();
 await expect(page.getByText('Complete this field.')).toBeVisible();
 await byName(page,'privacy').check();
 await btn(page,'Submit inquiry').click();
 await expect(page.getByRole('alert')).toContainText('could not be confirmed');
 await expect(byName(page,'privacy')).toBeChecked();
 await btn(page,'Submit inquiry').dblclick();
 await expect(page).toHaveURL(path('/en/confirmation/'));
 await expect(page.getByText('Your request has been received.')).toBeVisible();
 expect(requests).toHaveLength(2);
 expect(requests[0].reference).toMatch(/^DZT-\d{8}-[A-Z0-9]{6}$/);
 expect(requests[1].reference).toBe(requests[0].reference);
 expect(requests[1].additionalRequirements).toMatchObject({manualAssessment:true,privacy:true,marketing:false});
 await page.reload();
 await expect(page.getByText('Your request has been received.')).toBeVisible();
 expect(requests).toHaveLength(2);
});

test('partner form uses its own endpoint and the default build disables sending',async({page})=>{
 await useFiles(page);
 await page.goto(path('/en/partners/'));
 await expect(btn(page,'Submit application')).toBeDisabled();
 await expect(page.getByText('Online submission is currently unavailable.',{exact:false})).toBeVisible();
 await page.unrouteAll();
 await useFiles(page,{configured:true});
 await page.route(partnerFixture,async route=>{
  if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:endpointHeaders});
  expect(route.request().postDataJSON()).toMatchObject({kind:'partner',application:{company:'Sample for testing'},permission:{privacy:true}});
  await route.fulfill({status:200,headers:endpointHeaders,json:{ok:true}});
 });
 await page.goto(path('/en/partners/'));
 await fillRequired(page);
 await btn(page,'Submit application').click();
 await expect(page.getByText('Your application was submitted for review.')).toBeVisible();
});

test('guest carrier application retains entered fields and reuses the reference after a failed write',async({page})=>{
 await useFiles(page,{guestPartner:true});
 await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',route=>route.fulfill({
  contentType:'text/javascript',body:`
   let widget;
   window.turnstile={
    render(target,options) {
     widget=options;
     const check=document.createElement('button');
     check.type='button';
     check.textContent='Fixture verification';
     check.onclick=()=>widget.callback(widget.action);
     target.append(check);
     return 'fixture';
    },
    reset() {}
   };`
 }));
 const submissions=[];
 await page.route(origin+'/api/partner-application',async route=>{
  const submission=route.request().postDataJSON();
  submissions.push(submission);
  await route.fulfill(submissions.length===1?{status:503,json:{ok:false}}:{status:200,json:{ok:true,reference:submission.reference}});
 });
 await page.goto(path('/en/partners/'));
 await fillRequired(page);
 await expect(btn(page,'Submit application')).toBeDisabled();
 await btn(page,'Fixture verification').click();
 await btn(page,'Submit application').click();
 await expect(page.locator('[data-form-error]')).toBeVisible();
 await expect(byName(page,'company')).toHaveValue('Sample for testing');
 await expect(btn(page,'Submit application')).toBeDisabled();
 await btn(page,'Fixture verification').click();
 await btn(page,'Submit application').click();
 await expect(page.getByText('Your application was submitted for review.')).toBeVisible();
 expect(submissions).toHaveLength(2);
 expect(submissions[1]).toEqual(submissions[0]);
 expect(submissions[1]).toMatchObject({kind:'partner',turnstileToken:'guest-partner',permission:{privacy:true}});
});

for(const [name,suffix] of [['home','/'],['inquiry','/povprasevanje/'],['partner','/partnerji/'],['services','/de/leistungen/'],['legal','/en/privacy/']]){
 test('axe audit for '+name,async({page})=>{
  await useFiles(page);
  for(const width of [390,1280]){
   await page.setViewportSize({width,height:900});
   await page.goto(path(suffix));
   const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
   expect(results.violations.map(({id,nodes})=>[id,nodes.map(node=>node.target)])).toEqual([]);
  }
 });
}

test('cargo lines calculate and remove independently and appear in the review',async({page},info)=>{
 await useFiles(page);
 await page.goto(path('/en/inquiry/'));
 await page.setViewportSize({width:320,height:820});
 await routeAndCargo(page,'pallet');
 await fillRequired(page);
 await byName(page,'description').fill('Pallet');
 await btn(page,'Next').click();
 await expect(byName(page,'description')).toHaveAttribute('aria-invalid','true');
 await byName(page,'description').fill('Wine');
 await byName(page,'regulated').selectOption('unknown');
 await byName(page,'temperatureRequirements').fill('Keep above 12 °C');
 const panel=page.locator('[data-cargo="pallet"]');
 const first=panel.locator('.cargo-item').first();
 await first.locator('[name=quantity]').fill('2');
 await first.locator('[name=length]').fill('120');
 await first.locator('[name=width]').fill('80');
 await first.locator('[name=height]').fill('50');
 await first.locator('[name=unitWeightKg]').fill('');
 await btn(page,'Next').click();
 await expect(first.locator('[name=unitWeightKg]')).toHaveAttribute('aria-invalid','true');
 await expect(panel.locator('[data-weight]')).toHaveText('—');
 await first.locator('[name=unitWeightKg]').fill('25');
 await expect(panel.locator('[data-weight]')).toHaveText('50');
 await expect(panel.locator('[data-volume]')).toHaveText('0.96');
 await btn(page,'Add cargo item').click();
 const second=panel.locator('.cargo-item').last();
 await second.locator('[name=dimensionUnit]').selectOption('m');
 await fillRequired(page);
 await expect(panel.locator('[data-weight]')).toHaveText('54');
 await expect(panel.locator('[data-volume]')).toHaveText('16.96');
 await second.locator('[name=packaging]').selectOption('crate');
 await second.locator('[name=estimated]').check();
 await page.screenshot({path:info.outputPath('portal-inquiry-form-mobile.png'),fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 await second.getByRole('button',{name:'Remove item'}).click();
 await expect(panel.locator('[data-weight]')).toHaveText('50');
 await btn(page,'Next').click();
 await byName(page,'flexible').check();
 await fillRequired(page);
 await btn(page,'Next').click();
 await expect(page.locator('[data-summary] [data-volume]')).toHaveText('0.96');
 await expect(page.locator('[data-summary]')).toContainText('Wine');
 await expect(page.locator('[data-summary]')).toContainText('Not sure');
 await expect(page.locator('[data-summary]')).toContainText('Keep above 12 °C');
});

test('corridor direction and recurring business details use their localized inquiry entry points',async({page})=>{
 await useFiles(page);
 await page.goto(path('/de/'));
 await page.getByRole('link',{name:'Transport zwischen Slowenien und Italien'}).click();
 await page.getByRole('link',{name:'Italien → Slowenien'}).click();
 await expect(page.url()).toContain('pickupCountry=IT&deliveryCountry=SI');
 await page.goBack();
 await page.getByRole('link',{name:'Slowenien → Italien'}).click();
 await expect(page.url()).toContain('pickupCountry=SI&deliveryCountry=IT');
 await page.goto(path('/en/business/'));
 await page.getByRole('link',{name:'Recurring shipments'}).click();
 await routeAndCargo(page,'car');
 await fillRequired(page);
 await btn(page,'Next').click();
 await byName(page,'flexible').check();
 await expect(byName(page,'frequency')).toBeVisible();
 await byName(page,'frequency').fill('Monthly');
 await byName(page,'businessPattern').selectOption('once');
 await expect(byName(page,'frequency')).toBeHidden();
 await fillRequired(page);
 await btn(page,'Next').click();
 await expect(page.locator('[data-summary]')).not.toContainText('Monthly');
});

test('portal preview is unavailable and noindexed in all locales',async({page})=>{
 await useFiles(page);
 await page.setViewportSize({width:320,height:850});
 for(const [suffix,language,title,message] of [
  ['/prijava/','sl','Prijava','Portal še ni na voljo.'],
  ['/en/login/','en','Sign in','The portal is currently unavailable.'],
  ['/de/anmelden/','de','Anmelden','Das Portal ist derzeit nicht verfügbar.']
 ]) {
  await page.goto(path(suffix));
  await expect(page.locator('html')).toHaveAttribute('lang',language);
  await expect(page.getByRole('heading',{level:1,name:title})).toBeVisible();
  await expect(page.getByText(message)).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content','noindex,follow');
  await expect(page.locator('[data-portal][data-init]')).toHaveCount(0);
  const register = page.locator('.auth-switch a:not([aria-current])');
  await register.click();
  await expect(page.locator('[data-portal="register"]')).toBeVisible();
  await expect(page.locator('[data-portal][data-init]')).toHaveCount(0);
  await page.locator('.auth-switch a:not([aria-current])').click();
  await expect(page).toHaveURL(path(suffix));
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 }
});

const publicRoutes=[
 {language:'sl',prefix:'',partner:'partnerji',inquiry:'povprasevanje',confirmation:'potrditev',services:['prevoz-vozil','prevoz-palet','selitve']},
 {language:'en',prefix:'/en',partner:'partners',inquiry:'inquiry',confirmation:'confirmation',services:['vehicle-transport','pallet-transport','moving']},
 {language:'de',prefix:'/de',partner:'partner',inquiry:'anfrage',confirmation:'bestaetigung',services:['fahrzeugtransport','palettentransport','umzug']}
];
const featuredCategories=['car','pallet','moving'];

for(const [locale,entry] of publicRoutes.entries()) test('V10 public inquiry and partner paths · '+entry.language,async({page})=>{
 const {prefix,inquiry,confirmation,partner,services}=entry;
 const category=featuredCategories[locale];
 const navigate=section=>path(prefix+'/'+section+'/');
 const next=btn(page,copy.next[locale]);
 const previous=btn(page,copy.previous[locale]);
 const submissions=[];
 await useFiles(page,{configured:true});
 await page.route(fixture,async route=>{
  if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:endpointHeaders});
  const submission=route.request().postDataJSON();
  submissions.push(submission);
  await route.fulfill({status:200,headers:endpointHeaders,json:{ok:true,reference:submission.reference}});
 });
 for(const width of [1280,320]){
  await page.setViewportSize({width,height:780});
  await page.goto(path(prefix+'/'));
  await expect(page.locator('.hero form[data-quick]')).toHaveAttribute('action',root+prefix+'/'+inquiry+'/');
  await expect(page.locator('.home-carrier .button')).toHaveAttribute('href',root+prefix+'/'+partner+'/');
  await expect(page.locator('.quote-steps > li')).toHaveCount(3);
  const featured=page.locator('.home-services .service-card');
  await expect(featured).toHaveCount(3);
  if(width>=1280) await expect(page.locator('.home-services h2')).toBeInViewport();
  for(const [index,category] of featuredCategories.entries()) {
   await expect(featured.nth(index).locator('.primary')).toHaveAttribute('href',root+prefix+'/'+inquiry+'/?transportCategory='+category);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.locator('.home-carrier .button').click();
  await expect(page).toHaveURL(navigate(partner));
  await page.locator('a[href="#partner-application"]').click();
  await expect(page.locator('#partner-application')).toBeVisible();
  for(const [index,service] of services.entries()){
   await page.goto(navigate(service));
   await page.locator('.page-hero .primary').click();
   await expect(page.locator('[name=transportCategory]')).toHaveValue(featuredCategories[index]);
  }
 }
 await page.setViewportSize({width:390,height:844});
 await page.goto(path(prefix+'/'));
 const quickSubmit=page.locator('[data-quick-submit]');
 await expect(quickSubmit).toBeInViewport({ratio:1});
 await page.locator('.service-card a[href*="transportCategory=pallet"]').first().click();
 await expect(page.locator('[name=transportCategory]')).toHaveValue('pallet');
 await page.goto(navigate(inquiry)+'?transportCategory=invalid');
 await expect(page.locator('[name=transportCategory]')).toHaveValue('');
 await fillRequired(page);
 await byName(page,'pickupCity').fill('Murska Sobota');
 await byName(page,'pickupPostal').fill('9000');
 await byName(page,'deliveryCity').fill('Maribor');
 await byName(page,'deliveryPostal').fill('2000');
 await byName(page,'pickupCountry').selectOption('SI');
 await byName(page,'deliveryCountry').selectOption('SI');
 await next.click();
 await next.click();
 await expect(page.locator('#transportCategory-error')).toHaveText(copy.required[locale]);
 const other=featuredCategories[(locale+1)%3];
 await byName(page,'transportCategory').selectOption(other);
 await fillRequired(page);
 await previous.click();
 await expect(byName(page,'pickupCity')).toHaveValue('Murska Sobota');
 await expect(byName(page,'deliveryCity')).toHaveValue('Maribor');
 await next.click();
 await byName(page,'transportCategory').selectOption(category);
 await fillRequired(page);
 if(category==='car'){
  await byName(page,'running').selectOption('no');
  await byName(page,'vehicleLoading').fill('Winch required');
 } else if(category==='pallet') {
  await byName(page,'unloadingEquipmentAvailable').selectOption('no');
 } else {
  await byName(page,'pickupCarryingHelp').selectOption('yes');
  await byName(page,'deliveryCarryingHelp').selectOption('no');
 }
 await next.click();
 await byName(page,'flexible').check();
 await fillRequired(page);
 await byName(page,'contactMethod').selectOption(locale===0?'phone':'email');
 await next.click();
 await expect(page.locator('[data-summary]')).toContainText('Murska Sobota · 9000 · SI → Maribor · 2000 · SI');
 await btn(page,copy.edit[locale]+' '+summaryLabels.summaryContact[locale]).click();
 await expect(byName(page,'email')).toHaveValue('transport@example.invalid');
 await btn(page,steps[3][locale]).click();
 await byName(page,'privacy').check();
 await btn(page,copy.send[locale]).click();
 await expect(page).toHaveURL(navigate(confirmation));
 const [submission]=submissions;
 expect(submissions).toHaveLength(1);
 await expect(page.locator('[data-reference]')).toContainText(submission.reference);
 await expect(page.locator('[data-next-step]')).toHaveText(copy.inquiryNext[locale]);
 await expect(page.locator('[data-confirmed-route]')).toContainText('Murska Sobota → Maribor');
 await expect(page.getByRole('link',{name:copy.confirmationSupport[locale]})).toBeVisible();
 await page.reload();
 await expect(page.locator('[data-reference]')).toContainText(submission.reference);
 expect(submissions).toHaveLength(1);
 expect(new URL(page.url()).search).toBe('');
 await expect(page.locator('[data-confirmation-missing]')).toBeHidden();
 expect(submission.transportCategory).toBe(category);
 if(category==='car') expect(submission.cargo).toMatchObject({running:'no',vehicleLoading:'Winch required'});
 if(category==='pallet') {
  expect(submission.cargo.unloadingEquipmentAvailable).toBe('no');
  expect(submission.cargo.items[0]).toMatchObject({quantity:2,length:2,width:2,height:2,unitWeightKg:2});
 }
 if(category==='moving') expect(submission.cargo).toMatchObject({pickupCarryingHelp:'yes',deliveryCarryingHelp:'no'});
 expect(submission.cargo[{car:'items',pallet:'floor',moving:'make'}[category]]).toBeUndefined();

 await page.evaluate(()=>sessionStorage.removeItem('dzt-confirmation'));
 await page.unrouteAll();
 await useFiles(page);
 await page.goto(navigate(confirmation));
 await expect(page.locator('[data-confirmation-copy]')).toBeHidden();
 await expect(page.locator('[data-confirmation-missing] a').first()).toHaveAttribute('href',root+prefix+'/'+inquiry+'/');
 await expect(page.locator('[data-confirmation-missing]')).toBeVisible();
 await expect(page.locator('.page-hero')).toContainText(['oddaja obrazcev izključena','Form submission is disabled','Formularversand deaktiviert'][locale]);
});

test('workspace screenshot · pilot carrier navigation and entry in three languages',async({page},info)=>{
 test.skip(!pilotBuild,'Requires a local pilot build');
 await useFiles(page);
 const routes=[
  ['', 'najdi-prevoz', 'partnerji', 'Za prevoznike', 'Meni'],
  ['/en', 'find-transport', 'partners', 'For carriers', 'Menu'],
  ['/de', 'transporte-finden', 'partner', 'Für Transportunternehmen', 'Menü']
 ];
 for(const [prefix,finder,partners,group,menu] of routes) {
  const finderPath=root+prefix+'/'+finder+'/';
  const header=page.locator('header');
  for(const width of [1440,1200,1024,320]) {
   await page.setViewportSize({width,height:820});
   await page.goto(path(prefix+'/'));
   await expect(page.locator('.home-carrier a[href="'+finderPath+'"]')).toBeVisible();
   if(prefix==='/en' && (width===320 || width===1440))
    await page.screenshot({path:info.outputPath('portal-carrier-entry-'+width+'.png')});
   if(width<1280) await page.getByRole('button',{name:menu,exact:true}).click();
   await header.locator('summary').filter({hasText:group}).click();
   await expect(header.locator('a[href="'+finderPath+'"]')).toBeVisible();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  const planPath=root+prefix+'/'+partners+'/#carrier-plans';
  await expect(page.locator('footer').locator('a[href="'+planPath+'"]')).toBeVisible();
  await expect(page.locator('footer a[href^="tel:"]')).toBeVisible();
  await expect(page.locator('footer a[href^="mailto:"]')).toBeVisible();
  await header.locator('a[href="'+planPath+'"]').click();
  const plans=page.locator('#carrier-plans');
  await expect(plans.getByRole('heading',{name:'Basic'})).toBeVisible();
  await expect(plans.getByRole('heading',{name:'Pro'})).toBeVisible();
  const onboarding=page.locator('#carrier-onboarding');
  await expect(onboarding.locator('ol > li')).toHaveCount(3);
  await expect(onboarding.locator('a[href="'+finderPath+'"]')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 }
});

for(const mode of ['guest','account','reauth','retry','repeat']) test('pilot build submits structured forms · '+mode,async({page})=>{
 const account=mode!=='guest';
 const saved=new Map();
 const receipts=[];
 const requestReference='78100000-0000-0000-0000-000000000001';
 let manager=false;
 const owner='78100000-0000-0000-0000-000000000002';
 const inquiryId='78100000-0000-0000-0000-000000000003';
 test.skip(!pilotBuild,'Requires a local pilot build');
 await useFiles(page);
 const project=process.env.PUBLIC_SUPABASE_URL || 'https://dz-fixture.supabase.co';
 const token='eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmaXh0dXJlIn0.fixture';
 if(account) {
  const user={id:owner,email:'owner@example.invalid',
   email_confirmed_at:'2026-11-26T12:00:00Z',app_metadata:{},user_metadata:{}};
  await page.addInitScript(({project,token,user})=>{
   if(sessionStorage.getItem('fixtureInitialized')) return;
   sessionStorage.setItem('fixtureInitialized','1');
   const expiresAt=Date.now()+3600000;
   const value=JSON.stringify({access_token:token,refresh_token:'fixture',user,expires_at:Math.floor(expiresAt/1000)});
   localStorage.setItem('dz-sb-'+new URL(project).hostname.split('.')[0]+'-auth-token',JSON.stringify({value,expiresAt}));
  },{project,token,user});
  await page.route(project+'/**',route=>{
   const url=new URL(route.request().url());
   const key=url.pathname.split('/').at(-1);
   if(mode==='account' && key==='transport_request_page') return route.fulfill({json:{
    id:inquiryId,reference:requestReference,state:'under_review',role:'customer',origin:'Ljubljana',destination:'Berlin'
   }});
   if(mode==='account' && key==='transport_inquiry_revision') return route.fulfill({json:{
    reference:requestReference,can_edit:receipts.length===1,current:receipts[0]?.data,
    latest:{state:receipts.length===1?'requested':'submitted',fields:['route'],request_note:'Please correct the pickup city'},
   }});
   if(mode==='repeat' && key==='repeat_transport_inquiry') return route.fulfill({json:{
    transportCategory:'car',pickup:{pickupCity:'Ljubljana',pickupCountry:'SI',pickupPostal:'1000'},
    delivery:{deliveryCity:'Berlin',deliveryCountry:'DE',deliveryPostal:'10115'},
    cargo:{make:'Fixture car'}
   }});
   if(mode==='repeat' && key==='saved_transport_locations') return route.fulfill({json:[
    {id:inquiryId,label:'Warehouse fixture',city:'Maribor',country:'SI',postal:'2000',address:'Synthetic Road 8',site_type:'commercial'}
   ]});
   if(key==='user_roles') return route.fulfill({json:manager && url.searchParams.get('role')==='eq.admin'?{id:owner}:null});
   if(key==='transport_inquiries') {
    const row=[...saved.values()][0];
    const match=url.searchParams.get('reference');
    const filtered=row && (!match || match==='eq.'+row.reference) ? [row] : [];
    return route.fulfill({json:url.searchParams.has('id')?filtered[0] ?? null:filtered});
   }
   if(key==='v8_available') return route.fulfill({json:false});
   if(key==='manager_financials' || key==='manager_counts') return route.fulfill({json:[]});
   return route.fulfill({json:key==='user'?user:
    key==='token'?{access_token:token,refresh_token:'fixture',expires_in:3600,user}:
    key==='profiles'?{display_name:'Signed-in customer'}:[]});
  });
 }

 await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',route=>route.fulfill({
  contentType:'text/javascript',body:`window.turnstile={
   render(target,options) {
    const button=document.createElement('button');
    button.type='button';
    button.textContent='Fixture verification';
    button.onclick=()=>options.callback(options.action);
    target.append(button);
    return 'fixture';
   },
   reset() {}
  };`
 }));
 for(const [endpoint,kind] of [['inquiry','inquiry'],['partner-application','partner']]) {
  await page.route(origin+'/api/'+endpoint,async route=>{
   const data=route.request().postDataJSON();
   receipts.push({kind,data,authorization:route.request().headers().authorization});
   if(kind==='inquiry' && mode==='reauth' && receipts.length===1) {
    return route.fulfill({status:401,json:{ok:false,code:'session',requestId:requestReference}});
   }
   if(kind==='inquiry' && data.revision) {
    return route.fulfill({status:200,json:{ok:true,reference:data.reference,accountSubmission:true,requestReference}});
   }
   if(kind==='inquiry' && !saved.has(data.reference)) {
    saved.set(data.reference,{id:inquiryId,reference:requestReference,customer_id:account?owner:null,
     origin:data.pickup.pickupCity,destination:data.delivery.deliveryCity,status:'new_inquiry',
     contact_email:data.contact.email,created_at:new Date().toISOString()});
   }
   if(kind==='inquiry' && mode==='retry' && receipts.length===1) return route.abort('failed');
   await route.fulfill({status:200,json:{ok:true,reference:data.reference,
    ...(kind==='inquiry'?{claimAvailable:!account,accountSubmission:account,requestReference}:{})}});
  });
 }
 if(mode==='repeat') {
  await page.goto(path('/en/inquiry/?from=account&repeat='+inquiryId));
  await expect(page.getByRole('status',{name:''}).filter({hasText:'in a new draft'})).toBeVisible();
  await expect(page.locator('[name=transportCategory]')).toHaveValue('car');
  await expect(byName(page,'pickupCity')).toHaveValue('Ljubljana');
  await page.locator('[data-group="pickup"] .saved-location-picker select').selectOption(inquiryId);
  await expect(byName(page,'pickupCity')).toHaveValue('Maribor');
  await expect(byName(page,'pickupAddress')).toHaveValue('Synthetic Road 8');
  await expect(byName(page,'deliveryCity')).toHaveValue('Berlin');
  expect(page.url()).not.toContain('Synthetic');
  expect(receipts).toHaveLength(0);
  return;
 }
 if(mode==='reauth' || mode==='retry') {
  await page.goto(path('/en/customer-portal/'));
  await page.locator('#overview').getByRole('link',{name:'New inquiry'}).click();
  await expect(page).toHaveURL(path('/en/inquiry/?from=account'));
 } else await page.goto(path('/en/inquiry/'));
 await routeAndCargo(page,'car',mode==='retry'?['Murska Sobota','Maribor']:undefined);
 await fillRequired(page);
 await btn(page,'Next').click();
 await byName(page,'flexible').check();
 if(account) {
  await expect(byName(page,'email')).toHaveValue('owner@example.invalid');
  await expect(byName(page,'name')).toHaveValue('Signed-in customer');
  await byName(page,'email').fill('dispatch@example.invalid');
 }
 await fillRequired(page);
 await btn(page,'Next').click();
 await byName(page,'privacy').check();
 await btn(page,'Fixture verification').click();
 await btn(page,'Submit inquiry').click();
 if(mode==='reauth') {
  await expect(page.getByRole('alert').filter({hasText:'Your session has expired'})).toContainText(requestReference);
  await page.evaluate(()=>localStorage.removeItem('dz-sb-dz-fixture-auth-token'));
  await page.getByRole('link',{name:'Sign in to continue'}).click();
  await page.locator('[name=email]').fill('owner@example.invalid');
  await page.locator('[name=password]').fill('synthetic-test-password');
  await page.locator('[data-portal-body] form button:not([type=button])').click();
  await expect(page).toHaveURL(path('/en/inquiry/?from=account'));
  await expect(page.locator('[data-summary]')).toContainText('dispatch@example.invalid');
  await btn(page,'Fixture verification').click();
  await btn(page,'Submit inquiry').click();
  await expect.poll(()=>receipts.length).toBe(2);
  expect(receipts[1].data.reference).toBe(receipts[0].data.reference);
  expect(receipts[1].authorization).toBe('Bearer '+token);
 }
 if(mode==='retry') {
  await expect(page.getByRole('alert').filter({hasText:/Submission could not be confirmed/})).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-summary]')).toContainText('Murska Sobota');
  await btn(page,'Fixture verification').click();
  await btn(page,'Submit inquiry').evaluate(button=>{button.click();button.click();});
  await expect.poll(()=>receipts.length).toBe(2);
  expect(receipts[1].data.reference).toBe(receipts[0].data.reference);
  expect(saved.size).toBe(1);
 }
 await expect(page.getByText('Your request has been received.')).toBeVisible();
 await expect(page.getByRole('link',{name:'Open request page'})).toHaveAttribute('href',origin+'/en/load/?ref='+requestReference);
 const claim=page.getByRole('link',{name:'Request a new link'});
 const primary=page.locator('[data-confirmation-copy] .button.primary:visible');
 await expect(primary).toHaveCount(1);
 if(account) {
  await expect(page.getByText(/Awaiting review. Track the status/)).toBeVisible();
  await expect(primary).toHaveText('Open request page');
 }
 if(!account && process.env.PUBLIC_DZ_GUEST_CLAIM==='true') {
  await expect(primary).toHaveText('Request a new link');
  await page.route(origin+'/api/guest-claim',route=>route.fulfill({status:202,json:{ok:true}}));
  await claim.click();
  await expect(page.locator('[name=reference]')).toHaveValue(receipts[0].data.reference);
  await page.locator('[name=email]').fill('transport@example.invalid');
  await btn(page,'Fixture verification').click();
  await btn(page,'Request a new link').click();
  await expect(page.getByText(/If the details match/)).toBeVisible();
 }
 if(mode==='account') {
  await page.getByRole('link',{name:'Open request page'}).click();
  await page.getByRole('link',{name:'Update inquiry'}).click();
  await expect(page.getByText('Please correct the pickup city',{exact:true})).toBeVisible();
  await expect(page.locator('[name=transportCategory]')).toHaveValue('car');
  await byName(page,'pickupCity').fill('Maribor');
  await btn(page,'Next').click();
  await expect(byName(page,'make')).toHaveValue(String(receipts[0].data.cargo.make));
  await btn(page,'Next').click();
  await expect(page.getByText('The existing shipment contact will be used.')).toBeVisible();
  await expect(byName(page,'email')).toHaveCount(0);
  await btn(page,'Next').click();
  await byName(page,'privacy').check();
  await btn(page,'Fixture verification').click();
  await btn(page,'Submit changes for review').click();
  await expect(page).toHaveURL(path('/en/load/?ref='+requestReference+'#inquiry-revision'));
  await expect(page.locator('.customer-journey-status')).toContainText('Update under review');
  expect(receipts[1]).toMatchObject({authorization:'Bearer '+token,data:{revision:inquiryId,pickup:{pickupCity:'Maribor'}}});
  expect(saved.size).toBe(1);
 }
 if(mode==='retry') {
  await page.goto(path('/en/customer-portal/#inProgress'));
  await expect(page.locator('#inProgress').getByText(/Murska Sobota.*Maribor/)).toBeVisible();
  await expect(page.locator('#inProgress')).toContainText(requestReference);
  manager=true;
  // The portal reads an AAL2 JWT from this isolated storage fixture. No hosted auth requests are made.
  await page.evaluate(()=>{
   const key='dz-sb-dz-fixture-auth-token';
   const entry=JSON.parse(localStorage.getItem(key));
   const session=JSON.parse(entry.value);
   session.access_token=session.access_token.split('.')[0]+'.'+btoa(JSON.stringify({aal:'aal2'})).replaceAll('=','')+'.fixture';
   entry.value=JSON.stringify(session);
   localStorage.setItem(key,JSON.stringify(entry));
  });
  await page.goto(path('/en/transport-manager/#inquiries'));
  const inquiries=page.locator('#inquiries');
  await expect(inquiries.getByText('78100000…0001',{exact:true})).toBeVisible();
  await inquiries.locator('form [name=search]').first().fill(requestReference);
  await inquiries.locator('form button').first().click();
  await expect(inquiries).toContainText('Murska Sobota');
  expect([...saved.values()][0].customer_id).toBe(owner);
 }
 await page.goto(path('/en/partners/'));
 await fillRequired(page);
 await btn(page,'Fixture verification').click();
 await btn(page,'Submit application').click();
 await expect(page.getByText('Your application was submitted for review.')).toBeVisible();
 expect(receipts).toHaveLength(['account','reauth','retry'].includes(mode)?3:2);
 const partnerReceipt=receipts.at(-1);
 expect(receipts[0].authorization).toBe(account?'Bearer '+token:undefined);
 expect(partnerReceipt.authorization).toBeUndefined();
 if(account) expect(receipts[0].data.contact.email).toBe('dispatch@example.invalid');
 expect(receipts[0].data).toMatchObject({turnstileToken:'guest-inquiry'});
 expect(partnerReceipt.data).toMatchObject({turnstileToken:'guest-partner'});
 for(const {data} of receipts) expect(data.reference).toMatch(/^DZT-\d{8}-[A-Z0-9]{6}$/);
 expect(receipts[0].data.reference).not.toBe(partnerReceipt.data.reference);
});

for(const [locale,home,inquiry,width] of [[0,'/','/povprasevanje/',320],[1,'/en/','/en/inquiry/',390],[2,'/de/','/de/anfrage/',1366]]) {
 test('workspace screenshot · inquiry handoff and route editing · '+width,async({page},info)=>{
  await useFiles(page);
  await page.setViewportSize({width,height:820});
  await page.goto(path(home));
  const quick=page.locator('[data-quick-submit]');
  await quick.click();
  await expect(page.locator('[data-quick-error]')).toBeVisible();
  await expect(quickStop(page,'pickup')).toBeFocused();
  await chooseQuickStop(page,'pickup','1000','Ljubljana · 1000');
  await quickStop(page,'delivery').fill('10115');
  await expect(page.locator('[data-quick-error]')).toBeHidden();
  await page.evaluate(()=>{window.scrollTo(0,0);document.querySelector('[data-site-flow]').scrollTop=0;});
  await page.screenshot({path:info.outputPath('portal-inquiry-home-'+width+'.png')});
  const coverage=page.locator('.coverage-art');
  await coverage.scrollIntoViewIfNeeded();
  await expect.poll(()=>coverage.locator('img').evaluate(image=>image.complete && image.naturalWidth>0)).toBe(true);
  await coverage.screenshot({path:info.outputPath('portal-coverage-map-'+width+'.png')});
  await quick.click();
  expect(new URL(page.url()).pathname).toBe(root+inquiry);
  expect(page.url()).not.toContain('Ljubljana');
  expect(page.url()).not.toContain('10115');
  const progress=page.locator('[data-progress]');
  await expect(progress).toHaveText(copy.step[locale]+' 1 '+copy.of[locale]+' 4');
  await expect(page.locator('[data-quick-handoff]')).toBeVisible();
  await expect(byName(page,'pickupCity')).toHaveValue('Ljubljana');
  await expect(byName(page,'deliveryPostal')).toHaveValue('10115');
  await expect(page.locator('[data-route-summary]')).toBeHidden();
  await expect(byName(page,'pickupPostal')).toHaveValue('1000');
  await byName(page,'deliveryCountry').selectOption('DE');
  await byName(page,'deliveryCity').fill('Berlin');
  for(const name of ['pickupSiteType','deliverySiteType']) await byName(page,name).selectOption('commercial');
  const next=btn(page,copy.next[locale]);
  await next.click();
  await expect(progress).toHaveText(copy.step[locale]+' 2 '+copy.of[locale]+' 4');
  await expect(page.locator('[data-route-pickup]')).toContainText('1000 Ljubljana');
  await expect(page.locator('[data-route-delivery]')).toContainText('10115 Berlin');
  await expect(page.getByRole('heading',{name:steps[1][locale],exact:true})).toBeFocused();
  await byName(page,'transportCategory').selectOption('car');
  await byName(page,'make').fill('Ford');
  await byName(page,'model').fill('Transit');
  await btn(page,copy.editRoute[locale]).click();
  await expect(page.getByRole('heading',{name:steps[0][locale],exact:true})).toBeFocused();
  await byName(page,'pickupCity').fill('Maribor');
  const review=page.locator('[data-group=pickup] .route-field-review');
  await expect(review).toBeVisible();
  await expect(review).toContainText('Ljubljana');
  await next.click();
  const confirm=byName(page,'routeConfirmed');
  await expect(confirm).toBeFocused();
  await expect(progress).toHaveText(copy.step[locale]+' 1 '+copy.of[locale]+' 4');
  await page.screenshot({path:info.outputPath('portal-inquiry-mismatch-'+width+'.png')});
  if(locale===0) {
   const listId=await byName(page,'pickupPostal').getAttribute('list');
   await expect(page.locator('#'+listId+' option[value="2000"]')).toHaveCount(1);
   await byName(page,'pickupPostal').fill('2000');
  } else if(locale===1) {
   await confirm.press('Space');
   await expect(confirm).toBeChecked();
   await byName(page,'deliveryPostal').fill('10117');
   await expect(confirm).not.toBeChecked();
   await next.click();
   await expect(confirm).toBeFocused();
   await confirm.press('Space');
  } else {
   await byName(page,'pickupPostal').fill('2000');
   await expect(confirm).toBeHidden();
  }
  await next.click();
  await expect(byName(page,'make')).toHaveValue('Ford');
  await expect(byName(page,'model')).toHaveValue('Transit');
  await expect(page.locator('[data-route-pickup]')).toContainText((locale===1?'1000':'2000')+' Maribor');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.screenshot({path:info.outputPath('portal-inquiry-route-'+width+'.png')});
 });
}

for(const [locale,home,inquiry,privacy,terms,cookies] of [
 [0,'/','/povprasevanje/','/zasebnost/','/pogoji/','/piskotki/'],
 [1,'/en/','/en/inquiry/','/en/privacy/','/en/terms/','/en/cookies/'],
 [2,'/de/','/de/anfrage/','/de/datenschutz/','/de/bedingungen/','/de/cookies/']
]) test('workspace screenshot · local map and policy links · '+locale,async({page},info)=>{
 await useFiles(page);
 await page.setViewportSize({width:390,height:840});
 await page.goto(path(home));
 const map=page.locator('.coverage-art img');
 await map.scrollIntoViewIfNeeded();
 await expect.poll(()=>map.evaluate(image=>image.complete && image.naturalWidth>0)).toBe(true);
 expect(await map.evaluate(image=>image.currentSrc)).toBe(path('/images/europe-mobile.webp'));
 await expect(page.locator('.coverage-art figcaption')).toBeVisible();
 await page.goto(path(inquiry));
 await expect(page.locator('form a[href="'+root+privacy+'"]')).toHaveCount(1);
 for(const target of [privacy,terms,cookies]) {
  const link=page.locator('footer a[href="'+root+target+'"]');
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.getByRole('heading',{level:1})).toBeVisible();
  if(target===privacy) await expect(page.getByRole('heading',{name:['Dokazilo o dostavi','Proof of delivery','Zustellnachweis'][locale]})).toBeVisible();
  if(target===terms) await expect(page.locator('#transport-support a[href^="mailto:"]')).toBeVisible();
  if(target===cookies) {
   const table=page.getByRole('table',{name:['Shranjevanje v brskalniku','Browser storage','Speicherung im Browser'][locale]});
   await expect(table.getByRole('row')).toHaveCount(5);
   for(const width of [320,390,1366]) {
    await page.setViewportSize({width,height:840});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if(width!==390) await table.screenshot({path:info.outputPath('portal-cookie-policy-'+locale+'-'+width+'.png')});
   }
  }
 }
});


for(const width of [390,1366]) test('workspace screenshot · four-step map and special cargo · '+width,async({page},info)=>{
 await useFiles(page,{configured:!pilotBuild});
 await page.setViewportSize({width,height:900});
 await page.goto(path('/en/inquiry/'));
 await expect(page.locator('[data-progress]')).toHaveText('Step 1 of 4');
 for(const [side,town,postal] of [['pickup','Murska Sobota','9000'],['delivery','Maribor','2000']]) {
  const stop=page.locator('[data-group='+side+']');
  await byName(page,side+'Country').selectOption('SI');
  await byName(page,side+'Postal').fill(postal);
  await stop.locator('.route-place-suggestion select').selectOption({label:town+' · '+postal+' · SI'});
  await expect(byName(page,side+'City')).toHaveValue(town);
  await byName(page,side+'SiteType').selectOption('commercial');
 }
 await expect(page.locator('[data-inquiry-map]')).toBeVisible();
 await expect(page.locator('[data-map-description]')).toContainText('schematic');
 await expect(page.locator('[data-map-pickup]')).toHaveText('Murska Sobota · 9000 · SI');
 await expect(page.locator('[data-map-delivery]')).toHaveText('Maribor · 2000 · SI');
 await page.locator('[data-step=route]').screenshot({path:info.outputPath('portal-inquiry-map-'+width+'.png')});
 await btn(page,'Next').click();
 await btn(page,'Other or special cargo').press('Enter');
 await fillRequired(page);
 await byName(page,'description').fill('Used steel press with separate guard');
 await byName(page,'regulated').selectOption('unknown');
 await page.locator('[data-step=cargo]').screenshot({path:info.outputPath('portal-inquiry-special-cargo-'+width+'.png')});
 await btn(page,'Next').click();
 await byName(page,'flexible').check();
 await fillRequired(page);
 await btn(page,'Next').click();
 const review=page.locator('[data-summary]');
 await expect(review).toContainText('Used steel press with separate guard');
 await expect(review.getByRole('button',{name:/^Edit /})).toHaveCount(4);
 await review.getByRole('button',{name:'Edit Route',exact:true}).click();
 await page.locator('[data-group=pickup] .stop-address summary').click();
 await byName(page,'pickupAddress').fill('Synthetic depot gate');
 await btn(page,'Review and submit').click();
 await expect(review).toContainText('Synthetic depot gate');
 expect(page.url()).not.toContain('Synthetic');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.locator('[data-step=review]').screenshot({path:info.outputPath('portal-inquiry-review-'+width+'.png')});
});

for(const [locale,route,width,placeLabel] of [
 ['sl','/povprasevanje/',320,'Predlog iz imenika'],
 ['en','/en/inquiry/',390,'Directory suggestion'],
 ['de','/de/anfrage/',1366,'Vorschlag aus dem Verzeichnis']
]) {
 test('workspace screenshot · European inquiry directory · '+locale,async({page},info)=>{
  await useFiles(page);
  await page.setViewportSize({width,height:900});
  const requests=[];
  page.on('request',request=>{if(request.url().includes('/inquiry-directory/')) requests.push(request.url());});
  await page.goto(path(route));
  for(const [side,country,town,postal] of [
   ['pickup','AT','Wien, Innere Stadt','1010'],['delivery','DE','Dresden','01067']
  ]) {
   const area=page.locator('[data-group='+side+']');
   await byName(page,side+'Country').selectOption(country);
   await byName(page,side+'Postal').fill(postal);
   await expect(byName(page,side+'City')).toHaveValue('');
   const wrapper=area.locator('.route-place-suggestion');
   await expect(wrapper).toContainText(placeLabel);
   const select=wrapper.locator('select');
   const label=town+' · '+postal+' · '+country;
   await expect(select.locator('option').nth(1)).toHaveText(label);
   await select.focus();
   await expect(select).toBeFocused();
   await select.press('ArrowDown');
   await expect(byName(page,side+'City')).toHaveValue(town);
   await expect(byName(page,side+'Postal')).toHaveValue(postal);
  }
  await expect(page.locator('[data-inquiry-map]')).toBeVisible();
  expect(requests.map(url=>new URL(url).pathname.split('/').pop()).sort()).toEqual(['AT.json.gz','DE.json.gz']);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.locator('[data-step=route]').screenshot({path:info.outputPath('portal-european-directory-'+locale+'.png')});
 });
}

test('European directory keeps unknown and failed lookups editable',async({page})=>{
 await useFiles(page);
 await page.route('**/inquiry-directory/HR.json.gz',route=>route.abort());
 await page.goto(path('/en/inquiry/'));
 for(const [side,country,town,postal] of [
  ['pickup','HR','Poljane nad Škofjo Loko','4223'],['delivery','IT','Synthetic rural depot','00100']
 ]) {
  await byName(page,side+'Country').selectOption(country);
  await byName(page,side+'City').fill(town);
  await byName(page,side+'Postal').fill(postal);
  await byName(page,side+'SiteType').selectOption('commercial');
 }
 await expect(page.locator('[data-inquiry-map]')).toBeHidden();
 await expect(page.locator('[data-map-description]')).toContainText('You can continue');
 await expect(page.locator('[data-map-pickup]')).toHaveText('Poljane nad Škofjo Loko · 4223 · HR');
 await btn(page,'Next').click();
 await expect(page.locator('[data-step=cargo]')).toBeVisible();
});

test('road distance drops a stale response when the delivery locality changes',async({page})=>{
 test.skip(process.env.PUBLIC_DZ_ROUTE_DISTANCE!=='true','Requires the route distance build flag');
 await useFiles(page);
 let requests=0;
 let releaseFirst;
 const first=new Promise(resolve=>{releaseFirst=resolve;});
 await page.route(origin+'/api/route-distance',async route=>{
  requests++;
  if(requests===1) {
   await first;
   return route.fulfill({json:{meters:997850,path:[[[14.505,46.051],[13.88,47.02],[13.405,52.52]]]}});
  }
  return route.fulfill({status:503,json:{error:'unavailable'}});
 });
 await page.goto(path('/en/inquiry/'));
 for(const [side,country,town,postal] of [
  ['pickup','SI','Ljubljana','1000'],['delivery','DE','Berlin','10115']
 ]) {
  await byName(page,side+'Country').selectOption(country);
  await byName(page,side+'City').fill(town);
  await byName(page,side+'Postal').fill(postal);
 }
 await expect.poll(()=>requests).toBe(1);
 const result=page.locator('[data-step=route] [data-route-distance]');
 await byName(page,'deliveryCity').fill('Dresden');
 await byName(page,'deliveryPostal').fill('01067');
 await expect(result).toHaveText('A road distance estimate is unavailable for this route.');
 await expect.poll(()=>requests).toBe(2);
 const previousResponse=page.waitForResponse(response=>response.url().endsWith('/api/route-distance') && response.ok());
 releaseFirst();
 await previousResponse;
 await expect(result).not.toContainText('998');
 await expect(page.locator('[data-inquiry-map]')).not.toHaveAttribute('data-route-geometry','road');
 await byName(page,'deliveryCountry').selectOption('SI');
 await byName(page,'deliveryCity').fill('Ljubljana');
 await byName(page,'deliveryPostal').fill('1000');
 await expect(result).toHaveText('Pickup and delivery share the same approximate point.');
 expect(requests).toBe(2);
});

test('manual route remains usable when the map cannot draw',async({page})=>{
 await page.addInitScript(()=>{HTMLCanvasElement.prototype.getContext=()=>null;});
 await useFiles(page);
 await page.goto(path('/en/inquiry/'));
 await fillRequired(page);
 for(const side of ['pickup','delivery']) {
  await byName(page,side+'Country').selectOption('SI');
  await byName(page,side+'City').fill('Murska Sobota');
  await byName(page,side+'Postal').fill('9000');
 }
 await expect(page.locator('[data-inquiry-map]')).toBeHidden();
 await expect(page.locator('[data-map-description]')).toContainText('manually');
 await btn(page,'Next').click();
 await expect(page.locator('[data-step=cargo]')).toBeVisible();
});


for(const [locale,home,inquiry] of [[0,'/','/povprasevanje/'],[1,'/en/','/en/inquiry/'],[2,'/de/','/de/anfrage/']]) {
 test('workspace screenshot · compact mobile inquiry entry · '+locale,async({page},info)=>{
  await useFiles(page);
  await page.setViewportSize({width:320,height:640});
  await page.goto(path(home));
  const quick=page.locator('[data-quick-submit]');
  await expect(quick).toBeInViewport({ratio:1});
  await page.screenshot({path:info.outputPath('portal-compact-home-'+locale+'-320.png')});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.addStyleTag({content:'html {font-size:200%}'});
  await quickStop(page,'pickup').fill('Unlisted rural stop');
  await quickStop(page,'delivery').fill('2000');
  await quick.focus();
  // Allow for subpixel rounding at the viewport edge with enlarged text.
  await expect(quick).toBeInViewport({ratio:0.999});
  await quick.press('Enter');
  await expect(page).toHaveURL(path(inquiry)+'?quick=1');
  await expect(byName(page,'pickupCity')).toHaveValue('Unlisted rural stop');
  await expect(byName(page,'pickupCountry')).toHaveValue('');
  await expect(byName(page,'deliveryPostal')).toHaveValue('2000');
  await expect(byName(page,'deliveryCountry')).toHaveValue('');
 });
}


test('workspace screenshot · before and after the public inquiry entry',async({page},info)=>{
 const baseline=process.env.DZ_ACCOUNT_BASELINE;
 const scenes=[[320,640,'/','inquiry-home-mobile'],[1440,960,'/','inquiry-home-desktop'],
  [390,820,'/prevoz-vozil/','vehicle-service-mobile']];
 for(const [stage,buildDir] of [['before',baseline],['after',pilotBuild || 'dist']]) {
  if(!buildDir) continue;
  await useFiles(page,{buildDir});
  for(const [width,height,suffix,name] of scenes) {
   await page.setViewportSize({width,height});
   await page.goto(path(suffix));
   await expect(page.getByRole('heading',{level:1})).toBeVisible();
   await page.screenshot({path:info.outputPath('portal-'+name+'-'+stage+'.png')});
  }
  await page.unroute(origin+'/**');
 }
});
