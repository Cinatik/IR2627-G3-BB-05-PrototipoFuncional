/**
 * Modo sin conexión de un dispositivo (RQNF-001; excepción 8 de CU-001 y 6 de
 * CU-002).
 *
 * Con conexión, cada operación se aplica a los datos compartidos. Sin
 * conexión:
 * - la operación se aplica a una vista local (los datos compartidos más las
 *   operaciones pendientes), para que el operario vea lo que registra y pueda
 *   seguir trabajando, por ejemplo empezar una fase y anotar sus parámetros;
 * - y se guarda en la cola del dispositivo (src/datos/colaSinConexion.js),
 *   que sobrevive a recargas.
 * Al reconectar, las operaciones de la cola se aplican en orden a los datos
 * compartidos con la hora en que se hicieron, y la vista local se descarta.
 *
 * En el prototipo «sin conexión» significa que el dispositivo no llega al
 * servidor, que aquí son los datos compartidos en localStorage: lo que se
 * registra sin conexión no lo ve gerencia hasta que el dispositivo reconecta.
 */
import { crearColaSinConexion } from '../datos/colaSinConexion.js';
import { crearAlmacenEnMemoria, establecerAlmacen, obtenerAlmacen } from '../datos/persistencia.js';
import { ErrorNegocio } from '../errores.js';
import { conReloj, instante } from './nucleo.js';
import { OPERACIONES } from './operaciones.js';

let cola = null;
let compartido = null; // almacén de los datos compartidos (localStorage)
let local = null; // vista local mientras no hay conexión
let huellaLocal = null; // la vista local tras la última operación encolada
const oyentes = new Set();

function avisar(motivo) {
  for (const oyente of oyentes) oyente(motivo);
}

function funcionDe(nombre) {
  const funcion = OPERACIONES[nombre];
  if (!funcion) throw new Error(`Operación desconocida: ${nombre}`);
  return funcion;
}

/** Aplica una operación de la cola con la hora en que se hizo. */
function aplicar(op) {
  return conReloj(new Date(op.momento), () => funcionDe(op.operacion)(...op.argumentos));
}

/** Rehace la vista local: datos compartidos más las operaciones pendientes. */
function construirVistaLocal() {
  local = crearAlmacenEnMemoria(structuredClone(compartido.datos));
  establecerAlmacen(local);
  for (const op of cola.pendientes()) {
    try {
      aplicar(op);
    } catch (error) {
      console.warn('Una operación pendiente ya no se puede aplicar en la vista local:', op, error);
    }
  }
  huellaLocal = JSON.stringify(local.datos);
}

/**
 * Prepara el modo sin conexión de la página. Si el dispositivo se quedó sin
 * conexión (por ejemplo, antes de recargar), vuelve a la vista local con sus
 * operaciones pendientes.
 *
 * @param {object} opciones
 * @param {string} opciones.dispositivo 'planta' u 'oficina'
 * @param {Storage} [opciones.almacen] almacenamiento de la cola (localStorage por defecto)
 */
export function iniciarModoSinConexion({ dispositivo, almacen = globalThis.localStorage }) {
  if (local && obtenerAlmacen() === local) establecerAlmacen(compartido);
  cola = crearColaSinConexion({ dispositivo, almacen });
  compartido = obtenerAlmacen();
  local = null;
  huellaLocal = null;
  oyentes.clear();
  if (cola.sinConexion) construirVistaLocal();
}

export function estaSinConexion() {
  return Boolean(cola && cola.sinConexion);
}

/** Operaciones pendientes de sincronizar, en orden. */
export function pendientes() {
  return cola ? cola.pendientes() : [];
}

/** Almacén de los datos compartidos (aunque el dispositivo esté sin conexión). */
export function almacenCompartido() {
  return compartido ?? obtenerAlmacen();
}

/** Pasa a trabajar sin conexión. */
export function desconectar() {
  if (!cola || estaSinConexion()) return;
  cola.establecerSinConexion(true);
  construirVistaLocal();
  avisar('desconectado');
}

/**
 * Ejecuta una operación de servicio (ver src/servicios/operaciones.js). Con
 * conexión la aplica a los datos compartidos; sin conexión, a la vista local,
 * y la deja en la cola. Si una regla de negocio la impide, lanza el error y
 * no se guarda nada.
 *
 * @param {string} nombre operación (ver src/servicios/operaciones.js)
 * @param {any[]} argumentos sus argumentos
 * @param {string} [descripcion] texto para el usuario si al sincronizar no se puede aplicar
 * @returns {{ aplicada: boolean, resultado: any }} aplicada es false si queda pendiente
 */
export function ejecutar(nombre, argumentos = [], descripcion = '') {
  const funcion = funcionDe(nombre);
  if (!estaSinConexion()) return { aplicada: true, resultado: funcion(...argumentos) };

  const momento = instante().toISOString();
  let resultado;
  try {
    resultado = funcion(...argumentos);
  } catch (error) {
    construirVistaLocal();
    throw error;
  }
  cola.encolar({ operacion: nombre, argumentos: structuredClone(argumentos), momento, descripcion });
  huellaLocal = JSON.stringify(local.datos);
  avisar('encolada');
  return { aplicada: false, resultado };
}

/**
 * Recupera la conexión: aplica a los datos compartidos las operaciones de la
 * cola, en orden y con su hora original, y vacía la cola. Las que una regla
 * de negocio ya no permite (porque los datos han cambiado mientras tanto) se
 * descartan y se devuelven en fallidas.
 *
 * @returns {{ aplicadas: object[], fallidas: { op: object, mensaje: string }[] }}
 */
export function reconectar() {
  if (!estaSinConexion()) return { aplicadas: [], fallidas: [] };
  establecerAlmacen(compartido);
  local = null;
  huellaLocal = null;

  const aplicadas = [];
  const fallidas = [];
  for (const op of cola.pendientes()) {
    try {
      aplicadas.push({ op, resultado: aplicar(op) });
    } catch (error) {
      if (!(error instanceof ErrorNegocio)) console.error('Error al sincronizar', op, error);
      fallidas.push({ op, mensaje: error.message });
    }
    cola.quitar(op.id);
  }
  cola.establecerSinConexion(false);
  compartido.guardar();
  avisar('reconectado');
  return { aplicadas, fallidas };
}

/**
 * Se llama al terminar cada acción de la interfaz. Con conexión, guarda los
 * datos compartidos (por si la interfaz los ha tocado directamente). Sin
 * conexión, comprueba que no haya cambios en la vista local que no estén en
 * la cola: si los hay, se perderían al reconectar, así que se deshacen.
 *
 * @returns {boolean} false si se han deshecho cambios
 */
export function trasAccion() {
  if (!estaSinConexion()) {
    obtenerAlmacen().guardar();
    return true;
  }
  if (local && JSON.stringify(local.datos) !== huellaLocal) {
    construirVistaLocal();
    avisar('cambiosDescartados');
    return false;
  }
  return true;
}

/** Vacía la cola y vuelve a los datos compartidos (al restablecer los datos de demostración). */
export function olvidarPendientes() {
  if (!cola) return;
  cola.vaciar();
  if (compartido) establecerAlmacen(compartido);
  local = null;
  huellaLocal = null;
  avisar('reconectado');
}

/**
 * Registra una función a la que se llama con el motivo de cada cambio:
 * 'desconectado', 'encolada', 'reconectado' o 'cambiosDescartados'.
 */
export function alCambiar(oyente) {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}
