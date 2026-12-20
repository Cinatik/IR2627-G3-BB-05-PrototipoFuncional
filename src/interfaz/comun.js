/**
 * Utilidades compartidas por las dos interfaces (capa de presentación).
 *
 * Las páginas leen los datos del almacén activo: el compartido (localStorage)
 * o, sin conexión, la vista local del dispositivo (src/servicios/modoSinConexion.js).
 */
import { obtenerAlmacen } from '../datos/persistencia.js';
import { crearEstadoInicial } from '../datos/semilla.js';
import * as sinConexion from '../servicios/modoSinConexion.js';

/** Nombres de los datos de dominio compartidos (tolvas, procesos, incidencias...). */
export const CLAVES_DATOS = Object.freeze(Object.keys(crearEstadoInicial()));

/**
 * Añade al estado de una página los datos de dominio como propiedades de
 * acceso: appState.tolvas lee y escribe en el almacén activo, mientras que el
 * resto de propiedades (pantalla actual, selección...) son de la página.
 *
 * @param {object} estadoPagina estado de la pantalla
 * @param {() => object} [almacenActivo] función que devuelve el almacén activo
 */
export function vincularDatosCompartidos(estadoPagina, almacenActivo = obtenerAlmacen) {
  for (const clave of CLAVES_DATOS) {
    if (Object.prototype.hasOwnProperty.call(estadoPagina, clave)) {
      throw new Error(`El estado de la página no puede definir el dato compartido «${clave}»`);
    }
    Object.defineProperty(estadoPagina, clave, {
      get: () => almacenActivo().datos[clave],
      set: (valor) => {
        almacenActivo().datos[clave] = valor;
      },
      enumerable: true,
    });
  }
  return estadoPagina;
}

/**
 * Envuelve una función de la interfaz para que, al terminar, se guarden los
 * cambios (con conexión) o se compruebe que no hay cambios fuera de la cola
 * (sin conexión). Mientras haya código de interfaz que modifica los datos
 * directamente, es lo que hace que esos cambios lleguen a localStorage.
 */
export function conGuardado(funcion) {
  return function (...argumentos) {
    let resultado;
    try {
      resultado = funcion.apply(this, argumentos);
      return resultado;
    } finally {
      if (resultado && typeof resultado.then === 'function') {
        resultado.finally(() => sinConexion.trasAccion());
      } else {
        sinConexion.trasAccion();
      }
    }
  };
}

/**
 * Publica en window las funciones que llaman los atributos onclick, onsubmit,
 * onchange... del HTML. Cada una guarda los datos al terminar.
 */
export function exponerManejadores(funciones) {
  for (const [nombre, funcion] of Object.entries(funciones)) {
    if (typeof funcion !== 'function') throw new Error(`«${nombre}» no es una función`);
    window[nombre] = conGuardado(funcion);
  }
}

/**
 * Pide confirmación, vuelve a los datos de demostración y recarga la página.
 * También se descartan las operaciones pendientes del dispositivo. Las demás
 * pestañas abiertas reciben los datos nuevos por el evento storage.
 */
export function restablecerDatosDemostracion() {
  const ok = window.confirm(
    '¿Restablecer los datos de demostración?\n\nSe perderán todos los cambios guardados en este navegador.',
  );
  if (!ok) return false;
  sinConexion.olvidarPendientes();
  sinConexion.almacenCompartido().restablecer();
  window.location.reload();
  return true;
}

/**
 * Prepara la página: guarda los datos al ocultarla o cerrarla y llama a
 * alCambiarFuera cuando otra pestaña cambia los datos compartidos (salvo si
 * el dispositivo está sin conexión: entonces no le llegan).
 */
export function iniciarSincronizacion({ alCambiarFuera }) {
  const guardar = () => sinConexion.trasAccion();
  window.addEventListener('pagehide', guardar);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') guardar();
  });
  sinConexion.almacenCompartido().alCambiar((datos, motivo) => {
    if (motivo === 'otraPestanya' && !sinConexion.estaSinConexion()) alCambiarFuera(datos);
  });
}

/**
 * Registra el service worker de la PWA (RQNF-011): permite instalar la
 * aplicación y abrirla sin conexión. Solo en la versión construida: en
 * desarrollo no hay service worker.
 */
export function registrarServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .catch((error) => console.warn('No se ha podido registrar el service worker:', error));
  });
}
