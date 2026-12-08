// Seleção de foto Vivio Med (pack + gosto do Victor, 07/12/2026): objeto do tema ou consultório; nunca corpo/balança/fita;
// nada de comida/fruta para tema de remédio ou treino. node test/fotos-viviomed.mjs
import { photoTopic, photoFallbacks, pickPhoto } from '../src/compose.js';
import { packRejeita, QUALITY_BAR } from '../src/photos.js';
let n = 0, fail = 0; const ok = (c, m) => { n++; if (!c) { fail++; console.log('FALHOU:', m); } };

const tirz = { art: { titulo: 'Resistance training preserves lean mass during tirzepatide therapy', palavras: ['tirzepatide'] }, spec: { capa: { headline: 'Tirzepatida emagrece. O *treino de força* protege o que fica' } } };
const sono = { art: { titulo: 'Earlier bedtime and weight loss in prediabetes', palavras: ['sleep'] }, spec: { capa: { headline: 'Dormir *1 hora mais cedo*' } } };
const dieta = { art: { titulo: 'Mediterranean diet and weight maintenance', palavras: ['diet'] }, spec: { capa: { headline: 'Dieta' } } };

const t1 = photoTopic(tirz.art, tirz.spec);
ok(/insulin pen/.test(photoFallbacks(tirz.art, tirz.spec)[0]), 'tirzepatida: 1ª busca é a caneta aplicadora');
ok(!photoFallbacks(tirz.art, tirz.spec).join('|').match(/scale|tape|fruit|food|banana/i), 'tirzepatida: sem balança, fita ou comida nas buscas');
ok(t1.objeto && !t1.comidaOk, 'tirzepatida: tema de objeto, comida proibida');
ok(/alarm clock/.test(photoFallbacks(sono.art, sono.spec)[0]), 'sono: 1ª busca é o despertador');
ok(photoTopic(dieta.art, dieta.spec).comidaOk, 'dieta: comida permitida quando o assunto é alimentação');

const F = (titulo, qualidade = 70, w = 1920, h = 1440) => ({ titulo, qualidade, largura: w, altura: h, autor: 'x', licenca: 'CC BY 2.0' });
ok(packRejeita(F('Banana-Single'), { comidaOk: false }), 'banana rejeitada para tema de remédio');
ok(!packRejeita(F('Banana-Single'), { comidaOk: true }), 'banana aceita em tema de alimentação');
ok(packRejeita(F('Woman standing on bathroom scale'), {}), 'balança rejeitada (pack)');
ok(packRejeita(F('Measuring tape around waist'), {}), 'fita métrica rejeitada (pack)');
ok(packRejeita(F('Before and after weight loss'), {}), 'antes/depois rejeitado (pack)');
ok(packRejeita(F('DSS image of Dumbbell Nebula'), { comidaOk: false }), 'nebulosa rejeitada');

const cands = [F('Banana-Single', 90), F('Woman lifting dumbbells in a modern gym', 78), F('Insulin pen on dark wood, close-up', 75)];
const ch = pickPhoto(cands, false, [], t1);
ok(ch && /Insulin pen/.test(ch.titulo), 'pickPhoto: ignora banana e prefere o objeto (caneta) à pessoa na academia');
ok(pickPhoto([F('Banana-Single', 90), F('Weighing scale', 80)], false, [], t1) === null, 'só absurdas/proibidas: null → post tipográfico');
ok(pickPhoto([F('Insulin pen', QUALITY_BAR - 1)], false, [], t1) === null, 'abaixo da barra 55: null (tipográfico)');
// retomada 07/12: pré-diabetes não é tema de glicosímetro; foto de tema de objeto precisa citar o objeto; pessoa/mão penalizada
const sonoPre = photoTopic(sono.art, sono.spec);
ok(!sonoPre.rotulos.includes('glicosímetro'), 'sono + pré-diabetes: não vira tema de glicosímetro');
const F2 = (titulo, qualidade = 70) => ({ titulo, qualidade, largura: 1920, altura: 1440, autor: 'x', licenca: 'CC0' });
ok(pickPhoto([F2('M27 Knots'), F2('Close-up view of a set of heavy dumbbells', 60)], false, [], photoTopic({ titulo: 'resistance training' }, {}))?.titulo.includes('dumbbells'), 'halteres: foto sem o objeto (M27) descartada');
const clk = pickPhoto([F2('Close-up of a woman holding an alarm clock', 86), F2('Close alarm clock', 80)], false, [], sonoPre);
ok(clk && clk.titulo === 'Close alarm clock', 'sono: despertador sozinho vence mulher segurando despertador');
ok(pickPhoto([F2('Banana-Single', 90)], false, [], null) === null, 'sem tema: banana barrada pelas regras do pack');

console.log(fail ? `${fail}/${n} FALHARAM` : `fotos-viviomed: ${n} checks OK`);
process.exit(fail ? 1 : 0);
