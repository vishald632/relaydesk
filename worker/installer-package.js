import {readBoundedJson} from './request-body.js';
import {releaseQualification,installerPublicationMode} from "./release-qualification.js";
// Immutable, bounded chunks keep large self-contained Windows setups below
// request/memory limits. Only a complete upload becomes the active installer.
const ROOT = 'native-installers/';
export const INSTALLER_CHUNK_SIZE = 2 * 1024 * 1024;
const VERIFY_BATCH = 16;
const MAX_SIZE = 512 * 1024 * 1024;
const readJson = async object => object ? JSON.parse(await new Response(object.body).text()) : null;
export async function activeInstaller(env, kind = "full") {
  return env.BUCKET ? readJson(await env.BUCKET.get(ROOT + (kind === 'bootstrap' ? 'bootstrap.json' : kind === 'msi' ? 'msi.json' : 'active.json'))) : null;
}
// CI candidates live in a separate private bucket. A staging record is never an active release.
export async function stagedInstallerStatus(env) {
  if (!env.NATIVE_RELEASE_STAGING) return {status:'not-configured'};
  try {
    const readSmall = async (key, maximum) => {
      const item = await env.NATIVE_RELEASE_STAGING.get(key);
      if (!item) return null;
      if (!Number.isSafeInteger(item.size) || item.size > maximum) throw new Error('Oversize staging metadata');
      return JSON.parse(await new Response(item.body).text());
    };
    const pointer = await readSmall('latest.json', 4096);
    if (!pointer) return {status:'empty'};
    if (!/^[1-9]\d{0,19}-[1-9]\d{0,19}$/.test(pointer.candidateId || '')) throw new Error('Invalid staging pointer');
    const candidate = await readSmall('candidates/'+pointer.candidateId+'/candidate.json', 65536);
    if (!candidate || candidate.schemaVersion !== 1 || candidate.candidateId !== pointer.candidateId ||
        !/^\d+\.\d+\.\d+$/.test(candidate.version || '') ||
        !/^[a-f0-9]{40}$/.test(candidate.commitSha || '') ||
        !/^[1-9]\d{0,19}$/.test(candidate.runId || '') ||
        !/^[1-9]\d{0,19}$/.test(candidate.runAttempt || '') ||
        candidate.candidateId !== candidate.runId+'-'+candidate.runAttempt ||
        candidate.serverUrl !== 'https://app.nexasremote.com' ||
        candidate.signingProfile !== 'development' || candidate.productionEligible !== false ||
        !Number.isFinite(Date.parse(candidate.createdAt))) throw new Error('Invalid candidate');
    const files = Object.fromEntries(['full','msi','bootstrap'].map(kind => {
      const f = candidate.files?.[kind];
      const expected = kind === 'full' ? 'RelayDesk-Setup.exe' : kind === 'bootstrap' ? 'RelayDesk-Bootstrap.exe' : 'RelayDesk-'+candidate.version+'-win-x64.msi';
      if (!f || f.name !== expected || !Number.isSafeInteger(f.size) || f.size < 2 ||
          f.size > (kind === 'bootstrap' ? 8*1024*1024 : MAX_SIZE) || !/^[a-f0-9]{64}$/.test(f.sha256 || ''))
        throw new Error('Invalid candidate package');
      return [kind,{name:f.name,size:f.size,sha256:f.sha256}];
    }));
    // Validate availability of all files before presenting the stage as ready for review.
    for (const f of Object.values(files)) {
      const head = await env.NATIVE_RELEASE_STAGING.head('candidates/'+candidate.candidateId+'/'+f.name);
      if (!head || head.size !== f.size) throw new Error('Staged package incomplete');
    }
    return {status:'staged',version:candidate.version,commitSha:candidate.commitSha,runId:candidate.runId,createdAt:candidate.createdAt,signingProfile:'development',productionEligible:false,files};
  } catch {
    return {status:'unavailable'};
  }
}
export async function installerAdmin(request, env, user, deps) {
  const { HttpError, json, audit, publishRelease } = deps;
  if (user.role !== 'administrator') throw new HttpError(403, 'Only an administrator can publish an installer.');
  if (!env.BUCKET) throw new HttpError(503, 'Installer storage is unavailable.');
  const publicationMode = installerPublicationMode(env);
  if (publicationMode === 'invalid') throw new HttpError(503, 'Installer publication mode is invalid. Configure controlled-test or production.');
  const url = new URL(request.url);
  if (request.method === 'GET') {
    const active = await activeInstaller(env);
    const bootstrap = await activeInstaller(env, "bootstrap");
    const msi = await activeInstaller(env,"msi");
    return json({ publicationMode: publicationMode, bootstrapReady: !!bootstrap && bootstrap.fullSha256 === active?.sha256, bootstrapSize: bootstrap?.size, msiReady: !!msi && msi.fullSha256 === active?.sha256, msiSize: msi?.size, ready: !!active, version: active?.version, signingProfile: active?.signingProfile, ...releaseQualification(active), size: active?.size, publishedAt: active?.publishedAt });
  }
  const action = url.searchParams.get('action');
  if (action === 'start' && request.method === 'POST') {
    const body = await readBoundedJson(request, 256 * 1024, HttpError);
    const original = body.release;
    const kind = body.kind === 'bootstrap' ? 'bootstrap' : body.kind === 'msi' ? 'msi' : 'full';
    const release = kind === 'bootstrap' && original?.bootstrap ? { ...original, sha256: original.bootstrap.sha256 } : kind === 'msi' && original?.msi ? {...original,sha256:original.msi.sha256} : original;
    if(kind==='msi'&&(!original?.msi?.standaloneEnrollment||!original.msi.signed||!Number.isSafeInteger(original.msi.size)||original.msi.size!==body.size||!/^[a-f0-9]{64}$/i.test(original.msi.sha256||'')))throw new HttpError(400,'Choose the standalone-enrollment MSI and matching release.json.');
    if (kind === 'bootstrap' && (!original?.bootstrap?.sha256 || body.size > 8 * 1024 * 1024)) throw new HttpError(400, 'Select the small bootstrap EXE and its matching release.json.');
    if (!release || release.installerFormat !== 'native-msi-setup-v1' || !release.msi?.signed || !release.signed ||
        !/^\d+\.\d+\.\d+$/.test(release.version) || !/^[a-f0-9]{64}$/i.test(release.sha256) ||
        !/^[a-f0-9]{40,128}$/i.test(release.publisherThumbprint) || !['development', 'user-supplied'].includes(release.signingProfile) ||
        !Number.isSafeInteger(body.size) || body.size < 2 || body.size > MAX_SIZE)
      throw new HttpError(400, 'Choose the MSI-based RelayDesk-Setup.exe and matching release.json from the new build (maximum 512 MB).');
    if (String(release.serverUrl).replace(/\/$/, '') !== url.origin)
      throw new HttpError(400, 'This installer was built for a different RelayDesk server. Rebuild it using this site address.');
    const qualification = releaseQualification(release);
    if (release.productionEligible === true && !qualification.productionEligible) throw new HttpError(400, 'Production qualification requires a user-supplied signer and all native build gates.');
    if (publicationMode === 'production' && !qualification.productionEligible) throw new HttpError(409, 'Production publication requires a qualified signed release. Controlled-test installers are not eligible.');
    const id = crypto.randomUUID();
    const record = { signed: release.signed === true, msi: {signed: release.msi?.signed === true}, ...qualification, id, kind, fullSha256: original.sha256, owner: user.id, createdAt: Date.now(), size: body.size, version: release.version, sha256: release.sha256.toLowerCase(), publisherThumbprint: release.publisherThumbprint, signingProfile: release.signingProfile, chunkSize: INSTALLER_CHUNK_SIZE, count: Math.ceil(body.size / INSTALLER_CHUNK_SIZE) };
    await env.BUCKET.put(ROOT + id + '/upload.json', JSON.stringify(record));
    return json({ uploadId: id, chunkSize: INSTALLER_CHUNK_SIZE, parts: record.count });
  }
  const id = url.searchParams.get('id') || '';
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new HttpError(400, 'Invalid upload identifier.');
  const record = await readJson(await env.BUCKET.get(ROOT + id + '/upload.json'));
  if (!record && action === 'complete') {
    const candidates = await Promise.all([activeInstaller(env), activeInstaller(env, 'bootstrap'),activeInstaller(env,'msi')]);
    const active = candidates.find(item => item?.id === id);
    if (active?.id === id && active.owner === user.id) return json({ ready: true, version: active.version });
  }
  if (!record || record.owner !== user.id || Date.now() - record.createdAt > 3600000)
    throw new HttpError(404, 'Installer upload expired or belongs to another administrator. Start again.');
  const chunkSize = record.chunkSize || 16 * 1024 * 1024;
  if (action === 'part' && request.method === 'PUT') {
    const part = Number(url.searchParams.get('part'));
    if (!Number.isInteger(part) || part < 0 || part >= record.count) throw new HttpError(400, 'Invalid installer part.');
    const expected = Math.min(chunkSize, record.size - part * chunkSize);
    // Bound actual bytes, including requests without Content-Length.
    const reader = request.body?.getReader();
    if (!reader) throw new HttpError(400, 'Installer part is empty.');
    const bytes = new Uint8Array(expected); let offset = 0;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      if (offset + value.length > expected) { await reader.cancel(); throw new HttpError(413, 'Installer part is too large.'); }
      bytes.set(value, offset); offset += value.length;
    }
    const signature=record.kind==='msi'?[208,207,17,224,161,177,26,225]:[77,90];
    if (offset !== expected || (part === 0 && !signature.every((value,index)=>bytes[index]===value))) throw new HttpError(400, 'Choose the complete Windows setup executable.');
    // Content-addressed parts are never overwritten after publication.
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
    const key = ROOT + id + '/part-' + part + '-' + digest;
    await env.BUCKET.put(key, bytes);
    return json({ part, digest, size: expected });
  }
  if (action === 'complete' && request.method === 'POST') {
    if (publicationMode === 'production' && !releaseQualification(record).productionEligible) throw new HttpError(409, 'This staged upload is not qualified for production publication.');
    const body = await readBoundedJson(request, 256 * 1024, HttpError);
    if (!Array.isArray(body.parts) || body.parts.length !== record.count || body.sha256 !== record.sha256)
      throw new HttpError(400, 'The setup file does not match release.json or its upload is incomplete.');
    const keys = [];
    for (let i = 0; i < record.count; i++) {
      const part = body.parts[i];
      if (!part || part.part !== i || !/^[a-f0-9]{64}$/.test(part.digest)) throw new HttpError(400, 'Installer parts are invalid.');
      const key = ROOT + id + '/part-' + i + '-' + part.digest;
      keys.push(key);
    }
    // Verify a bounded group per request instead of hundreds of R2 calls in one invocation.
    // Receipts are server-written and bound to the exact ordered set of immutable keys.
    const manifestHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(keys)))), b => b.toString(16).padStart(2, '0')).join('');
    const offset = body.verifyOffset ?? 0;
    if (!Number.isInteger(offset) || offset < 0 || offset >= record.count || offset % VERIFY_BATCH !== 0) throw new HttpError(400, 'Invalid installer verification offset.');
    const end = Math.min(offset + VERIFY_BATCH, record.count);
    for (let i = offset; i < end; i++) {
      const object = await env.BUCKET.head(keys[i]);
      if (!object || object.size !== Math.min(chunkSize, record.size - i * chunkSize)) throw new HttpError(409, 'An installer part is missing. Upload again.');
    }
    const receiptKey = start => ROOT + id + '/verified-' + manifestHash + '-' + start;
    await env.BUCKET.put(receiptKey(offset), 'verified');
    if (end < record.count) return json({ ready: false, nextOffset: end, verified: end, total: record.count });
    for (let i = 0; i < offset; i += VERIFY_BATCH) {
      if (!await env.BUCKET.head(receiptKey(i))) throw new HttpError(409, 'Installer verification is incomplete. Start publication again.');
    }
    await audit('installer.published', { version: record.version, sha256: record.sha256, signingProfile: record.signingProfile });
    const published = { ...record, keys, publishedAt: Date.now() };
    if (record.kind === 'full') {
      const previous = await activeInstaller(env);
      if (previous?.version) await env.BUCKET.put(ROOT + 'releases/' + previous.version + '.json', JSON.stringify(previous));
      await env.BUCKET.put(ROOT + 'releases/' + record.version + '.json', JSON.stringify(published));
    }
    await env.BUCKET.put(ROOT + (record.kind === 'bootstrap' ? 'bootstrap.json' : record.kind === 'msi' ? 'msi.json' : 'active.json'), JSON.stringify(published));
    if (record.kind === 'full' && publishRelease) await publishRelease(published);
    await env.BUCKET.delete(ROOT + id + '/upload.json');
    return json({ ready: true, version: record.version });
  }
  throw new HttpError(405, 'Unsupported installer operation.');
}

export function installerDownload(env, release, code, request, observe) {
  const etag = '"' + release.sha256 + '"';
  let first = 0, last = release.size - 1, partial = false;
  const range = request?.headers.get('range');
  const ifRange = request?.headers.get('if-range');
  if (range && (!ifRange || ifRange === etag)) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416, headers: { 'content-range': 'bytes */' + release.size } });
    if (!match[1]) first = Math.max(0, release.size - Number(match[2]));
    else {
      first = Number(match[1]);
      if (match[2]) last = Math.min(last, Number(match[2]));
    }
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first > last || first >= release.size)
      return new Response(null, { status: 416, headers: { 'content-range': 'bytes */' + release.size } });
    partial = true;
  }
  const length = last - first + 1;
  // Workers ignores a manually set Content-Length for ordinary ReadableStreams.
  // A fixed-length native stream declares the real size and rejects truncation.
  const { readable, writable } = new FixedLengthStream(length);
  const chunkSize = release.chunkSize || 16 * 1024 * 1024;
  const transfer = async () => {
    for (let i = Math.floor(first / chunkSize); i <= Math.floor(last / chunkSize); i++) {
      const offset = Math.max(first - i * chunkSize, 0);
      const end = Math.min(last - i * chunkSize, chunkSize - 1);
      const object = await env.BUCKET.get(release.keys[i], { range: { offset, length: end - offset + 1 } });
      if (!object) throw new Error('Installer part missing');
      // Native pipe avoids executing JS for each small network buffer.
      await new Response(object.body).body.pipeTo(writable, { preventClose: true });
    }
    await writable.close();
  };
  const transferring = transfer();
  if (observe) observe(transferring, partial);
  void transferring.catch(async error => {
    try { await writable.abort(error); } catch { /* client already disconnected */ }
  });
  const headers = {
    'content-type': release.kind==='msi'?'application/x-msi':'application/octet-stream', 'content-length': String(length),
    'content-disposition': `attachment; filename="RelayDesk-Setup-${code}.${release.kind==='msi'?'msi':'exe'}"`,
    'accept-ranges': 'bytes', 'etag': etag,
    'cache-control': 'no-store, no-transform', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  };
  if (partial) headers['content-range'] = `bytes ${first}-${last}/${release.size}`;
  return new Response(readable, { status: partial ? 206 : 200, headers });
}
