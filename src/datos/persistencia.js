/**
 * Persistencia de datos propios (capa de datos e integración del DAS).
 *
 * Guarda en localStorage el modelo de datos único que comparten las dos
 * interfaces (index.html y gerencia.html), con una versión de esquema, y
 * avisa cuando otra pestaña del mismo navegador lo cambia.
 *
 * Solo guarda los datos de dominio. El estado de cada pantalla (usuario
 * identificado, pantalla actual, selección...) vive en la propia página.
 */
import { crearEstadoInicial } from './semilla.js';

/** Clave de localStorage donde se guardan los datos. */
export const CLAVE_ALMACEN = 'almazara:datos';

/**
 * Versión del esquema de datos. Si cambia la forma de los datos, súbela:
 * los datos guardados con otra versión se descartan y se vuelve a la semilla.
 */
export const VERSION_ESQUEMA = 1;

/**
 * Lee los datos guardados. Devuelve null si no hay, si están dañados o si son
 * de otra versión del esquema.
 */
export function leerDatosGuardados(almacen) {
  let texto;
  try {
    texto = almacen.getItem(CLAVE_ALMACEN);
  } catch (error) {
    console.warn('No se puede leer localStorage:', error);
    return null;
  }
  if (!texto) return null;
  try {
    const guardado = JSON.parse(texto);
    if (guardado?.version !== VERSION_ESQUEMA || typeof guardado.datos !== 'object' || guardado.datos === null) {
      console.warn(`Datos guardados con la versión de esquema ${guardado?.version}; se restablecen los de demostración.`);
      return null;
    }
    return guardado.datos;
  } catch (error) {
    console.warn('Datos guardados dañados; se restablecen los de demostración.', error);
    return null;
  }
}

/** Escribe los datos en el almacén. Devuelve false si no se han podido guardar. */
export function escribirDatos(almacen, datos) {
  const guardado = { version: VERSION_ESQUEMA, guardadoEn: new Date().toISOString(), datos };
  try {
    almacen.setItem(CLAVE_ALMACEN, JSON.stringify(guardado));
    return true;
  } catch (error) {
    console.error('No se han podido guardar los datos en localStorage:', error);
    return false;
  }
}

/**
 * Crea el almacén de datos de una página: carga los datos (o la semilla si no
 * hay), los guarda cuando cambian y escucha los cambios de otras pestañas.
 *
 * @param {object} [opciones]
 * @param {Storage} [opciones.almacen] almacenamiento (localStorage por defecto)
 * @param {Window} [opciones.ventana] ventana donde escuchar el evento storage
 * @param {() => object} [opciones.semilla] función que crea los datos iniciales
 */
export function crearAlmacenDatos({
  almacen = globalThis.localStorage,
  ventana = globalThis.window,
  semilla = crearEstadoInicial,
} = {}) {
  let datos = leerDatosGuardados(almacen);
  if (!datos) {
    datos = semilla();
    escribirDatos(almacen, datos);
  }
  // Copia serializada de lo último guardado, para no reescribir si nada cambia
  let ultimoGuardado = JSON.stringify(datos);
  const oyentes = new Set();

  function avisar(motivo) {
    for (const oyente of oyentes) oyente(datos, motivo);
  }

  if (ventana?.addEventListener) {
    ventana.addEventListener('storage', (evento) => {
      // key es null cuando otra pestaña vacía todo el almacenamiento
      if (evento.key !== CLAVE_ALMACEN && evento.key !== null) return;
      const nuevos = leerDatosGuardados(almacen);
      if (!nuevos) return;
      datos = nuevos;
      ultimoGuardado = JSON.stringify(datos);
      avisar('otraPestanya');
    });
  }

  return {
    /** Datos actuales. Tras un cambio externo o un restablecimiento es otro objeto. */
    get datos() {
      return datos;
    },

    /** Guarda los datos si han cambiado desde la última vez. Devuelve true si escribió. */
    guardar() {
      const texto = JSON.stringify(datos);
      if (texto === ultimoGuardado) return false;
      if (!escribirDatos(almacen, datos)) return false;
      ultimoGuardado = texto;
      return true;
    },

    /** Sustituye los datos por los de demostración, los guarda y avisa. */
    restablecer() {
      datos = semilla();
      escribirDatos(almacen, datos);
      ultimoGuardado = JSON.stringify(datos);
      avisar('restablecido');
      return datos;
    },

    /**
     * Registra una función a la que se llama con (datos, motivo) cuando los
     * datos se sustituyen: 'otraPestanya' o 'restablecido'. Devuelve la
     * función para dejar de escuchar.
     */
    alCambiar(oyente) {
      oyentes.add(oyente);
      return () => oyentes.delete(oyente);
    },
  };
}

/** Almacenamiento en memoria con la interfaz de localStorage. */
export function almacenamientoEnMemoria() {
  const valores = new Map();
  return {
    getItem: (clave) => (valores.has(clave) ? valores.get(clave) : null),
    setItem: (clave, valor) => valores.set(clave, String(valor)),
    removeItem: (clave) => valores.delete(clave),
  };
}

/**
 * Almacén de datos que solo vive en memoria: no escribe en localStorage ni
 * avisa a otras pestañas. Lo usa la vista local del modo sin conexión.
 */
export function crearAlmacenEnMemoria(datos) {
  return crearAlmacenDatos({ almacen: almacenamientoEnMemoria(), ventana: null, semilla: () => datos });
}

let almacenDeLaPagina = null;

/** Almacén de datos compartido por todos los módulos de la página. */
export function obtenerAlmacen() {
  almacenDeLaPagina ??= crearAlmacenDatos();
  return almacenDeLaPagina;
}

/** Sustituye el almacén de la página (lo usan los tests con un almacén en memoria). */
export function establecerAlmacen(almacen) {
  almacenDeLaPagina = almacen;
}
