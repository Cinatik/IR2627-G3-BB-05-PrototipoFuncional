/**
 * Piezas comunes de los servicios de la capa de lógica de negocio: acceso a
 * la persistencia de datos propios y fecha y hora actuales.
 */
import { obtenerAlmacen } from '../datos/persistencia.js';

/** Datos de dominio actuales (tolvas, procesos, incidencias...). */
export function datos() {
  return obtenerAlmacen().datos;
}

/** Guarda en la persistencia los cambios hechos por una operación. */
export function confirmarCambios() {
  obtenerAlmacen().guardar();
}

let reloj = () => new Date();

/** Cambia el reloj del sistema (lo usan los tests para fijar la hora). */
export function usarReloj(funcion) {
  reloj = funcion ?? (() => new Date());
}

const dosCifras = (n) => String(n).padStart(2, '0');

/** Fecha y hora actuales con el formato de los datos: '2026-11-13 08:40'. */
export function ahora() {
  const d = reloj();
  return `${d.getFullYear()}-${dosCifras(d.getMonth() + 1)}-${dosCifras(d.getDate())} ${dosCifras(d.getHours())}:${dosCifras(d.getMinutes())}`;
}

/** Pasa '2026-11-13 08:40' a '13/11/2026 08:40'. */
export function formatoFecha(fecha) {
  if (!fecha) return '';
  const [dia, hora] = fecha.split(' ');
  const [anyo, mes, d] = dia.split('-');
  return `${d}/${mes}/${anyo}${hora ? ` ${hora}` : ''}`;
}

/** Instante actual según el reloj del sistema. */
export function instante() {
  return reloj();
}

/**
 * Ejecuta una función con el reloj parado en una fecha: lo usa el modo sin
 * conexión para que una operación aplicada al reconectar conserve la hora en
 * que se hizo.
 */
export function conReloj(fecha, funcion) {
  const anterior = reloj;
  reloj = () => new Date(fecha.getTime());
  try {
    return funcion();
  } finally {
    reloj = anterior;
  }
}
