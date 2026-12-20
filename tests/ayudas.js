/**
 * Ayudas para los tests de servicios: un almacén en memoria con los datos de
 * demostración y un reloj fijo.
 */
import { crearAlmacenDatos, establecerAlmacen } from '../src/datos/persistencia.js';
import { usarReloj } from '../src/servicios/nucleo.js';
import * as produccion from '../src/servicios/registroProduccion.js';

export function almacenEnMemoria(inicial = {}) {
  const valores = new Map(Object.entries(inicial));
  return {
    getItem: (clave) => (valores.has(clave) ? valores.get(clave) : null),
    setItem: (clave, valor) => valores.set(clave, String(valor)),
    removeItem: (clave) => valores.delete(clave),
  };
}

/**
 * Prepara un almacén nuevo con la semilla y fija la hora. Devuelve el almacén
 * de datos y `navegador`, el almacenamiento que hace de localStorage: un
 * almacén nuevo sobre él es otra pestaña del mismo navegador (o una recarga).
 */
export function prepararDatosDemostracion(fecha = new Date(2026, 11, 19, 22, 41)) {
  const navegador = almacenEnMemoria();
  const almacen = crearAlmacenDatos({ almacen: navegador, ventana: null });
  establecerAlmacen(almacen);
  let actual = fecha;
  usarReloj(() => actual);
  return {
    almacen,
    navegador,
    datos: () => almacen.datos,
    /** Adelanta el reloj unos minutos. */
    avanzar(minutos) {
      actual = new Date(actual.getTime() + minutos * 60000);
    },
  };
}

/** Lleva un proceso que está batiendo hasta el final de la decantación (como Elena Vargas). */
export function completarHastaDecantacion(codigo) {
  const pasos = [
    ['batido', [{ tipo: 'Temperatura', temperaturaMasa: 26 }]],
    ['centHorMasa', [{ tipo: 'Centrifugado', velocidad: 3500 }]],
    ['centVertical', [{ tipo: 'Centrifugado', velocidad: 3150 }, { tipo: 'Agua', cantidad: 140, temperatura: 24 }]],
    ['decantacion', null],
  ];
  for (const [faseId, parametros] of pasos) {
    if (faseId !== 'batido') produccion.iniciarFase(codigo, faseId, 'evargas');
    if (parametros) produccion.guardarParametros(parametros, codigo, 'evargas', faseId);
    produccion.finalizarFase(codigo, faseId, 'evargas');
  }
}
