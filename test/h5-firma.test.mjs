import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { verificarFirma, verificarToken } from '../src/webhook/firma.mjs';
import { crearLectorSecretos } from '../src/comun/secretos.mjs';

const SECRETO = randomBytes(16).toString('hex');
const cuerpo = Buffer.from('{"entry":[]}');
const firmar = (b, s = SECRETO) => `sha256=${createHmac('sha256', s).update(b).digest('hex')}`;

test('verificarFirma acepta solo la firma HMAC-SHA256 correcta del cuerpo crudo', () => {
  const buena = firmar(cuerpo);
  assert.equal(verificarFirma(cuerpo, buena, SECRETO), true);
  assert.equal(verificarFirma(cuerpo, buena.toUpperCase().replace('SHA256=', 'sha256='), SECRETO), true);
  assert.equal(verificarFirma(Buffer.from('{"entry":[1]}'), buena, SECRETO), false);
  assert.equal(verificarFirma(cuerpo, firmar(cuerpo, 'otro'), SECRETO), false);
  assert.equal(verificarFirma(cuerpo, buena.replace('sha256=', 'sha1='), SECRETO), false);
  assert.equal(verificarFirma(cuerpo, buena.slice(0, -1), SECRETO), false);
  assert.equal(verificarFirma(cuerpo, `sha256=${'z'.repeat(64)}`, SECRETO), false);
  assert.equal(verificarFirma(cuerpo, '', SECRETO), false);
  assert.equal(verificarFirma(cuerpo, undefined, SECRETO), false);
  assert.equal(verificarFirma(cuerpo, buena, ''), false);
});

test('verificarToken compara en tiempo constante y rechaza el esperado vacío', () => {
  assert.equal(verificarToken('abc', 'abc'), true);
  assert.equal(verificarToken('abd', 'abc'), false);
  assert.equal(verificarToken('', ''), false);
  assert.equal(verificarToken(undefined, 'abc'), false);
});

test('lector de secretos: SECRETO_<NOMBRE>, caché de 5 minutos y fallos sin excepción ni caché', async () => {
  let ms = 0;
  let lecturas = 0;
  let valor = 'v1';
  const lector = crearLectorSecretos({
    env: { SECRETO_SECRETO_APP_META: 'arn:falso:app' },
    leerSecreto: async (arn) => { lecturas++; assert.equal(arn, 'arn:falso:app'); return valor; },
    reloj: () => new Date(ms),
  });
  assert.deepEqual(await lector.leer('secreto-app-meta'), { ok: true, valor: 'v1' });
  valor = 'v2';
  ms = 4 * 60 * 1000;
  assert.equal((await lector.leer('secreto-app-meta')).valor, 'v1');
  assert.equal(lecturas, 1);
  ms = 6 * 60 * 1000;
  assert.equal((await lector.leer('secreto-app-meta')).valor, 'v2');
  assert.equal((await lector.leer('token-verificacion')).error.codigo, 'secreto_no_disponible');
});

test('lector de secretos: valor vacío o error de lectura → secreto_no_disponible y se reintenta', async () => {
  let respuesta = '';
  let lecturas = 0;
  const lector = crearLectorSecretos({
    env: { SECRETO_TOKEN_VERIFICACION: 'arn:falso:tok' },
    leerSecreto: async () => { lecturas++; if (respuesta === null) throw new Error('x'); return respuesta; },
  });
  assert.equal((await lector.leer('token-verificacion')).error.codigo, 'secreto_no_disponible');
  respuesta = null;
  assert.equal((await lector.leer('token-verificacion')).ok, false);
  respuesta = 'listo';
  assert.equal((await lector.leer('token-verificacion')).valor, 'listo');
  assert.equal(lecturas, 3);
});
