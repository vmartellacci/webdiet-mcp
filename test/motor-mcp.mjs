// v1.8 · motor do PC nas ferramentas MCP (sem rede: motor falso em memória).
// Ligado → create_post devolve link + artes finais (URLs) + prévias, sem renderizar duas vezes;
// desligado → exatamente o comportamento de antes (link) com uma nota; render_post cai para o link.
import assert from 'node:assert';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../src/server.js';

let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const ART = { titulo: 'Creatina em idosos', citacao: 'Autor et al. NEJM. 2026. doi:10.1/x', desenho: 'ensaio clínico randomizado', forca_evidencia: 8, etiqueta_capa: 'Estudo · NEJM 2026', url: 'https://doi.org/10.1/x', resumo: '120 idosos, 12 semanas, força +12%.', extraido: { n: '120', duracao: '12 semanas', resultados_com_numeros: ['força +12%'], limitacoes_declaradas: [] } };
const SPEC = { tema: 'viviomed', layout: 'tipografico', capa: { tag: 'Estudo · NEJM 2026', headline: 'Creatina aumenta a *força* em idosos', sub: '120 idosos, 12 semanas' } };

function fakeMotor({ online, fail } = {}) {
  const calls = [];
  return { calls, available: true,
    engineFor: (type, spec) => (((type === 'texto' ? spec.theme : spec.tema) || '') === 'viviomed' ? 'viviomed' : 'pessoal'),
    status: async (type, spec) => { const eng = type || spec ? (((type === 'texto' ? spec.theme : spec.tema) || '') === 'viviomed' ? 'viviomed' : 'pessoal') : 'viviomed'; calls.push({ status: eng }); return eng === 'viviomed' ? { online, versao: '1.1.0', app: { versao: 'v1.8', copia: 'abc' }, temaProtegido: true } : { online: false }; },
    statusAll: async () => ({ viviomed: { online, versao: '1.1.0', app: { versao: 'v1.8', copia: 'abc' } }, pessoal: { online: false } }),
    render: async (type, spec, o) => { calls.push({ type, spec, o });
      if (spec.tema !== 'viviomed' && spec.theme !== 'viviomed') return { ok: false, motor: 'pessoal', code: 'offline', message: 'o motor pessoal (PC do Victor) está desligado' };
      if (!online) return { ok: false, code: 'offline', message: 'o motor (PC do Victor) está desligado' };
      if (fail) return { ok: false, code: 'prazo', message: 'o motor demorou demais' };
      return { ok: true, id: 'id1', tema: spec.tema, app: { versao: 'v1.8' }, avisos: [], tempos: { total: 321 }, expira_em: 'x',
        imagens: [{ n: 1, width: 1080, height: 1350, info: { tipo: 'capa' }, jpg: 'https://w/motor/img/id1/1.jpg', png: null }], previews: [{ n: 1, data: Buffer.from('jpg').toString('base64') }] }; } };
}
async function connect(motor) {
  const server = createServer({ motor, store: null });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '1' }); await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}
// ligado
{ const m = fakeMotor({ online: true }); const c = await connect(m);
  const tools = (await c.listTools()).tools.map((t) => t.name);
  ok(tools.includes('render_post') && tools.includes('status_motor'), 'ferramentas render_post e status_motor registradas');
  const r = await c.callTool({ name: 'create_post', arguments: { type: 'cartao', tema: 'viviomed', spec: SPEC, article: ART, auto_photo: false } });
  const txt = r.content[0].text;
  ok(!r.isError, 'create_post ligado: ok'); ok(/Link do app/.test(txt), 'create_post ligado: mantém o link do app');
  ok(/Artes finais/.test(txt) && txt.includes('https://w/motor/img/id1/1.jpg'), 'create_post ligado: traz a URL da arte final');
  ok(r.content.some((x) => x.type === 'image' && x.mimeType === 'image/jpeg'), 'create_post ligado: prévia inline');
  ok(m.calls.filter((c) => c.type).length === 1, 'create_post ligado: renderiza UMA vez (checagem + final reaproveitados)');
  ok(m.calls.some((c) => c.status === 'viviomed'), 'create_post VivioMed consulta o motor VivioMed');
  ok(r.structuredContent.imagens && r.structuredContent.imagens[0].jpg, 'structuredContent.imagens');
  const rp = await c.callTool({ name: 'render_post', arguments: { type: 'cartao', spec: SPEC } });
  ok(!rp.isError && /arte\(s\) final/.test(rp.content[0].text), 'render_post ligado: artes finais');
  const sm = await c.callTool({ name: 'status_motor', arguments: {} }); ok(/Motor VivioMed: LIGADO/.test(sm.content[0].text) && /Motor pessoal.*desligado/.test(sm.content[0].text), 'status_motor mostra os dois motores separados'); }
// desligado
{ const m = fakeMotor({ online: false }); const c = await connect(m);
  const r = await c.callTool({ name: 'create_post', arguments: { type: 'cartao', tema: 'viviomed', spec: SPEC, article: ART, auto_photo: false } });
  const txt = r.content[0].text;
  ok(!r.isError && /Link do app/.test(txt), 'create_post desligado: link como antes');
  ok(!/Artes finais \(JPEG/.test(txt) && /Motor de imagens desligado/.test(txt), 'create_post desligado: nota clara, sem URLs');
  ok(m.calls.filter((c) => c.type).length === 0, 'create_post desligado: nem tenta renderizar');
  const rp = await c.callTool({ name: 'render_post', arguments: { type: 'cartao', spec: SPEC } });
  ok(!rp.isError && /indisponível/.test(rp.content[0].text) && /#cartao\?spec=/.test(rp.content[0].text), 'render_post desligado: devolve o link (não erro)'); }
// ligado mas falha no meio
{ const m = fakeMotor({ online: true, fail: true }); const c = await connect(m);
  const r = await c.callTool({ name: 'create_post', arguments: { type: 'cartao', tema: 'viviomed', spec: SPEC, article: ART, auto_photo: false } });
  ok(!r.isError && /Link do app/.test(r.content[0].text), 'motor falhou: create_post continua entregando o link');
  ok(/Artes finais indisponíveis agora/.test(r.content[0].text), 'motor falhou: nota explica'); }
// imagens:false desliga
{ const m = fakeMotor({ online: true }); const c = await connect(m);
  await c.callTool({ name: 'create_post', arguments: { type: 'cartao', tema: 'viviomed', spec: SPEC, article: ART, auto_photo: false, imagens: false } });
  ok(m.calls.length === 0, 'imagens:false não chama o motor'); }
// tema WebDiet com o VivioMed ligado: vai para o motor pessoal (desligado) → só link; o VivioMed nem é chamado
{ const m = fakeMotor({ online: true }); const c = await connect(m);
  const r = await c.callTool({ name: 'create_post', arguments: { type: 'cartao', tema: 'webdiet', spec: Object.assign({}, SPEC, { tema: 'webdiet' }), article: ART, auto_photo: false } });
  ok(!r.isError && /Link do app/.test(r.content[0].text) && /motor pessoal/.test(r.content[0].text), 'WebDiet: plano B do motor pessoal, independente do VivioMed');
  ok(m.calls.filter((c) => c.type).length === 0 && m.calls.every((c) => !c.status || c.status === 'pessoal'), 'WebDiet nunca toca o motor VivioMed'); }

// v1.3 · formatos: story (render_post formato) e Reels (render_reels)
const REELS = { cenas: [{ tipo: 'capa', tag: 'Estudo · TRIUMPH-5', headline: 'Retatrutida perdeu *mais peso*', sub: '80 semanas', foto: 'https://upload.wikimedia.org/wikipedia/commons/a/a1/x.jpg', credito: 'Foto: A / Wikimedia Commons, CC BY 2.0' },
  { tipo: 'barras', titulo: 'Perda média de peso', barras: [{ rotulo: 'Retatrutida', valor: 25.7, texto: '25,7%', destaque: true }, { rotulo: 'Tirzepatida', valor: 20.3, texto: '20,3%' }] },
  { tipo: 'numero', numero: '7,9%', texto: 'pararam por efeito colateral' }, { tipo: 'fim', headline: 'Mais perda. *Mais abandono.*', fonte: 'Fonte: Eli Lilly, TRIUMPH-5' }] };
function reelsMotor(online) {
  const m = fakeMotor({ online }); const base = m.render;
  m.render = async (type, spec, o) => { if (type !== 'reels') return base(type, spec, o); m.calls.push({ type, spec, o }); if (!online) return { ok: false, code: 'offline', message: 'o motor VivioMed (PC do Victor) está desligado' };
    return { ok: true, id: 'r1', tema: 'viviomed', app: { versao: 'reels' }, avisos: [], tempos: { total: 24000 }, expira_em: 'x', imagens: [{ n: 1, width: 1080, height: 1920, info: { tipo: 'reels', duracao_s: 17, cenas: 4, video: 'MP4 H.264 1080×1920 30 fps' }, jpg: 'https://w/motor/img/viviomed/r1/1.jpg', mp4: 'https://w/motor/img/viviomed/r1/1.mp4' }], previews: [{ n: 1, data: Buffer.from('jpg').toString('base64') }] }; };
  return m;
}
{ const m = reelsMotor(true); const c = await connect(m);
  ok((await c.listTools()).tools.some((t) => t.name === 'render_reels'), 'render_reels registrada');
  const r = await c.callTool({ name: 'render_reels', arguments: REELS });
  ok(!r.isError && r.content[0].text.includes('https://w/motor/img/viviomed/r1/1.mp4'), 'render_reels ligado: URL do MP4');
  ok(r.structuredContent.capa.endsWith('.jpg') && r.structuredContent.video.endsWith('.mp4'), 'render_reels: capa JPEG + vídeo MP4');
  const call = m.calls.find((x) => x.type === 'reels'); ok(call && call.spec.tema === 'viviomed' && call.spec.handle === '@vivio.med', 'render_reels manda tema viviomed e @vivio.med (motor VivioMed)');
  ok(/#carrossel\?spec=/.test(r.structuredContent.link), 'render_reels: roteiro do app junto');
  ok(/Nada foi publicado/.test(r.content[0].text), 'render_reels não publica');
  const rs = await c.callTool({ name: 'render_post', arguments: { type: 'cartao', spec: SPEC, formato: 'story' } });
  const st = m.calls.filter((x) => x.type === 'cartao').pop(); ok(!rs.isError && st && st.spec.formato === 'story', 'render_post formato story → spec.formato story'); }
{ const m = reelsMotor(false); const c = await connect(m);
  const r = await c.callTool({ name: 'render_reels', arguments: REELS });
  const t = r.content[0].text; ok(!r.isError && /indisponível/.test(t) && /#carrossel\?spec=/.test(t), 'render_reels desligado: roteiro (carrossel Story) em vez de erro');
  const spec = JSON.parse(Buffer.from(decodeURIComponent(t.match(/#carrossel\?spec=([^\s]+)/)[1]), 'base64url').toString('utf8'));
  ok(spec.formato === 'story' && spec.tema === 'viviomed' && spec.slides.length === 3, 'roteiro: Story VivioMed com as cenas'); }
console.log(`motor-mcp tests OK (${n} checks)`);
