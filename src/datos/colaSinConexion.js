/**
 * Cola de operaciones pendientes cuando no hay conexión (RQNF-001).
 *
 * Guarda en localStorage, para cada dispositivo (la tablet de planta o el
 * equipo de oficina), si está sin conexión y las operaciones de servicio que
 * ha hecho mientras tanto, en orden. Sobrevive a recargas y cierres de la
 * página: nada de lo registrado sin conexión se pierde.
 *
 * Solo guarda la cola. Quien aplica las operaciones al reconectar es el
 * servicio de modo sin conexión (src/servicios/modoSinConexion.js).
 */

/** Versión del formato de la cola. Si cambia, una cola antigua se descarta. */
export const VERSION_COLA = 1;

/** Clave de localStorage de la cola de un dispositivo ('planta' u 'oficina'). */
export const claveCola = (dispositivo) => `almazara:sinConexion:${dispositivo}`;

const VACIA = () => ({ version: VERSION_COLA, sinConexion: false, operaciones: [], ultimoId: 0 });

/**
 * @param {object} opciones
 * @param {string} opciones.dispositivo 'planta' (index.html) u 'oficina' (gerencia.html)
 * @param {Storage} [opciones.almacen] almacenamiento (localStorage por defecto)
 */
export function crearColaSinConexion({ dispositivo, almacen = globalThis.localStorage }) {
  const clave = claveCola(dispositivo);

  function leer() {
    try {
      const guardada = JSON.parse(almacen.getItem(clave));
      if (guardada?.version === VERSION_COLA && Array.isArray(guardada.operaciones)) return guardada;
    } catch {
      // Cola dañada: se empieza de cero
    }
    return VACIA();
  }

  function escribir(estado) {
    try {
      almacen.setItem(clave, JSON.stringify(estado));
    } catch (error) {
      console.error('No se ha podido guardar la cola sin conexión:', error);
    }
  }

  return {
    /** true si el dispositivo está en modo sin conexión. */
    get sinConexion() {
      return leer().sinConexion;
    },

    establecerSinConexion(valor) {
      const estado = leer();
      estado.sinConexion = Boolean(valor);
      escribir(estado);
    },

    /** Operaciones pendientes, en el orden en que se hicieron. */
    pendientes() {
      return leer().operaciones;
    },

    /**
     * Añade una operación al final de la cola.
     * @param {{ operacion: string, argumentos: any[], momento: string, descripcion?: string }} op
     */
    encolar(op) {
      const estado = leer();
      const nueva = { id: ++estado.ultimoId, ...op };
      estado.operaciones.push(nueva);
      escribir(estado);
      return nueva;
    },

    /** Quita una operación (ya aplicada o descartada). */
    quitar(id) {
      const estado = leer();
      estado.operaciones = estado.operaciones.filter((op) => op.id !== id);
      escribir(estado);
    },

    /** Deja la cola vacía y el dispositivo con conexión. */
    vaciar() {
      escribir(VACIA());
    },
  };
}
