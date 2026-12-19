/**
 * Utilidades compartidas por las dos interfaces (capa de presentación).
 */
import { obtenerAlmacen } from '../datos/persistencia.js';
import { crearEstadoInicial } from '../datos/semilla.js';

/** Nombres de los datos de dominio compartidos (tolvas, procesos, incidencias...). */
export const CLAVES_DATOS = Object.freeze(Object.keys(crearEstadoInicial()));

/**
 * Añade al estado de una página los datos compartidos como propiedades de
 * acceso: appState.tolvas lee y escribe en el almacén de datos, mientras que
 * el resto de propiedades (pantalla actual, selección...) son de la página.
 */
export function vincularDatosCompartidos(estadoPagina, almacen = obtenerAlmacen()) {
  for (const clave of CLAVES_DATOS) {
    if (Object.prototype.hasOwnProperty.call(estadoPagina, clave)) {
      throw new Error(`El estado de la página no puede definir el dato compartido «${clave}»`);
    }
    Object.defineProperty(estadoPagina, clave, {
      get: () => almacen.datos[clave],
      set: (valor) => {
        almacen.datos[clave] = valor;
      },
      enumerable: true,
    });
  }
  return estadoPagina;
}

/**
 * Envuelve una función para que, al terminar, guarde los datos si han
 * cambiado. Mientras haya código de interfaz que modifica los datos
 * directamente, es lo que hace que esos cambios lleguen a localStorage.
 */
export function conGuardado(funcion, almacen = obtenerAlmacen()) {
  return function (...argumentos) {
    let resultado;
    try {
      resultado = funcion.apply(this, argumentos);
      return resultado;
    } finally {
      if (resultado && typeof resultado.then === 'function') {
        resultado.finally(() => almacen.guardar());
      } else {
        almacen.guardar();
      }
    }
  };
}

/**
 * Publica en window las funciones que llaman los atributos onclick, onsubmit,
 * onchange... del HTML. Cada una guarda los datos al terminar.
 */
export function exponerManejadores(funciones, almacen = obtenerAlmacen()) {
  for (const [nombre, funcion] of Object.entries(funciones)) {
    if (typeof funcion !== 'function') throw new Error(`«${nombre}» no es una función`);
    window[nombre] = conGuardado(funcion, almacen);
  }
}

/**
 * Pide confirmación, vuelve a los datos de demostración y recarga la página.
 * Las demás pestañas abiertas reciben los datos nuevos por el evento storage.
 */
export function restablecerDatosDemostracion(almacen = obtenerAlmacen()) {
  const ok = window.confirm(
    '¿Restablecer los datos de demostración?\n\nSe perderán todos los cambios guardados en este navegador.',
  );
  if (!ok) return false;
  almacen.restablecer();
  window.location.reload();
  return true;
}

/**
 * Prepara la página: guarda los datos al ocultarla o cerrarla y llama a
 * alCambiarFuera cuando otra pestaña cambia los datos.
 */
export function iniciarSincronizacion({ alCambiarFuera }, almacen = obtenerAlmacen()) {
  const guardar = () => almacen.guardar();
  window.addEventListener('pagehide', guardar);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') guardar();
  });
  almacen.alCambiar((datos, motivo) => {
    if (motivo === 'otraPestanya') alCambiarFuera(datos);
  });
}
