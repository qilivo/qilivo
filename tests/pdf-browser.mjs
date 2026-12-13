import assert from 'node:assert/strict';
import { decodePDFRawStream, PDFDocument, PDFName, StandardFonts, rgb } from 'pdf-lib';
import { editableBlocks } from '../src/lib/pdf-edit.mjs';

const routes={6:'/en/pdf/flatten/',11:'/en/ocr/pdf/',13:'/en/converters/pdf-to-excel/',14:'/en/pdf/edit-text/',
  23:'/en/pdf/merge/',24:'/en/pdf/split/',25:'/en/pdf/reorder/',26:'/en/pdf/number-pages/',27:'/en/pdf/watermark/',
  28:'/en/pdf/extract-text/',35:'/en/converters/pdf-to-jpg/',36:'/en/converters/jpg-to-pdf/',37:'/en/pdf/compare/',
  42:'/en/pdf/sign-copy/',46:'/en/metadata/pdf-remove/',53:'/en/ocr/image/'};
const asFile=(name,buffer,mimeType='application/pdf')=>({name,mimeType,buffer:Buffer.from(buffer)});
function firstImage(pdf,page=0) {
  const objects=pdf.getPage(page).node.Resources().lookup(PDFName.of('XObject'));
  return objects.entries().map(([,ref])=>pdf.context.lookup(ref)).find(stream=>String(stream.dict.get(PDFName.of('Subtype')))==='/Image');
}
async function fixture(red) {
  const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica);
  doc.setTitle('Private sample title');
  const meta=doc.context.stream('<x:xmpmeta>Sample</x:xmpmeta>',{Type:'Metadata',Subtype:'XML'});
  doc.catalog.set(PDFName.of('Metadata'),doc.context.register(meta));
  for(let i=1;i<=2;i++){
    const p=doc.addPage([420,260]);
    p.drawText('Original sample '+i,{x:24,y:205,size:18,font});
    for(const [y,a,b] of [[170,'Name','Score'],[140,'Alice','28'],[110,'Mark','52']]){
      p.drawText(a,{x:24,y,size:14,font});p.drawText(b,{x:180,y,size:14,font});
    }
    p.drawRectangle({x:250,y:100,width:50,height:40,color:red?rgb(.8,.1,.1):rgb(.1,.1,.8)});
  }
  const field=doc.getForm().createTextField('samplefield');
  field.setText('Visible form');field.addToPage(doc.getPage(0),{x:20,y:30,width:160,height:30});
  return doc.save();
}

export async function testPdfTools({page,origin,check}) {
  const first=await fixture(false),second=await fixture(true);
  const [png,jpg]=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=760;c.height=190;
    const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
    ctx.fillStyle='black';ctx.font='bold 74px Arial';ctx.fillText('HELLO WORLD',40,125);
    return [c.toDataURL('image/png').split(',')[1],c.toDataURL('image/jpeg').split(',')[1]];
  });
  const image=Buffer.from(png,'base64'),photo=Buffer.from(jpg,'base64');
  const original=asFile('first.pdf',first),revision=asFile('second.pdf',second);
  const scan=await PDFDocument.create(),sp=scan.addPage([380,95]);
  sp.drawImage(await scan.embedPng(image),{x:0,y:0,width:380,height:95});
  const scanned=asFile('scan.pdf',await scan.save());
  const select=(key,value)=>page.locator('[data-opt="'+key+'"]').selectOption(value);
  const fill=(key,value)=>page.locator('[data-opt="'+key+'"]').fill(String(value));
  async function run() {
    await page.locator('[data-pdf-run]').click();
    await page.locator('[data-pdf-run]:enabled').waitFor({timeout:60000});
    assert.equal(await page.locator('[data-pdf-result]').isVisible(),true,'PDF operation did not produce output: '+await page.locator('[data-pdf-status]').textContent());
  }
  async function bytes(index=0){
    const data=await page.locator('[data-downloads] a').nth(index).evaluate(async a=>Array.from(new Uint8Array(await(await fetch(a.href)).arrayBuffer())));
    return Buffer.from(data);
  }
  async function outputPdf(index=0){return PDFDocument.load(await bytes(index),{updateMetadata:false});}
  const words=doc=>editableBlocks(doc).map(b=>b.text);
  async function visit(rank,files=original){
    await page.goto(origin+routes[rank]);
    await page.locator('[data-pdf-file]').setInputFiles(files);
  }
  await check('PDF 6 · flatten visible page content and form into non-interactive pages',async()=>{
    await visit(6);await run();const doc=await outputPdf();
    assert.equal(doc.getPageCount(),2);assert.equal(doc.getForm().getFields().length,0);
    const flattened=firstImage(doc), pixels=decodePDFRawStream(flattened).decode();
    assert.equal(flattened.dict.get(PDFName.of('Width')).asNumber(),840);
    // Check for the form's lettering inside the field, away from its border.
    let ink=0;
    for(let y=407;y<450;y++) for(let x=48;x<288;x++){
      const offset=(y*840+x)*3;
      if(pixels[offset]<90 && pixels[offset+1]<90 && pixels[offset+2]<90)ink++;
    }
    assert.ok(ink>30,'Visible form text must survive flattening.');
  });
  await check('PDF 11 · real local OCR produces searchable words on the preserved scan',async()=>{
    await visit(11,scanned);await run();const doc=await outputPdf();
    assert.match(words(doc).join(' '),/HELLO WORLD/i);assert.equal(doc.getPageCount(),1);
    assert.deepEqual(doc.getPage(0).getSize(),{width:380,height:95});
    const originalScan=await PDFDocument.load(scanned.buffer);
    assert.equal(words(originalScan).length,0);
    assert.deepEqual(firstImage(doc).getContents(),firstImage(originalScan).getContents());
  });
  await check('PDF 13 · review spatially extracted table then export corrected CSV',async()=>{
    await visit(13);const box=page.locator('[data-table]');await box.waitFor({state:'visible'});
    assert.match(await box.inputValue(),/Name\tScore/);
    await box.fill((await box.inputValue()).replace('Alice','Local review'));
    await run();assert.match((await bytes()).toString(),/"Local review","28"/);
  });
  await check('PDF 14 · replace text in a supported font and preserve page contents',async()=>{
    await visit(14);await page.locator('[data-opt="block"] option[value="0"]').waitFor({state:'attached'});
    await fill('value','Edited');await run();
    const values=words(await outputPdf());assert.ok(values.includes('Edited'));assert.ok(!values.includes('Original sample 1'));assert.ok(values.includes('Alice'));
  });
  await check('PDF 23 · merge files in visitor-selected order',async()=>{
    await visit(23,[original,scanned]);await page.getByRole('button',{name:'Move scan.pdf up',exact:true}).click();
    await run();const doc=await outputPdf();assert.equal(doc.getPageCount(),3);assert.equal(doc.getPage(0).getWidth(),380);
  });
  await check('PDF 24 · split separate ranges into individual PDF downloads',async()=>{
    await visit(24);await fill('pages','2,1');await run();
    assert.equal(await page.locator('[data-downloads] a').count(),3);
    assert.match(words(await outputPdf(1)).join(' '),/Original sample 2/);
  });
  await check('PDF 25 · reorder and exclude pages using thumbnails',async()=>{
    await visit(25);await page.getByRole('button',{name:'Move Page 2 up',exact:true}).click();
    await page.getByLabel('Include page 1').uncheck();await run();
    const doc=await outputPdf();assert.equal(doc.getPageCount(),1);assert.match(words(doc).join(' '),/Original sample 2/);
  });
  await check('PDF 26 · number pages starting at a chosen value',async()=>{
    await visit(26);await fill('start',9);await select('position','top-right');await run();
    const values=words(await outputPdf());assert.ok(values.includes('9'));assert.ok(values.includes('10'));
  });
  await check('PDF 27 · watermark appears in output page text',async()=>{
    await visit(27);await fill('value','LOCAL DRAFT');await run();
    assert.equal(words(await outputPdf()).filter(word=>word==='LOCAL DRAFT').length,2);
  });
  await check('PDF 28 · extract readable text and mark an image-only page for OCR',async()=>{
    await visit(28);await run();assert.match((await bytes()).toString(),/Page 2[\s\S]+Original sample 2/);
    await visit(28,scanned);await run();assert.match((await bytes()).toString(),/Run OCR/);
  });
  await check('PDF 35 · render selected page to JPEG at requested DPI',async()=>{
    await visit(35);await fill('pages','2');await fill('dpi',144);await run();
    const size=await page.locator('[data-downloads] a').evaluate(async a=>{
      const img=new Image();img.src=a.href;await img.decode();return [img.naturalWidth,img.naturalHeight];});
    assert.deepEqual(size,[840,520]);assert.equal((await bytes()).readUInt16BE(0),0xffd8);
  });
  await check('PDF 36 · create fitted pages from JPEG images',async()=>{
    await visit(36,[asFile('a.jpg',photo,'image/jpeg'),asFile('b.jpg',photo,'image/jpeg')]);
    await select('paper','Letter');await run();const doc=await outputPdf();assert.equal(doc.getPageCount(),2);
    assert.deepEqual(doc.getPage(0).getSize(),{width:612,height:792});
  });
  await check('PDF 37 · identify visual changes with an unchanged text layer',async()=>{
    await visit(37);await page.locator('[data-second]').setInputFiles(revision);await run();
    const report=await page.locator('[data-report]').innerText();assert.match(report,/rendered pixels differ/);
    assert.match(report,/text matches/);assert.equal(await page.locator('[data-pairs] img').count(),4);
  });
  await check('PDF 42 · place a signature image on a chosen page',async()=>{
    await visit(42);await page.locator('[data-signature]').setInputFiles(asFile('signature.png',image,'image/png'));
    await fill('page',2);await run();const doc=await outputPdf();
    assert.ok(doc.getPage(1).node.Resources().lookup(PDFName.of('XObject')).keys().length);
    assert.equal(doc.getPageCount(),2);
  });
  await check('PDF 46 · verify document information and XMP removal',async()=>{
    await visit(46);await run();const doc=await outputPdf();assert.equal(doc.context.trailerInfo.Info,undefined);
    assert.equal(doc.catalog.has(PDFName.of('Metadata')),false);assert.match(await page.locator('[data-report]').innerText(),/Original XMP streams: 1/);
  });
  await check('PDF 53 · recognize an image and save reviewed transcription',async()=>{
    await visit(53,asFile('words.png',image,'image/png'));await select('language','spa');await run();const edit=page.locator('[data-editable]');
    assert.match(await edit.inputValue(),/HELLO WORLD/i);
    await edit.fill('Reviewed locally');assert.equal((await bytes()).toString(),'Reviewed locally');
  });
}
