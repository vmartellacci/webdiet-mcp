// Testes unitários do motor (sem navegador e sem rede): validação, fila, log sem segredos,
// painel local só-local e assinatura compatível com o Worker.
import assert from 'node:assert';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'motor-unit-'));
process.env.MOTOR_HOME = tmp; process.env.MOTOR_ID = 'viviomed';

// validação
const { validateJob } = await import('../src/schema.js');
ok(!validateJob(null).ok && !validateJob([]).ok, 'pedido vazio recusado');
ok(!validateJob({ type: 'reels', spec: {} }).ok, 'tipo desconhecido recusado');
ok(!validateJob({ type: 'cartao', spec: [] }).ok, 'spec lista recusado');
ok(!validateJob({ type: 'cartao', spec: { foto: 'data:' + 'a'.repeat(1.6e6) } }).ok, 'foto embutida gigante recusada');
ok(!validateJob({ type: 'cartao', spec: {}, formats: ['gif'] }).ok, 'formato gif recusado');
ok(!validateJob({ type: 'cartao', spec: {}, preview_width: 5000 }).ok, 'prévia gigante recusada');
const v = validateJob({ type: 'cartao', spec: { tema: 'webdiet' }, formats: 'JPEG' });
ok(v.ok && v.job.formats.join() === 'jpg', 'JPEG vira jpg; padrão aceito');
ok(validateJob({ tipo: 'texto', spec: { text: 'oi' } }).ok, 'aceita "tipo" em português');

// fila
const { Queue } = await import('../src/queue.js');
{ const q = new Queue({ concurrency: 2, max: 10, timeoutMs: 2000 }); let cur = 0, peak = 0;
  await Promise.all(Array.from({ length: 6 }, () => q.run(async () => { cur++; peak = Math.max(peak, cur); await new Promise((r) => setTimeout(r, 30)); cur--; })));
  ok(peak === 2, 'fila respeita a simultaneidade'); ok(q.size().feitos === 6, 'fila conta os feitos'); }
{ const q = new Queue({ concurrency: 1, max: 0, timeoutMs: 1000 }); let code; try { await q.run(async () => 1); } catch (e) { code = e.code; } ok(code === 'ocupado', 'fila sem vaga: ocupado'); }

// log sem segredos
const { initLog, redact, log, closeLog } = await import('../src/log.js');
initLog({ stateDir: tmp, logKeepDays: 1, logMaxMB: 1 });
const SEGREDO = 'segredo-super-' + crypto.randomBytes(6).toString('hex');
redact(SEGREDO);
log.info('teste ' + SEGREDO, { senha: 'qualquer', authorization: 'Bearer abcdefghijklmnop', aninhado: { texto: 'contém ' + SEGREDO }, erro: new Error('falhou com ' + SEGREDO) });
log.warn('cabeçalho', { cab: 'Authorization: Bearer xyz.abc-123' });
await closeLog();
const logTxt = fs.readdirSync(path.join(tmp, 'logs')).map((f) => fs.readFileSync(path.join(tmp, 'logs', f), 'utf8')).join('');
ok(logTxt.length > 0, 'log gravado'); ok(!logTxt.includes(SEGREDO), 'segredo registrado nunca aparece no log');
ok(!logTxt.includes('qualquer') && !logTxt.includes('abcdefghijklmnop') && !logTxt.includes('xyz.abc-123'), 'senha/authorization/Bearer mascarados');
ok(logTxt.split('\n').filter(Boolean).every((l) => { try { JSON.parse(l); return true; } catch (e) { return false; } }), 'uma linha JSON por evento');

// assinatura: o que o motor assina é exatamente o que o Worker confere (mesma conta em WebCrypto)
const { sign, signFile } = await import('../src/bridge.js');
async function workerHmac(secret, msg) { const key = await crypto.webcrypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return Buffer.from(await crypto.webcrypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg))).toString('base64url'); }
ok(sign('k3y', 'viviomed', '123', 'abc') === await workerHmac('k3y', 'motor-v1|viviomed|123|abc'), 'assinatura do motor = conferência do Worker (com o nome do motor)');
ok(sign('k3y', 'viviomed', '123', 'abc') !== sign('k3y', 'pessoal', '123', 'abc'), 'mesma chave, outro motor → outra assinatura');
ok(signFile('k3y', 'viviomed', 'u', '1.jpg', '9') === await workerHmac('k3y', 'arquivo|viviomed|u|1.jpg|9'), 'assinatura de arquivo = conferência do Worker');

// isolamento dentro do PC: identidade, porta, segredos e temas por motor
const { loadConfig, ENGINES } = await import('../src/config.js');
const { loadSecrets, dpapiEntropy } = await import('../src/secrets.js');
const { Renderer } = await import('../src/renderer.js');
ok(ENGINES.viviomed.porta !== ENGINES.pessoal.porta && ENGINES.viviomed.tarefa !== ENGINES.pessoal.tarefa, 'portas e Tarefas Agendadas diferentes');
ok(dpapiEntropy('viviomed') !== dpapiEntropy('pessoal'), 'cofres DPAPI com entropias diferentes');
process.env.MOTOR_VIVIOMED_SENHA = 'senha-de-teste-123456'; process.env.MOTOR_SECRET = 'x'.repeat(40);
const cfgV = loadConfig(); ok(cfgV.engineId === 'viviomed' && cfgV.httpPort === ENGINES.viviomed.porta, 'motor VivioMed: identidade e porta próprias');
ok((await loadSecrets(cfgV)).viviomedSenha === 'senha-de-teste-123456', 'motor VivioMed carrega a senha do tema');
process.env.MOTOR_ID = 'pessoal';
const cfgP = loadConfig(); ok(cfgP.engineId === 'pessoal' && cfgP.httpPort === ENGINES.pessoal.porta, 'motor pessoal: identidade e porta próprias');
const secP = await loadSecrets(cfgP); ok(secP.viviomedSenha === '', 'motor pessoal NUNCA carrega a senha do VivioMed (mesmo com ela no ambiente)');
const rP = new Renderer(cfgP, { packParams: () => ({ kdf: 'PBKDF2-SHA256', salt: 'AAAA', it: 1 }) }, null, { viviomedSenha: 'senha-de-teste-123456' });
ok(rP._deriveVaultKey({}) === null, 'motor pessoal não deriva a chave do tema protegido nem se receber a senha');
ok(rP.modes().join() === 'aberto', 'motor pessoal só tem páginas abertas');
rP.snap = { version: 'x', meta: {} };
let codeP; try { await rP.render({ type: 'cartao', spec: { tema: 'viviomed' } }); } catch (e) { codeP = e.code; } ok(codeP === 'tema', 'motor pessoal recusa VivioMed antes de abrir qualquer página');
const rV = new Renderer(cfgV, { packParams: () => null }, null, {}); rV.snap = { version: 'x', meta: {} };
ok(rV.modes().join() === 'protegido', 'motor VivioMed só tem páginas protegidas');
for (const sp of [{ tema: 'webdiet' }, {}, { tema: 'nanquim' }]) { let c; try { await rV.render({ type: 'cartao', spec: sp }); } catch (e) { c = e.code; } ok(c === 'tema', 'motor VivioMed recusa ' + (sp.tema || 'sem tema')); }
let cT; try { await rV.render({ type: 'texto', spec: { text: 'x', theme: 'webdiet' } }); } catch (e) { cT = e.code; } ok(cT === 'tema', 'motor VivioMed recusa Texto no Traço de outro tema');
delete process.env.MOTOR_VIVIOMED_SENHA; delete process.env.MOTOR_SECRET; process.env.MOTOR_ID = 'viviomed';

// painel local: só 127.0.0.1, sem Origin, POST só JSON
const { startLocalHttp } = await import('../src/localhttp.js');
const port = 40000 + Math.floor(Math.random() * 20000);
const srv = startLocalHttp({ cfg: { httpPort: port, engineId: 'viviomed' }, status: () => ({ pronto: true }), render: async () => ({ slides: [{ n: 1, width: 1080, height: 1350, info: {}, jpg: Buffer.from('x') }], avisos: [], tempos: {} }) });
await new Promise((r) => setTimeout(r, 150));
const http = await import('node:http');
const call = (opts, body) => new Promise((res) => { const q = http.request(Object.assign({ host: '127.0.0.1', port }, opts), (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => res({ s: r.statusCode, d })); }); q.on('error', () => res({ s: 0 })); if (body) q.write(body); q.end(); });
ok((await call({ path: '/health' })).s === 200, '/health responde');
ok(JSON.parse((await call({ path: '/version' })).d).name === 'motor-webdiet', '/version responde');
ok((await call({ path: '/health', headers: { Host: 'evil.example:' + port } })).s === 403, 'Host estranho (DNS rebinding) → 403');
ok((await call({ path: '/render', method: 'POST', headers: { Origin: 'https://site.qualquer', 'Content-Type': 'application/json' } }, '{}')).s === 403, 'pedido vindo de site (Origin) → 403');
ok((await call({ path: '/render', method: 'POST', headers: { 'Content-Type': 'text/plain' } }, '{"type":"cartao","spec":{}}')).s === 415, 'POST sem JSON → 415');
ok((await call({ path: '/render', method: 'POST', headers: { 'Content-Type': 'application/json' } }, '{"type":"x"}')).s === 400, 'pedido inválido → 400');
ok((await call({ path: '/render', method: 'POST', headers: { 'Content-Type': 'application/json' } }, '{"type":"cartao","spec":{}}')).s === 200, 'pedido válido → 200');
// v1.2 · Reels e marca privada
{
  const { validateJob, validateReels } = await import('../src/schema.js');
  const { fotoUrlOk } = await import('../src/reels.js');
  const { loadMarca } = await import('../src/marca.js');
  const capa = { tipo: 'capa', headline: 'Gancho *forte*', foto: 'https://upload.wikimedia.org/x.jpg', credito: 'Foto: A / Wikimedia Commons, CC BY 2.0' };
  ok(validateJob({ type: 'reels', spec: { tema: 'viviomed', cenas: [capa, { tipo: 'fim', fonte: 'Fonte: X' }] } }).ok, 'reels válido');
  ok(validateReels({ tema: 'viviomed', cenas: [capa] }).spec.handle === '@vivio.med', 'reels: handle padrão @vivio.med');
  ok(!validateJob({ type: 'reels', spec: { tema: 'viviomed', cenas: [capa, { tipo: 'fim' }, { tipo: 'texto', headline: 'x' }] } }).ok, 'reels: "fim" fora do fim → recusa');
  ok(!validateJob({ type: 'reels', spec: { tema: 'viviomed', cenas: [capa, { tipo: 'barras', titulo: 't', barras: [{ rotulo: 'a', valor: 1, destaque: true }, { rotulo: 'b', valor: 2, destaque: true }] }] } }).ok, 'reels: duas barras em destaque → recusa');
  ok(!validateJob({ type: 'reels', spec: { tema: 'viviomed', cenas: [capa] }, frames: [99] }).ok, 'reels: quadro fora do vídeo → recusa');
  for (const u of ['http://upload.wikimedia.org/x.jpg', 'https://127.0.0.1/x.jpg', 'https://10.0.0.5/x.jpg', 'https://192.168.1.10/x.jpg', 'https://172.20.0.1/x.jpg', 'https://169.254.169.254/x', 'https://[::1]/x.jpg', 'https://pc.local/x.jpg', 'https://user:pw@site.com/x.jpg', 'file:///C:/x.jpg']) ok(!fotoUrlOk(u), 'foto recusada: ' + u);
  ok(fotoUrlOk('https://upload.wikimedia.org/wikipedia/commons/a/a1/x.jpg'), 'foto pública aceita');
  const base = { stateDir: tmp, engineId: 'pessoal', engine: { protegido: false } };
  ok(!loadMarca(base).ok, 'motor pessoal NUNCA carrega a marca VivioMed');
  const md = path.join(tmp, 'marca-teste'); fs.mkdirSync(md, { recursive: true });
  ok(!loadMarca({ stateDir: tmp, marcaDir: md, engineId: 'viviomed', engine: { protegido: true } }).ok, 'marca ausente → Reels desligado (sem quebrar o motor)');
  fs.writeFileSync(path.join(md, 'manifest.json'), JSON.stringify({ motor: 'pessoal', arquivos: {} }));
  ok(/outro motor/.test(loadMarca({ stateDir: tmp, marcaDir: md, engineId: 'viviomed', engine: { protegido: true } }).motivo), 'pacote da marca de outro motor → recusa');
  fs.writeFileSync(path.join(md, 'tokens.json'), '{}');
  const crypto = await import('node:crypto'); const { MARCA_ARQUIVOS } = await import('../src/marca.js'); const arq = {};
  for (const f of MARCA_ARQUIVOS) { fs.writeFileSync(path.join(md, f), 'x' + f); arq[f] = crypto.createHash('sha256').update('x' + f).digest('hex'); }
  fs.writeFileSync(path.join(md, 'manifest.json'), JSON.stringify({ motor: 'viviomed', arquivos: arq }));
  ok(loadMarca({ stateDir: tmp, marcaDir: md, engineId: 'viviomed', engine: { protegido: true } }).ok, 'marca íntegra → carrega');
  fs.writeFileSync(path.join(md, 'tokens.json'), 'adulterado');
  ok(/alterado/.test(loadMarca({ stateDir: tmp, marcaDir: md, engineId: 'viviomed', engine: { protegido: true } }).motivo), 'arquivo da marca adulterado (SHA-256) → recusa');
}
// escala automática do texto do Reels (função pura)
{
  await import('../pagina/escala.js'); const { maior } = globalThis.MotorEscala;
  const alt = (s) => 400 * s; // altura do bloco cresce linearmente com a escala
  ok(maior((s) => alt(s) <= 1000, 1.6) === 1.6, 'cabe inteiro → sobe até o limite (smax)');
  { const s = maior((s) => alt(s) <= 800, 3); ok(s > 1.99 && s <= 2, 'maior escala em que cabe (≈2,00)'); ok(alt(s) <= 800, 'resultado nunca passa do espaço'); }
  ok(maior((s) => alt(s) <= 300, 2) === 1, 'bloco já não cabe em 1,0x → não mexe (1)');
  ok(maior(() => true, 1) === 1 && maior(() => true, 0.5) === 1 && maior(() => true, NaN) === 1, 'smax ≤ 1 ou inválido → 1');
  ok(maior((s) => alt(s) <= 1000.5, 9) <= 2.5, 'sem estourar mesmo com smax alto');
  for (const lim of [450, 520, 777, 999.9]) { const s = maior((x) => alt(x) <= lim, 5); ok(s >= 1 && alt(s) <= lim + 1e-9, 'sempre dentro do espaço: lim ' + lim); }
}
srv.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`motor unit tests OK (${n} checks)`);
process.exit(0);
