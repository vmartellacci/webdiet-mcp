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

// fundos de textura (opt-in): seletor, véu de leitura, biblioteca, Reels, segurança de caminho, Lima
{
  const F = await import('../src/fundos.js'); const { validateJob: vj } = await import('../src/schema.js');
  // seletor
  const P = F.parseSeletor;
  ok(P(undefined).ok && P(undefined).sel === null && P(false).sel === null && P('').sel === null && P('nenhum').sel === null, 'sem fundo / false / vazio / "nenhum" = sem seletor');
  ok(P('auto').sel.modo === 'auto' && P(true).sel.modo === 'auto' && P({}).sel.modo === 'auto', '"auto" (texto, true ou objeto vazio)');
  ok(P('Grafite-Abstrato').sel.preset === 'grafite-abstrato' && P('material/madeira').sel.sub === 'madeira', 'preset e preset/variante (minúsculas)');
  ok(P('fundo.jpg').sel.modo === 'arquivo' && P({ arquivo: 'a_b-1.PNG' }).sel.modo === 'arquivo', 'arquivo da biblioteca por nome');
  ok(!P('../../etc/passwd').ok && !P('a/b/c').ok && !P({ arquivo: '../x.jpg' }).ok && !P({ arquivo: 'C:\\x.jpg' }).ok && !P({ arquivo: 'pasta/x.jpg' }).ok, 'caminho/pasta/.. recusados no seletor');
  ok(!P({ preset: 'x', lixo: 1 }).ok && !P({ indice: -1, preset: 'x' }).ok && !P(12).ok && !P([]).ok && !P('x'.repeat(200)).ok, 'campo desconhecido, índice ruim, número, lista e texto enorme recusados');
  // véu de leitura (cores sintéticas, nada da marca)
  const cores = { dark: { bg: '#0d0f12', ink: '#f0f0f0', muted: '#9a9a9a' }, light: { bg: '#f2f2f2', ink: '#101010', muted: '#606060' } };
  const item = (o) => ({ id: 'x-post-1', preset: 'x', variante: null, formato: 'post', seed: 1, acento: null, tema: 'escuro', arquivo: 'x.jpg', lum_bloco_min: 0.01, lum_bloco_max: 0.02, lima_pct: 0, lima_ok: true, ...o });
  { const v = F.calcularVeu({ tema: 'escuro', item: item({}), cores }); ok(v.ok && v.veu === 0 && v.contraste.muted >= 4.5 && v.contraste.ink >= 7, 'fundo escuro e calmo: sem véu, contraste ≥ 4,5 / 7'); }
  { const v = F.calcularVeu({ tema: 'escuro', item: item({ lum_bloco_max: 0.12 }), cores }); ok(v.ok && v.veu > 0 && v.contraste.muted >= 4.5, 'bloco claro demais → véu mínimo que devolve o contraste: ' + v.veu); }
  { const a = F.calcularVeu({ tema: 'escuro', item: item({ lum_bloco_max: 0.12 }), cores }), b = F.calcularVeu({ tema: 'escuro', item: item({ lum_bloco_max: 0.12 }), cores, minimo: a.veu - 0.01 }); ok(b.veu === a.veu, 'o véu é mesmo o MENOR que passa (um centésimo a menos reprova)'); }
  { const v = F.calcularVeu({ tema: 'escuro', item: item({ lum_bloco_max: 0.9 }), cores }); ok(!v.ok && v.veu === F.VEU.max, 'fundo claríssimo no tema escuro: nem o véu máximo resolve → recusado'); }
  { const v = F.calcularVeu({ tema: 'claro', item: item({ tema: 'claro', lum_bloco_min: 0.8 }), cores }); ok(v.ok && v.veu === 0 && v.contraste.muted >= 4.5, 'papel claro: sem véu'); }
  { const v = F.calcularVeu({ tema: 'claro', item: item({ tema: 'claro', lum_bloco_min: 0.05 }), cores }); ok(v.ok ? v.veu > 0 : v.veu === F.VEU.max, 'papel com mancha escura pede véu'); }
  { const v = F.calcularVeu({ tema: 'escuro', item: item({ tema: 'neutro' }), cores }); ok(v.veu >= F.VEU.neutroMin, 'material (neutro) sempre leva véu mínimo de ' + F.VEU.neutroMin); }
  ok(Math.abs(F.contraste(F.lumHex('#000000'), F.lumHex('#ffffff')) - 21) < 1e-6, 'contraste preto/branco = 21:1');
  ok(F.coresDeTokens({ color: { tokens: [{ name: 'bg', value: { dark: '#000001', light: '#fffffe' } }] } }) === null, 'tokens incompletos → sem cores (fundos desligados)');
  ok(F.coresDeTokens({ color: { tokens: ['bg', 'ink', 'ink-muted'].map((name) => ({ name, value: { dark: '#101010', light: '#eeeeee' } })) } }).dark.muted === '#101010', 'cores lidas do tokens.json');
  // biblioteca sintética
  const lib = path.join(tmp, 'fundos-lib'); fs.mkdirSync(lib, { recursive: true });
  const mk = (id, preset, variante, formato, seed, tema, extra) => { const arq = id + '.jpg'; fs.writeFileSync(path.join(lib, arq), Buffer.from('jpg-' + id)); return { id, preset, variante, formato, seed, acento: null, tema, arquivo: arq, largura: 1080, altura: formato === 'post' ? 1350 : 1920, lum_p02: 0.01, lum_p50: 0.02, lum_p98: 0.03, lum_bloco_min: tema === 'claro' ? 0.8 : 0.01, lum_bloco_max: tema === 'claro' ? 0.9 : 0.02, lima_pct: 0, lima_ok: true, ...extra }; };
  const itens = [];
  for (const f of ['post', 'story']) { for (const s of [11, 12, 13]) itens.push(mk(`grafite-abstrato-${f}-${s}`, 'grafite-abstrato', null, f, s, 'escuro')); for (const s of [21, 22]) itens.push(mk(`papel-claro-${f}-${s}`, 'papel-claro', null, f, s, 'claro')); itens.push(mk(`material-madeira-${f}-31`, 'material', 'madeira', f, 31, 'neutro', { lum_bloco_max: 0.1, lum_bloco_min: 0.05 })); itens.push(mk(`geometrico-lima-${f}-41-arco`, 'geometrico-lima', null, f, 41, 'escuro', { acento: 'arco', lima_pct: 0.2 })); }
  itens.push(mk('lima-demais-post-1', 'lima-demais', null, 'post', 1, 'escuro', { lima_pct: 12 }));
  itens.push({ ...mk('fuga-post-1', 'fuga', null, 'post', 1, 'escuro'), arquivo: '../fora.jpg' });
  itens.push({ ...mk('sumido-post-1', 'sumido', null, 'post', 1, 'escuro'), arquivo: 'nao-existe.jpg' });
  itens.push(mk('claro-demais-post-1', 'claro-demais', null, 'post', 1, 'escuro', { lum_bloco_max: 0.95 }));
  fs.writeFileSync(path.join(lib, 'indice.json'), JSON.stringify({ versao: 1, itens }));
  fs.writeFileSync(path.join(tmp, 'fora.jpg'), 'segredo');
  const fz = new F.Fundos({ fundosDir: lib }, { cores });
  ok(fz.disponivel() && fz.itens().length === 2 * (3 + 2 + 1 + 1) + 1, 'biblioteca carregada; Lima ≥ 10%, arquivo com pasta e arquivo ausente ficam de fora: ' + fz.itens().length);
  ok(!fz.itens().some((i) => ['lima-demais-post-1', 'fuga-post-1', 'sumido-post-1'].includes(i.id)), 'itens perigosos não entram');
  ok(fz.info().ativo && fz.info().por_formato.post === fz.info().por_formato.story + 1 && fz.info().recusados === 3, 'info() resume a biblioteca');
  ok(!new F.Fundos({ fundosDir: null }, { cores }).disponivel() && !new F.Fundos({ fundosDir: path.join(tmp, 'nada') }, { cores }).disponivel(), 'sem pasta / sem indice → desligado (nada quebra)');
  ok(!new F.Fundos({ fundosDir: lib }, { cores: null }).disponivel(), 'sem as cores da marca → desligado');
  // resolução
  const R = (sel, o) => fz.resolver(P(sel).sel, { formato: 'post', chave: 'Meu título', ...o });
  { const r = R('auto'); ok(r.itens.length === 2 && r.itens.some((i) => i.tema === 'escuro' && /^grafite-abstrato-post/.test(i.id)) && r.itens.some((i) => i.tema === 'claro' && /^papel-claro-post/.test(i.id)), '"auto" em post: grafite para o tema escuro, papel para o claro'); }
  { const r = R('auto', { temas: ['escuro'] }); ok(r.itens.length === 1 && r.itens[0].tema === 'escuro', '"auto" no Reels: só o escuro'); }
  ok(JSON.stringify(R('auto')) === JSON.stringify(R('auto')), 'escolha estável: mesmo texto → mesmo fundo');
  { const ids = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((c) => R('grafite-abstrato', { chave: c }).itens[0].id)); ok(ids.size >= 2, 'textos diferentes variam o fundo (' + ids.size + ' de 3)'); }
  { const a = R('grafite-abstrato', { passo: 0 }).itens[0].id, b = R('grafite-abstrato', { passo: 1 }).itens[0].id; ok(a !== b, 'cenas seguidas (passo) trocam de fundo'); }
  ok(R({ preset: 'grafite-abstrato', indice: 1 }).itens[0].id === 'grafite-abstrato-post-12', 'indice escolhe um específico (ordem por seed)');
  ok(R('material/madeira').itens.length >= 1 && R('material/madeira').itens.every((i) => i.veu >= 0.3), 'material/madeira (neutro): só entra no tema em que dá leitura, sempre com véu ≥ 0,3');
  ok(R('geometrico-lima/arco').itens[0].id === 'geometrico-lima-post-41-arco', 'preset/acento');
  ok(R('papel-claro').itens.length === 1 && R('papel-claro').itens[0].tema === 'claro' && R('papel-claro', { temas: ['escuro'] }).avisos.some((a) => /tema claro|ficou lisa/.test(a)), 'fundo claro numa peça escura: liso, com aviso');
  ok(R({ arquivo: 'grafite-abstrato-story-12.jpg' }).itens[0].id === 'grafite-abstrato-post-12', 'arquivo de outro formato → o irmão do formato certo');
  ok(R('grafite-abstrato-story-13').itens[0].id === 'grafite-abstrato-post-13', 'id (como texto) → o irmão do formato certo');
  ok(R({ id: 'grafite-abstrato-post-13' }, { formato: 'story' }).itens[0].id === 'grafite-abstrato-story-13', 'id exato no formato story');
  ok(R('nao-existe').itens.length === 0 && /não existe na biblioteca/.test(R('nao-existe').avisos[0]), 'seletor sem resultado: aviso, peça sai lisa');
  ok(R('arquivo-fora.jpg').itens.length === 0, 'arquivo fora do indice.json nunca é usado');
  ok(R('claro-demais').itens.length === 0 && /recusado/.test(R('claro-demais').avisos[0]), 'fundo que não dá leitura nem com véu máximo é recusado');
  ok(R('lima-demais').itens.length === 0 && R('fuga').itens.length === 0, 'itens fora do índice válido não resolvem');
  // posts
  { const spec = { tema: 'viviomed', formato: 'story', capa: { headline: 'Teste' }, fundo: 'auto' }; const r = fz.paraPost('cartao', spec);
    ok(spec.fundo === 'auto', 'paraPost não altera o spec original'); ok(r.spec.fundo.itens.length === 2 && r.spec.fundo.itens.every((i) => /-story-/.test(i.id) && i.veu >= 0), 'formato story usa fundos 1080×1920'); }
  ok(fz.paraPost('texto', { text: 'x', fundo: 'auto' }).avisos[0].includes('tipo "texto"'), 'tipo texto: aviso, sem fundo');
  ok(fz.paraPost('cartao', { tema: 'viviomed', capa: { headline: 'x' } }).spec.fundo === undefined && fz.paraPost('cartao', { capa: {}, fundo: false }).spec.fundo === undefined, 'sem fundo/false: nada muda');
  // Reels
  { const rl = { tema: 'viviomed', fundo: 'grafite-abstrato', cenas: [{ tipo: 'capa', headline: 'Gancho', foto: 'https://x.org/a.jpg', credito: 'c' }, { tipo: 'numero', numero: '9' }, { tipo: 'texto', headline: 'A' }, { tipo: 'texto', headline: 'B', fundo: false }, { tipo: 'barras', titulo: 't', fundo: 'material/madeira', barras: [] }, { tipo: 'fim' }] };
    const r = fz.paraReels(rl);
    ok(r.spec.fundo === undefined && r.arquivos[0] && !r.arquivos[1] && r.arquivos[2] && !r.arquivos[3] && r.arquivos[4] && !r.arquivos[5], 'padrão em capa e texto; "numero" e "fim" lisos; fundo:false liso; cena pode trocar (barras)');
    ok(r.arquivos.filter(Boolean).every((a) => /-story-/.test(a.id)) && r.spec.cenas[0].fundo.veu >= 0 && r.spec.cenas[0].foto, 'Reels usa fundos 1080×1920; a foto da capa continua');
    ok(r.arquivos[0].id !== r.arquivos[2].id, 'capa e texto não repetem o mesmo fundo'); ok(rl.cenas[0].fundo === undefined && rl.fundo === 'grafite-abstrato', 'spec original intacto'); }
  // leitura de arquivo: só id do índice
  ok(fz.ler('grafite-abstrato-post-11').body.toString() === 'jpg-grafite-abstrato-post-11' && fz.ler('grafite-abstrato-post-11').contentType === 'image/jpeg', 'ler(id) devolve o JPEG do índice');
  ok(fz.ler('fuga-post-1') === null && fz.ler('../fora') === null && fz.ler('..\\fora.jpg') === null && fz.ler('sumido-post-1') === null && fz.ler(undefined) === null, 'ler(): caminho, "..", item recusado ou inexistente → nada');
  // validação do pedido
  ok(vj({ type: 'cartao', spec: { fundo: 'auto' } }).ok && vj({ type: 'carrossel', spec: { fundo: { preset: 'material', variante: 'pedra' } } }).ok, 'pedido de post com fundo válido');
  ok(!vj({ type: 'cartao', spec: { fundo: '../x' } }).ok && !vj({ type: 'cartao', spec: { fundo: { arquivo: 'C:/x.jpg' } } }).ok && !vj({ type: 'cartao', spec: { fundo: { x: 1 } } }).ok, 'pedido de post com fundo ruim é recusado');
  const rv = (extra, c0) => vj({ type: 'reels', spec: { tema: 'viviomed', ...extra, cenas: [{ tipo: 'capa', headline: 'x', ...c0 }, { tipo: 'texto', headline: 'y', fundo: false }] } });
  ok(rv({ fundo: 'grafite-abstrato' }).ok && rv({ fundo: 'grafite-abstrato' }).job.spec.fundo === 'grafite-abstrato' && rv({}, { fundo: 'auto' }).ok && rv({ fundo: 'auto' }).job.spec.cenas[1].fundo === false, 'Reels: fundo padrão e por cena (false vale)');
  ok(!rv({ fundo: '../../x' }).ok && !rv({}, { fundo: { arquivo: '/etc/passwd' } }).ok, 'Reels: fundo ruim recusado');
  ok(rv({}).job.spec.fundo === undefined, 'Reels sem fundo continua igual');
}
// Lima: conferência da arte pronta (função pura, roda na página e em Node)
{
  await import('../pagina/lima.js'); const { pct, LIMITE } = globalThis.MotorLima; ok(LIMITE === 10, 'limite do Lima = 10%');
  const px = (n, rgb) => { const a = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) { a[i * 4] = rgb[0]; a[i * 4 + 1] = rgb[1]; a[i * 4 + 2] = rgb[2]; a[i * 4 + 3] = 255; } return a; };
  const mix = (a, b) => { const o = new Uint8ClampedArray(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
  ok(pct(px(1000, [18, 20, 24])) === 0 && pct(px(1000, [244, 243, 239])) === 0, 'grafite e papel: 0% de Lima');
  ok(Math.abs(pct(mix(px(100, [198, 244, 50]), px(900, [18, 20, 24]))) - 10) < 0.01, '10% de pixels verde-limão → 10%');
  ok(pct(px(1000, [74, 222, 128])) === 0 && pct(px(1000, [255, 122, 107])) === 0 && pct(px(1000, [122, 167, 255])) === 0, 'verde de sucesso, coral e azul não contam como Lima');
  ok(pct(px(1000, [94, 138, 0])) > 99, 'Lima escurecido do tema claro também conta');
  ok(pct(mix(px(100, [198, 244, 50]), px(900, [18, 20, 24])), 3) > 9 && pct(new Uint8ClampedArray(0)) === 0, 'amostragem (passo 3) e vazio');
}
// config: fundosDir
{ const cf = await import('../src/config.js'); process.env.MOTOR_FUNDOS_DIR = path.join(tmp, 'lib-env'); const c1 = cf.loadConfig(); ok(c1.fundosDir === path.resolve(path.join(tmp, 'lib-env')), 'MOTOR_FUNDOS_DIR define a biblioteca'); delete process.env.MOTOR_FUNDOS_DIR;
  fs.mkdirSync(path.join(tmp, 'fundos'), { recursive: true }); fs.writeFileSync(path.join(tmp, 'fundos', 'indice.json'), '{}'); ok(cf.loadConfig().fundosDir === path.join(tmp, 'fundos'), '<pasta do motor>\\fundos é achada sozinha quando existe indice.json'); fs.rmSync(path.join(tmp, 'fundos'), { recursive: true, force: true }); ok(cf.loadConfig().fundosDir === null, 'sem config e sem pasta: desligado'); }
srv.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`motor unit tests OK (${n} checks)`);
process.exit(0);
