import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleJpeg, inspectJpeg, maxJpegBytes, removeExif, removeXmpGps, verifyExifCopy } from '../src/lib/exif.mjs';

function join(...buffers) {
  return new Uint8Array(Buffer.concat(buffers.map(bytes => Buffer.from(bytes))));
}

function segment(marker, bytes) {
  const length = bytes.length + 2;
  return join([255, marker, length >> 8, length & 255], bytes);
}

test('reads big-endian camera fields, dimensions and decimal GPS coordinates', () => {
  const image = inspectJpeg(exampleJpeg());
  assert.deepEqual(image.dimensions, { width: 12, height: 8 });
  assert.equal(image.blocks.length, 1);
  assert.equal(image.blocks[0].orientation, 1);
  const fields = Object.fromEntries(image.blocks[0].fields);
  assert.equal(fields['Camera model'], 'Sample camera');
  assert.equal(fields['GPS coordinates'], '51.50000° N, 0.11667° W');
});

test('removes only EXIF and preserves XMP, ICC, comments, entropy data and original', async () => {
  const image = exampleJpeg();
  const xmp = segment(225, Buffer.from('http://ns.adobe.com/xap/1.0/\x00sample XMP'));
  const icc = segment(226, Buffer.from('ICC_PROFILE\x00sample'));
  const comment = segment(254, Buffer.from('sample comment'));
  const withOther = join(image.subarray(0, 2), xmp, icc, comment, image.subarray(2));
  const original = withOther.slice();
  const metadata = inspectJpeg(withOther);
  const {start, end} = metadata.blocks[0];
  const expected = join(withOther.subarray(0, start), withOther.subarray(end));
  const clean = new Uint8Array(await removeExif(withOther).arrayBuffer());
  assert.deepEqual(clean, expected);
  assert.deepEqual(withOther, original);
  assert.deepEqual(inspectJpeg(clean).other, ['XMP','ICC colour profile','JPEG comments']);
  assert.deepEqual(inspectJpeg(clean).blocks, []);
  assert.deepEqual(new Uint8Array(await removeExif(clean).arrayBuffer()), clean);
});

test('removes an EXIF block after scan data and exposes damaged EXIF', async () => {
  const bytes = exampleJpeg();
  const bad = segment(225, Buffer.from('Exif\x00\x00bad'));
  const multi = join(bytes.subarray(0, -2), bad, bytes.subarray(-2));
  const before = inspectJpeg(multi);
  assert.equal(before.blocks.length, 2);
  assert.equal(before.blocks[1].unreadable, true);
  assert.deepEqual(inspectJpeg(new Uint8Array(await removeExif(multi).arrayBuffer())).blocks, []);
});

test('verifies the output Blob and reports retained XMP and APP13 metadata', async () => {
  const jpeg = exampleJpeg();
  const xmp = segment(225, Buffer.from('http://ns.adobe.com/xap/1.0/\x00location metadata'));
  const app13 = segment(237, Buffer.from('Photoshop 3.0\x00'));
  const source = join(jpeg.subarray(0, 2), xmp, app13, jpeg.subarray(2));
  const verified = await verifyExifCopy(removeExif(source));
  assert.equal(verified.blocks.length, 0);
  assert.deepEqual(verified.other, ['XMP', 'APP13 (may include IPTC)']);
});

test('refuses to verify an output containing EXIF or unreadable JPEG data', async () => {
  await assert.rejects(verifyExifCopy(new Blob([exampleJpeg()])), /still contains EXIF/);
  await assert.rejects(verifyExifCopy(new Blob([Uint8Array.of(255, 216, 255, 217)])), /incomplete/);
});

test('reads little-endian orientation and reports a rotation-sensitive image', async () => {
  const clean = new Uint8Array(await removeExif(exampleJpeg()).arrayBuffer());
  const bin = [73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0];
  const tag = segment(225, join(Buffer.from('Exif\x00\x00'), bin));
  const image = join(clean.subarray(0, 2), tag, clean.subarray(2));
  assert.equal(inspectJpeg(image).blocks[0].orientation, 6);
});

test('rejects non-JPEG, oversize, truncated headers, concatenated images and missing scan', () => {
  assert.throws(() => inspectJpeg(Uint8Array.of(0, 1, 2, 3)), /not a JPEG/);
  assert.throws(() => inspectJpeg(new Uint8Array(maxJpegBytes + 1)), /25 MiB/);
  assert.throws(() => inspectJpeg(exampleJpeg().subarray(0, -1)), /incomplete/);
  assert.throws(() => removeExif(join(exampleJpeg(), exampleJpeg())), /additional data/);
  assert.throws(() => inspectJpeg(Uint8Array.of(255,216,255,217)), /incomplete/);
  assert.throws(() => inspectJpeg(Uint8Array.of(255,216,255,225,0,1,255,217)), /incomplete/);
});

const xmpPacket = inner => 'http://ns.adobe.com/xap/1.0/\x00<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' + inner + '</rdf:RDF></x:xmpmeta>';
const withXmp = packet => {
  const image = exampleJpeg();
  return join(image.subarray(0, 2), segment(225, Buffer.from(packet, 'latin1')), image.subarray(2));
};

test('removes GPS properties from XMP and keeps the other XMP properties', async () => {
  const attributes = withXmp(xmpPacket('<rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="50,27.0N" exif:GPSLongitude=\'30,31.4E\' exif:DateTimeOriginal="2026-01-01"/>'));
  assert.deepEqual(inspectJpeg(attributes).xmp.map(part => part.gps), [true]);
  const cleaned = removeXmpGps(attributes), text = Buffer.from(cleaned.bytes).toString('latin1');
  assert.equal(cleaned.removed, 2);
  assert.doesNotMatch(text, /GPSL|50,27|30,31/);
  assert.match(text, /exif:DateTimeOriginal="2026-01-01"/);
  assert.deepEqual(inspectJpeg(cleaned.bytes).xmp.map(part => part.gps), [false]);
  assert.equal(inspectJpeg(cleaned.bytes).blocks.length, 1);

  const elements = withXmp(xmpPacket('<rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/"><exif:GPSLatitude>50,27.0N</exif:GPSLatitude><exif:GPSAltitude rdf:resource="x"/><exif:Flash rdf:parseType="Resource"><exif:Fired>False</exif:Fired></exif:Flash></rdf:Description>'));
  const second = Buffer.from(removeXmpGps(elements).bytes).toString('latin1');
  assert.doesNotMatch(second, /GPS|50,27/);
  assert.match(second, /<exif:Fired>False<\/exif:Fired>/);

  const drone = withXmp(xmpPacket('<rdf:Description xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/" drone-dji:GpsLatitude="50.45" drone-dji:AbsoluteAltitude="+180.2"/>'));
  assert.doesNotMatch(Buffer.from(removeXmpGps(drone).bytes).toString('latin1'), /GpsLatitude|50\.45/);

  // The EXIF remover drops the repeated coordinates too, and its check accepts the copy.
  const copy = new Uint8Array(await removeExif(attributes).arrayBuffer());
  assert.doesNotMatch(Buffer.from(copy).toString('latin1'), /GPSL|50,27/);
  assert.deepEqual((await verifyExifCopy(new Blob([copy]))).other, ['XMP']);
  const jpeg = new Uint8Array(await removeExif(exampleJpeg()).arrayBuffer());
  const leaked = new Blob([jpeg.slice(0, 2), segment(225, Buffer.from(xmpPacket('<rdf:Description exif:GPSLatitude="1"/>'))), jpeg.slice(2)]);
  await assert.rejects(verifyExifCopy(leaked), /GPS verification failed/);
});

test('preserves ordinary XMP and refuses to delete only part of an extended packet', () => {
  const plain = withXmp(xmpPacket('<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/" dc:title="GPS devices"/>'));
  const result = removeXmpGps(plain);
  assert.equal(result.removed, 0);
  assert.equal(result.bytes, plain);
  const image = exampleJpeg();
  const extended = join(image.subarray(0, 2), segment(225, Buffer.from('http://ns.adobe.com/xmp/extension/\x00<rdf:Description exif:GPSLatitude="50,27.0N"/>', 'latin1')), image.subarray(2));
  assert.throws(() => removeXmpGps(extended), /cannot be edited safely/);
  assert.throws(() => removeExif(extended), /cannot be edited safely/);
});
