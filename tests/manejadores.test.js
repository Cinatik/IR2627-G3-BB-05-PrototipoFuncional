/**
 * Los atributos onclick, onsubmit... del HTML solo ven las funciones de
 * window. Este test comprueba que cada función que llaman, en el HTML o en el
 * HTML que generan los módulos de interfaz, está publicada con
 * exponerManejadores. Si falta una, ese botón no haría nada.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const leer = (ruta) => readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8');

const NO_SON_FUNCIONES_PROPIAS = new Set([
  'if', 'for', 'while', 'switch', 'return', 'function', 'parseInt', 'parseFloat', 'Number', 'String',
  'Boolean', 'confirm', 'alert', 'setTimeout',
]);

function llamadasEnCodigo(codigo, nombres) {
  for (const m of codigo.matchAll(/(^|[^.\w$])([A-Za-z_$][\w$]*)\s*\(/g)) {
    if (!NO_SON_FUNCIONES_PROPIAS.has(m[2])) nombres.add(m[2]);
  }
}

/** Funciones que llaman los atributos on*="..." de un texto (HTML o JS). */
function llamadasDesdeAtributos(texto) {
  const nombres = new Set();
  for (const m of texto.matchAll(/\bon[a-z]+="([^"]*)"/g)) llamadasEnCodigo(m[1], nombres);
  return nombres;
}

/** Funciones declaradas en el nivel superior de un módulo. */
function funcionesDeclaradas(codigo) {
  return new Set([...codigo.matchAll(/^(?:async )?function ([A-Za-z_$][\w$]*)\s*\(/gm)].map((m) => m[1]));
}

/**
 * Acciones guardadas como texto que acaban en un onclick, como
 * "verPestanaAlertas('alertas')" o gruposDepositos('openDepositDetail').
 */
function accionesEnTexto(codigo, declaradas) {
  const nombres = new Set();
  const patrones = [
    /"([A-Za-z_$][\w$]*)\([^"]*\)"/g,
    /'([A-Za-z_$][\w$]*)\([^']*\)'/g,
    /`([A-Za-z_$][\w$]*)\([^`]*\)`/g,
    /gruposDepositos\('([A-Za-z_$][\w$]*)'/g,
  ];
  for (const patron of patrones) {
    for (const m of codigo.matchAll(patron)) if (declaradas.has(m[1])) nombres.add(m[1]);
  }
  return nombres;
}

function manejadoresExpuestos(codigo) {
  const bloque = codigo.match(/exponerManejadores\(\{([\s\S]*?)\}, almacen\)/);
  if (!bloque) throw new Error('No se encuentra la llamada a exponerManejadores');
  return new Set(bloque[1].split(',').map((n) => n.trim()).filter(Boolean));
}

describe.each([
  ['index.html', 'src/interfaz/movil.js'],
  ['gerencia.html', 'src/interfaz/gerencia.js'],
])('%s', (pagina, modulo) => {
  const html = leer(pagina);
  const codigo = leer(modulo);
  const declaradas = funcionesDeclaradas(codigo);
  const expuestas = manejadoresExpuestos(codigo);

  it('publica en window todas las funciones que usan sus atributos on*', () => {
    const llamadas = new Set([
      ...llamadasDesdeAtributos(html),
      ...llamadasDesdeAtributos(codigo),
      ...accionesEnTexto(codigo, declaradas),
    ]);
    const sinPublicar = [...llamadas].filter((n) => !expuestas.has(n)).sort();
    expect(sinPublicar).toEqual([]);
  });

  it('solo publica funciones que existen en el módulo', () => {
    const inexistentes = [...expuestas].filter((n) => !declaradas.has(n)).sort();
    expect(inexistentes).toEqual([]);
  });
});
