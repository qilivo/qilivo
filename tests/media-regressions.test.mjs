import test from 'node:test';
import assert from 'node:assert/strict';
import { stripGps } from '../src/lib/remaining-media-metadata.ts';
import { exampleJpeg, inspectJpeg, removeExif, removeXmpGps, verifyExifCopy } from '../src/lib/exif.mjs';
import { checkCanvasSize, checkCanvasBacking, checkImageSize } from '../src/lib/canvas-limits.mjs';

const main = 'http://ns.adobe.com/xap/1.0/\0';
const extension = 'http://ns.adobe.com/xmp/extension/\0';
const app1 = (payload, prefix = main) => {
  const data = Buffer.concat([Buffer.from(prefix), Buffer.from(payload)]);
  const marker = Buffer.from([0xff, 0xe1, 0, 0]);
  marker.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([marker, data]);
};
const insert = (jpeg,...parts) => Buffer.concat([jpeg.slice(0, 2), ...parts, jpeg.slice(2)]);
const pixels = async jpg => new Uint8Array(await removeExif(jpg).arrayBuffer());
const gps = '48,51.342N';

test('GPS removal does not mutate Buffer views, and preserves EXIF camera fields and non-GPS UTF-8 XMP', async () => {
  const xml = '<x xmlns:j="urn:vendor" title="写真 🖼" j:GPSLatitude="' + gps + '" note="x &amp; y"/>';
  const input = insert(exampleJpeg(),app1(xml));
  const disk = Buffer.concat([Buffer.alloc(127),input]).subarray(127);
  const result = stripGps(disk);
  assert.deepEqual(disk, input);
  const fields = Object.fromEntries(inspectJpeg(result.bytes).blocks[0].fields);
  assert.equal(fields['Camera model'], 'Sample camera');
  assert.equal(fields['GPS coordinates'], undefined);
  assert.equal(Buffer.from(result.bytes).includes(gps), false);
  assert.ok(Buffer.from(result.bytes).includes('title="写真 🖼" note="x &amp; y"'));
  assert.match(result.detail,/XMP: 1/);
  assert.deepEqual(stripGps(result.bytes).bytes,result.bytes);
  assert.deepEqual(await pixels(input),await pixels(result.bytes));
});

test('XMP alone, after the JPEG scan, with nested properties, bare tags and a Unicode namespace', async () => {
  const photo = await pixels(exampleJpeg());
  const packet = '<r xmlns:測="urn:vendor" GPSAltitude="12"><測:GPSLatitude><a>' + gps +
    '</a></測:GPSLatitude><GPSLongitude>20.000</GPSLongitude><title>GPS cameras</title></r>';
  const source = Buffer.concat([photo.subarray(0,-2),app1(packet),photo.subarray(-2)]);
  const clean = removeXmpGps(source);
  assert.equal(clean.removed,3);
  assert.ok(Buffer.from(clean.bytes).includes('<r xmlns:測="urn:vendor"><title>GPS cameras</title></r>'));
  assert.deepEqual(stripGps(source).bytes,clean.bytes);
  assert.deepEqual(await pixels(source),clean.bytes);
  assert.equal((await verifyExifCopy(removeExif(source))).blocks.length,0);
  await assert.rejects(verifyExifCopy(new Blob([source])),/GPS verification failed/);
});

test('quoted values, comments and CDATA are not XML properties', () => {
  const xml = '<a title="GPS coordinates in prose"><!-- <x:GPSLatitude/> --><![CDATA[<x:GPSAltitude/>]]></a>';
  const input = insert(exampleJpeg(),app1(xml));
  assert.equal(removeXmpGps(input).bytes,input);
});

test('never export split, malformed, unsupported or uninspected XMP packets', async () => {
  const photo = await pixels(exampleJpeg());
  for (const parts of [
    [app1('<rdf xx:GP',extension),app1('SLatitude="' + gps + '"/>',extension)],
    [app1(Buffer.from('<r GPSLatitude="1"/>','utf16le'))],
    [app1('<r><GPSLatitude>1</r>')],
    [app1('<!DOCTYPE x><r GPSLongitude="1"/>')],
    Array(4097).fill(app1('<r/>')),
  ]) {
    const input = insert(photo,...parts);
    assert.throws(() => stripGps(input),/cannot be edited safely/);
    assert.throws(() => removeExif(input),/cannot be edited safely/);
    await assert.rejects(verifyExifCopy(new Blob([input])),/cannot be edited safely/);
  }
});

test('TIFF-embedded XMP is not silently passed through by GPS-only cleanup', async () => {
  const base = await pixels(exampleJpeg());
  const xml = Buffer.from('<r GPSLatitude="1"/>');
  const tiff = Buffer.from([73,73,42,0,8,0,0,0,1,0,188,2,1,0,xml.length,0,0,0,26,0,0,0,0,0,0,0]);
  const original = insert(base,app1(Buffer.concat([tiff,xml]),'Exif\0\0'));
  assert.throws(() => stripGps(original),/XMP metadata/);
  assert.deepEqual(await pixels(original),base);
});

test('canvas limits apply to both input and output and reject invalid dimensions', () => {
  for (const check of [checkImageSize,checkCanvasSize]) {
    check(16384,1);
    check(10000,5000);
    for(const pair of [[10001,5000],[16385,1],[1,16385],[0,100],[-1,42],[NaN,1],[1.3,1]])
      assert.throws(() => check(...pair), /50 megapixels/);
  }
});

test('the actual destination is checked in place, cleared, and freed on failure', () => {
  const calls=[];
  const ctx = {
    fillRect: (...args) => calls.push(args),
    getImageData: () => ({data:[0,0,0,255]}),
    clearRect: (...args) => calls.push(args),
  };
  const target = {width: 5000, height: 4000, getContext: () => ctx };
  checkCanvasBacking(target);
  assert.deepEqual(calls,[[4999,3999,1,1],[4999,3999,1,1]]);
  target.getContext=()=>null;
  assert.throws(()=>checkCanvasBacking(target),/16 megapixels/);
  assert.deepEqual([target.width,target.height],[1,1]);
});
