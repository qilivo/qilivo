import 'reflect-metadata';
import { X509Certificate, ExtendedKeyUsageExtension, ExtendedKeyUsage, KeyUsagesExtension, KeyUsageFlags, SubjectAlternativeNameExtension, BasicConstraintsExtension } from '@peculiar/x509';
import { serve } from './text-worker-utils';
const nameKinds: Record<string, string> = {dns:'DNS', email:'email', ip:'IP', url:'URL', dn:'directory name', id:'registered ID', guid:'GUID', upn:'user principal name'};
function keyDetails(algorithm: Algorithm & {modulusLength?: number; namedCurve?: string}) {
  const size = algorithm.modulusLength ? algorithm.modulusLength + ' bits' : algorithm.namedCurve;
  const name = /^RSA/.test(algorithm.name) ? 'RSA' : algorithm.name === 'ECDSA' || algorithm.name === 'ECDH' ? 'Elliptic curve' : algorithm.name;
  return name + (size ? ', ' + size : '');
}
serve(async (_, values) => {
  if (values.file && values.input.trim()) throw new Error('Choose a file or paste a PEM certificate. Clear one of the two inputs.');
  const bytes = values.file as ArrayBuffer | undefined;
  const preview = bytes ? new TextDecoder().decode(bytes.slice(0, 80)) : values.input.trimStart().slice(0,80);
  const pem = bytes && preview.trimStart().startsWith('-') ? new TextDecoder().decode(bytes).trim() : values.input.trim();
  if (pem && (!/^-----BEGIN CERTIFICATE-----\s+[A-Za-z0-9+/][A-Za-z0-9+/=\s]*-----END CERTIFICATE-----$/.test(pem)
    || !/\s-----END CERTIFICATE-----$/.test(pem)))
    throw new Error('Enter one public PEM certificate, including its BEGIN and END CERTIFICATE lines.');
  if (!bytes && !pem) throw new Error('Choose a certificate file or paste its PEM text.');
  try {
    const cert = new X509Certificate(pem || bytes!);
    const usage = cert.getExtension(KeyUsagesExtension);
    const extended = cert.getExtension(ExtendedKeyUsageExtension);
    const uses = usage ? Object.entries(KeyUsageFlags).filter(([,v]) => typeof v === 'number' && Boolean(usage.usages & v)).map(([k]) => k) : [];
    const oids = extended?.usages.map(oid => Object.entries(ExtendedKeyUsage).find(([,v]) => v === oid)?.[0] ?? oid) ?? [];
    const names = cert.getExtension(SubjectAlternativeNameExtension)?.names.items.map(item => (nameKinds[item.type] ?? item.type) + ' ' + item.value) ?? [];
    const basic = cert.getExtension(BasicConstraintsExtension);
    const signature = cert.signatureAlgorithm as Algorithm & {hash?: Algorithm};
    // The fingerprint is the SHA-256 digest of the whole DER certificate, as browsers show it.
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', cert.rawData));
    const fingerprint = Array.from(digest, byte => byte.toString(16).padStart(2, '0').toUpperCase()).join(':');
    return ['Subject: ' + cert.subject, 'Issuer: ' + cert.issuer, 'Subject alternative names: ' + (names.join(', ') || 'None'), 'Valid from: ' + cert.notBefore.toISOString(), 'Valid until: ' + cert.notAfter.toISOString(), 'Serial number: ' + cert.serialNumber, 'Public key: ' + keyDetails(cert.publicKey.algorithm), 'Signature algorithm: ' + signature.name + (signature.hash?.name ? ' with ' + signature.hash.name : ''), 'Certificate authority: ' + (basic ? (basic.ca ? 'Yes' : 'No') : 'Not specified'), 'Key usage: ' + (uses.join(', ') || 'Not specified'), 'Extended key usage: ' + (oids.join(', ') || 'Not specified'), 'SHA-256 fingerprint: ' + fingerprint].join('\n');
  } catch { throw new Error('Could not read this public X.509 certificate. Choose a PEM or DER certificate.'); }
});
