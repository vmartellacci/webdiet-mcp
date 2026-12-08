// Vivio Med: nenhuma foto com pessoa (pessoas, corpos, rostos, mãos, médicos, pacientes) pode ser escolhida.
// node test/fotos-sem-pessoas.mjs   (usa a API do Commons para 3 URLs; sem rede, esses checks são pulados)
import { pessoaNoTexto, pessoaNaFoto, commonsFile, ehViviomed } from '../src/pessoas.js';
import { photoFallbacks } from '../src/compose.js';
let n = 0, fail = 0; const ok = (c, m) => { n++; if (!c) { fail++; console.log('FALHOU:', m); } };

const PESSOA_URL = 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e1/Middle-aged_female_doctor_talking_to_a_patient_during_a_video_consultation_at_home_in_a_cozy_setting.jpg/1920px-Middle-aged_female_doctor_talking_to_a_patient_during_a_video_consultation_at_home_in_a_cozy_setting.jpg';
ok((await pessoaNaFoto(PESSOA_URL)).rejeita, 'URL da médica/paciente (a do diff-tema) é rejeitada');
ok(pessoaNoTexto('Doctor examines patient.jpg'), 'título "Doctor examines patient" é pessoa');
ok(pessoaNoTexto('Woman holding alarm clock'), 'mulher segurando despertador é pessoa');
ok(pessoaNoTexto('Insulin pen in hand'), 'mão é pessoa');
ok(!pessoaNoTexto('Insulin pen 2'), 'caneta não é pessoa');
ok(!pessoaNoTexto('Close alarm clock'), 'despertador não é pessoa');
ok(!pessoaNoTexto('human insulin'), '"human insulin" não conta como pessoa');
ok(pessoaNoTexto({ titulo: 'Blood pressure monitoring', descricao: 'A healthcare professional performing blood pressure monitoring on a patient.' }), 'descrição com paciente/profissional é pessoa');
ok(pessoaNoTexto({ titulo: 'Insulin Application', categorias: ['Insulin pens', 'People being injected'] }), 'categoria "People being injected" é pessoa');
ok(commonsFile(PESSOA_URL) === 'Middle-aged female doctor talking to a patient during a video consultation at home in a cozy setting.jpg', 'extrai o nome do arquivo do Commons');
ok((await pessoaNaFoto('https://images.pexels.com/photos/1/a.jpeg')).rejeita, 'URL de fora do Commons sem metadados: rejeita (tipográfico)');
ok((await pessoaNaFoto('data:image/jpeg;base64,/9j/')).rejeita, 'data: sem metadados: rejeita');

// fallbacks/consultas não podem pedir pessoas
const clin = photoFallbacks({ titulo: 'thyroid hormone replacement in menopause' }, {});
ok(!clin.join('|').match(/doctor|patient|consultation/i), 'clínica/tireoide: nenhuma busca por médico/paciente: ' + clin.join('|'));

ok(ehViviomed({}, 'carrossel') && ehViviomed({ tema: 'viviomed' }) && !ehViviomed({ tema: 'webdiet' }), 'tema padrão é viviomed; webdiet explícito não');

// metadados do Commons (rede)
try {
  const r1 = await pessoaNaFoto('https://commons.wikimedia.org/wiki/Special:FilePath/Blood_pressure_monitoring.jpg');
  ok(r1.rejeita, 'Commons "Blood pressure monitoring" (profissional medindo paciente, título neutro): rejeitada pelos metadados');
  const r2 = await pessoaNaFoto('https://commons.wikimedia.org/wiki/Special:FilePath/Insulin_Application.jpg');
  ok(r2.rejeita, 'Commons "Insulin Application" (mão aplicando): rejeitada');
  const r3 = await pessoaNaFoto('https://commons.wikimedia.org/wiki/Special:FilePath/Insulin_pen_2.JPG');
  ok(!r3.rejeita, 'Commons "Insulin pen 2" (só o objeto): aceita');
} catch (e) { console.log('(sem rede: checks do Commons pulados)', e.message); }

console.log(fail ? `${fail}/${n} FALHARAM` : `fotos-sem-pessoas: ${n} checks OK`);
process.exit(fail ? 1 : 0);
