/**
 * Registro y seguimiento de la producción (DAS 2.2, subsistema 1). Ofrece
 * las tres interfaces del DAS, con los nombres de sus operaciones:
 *
 * - IParametrosProceso (CU-001): validarLoteActivo, prevalidarParametros y
 *   guardarParametros (OPSIS-001 a 003), más las acciones del proceso de
 *   molturación en la tablet: fases, aceite, alperujo y fin del proceso.
 * - ITolvas (CU-006 y CU-007): OPSIS-004 a 010, más las recepciones de
 *   aceituna que el prototipo registra en la tablet (MOCK-004).
 * - IBodega (CU-004 y CU-005): OPSIS-011 a 016.
 *
 * Reglas: REGN-001 / REST-002 (lote de tolva homogéneo, sin mezclar
 * ecológico y API), REGN-002 (orden de molienda), REGN-004 / REST-008
 * (temperatura de la masa ≤ 27 ºC), REGN-005 y REGN-006 (expediciones),
 * REGN-007 interpretada como «un proceso por fase» en cada línea (decisión
 * del autor), REGN-008 / REST-005 (lotes de aceite y alperujo), REGN-009 /
 * REST-011 (trasvases) y RQF-002 (ocupación de los depósitos).
 */
import { ETIQUETAS } from '../dominio/etiquetas.js';
import { ErrorNegocio } from '../errores.js';
import { consultarProcesoActivo, nombreLinea } from '../integracion/pasarelaERP.js';
import { obtenerCaracterizacionYAnaliticas } from '../integracion/pasarelaOleoestepa.js';
import { generarIncidenciaAutomatica } from './gestionIncidencias.js';
import { ahora, confirmarCambios, datos, formatoFecha } from './nucleo.js';
import { exigirPermiso } from './usuarios.js';

/** Límite de temperatura de la masa en el termobatido, en ºC (REGN-004). */
export const LIMITE_TEMPERATURA_MASA = 27;

/** Fases de un proceso de molturación y la fase que debe terminar antes de cada una. */
export const FASES_PROCESO = Object.freeze([
  { id: 'molienda', tipo: 'molienda', producto: 'masa', rama: 'principal', requiere: null },
  { id: 'batido', tipo: 'batido', producto: 'masa', rama: 'principal', requiere: 'molienda' },
  { id: 'centHorMasa', tipo: 'centrifugadoHorizontal', producto: 'masa', rama: 'principal', requiere: 'batido' },
  { id: 'centVertical', tipo: 'centrifugadoVertical', producto: 'liquidoAceiteAgua', rama: 'aceite', requiere: 'centHorMasa' },
  { id: 'decantacion', tipo: 'decantacion', producto: 'liquidoAceiteAgua', rama: 'aceite', requiere: 'centVertical' },
  { id: 'batidoAlperujo', tipo: 'batido', producto: 'alperujo', rama: 'alperujo', requiere: 'centHorMasa' },
  { id: 'centHorAlperujo', tipo: 'centrifugadoHorizontal', producto: 'alperujo', rama: 'alperujo', requiere: 'batidoAlperujo' },
]);

/** Parámetros que se registran en cada fase (Parametro y sus especializaciones, ENT-011 a ENT-015). */
export const PARAMETROS_POR_FASE = Object.freeze({
  batido: ['Talco', 'Temperatura'],
  centHorMasa: ['Centrifugado'],
  centVertical: ['Centrifugado', 'Agua'],
  centHorAlperujo: ['Centrifugado'],
});
export const FASES_CON_PARAMETROS = Object.freeze(Object.keys(PARAMETROS_POR_FASE));
export const CENTRIFUGADOS_HORIZONTALES = Object.freeze(['centHorMasa', 'centHorAlperujo']);

// ---------------------------------------------------------------------------
// Consultas sobre procesos y fases (no modifican nada)
// ---------------------------------------------------------------------------

export function obtenerProceso(codigo) {
  return datos().procesos.find((p) => p.codigo === codigo) ?? null;
}

export function getFase(proceso, id) {
  return proceso.fases.find((f) => f.id === id);
}

export function definicionFase(id) {
  return FASES_PROCESO.find((f) => f.id === id);
}

export function nombreFase(fase) {
  return `${ETIQUETAS[fase.tipo]} (${ETIQUETAS[fase.producto]})`;
}

/** Última medición de un tipo en una fase (la que está en vigor). */
export function ultimoParametro(fase, tipo) {
  const lista = fase.parametros.filter((par) => par.tipo === tipo);
  return lista[lista.length - 1];
}

export function estadoProceso(proceso) {
  if (proceso.fechaFin) return 'Finalizado';
  if (!proceso.fechaInicio) return 'Sin empezar';
  return 'En curso';
}

/**
 * Otro proceso de la misma línea que tiene esta fase en marcha. REGN-007 se
 * aplica por fase: una línea puede tener varios procesos en curso si cada uno
 * está en una fase distinta (uno batiendo y otro moliendo).
 */
export function procesoQueOcupaFase(proceso, faseId) {
  return datos().procesos.find((otro) => {
    if (otro === proceso || otro.linea !== proceso.linea || otro.fechaFin) return false;
    const fase = getFase(otro, faseId);
    return fase.fechaInicio && !fase.fechaFin;
  });
}

/** finalizada, enCurso, disponible, ocupada, bloqueada u omitida. */
export function estadoFase(proceso, fase) {
  const def = definicionFase(fase.id);
  if (def.rama === 'alperujo' && proceso.alperujoOmitido) return 'omitida';
  if (fase.fechaFin) return 'finalizada';
  if (fase.fechaInicio) return 'enCurso';
  if (proceso.fechaFin) return 'bloqueada';
  if (def.requiere && !getFase(proceso, def.requiere).fechaFin) return 'bloqueada';
  if (procesoQueOcupaFase(proceso, fase.id)) return 'ocupada';
  return 'disponible';
}

/** El aceite de un proceso es ecológico si sale de lotes de tolva ecológicos. */
export function procesoEsEcologico(proceso) {
  return proceso.vaciados.some((v) => datos().lotesTolva.find((l) => l.codigo === v.lote)?.ecologico);
}

export function procesoListoParaCerrar(proceso) {
  if (proceso.fechaFin || !getFase(proceso, 'decantacion').fechaFin || !proceso.lotesAceite.length) return false;
  if (proceso.alperujoOmitido) return true;
  return Boolean(getFase(proceso, 'centHorAlperujo').fechaFin) && proceso.lotesAlperujo.length > 0;
}

function exigirProceso(codigo) {
  const proceso = obtenerProceso(codigo);
  if (!proceso) throw new ErrorNegocio('PROCESO_DESCONOCIDO', `No existe el proceso ${codigo}`);
  return proceso;
}

// ---------------------------------------------------------------------------
// OPSIS-001 validarLoteActivo
// ---------------------------------------------------------------------------

/**
 * Comprueba que un lote (o el código de su proceso) corresponde a un proceso
 * de molturación activo y devuelve sus fases en curso.
 *
 * @returns {{ proceso: object, fasesEnCurso: object[] }}
 */
export function validarLoteActivo(codigoLote) {
  const proceso = consultarProcesoActivo(codigoLote);
  if (!proceso || proceso.fechaFin) {
    throw new ErrorNegocio('LOTE_NO_VALIDO', 'El lote no es válido o no tiene un proceso activo');
  }
  return { proceso, fasesEnCurso: proceso.fases.filter((f) => estadoFase(proceso, f) === 'enCurso') };
}

// ---------------------------------------------------------------------------
// OPSIS-002 prevalidarParametros
// ---------------------------------------------------------------------------

/**
 * Devuelve true si la temperatura de la masa supera los 27 ºC (REGN-004), para
 * que la interfaz la resalte en rojo. No guarda nada.
 *
 * @param {object[]} parametros mediciones: { tipo: 'Temperatura', temperaturaMasa }, ...
 */
export function prevalidarParametros(parametros) {
  return parametros.some((p) => p.tipo === 'Temperatura' && Number(p.temperaturaMasa) > LIMITE_TEMPERATURA_MASA);
}

// ---------------------------------------------------------------------------
// OPSIS-003 guardarParametros
// ---------------------------------------------------------------------------

const esNumero = (valor) => typeof valor === 'number' && Number.isFinite(valor);

/** Comprueba una medición y devuelve sus valores normalizados. */
function normalizarParametro(par, faseId) {
  const permitidos = PARAMETROS_POR_FASE[faseId] ?? [];
  if (!permitidos.includes(par.tipo)) {
    throw new ErrorNegocio('PARAMETRO_NO_VALIDO', `En esta fase no se registra el parámetro «${par.tipo}»`);
  }
  if (par.tipo === 'Talco') {
    const anyadeDosis = Boolean(par.anyadeDosis);
    if (anyadeDosis && !(esNumero(par.cantidad) && par.cantidad > 0)) {
      throw new ErrorNegocio('PARAMETRO_NO_VALIDO', 'Indique cuántos kg de talco se añaden');
    }
    return { tipo: 'Talco', anyadeDosis, cantidad: anyadeDosis ? par.cantidad : 0 };
  }
  if (par.tipo === 'Temperatura') {
    if (!esNumero(par.temperaturaMasa)) throw new ErrorNegocio('PARAMETRO_NO_VALIDO', 'La temperatura de la masa no es un número válido');
    return { tipo: 'Temperatura', temperaturaMasa: par.temperaturaMasa, requiereModificacion: par.temperaturaMasa > LIMITE_TEMPERATURA_MASA };
  }
  if (par.tipo === 'Centrifugado') {
    if (!(esNumero(par.velocidad) && par.velocidad > 0)) throw new ErrorNegocio('PARAMETRO_NO_VALIDO', 'Indique la velocidad de centrifugado en rpm');
    return { tipo: 'Centrifugado', velocidad: par.velocidad };
  }
  // Agua
  if (!esNumero(par.cantidad) || !esNumero(par.temperatura)) {
    throw new ErrorNegocio('PARAMETRO_NO_VALIDO', 'Para el agua indique la cantidad y la temperatura');
  }
  return { tipo: 'Agua', cantidad: par.cantidad, temperatura: par.temperatura };
}

const CAMPOS_MEDIDOS = { Talco: ['anyadeDosis', 'cantidad'], Temperatura: ['temperaturaMasa'], Centrifugado: ['velocidad'], Agua: ['cantidad', 'temperatura'] };

function mismaMedicion(anterior, nueva) {
  return CAMPOS_MEDIDOS[nueva.tipo].every((campo) => anterior[campo] === nueva[campo]);
}

/**
 * Registra los parámetros de una fase en curso, con la fecha y hora actuales y
 * el usuario que los registra (RQF-012). Cada medición nueva se añade al
 * histórico de la fase (la anterior no se sobrescribe) y la última es la que
 * está en vigor. Si la temperatura de la masa supera los 27 ºC, genera una
 * incidencia automática con sus alertas (REGN-004, OPSIS-020).
 *
 * @param {object[]} parametros mediciones confirmadas
 * @param {string} codigoProceso proceso de molturación (o lote) al que pertenecen
 * @param {string} nombreUsuario usuario que las registra
 * @param {string} faseId fase del proceso
 * @returns {{ guardados: object[], incidencia: object|null }}
 */
export function guardarParametros(parametros, codigoProceso, nombreUsuario, faseId) {
  const usuario = exigirPermiso(nombreUsuario, 'registrarParametros');
  const { proceso } = validarLoteActivo(codigoProceso);
  const fase = getFase(proceso, faseId);
  if (!fase || !FASES_CON_PARAMETROS.includes(faseId)) {
    throw new ErrorNegocio('FASE_SIN_PARAMETROS', 'En esta fase no se registran parámetros');
  }
  if (estadoFase(proceso, fase) !== 'enCurso') {
    throw new ErrorNegocio('FASE_NO_EN_CURSO', `${nombreFase(fase)} no está en curso`);
  }
  const mediciones = (parametros ?? []).map((par) => normalizarParametro(par, faseId));
  if (!mediciones.length) throw new ErrorNegocio('SIN_DATOS', 'Rellene al menos un dato antes de guardar');

  const fechaHora = ahora();
  const guardados = [];
  for (const medicion of mediciones) {
    const anterior = ultimoParametro(fase, medicion.tipo);
    if (anterior && mismaMedicion(anterior, medicion)) continue;
    const registro = { ...medicion, fechaHora, usuario: usuario.nombreCompleto, nombreUsuario: usuario.nombreUsuario };
    fase.parametros.push(registro);
    guardados.push(registro);
  }

  let incidencia = null;
  const temperaturaAlta = guardados.find((p) => p.tipo === 'Temperatura' && p.requiereModificacion);
  if (temperaturaAlta) {
    const lotes = proceso.vaciados.map((v) => v.lote).join(', ');
    const motivo = `Temperatura masa ${temperaturaAlta.temperaturaMasa} ºC (> ${LIMITE_TEMPERATURA_MASA} ºC)`;
    incidencia = generarIncidenciaAutomatica(proceso.linea, lotes, motivo, {
      proceso: proceso.codigo,
      descripcion: `${proceso.codigo} · ${nombreLinea(proceso.linea)}: temperatura de la masa ${temperaturaAlta.temperaturaMasa} ºC en el batido (límite ${LIMITE_TEMPERATURA_MASA} ºC). Registrada por ${usuario.nombreCompleto}.`,
    });
  }
  confirmarCambios();
  return { guardados, incidencia };
}

// ---------------------------------------------------------------------------
// Seguimiento del proceso de molturación
// ---------------------------------------------------------------------------

/** Empieza una fase del proceso (si no está bloqueada ni ocupada por otro proceso de la línea). */
export function iniciarFase(codigoProceso, faseId, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'gestionarProceso');
  const proceso = exigirProceso(codigoProceso);
  const fase = getFase(proceso, faseId);
  const estado = estadoFase(proceso, fase);
  if (estado === 'ocupada') {
    throw new ErrorNegocio('FASE_OCUPADA', `${nombreFase(fase)} está ocupada en esta línea por ${procesoQueOcupaFase(proceso, faseId).codigo}`);
  }
  if (estado !== 'disponible') {
    throw new ErrorNegocio('FASE_NO_DISPONIBLE', `${nombreFase(fase)} no se puede empezar todavía`);
  }
  fase.fechaInicio = ahora();
  if (faseId === 'molienda') proceso.fechaInicio = fase.fechaInicio;
  confirmarCambios();
  return fase;
}

/** Termina una fase en curso, comprobando que tiene anotados sus parámetros. */
export function finalizarFase(codigoProceso, faseId, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'gestionarProceso');
  const proceso = exigirProceso(codigoProceso);
  const fase = getFase(proceso, faseId);
  if (estadoFase(proceso, fase) !== 'enCurso') {
    throw new ErrorNegocio('FASE_NO_EN_CURSO', `${nombreFase(fase)} no está en curso`);
  }
  if (faseId === 'batido') {
    const temperatura = ultimoParametro(fase, 'Temperatura');
    if (!temperatura) throw new ErrorNegocio('FALTAN_PARAMETROS', 'Anote la temperatura de la masa antes de terminar');
    if (temperatura.requiereModificacion) {
      throw new ErrorNegocio('TEMPERATURA_EXCEDIDA', `La temperatura supera ${LIMITE_TEMPERATURA_MASA} ºC: regúlela y corrija el dato antes de terminar`);
    }
  }
  if (CENTRIFUGADOS_HORIZONTALES.includes(faseId) && !ultimoParametro(fase, 'Centrifugado')) {
    throw new ErrorNegocio('FALTAN_PARAMETROS', 'Anote la velocidad de centrifugado antes de terminar');
  }
  if (faseId === 'centVertical' && (!ultimoParametro(fase, 'Centrifugado') || !ultimoParametro(fase, 'Agua'))) {
    throw new ErrorNegocio('FALTAN_PARAMETROS', 'Anote la velocidad y el agua antes de terminar');
  }
  fase.fechaFin = ahora();
  confirmarCambios();
  return fase;
}

/** El alperujo de este proceso no se repasa: la rama de alperujo no se hace. */
export function omitirRamaAlperujo(codigoProceso, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'gestionarProceso');
  const proceso = exigirProceso(codigoProceso);
  if (proceso.fechaFin || getFase(proceso, 'batidoAlperujo').fechaInicio) {
    throw new ErrorNegocio('ALPERUJO_EMPEZADO', 'El repaso del alperujo ya ha empezado');
  }
  proceso.alperujoOmitido = true;
  confirmarCambios();
  return proceso;
}

const codigoLote = (prefijo, numero) => `${prefijo}-2026-${String(numero).padStart(3, '0')}`;

/**
 * Almacena aceite del proceso en un depósito de bodega: crea el lote de aceite
 * (solo tras la decantación, REGN-008) y suma su volumen a la ocupación del
 * depósito (RQF-002). Un depósito no mezcla aceite ecológico con API.
 */
export function registrarLoteAceite(codigoProceso, litros, codigoDeposito, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'gestionarProceso');
  const proceso = exigirProceso(codigoProceso);
  const d = datos();
  const deposito = d.depositos.find((dep) => dep.codigo === codigoDeposito);
  if (proceso.fechaFin) throw new ErrorNegocio('PROCESO_FINALIZADO', `${proceso.codigo} ya está finalizado`);
  if (!getFase(proceso, 'decantacion').fechaFin) {
    throw new ErrorNegocio('ACEITE_ANTES_DE_DECANTAR', 'El aceite se podrá almacenar cuando termine la decantación');
  }
  if (!(Number.isInteger(litros) && litros > 0)) throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique los litros de aceite');
  if (!deposito) throw new ErrorNegocio('DEPOSITO_DESCONOCIDO', `No existe el depósito ${codigoDeposito}`);
  if (deposito.ocupacion + litros > deposito.capacidad) {
    throw new ErrorNegocio('SIN_SITIO', `${deposito.codigo} no tiene sitio: quedan ${(deposito.capacidad - deposito.ocupacion).toLocaleString('es-ES')} L libres`);
  }
  const ecologico = procesoEsEcologico(proceso);
  if (deposito.ocupacion > 0 && deposito.ecologico !== ecologico) {
    throw new ErrorNegocio('MEZCLA_ECO_API', `${deposito.codigo} tiene aceite ${deposito.ecologico ? 'ecológico' : 'API'} y este es ${ecologico ? 'ecológico' : 'API'}: no se pueden mezclar`);
  }
  if (deposito.ocupacion === 0) deposito.ecologico = ecologico;

  const codigo = codigoLote('LA', d.contadorLoteAceite++);
  const lote = { codigo, litros, deposito: deposito.codigo, fecha: ahora() };
  proceso.lotesAceite.push(lote);
  deposito.ocupacion += litros;
  deposito.lotes.push(`Lote ${codigo} (${proceso.codigo})`);
  confirmarCambios();
  return lote;
}

/** Almacena el alperujo del proceso (tras su centrifugado, REGN-008) en un depósito de alperujo. */
export function registrarLoteAlperujo(codigoProceso, kg, codigoDeposito, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'gestionarProceso');
  const proceso = exigirProceso(codigoProceso);
  const d = datos();
  const deposito = d.depositosAlperujo.find((dep) => dep.codigo === codigoDeposito);
  if (proceso.fechaFin) throw new ErrorNegocio('PROCESO_FINALIZADO', `${proceso.codigo} ya está finalizado`);
  if (proceso.alperujoOmitido || !getFase(proceso, 'centHorAlperujo').fechaFin) {
    throw new ErrorNegocio('ALPERUJO_SIN_CENTRIFUGAR', 'El alperujo se podrá almacenar cuando termine su centrifugado');
  }
  if (!(Number.isInteger(kg) && kg > 0)) throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique los kg de alperujo');
  if (!deposito) throw new ErrorNegocio('DEPOSITO_DESCONOCIDO', `No existe el depósito ${codigoDeposito}`);
  if (deposito.ocupacion + kg > deposito.capacidad) {
    throw new ErrorNegocio('SIN_SITIO', `${deposito.nombre} no tiene sitio: quedan ${(deposito.capacidad - deposito.ocupacion).toLocaleString('es-ES')} kg libres`);
  }
  const codigo = codigoLote('ALP', d.contadorLoteAlperujo++);
  const lote = { codigo, kg, deposito: deposito.codigo, fecha: ahora() };
  proceso.lotesAlperujo.push(lote);
  deposito.ocupacion += kg;
  confirmarCambios();
  return lote;
}

/** Finaliza el proceso cuando su aceite está almacenado y el alperujo terminado (o no se hace). */
export function finalizarProceso(codigoProceso, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'gestionarProceso');
  const proceso = exigirProceso(codigoProceso);
  if (proceso.fechaFin) throw new ErrorNegocio('PROCESO_FINALIZADO', `${proceso.codigo} ya está finalizado`);
  if (!getFase(proceso, 'decantacion').fechaFin) throw new ErrorNegocio('FALTA_DECANTACION', 'Antes hay que terminar la decantación');
  if (!proceso.lotesAceite.length) throw new ErrorNegocio('FALTA_ACEITE', 'Antes guarde el aceite en «Almacenar aceite y alperujo»');
  if (!proceso.alperujoOmitido && !getFase(proceso, 'centHorAlperujo').fechaFin) {
    throw new ErrorNegocio('FALTA_ALPERUJO', 'Termine el alperujo o pulse «No se hace»');
  }
  proceso.fechaFin = ahora();
  confirmarCambios();
  return proceso;
}

// ===========================================================================
// ITolvas (CU-006 y CU-007) y recepciones de aceituna
// ===========================================================================

const VARIEDADES = ['hojiblanca', 'picual', 'arbequina', 'manzanilla', 'lechin', 'arbosana', 'picuda', 'picoLimon'];
const CALIDADES = ['vuelo', 'suelo', 'afectadaEnfermedades'];
const TIPOS_PRODUCCION = ['aceitunaProduccionIntegrada', 'ecologico'];
const MADUREZ = ['verdePremium', 'maduro'];
const litros = (n) => `${n.toLocaleString('es-ES')} L`;
const kilos = (n) => `${n.toLocaleString('es-ES')} kg`;

export function obtenerRecepcion(numVale) {
  return datos().recepciones.find((r) => r.numVale === numVale) ?? null;
}

function exigirRecepcion(numVale) {
  const recepcion = obtenerRecepcion(numVale);
  if (!recepcion) throw new ErrorNegocio('RECEPCION_DESCONOCIDA', `No existe la recepción ${numVale}`);
  return recepcion;
}

export function obtenerTolva(nombre) {
  return datos().tolvas.find((t) => t.nombre === nombre) ?? null;
}

function exigirTolva(nombre) {
  const tolva = obtenerTolva(nombre);
  if (!tolva) throw new ErrorNegocio('TOLVA_DESCONOCIDA', `No existe la ${nombre}`);
  return tolva;
}

/** Kilos de una recepción que todavía no están en ninguna tolva. */
export function kgPendientesRecepcion(recepcion) {
  return recepcion.kgAceituna - recepcion.asignaciones.reduce((suma, a) => suma + a.kg, 0);
}

/**
 * REGN-001 / REST-002: una recepción solo va a una tolva vacía o con un lote
 * de la misma variedad, calidad y madurez, y nunca mezcla ecológico con API.
 */
export function esTolvaCompatible(tolva, recepcion) {
  if (tolva.estado === 'Llena') return false;
  if (tolva.estado === 'Vacía') return true;
  if (tolva.mezcla) return false;
  const ecologica = recepcion.tipoProduccion === 'ecologico';
  return tolva.variedad.toLowerCase() === ETIQUETAS[recepcion.variedad].toLowerCase()
    && tolva.calidad === recepcion.calidad
    && tolva.madurez === recepcion.madurez
    && tolva.ecologico === ecologica;
}

/** Recalcula el estado de una tolva a partir de sus kilos. */
function actualizarEstadoTolva(tolva) {
  if (tolva.kg <= 0) {
    Object.assign(tolva, { kg: 0, estado: 'Vacía', lote: '-', variedad: '—', ecologico: false, mezcla: false, comentarioMezcla: '' });
  } else if (tolva.kg >= tolva.capacidad) {
    tolva.estado = 'Llena';
  } else {
    tolva.estado = 'Parcialmente llena';
  }
}

// --- Agricultores (en el sistema real son socios de Cemawin, RQF-011) -------

export function siguienteCodigoAgricultor() {
  const max = Math.max(0, ...datos().agricultores.map((a) => parseInt(a.codigo.split('-')[1], 10) || 0));
  return `AGR-${String(max + 1).padStart(3, '0')}`;
}

/** Da de alta un agricultor (sin parcelas: se añaden con su primera recepción). */
export function crearAgricultor(nombre, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'registrarRecepcion');
  const limpio = String(nombre ?? '').trim();
  if (!limpio) throw new ErrorNegocio('DATO_NO_VALIDO', 'Introduzca el nombre del agricultor');
  if (datos().agricultores.some((a) => a.nombre.toLowerCase() === limpio.toLowerCase())) {
    throw new ErrorNegocio('AGRICULTOR_REPETIDO', 'Ese agricultor ya está registrado');
  }
  const agricultor = { codigo: siguienteCodigoAgricultor(), nombre: limpio, parcelas: [] };
  datos().agricultores.push(agricultor);
  confirmarCambios();
  return agricultor;
}

// --- Recepciones (MOCK-004; en el sistema real vienen de Cemawin, RQF-010) ---

const formatoVale = (n) => `VAL-2026-${String(n).padStart(3, '0')}`;

/** Número de vale que tendrá la próxima recepción. */
export function siguienteNumeroVale() {
  return formatoVale(datos().contadorVale);
}

/**
 * Comprueba los datos de una recepción y devuelve los campos que se guardan.
 * La parcela puede ser una del agricultor ({ parcela: índice }) o una nueva
 * ({ parcelaNueva: { poligono, numeroParcela, municipio } }), que se le añade.
 */
function interpretarRecepcion(formulario) {
  const d = datos();
  const agricultor = d.agricultores.find((a) => `${a.codigo} · ${a.nombre}` === formulario.agricultor);
  if (!agricultor) throw new ErrorNegocio('DATO_NO_VALIDO', 'Seleccione un agricultor');
  const fechaInicio = String(formulario.fechaInicio ?? '').replace('T', ' ');
  const fechaFin = formulario.fechaFin ? String(formulario.fechaFin).replace('T', ' ') : null;
  if (!fechaInicio) throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique cuándo empieza la descarga');
  if (fechaFin && fechaFin < fechaInicio) throw new ErrorNegocio('DATO_NO_VALIDO', 'La fecha de fin no puede ser anterior a la de inicio');
  const transportista = String(formulario.transportista ?? '').trim();
  const dni = String(formulario.dni ?? '').trim().toUpperCase();
  if (!transportista || !dni) throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique el transportista y su DNI');
  if (!(Number.isInteger(formulario.kgAceituna) && formulario.kgAceituna > 0)) throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique los kg de aceituna');
  if (!VARIEDADES.includes(formulario.variedad)) throw new ErrorNegocio('DATO_NO_VALIDO', 'Seleccione la variedad');
  if (!CALIDADES.includes(formulario.calidad)) throw new ErrorNegocio('DATO_NO_VALIDO', 'Seleccione la calidad');
  if (!MADUREZ.includes(formulario.madurez)) throw new ErrorNegocio('DATO_NO_VALIDO', 'Seleccione la madurez');
  // El tipo de producción (ecológico o API) solo se indica en la aceituna de vuelo
  const tipoProduccion = formulario.calidad === 'vuelo' ? formulario.tipoProduccion : null;
  if (formulario.calidad === 'vuelo' && !TIPOS_PRODUCCION.includes(tipoProduccion)) {
    throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique si la aceituna es ecológica o de producción integrada');
  }

  // Análisis: sin analizar → en laboratorio (fecha de envío) → analizada (rendimiento y acidez)
  const { fechaEnvioLaboratorio, rendimiento, acidez } = formulario.analisis ?? {};
  const hayResultado = rendimiento != null || acidez != null;
  if (hayResultado && !fechaEnvioLaboratorio) throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique primero la fecha de envío de la muestra al laboratorio');
  if ((rendimiento == null) !== (acidez == null)) throw new ErrorNegocio('DATO_NO_VALIDO', 'El laboratorio da rendimiento y acidez juntos: rellene los dos');

  let parcela;
  if (formulario.parcelaNueva) {
    const { poligono, numeroParcela, municipio } = formulario.parcelaNueva;
    if (!String(poligono ?? '').trim() || !Number.isInteger(numeroParcela) || !String(municipio ?? '').trim()) {
      throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique el polígono, la parcela y el municipio de la parcela nueva');
    }
    parcela = { poligono: String(poligono).trim(), numeroParcela, municipio: String(municipio).trim() };
  } else {
    parcela = agricultor.parcelas[formulario.parcela];
    if (!parcela) throw new ErrorNegocio('DATO_NO_VALIDO', 'Seleccione la parcela de procedencia');
  }

  return {
    agricultor,
    parcelaNueva: Boolean(formulario.parcelaNueva),
    campos: {
      agricultor: formulario.agricultor,
      poligono: parcela.poligono,
      numeroParcela: parcela.numeroParcela,
      municipio: parcela.municipio,
      transportista,
      dni,
      fechaInicio,
      fechaFin,
      kgAceituna: formulario.kgAceituna,
      variedad: formulario.variedad,
      calidad: formulario.calidad,
      tipoProduccion,
      madurez: formulario.madurez,
      analisis: (fechaEnvioLaboratorio || hayResultado)
        ? { fechaEnvioLaboratorio: fechaEnvioLaboratorio || null, rendimiento: rendimiento ?? null, acidez: acidez ?? null }
        : null,
    },
  };
}

function anyadirParcela(agricultor, campos) {
  const existe = agricultor.parcelas.some((p) => p.poligono === campos.poligono && p.numeroParcela === campos.numeroParcela && p.municipio === campos.municipio);
  if (!existe) agricultor.parcelas.push({ poligono: campos.poligono, numeroParcela: campos.numeroParcela, municipio: campos.municipio });
}

/** Registra una recepción de aceituna, pendiente de tolva. */
export function registrarRecepcion(formulario, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'registrarRecepcion');
  const { agricultor, parcelaNueva, campos } = interpretarRecepcion(formulario);
  const d = datos();
  if (parcelaNueva) anyadirParcela(agricultor, campos);
  const recepcion = { numVale: formatoVale(d.contadorVale++), ...campos, asignaciones: [] };
  d.recepciones.unshift(recepcion);
  confirmarCambios();
  return recepcion;
}

/**
 * Corrige una recepción. Si ya está descargada en alguna tolva, sus kilos,
 * variedad, calidad, tipo de producción y madurez no se pueden cambiar.
 */
export function actualizarRecepcion(numVale, formulario, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'registrarRecepcion');
  const recepcion = exigirRecepcion(numVale);
  const { agricultor, parcelaNueva, campos } = interpretarRecepcion(formulario);
  if (recepcion.asignaciones.length) {
    // El tipo de producción solo se indica en la aceituna de vuelo: en la de suelo se conserva el que tenga
    const cambia = (c) => campos[c] !== recepcion[c];
    if (['kgAceituna', 'variedad', 'calidad', 'madurez'].some(cambia) || (campos.calidad === 'vuelo' && cambia('tipoProduccion'))) {
      throw new ErrorNegocio('RECEPCION_EN_TOLVA', `${numVale} ya está descargada en tolva: los kg, la variedad, la calidad, la producción y la madurez no se pueden modificar`);
    }
    campos.tipoProduccion = recepcion.tipoProduccion;
  }
  if (parcelaNueva) anyadirParcela(agricultor, campos);
  Object.assign(recepcion, campos);
  confirmarCambios();
  return recepcion;
}

/** Elimina una recepción y descuenta de las tolvas los kilos que se habían descargado. */
export function eliminarRecepcion(numVale, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'registrarRecepcion');
  const d = datos();
  const recepcion = exigirRecepcion(numVale);
  for (const a of recepcion.asignaciones) {
    const tolva = obtenerTolva(a.tolva);
    const lote = d.lotesTolva.find((l) => l.codigo === a.lote);
    if (lote) lote.kgAceituna = Math.max(0, lote.kgAceituna - a.kg);
    if (tolva) {
      tolva.kg = Math.max(0, tolva.kg - a.kg);
      actualizarEstadoTolva(tolva);
    }
  }
  d.recepciones = d.recepciones.filter((r) => r !== recepcion);
  confirmarCambios();
  return recepcion;
}

/** Marca el final de la descarga de una recepción. */
export function finalizarDescarga(numVale, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'registrarRecepcion');
  const recepcion = exigirRecepcion(numVale);
  if (!recepcion.fechaFin) {
    recepcion.fechaFin = ahora();
    confirmarCambios();
  }
  return recepcion;
}

// --- OPSIS-004 a 006: planificar tolvas (CU-006) -----------------------------

/** OPSIS-004: tolvas del molino y recepciones que aún tienen kilos sin tolva. */
export function obtenerTolvasYRecepcionesSinAsignar() {
  const d = datos();
  return { tolvas: d.tolvas, recepciones: d.recepciones.filter((r) => kgPendientesRecepcion(r) > 0) };
}

/**
 * OPSIS-005: comprueba si una recepción puede ir a una tolva (REGN-001). No
 * guarda nada. Si no cabe entera, propone dividirla: devuelve los kilos que
 * caben y las tolvas compatibles para el resto.
 *
 * @returns {{ kg: number, restantes: number, loteNuevo: boolean, tolvasParaElResto: string[] }}
 */
export function validarAsignacionTolva(numVale, nombreTolva) {
  const recepcion = exigirRecepcion(numVale);
  const tolva = exigirTolva(nombreTolva);
  const pendientes = kgPendientesRecepcion(recepcion);
  if (pendientes <= 0) throw new ErrorNegocio('RECEPCION_ASIGNADA', `${numVale} ya está descargada entera`);
  if (!esTolvaCompatible(tolva, recepcion)) {
    throw new ErrorNegocio('TOLVA_INCOMPATIBLE', `${tolva.nombre} no es compatible (variedad, calidad, madurez o ecológico/API). Elija una vacía o compatible`);
  }
  const kg = Math.min(pendientes, tolva.capacidad - tolva.kg);
  const restantes = pendientes - kg;
  const tolvasParaElResto = restantes > 0
    ? datos().tolvas.filter((t) => t !== tolva && esTolvaCompatible(t, recepcion)).map((t) => t.nombre)
    : [];
  return { kg, restantes, loteNuevo: tolva.estado === 'Vacía', tolvasParaElResto };
}

/**
 * OPSIS-006: descarga en la tolva la parte de la recepción que cabe. Si la
 * tolva estaba vacía empieza un lote nuevo, el siguiente en su orden.
 */
export function ejecutarPlanificacionLote(numVale, nombreTolva, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'gestionarTolvas');
  const { kg, restantes, tolvasParaElResto } = validarAsignacionTolva(numVale, nombreTolva);
  const d = datos();
  const recepcion = exigirRecepcion(numVale);
  const tolva = exigirTolva(nombreTolva);
  const fecha = ahora();

  if (tolva.estado === 'Vacía') {
    const lote = {
      codigo: `LT-${String(d.contadorLoteTolva++).padStart(3, '0')}`,
      tolva: tolva.nombre,
      orden: d.lotesTolva.filter((l) => l.tolva === tolva.nombre).length + 1,
      inicioLlenado: fecha,
      finLlenado: null,
      kgAceituna: 0,
      ecologico: recepcion.tipoProduccion === 'ecologico',
      observaciones: '',
    };
    d.lotesTolva.push(lote);
    Object.assign(tolva, {
      lote: lote.codigo,
      variedad: ETIQUETAS[recepcion.variedad],
      calidad: recepcion.calidad,
      madurez: recepcion.madurez,
      ecologico: lote.ecologico,
    });
  }

  const lote = d.lotesTolva.find((l) => l.codigo === tolva.lote);
  lote.kgAceituna += kg;
  lote.finLlenado = fecha;
  tolva.kg += kg;
  actualizarEstadoTolva(tolva);
  recepcion.asignaciones.push({ tolva: tolva.nombre, lote: lote.codigo, kg });
  confirmarCambios();
  return { lote: lote.codigo, kg, restantes, tolvasParaElResto };
}

// --- OPSIS-007 a 010: vaciado de tolvas (CU-007) ----------------------------

/**
 * OPSIS-007: tolvas con aceituna, en orden de molienda (REGN-002): primero la
 * que lleva más tiempo esperando, según el inicio del llenado de su lote.
 */
export function obtenerTolvasConAceitunaPlanificada() {
  const d = datos();
  return d.tolvas
    .filter((t) => t.kg > 0)
    .map((t) => ({ tolva: t, desde: d.lotesTolva.find((l) => l.codigo === t.lote)?.inicioLlenado ?? '' }))
    .sort((a, b) => a.desde.localeCompare(b.desde))
    .map((item, i) => ({ ...item, ordenMolienda: i + 1 }));
}

/** Proceso de una línea que aún no ha empezado: un vaciado nuevo se le añade. */
export function procesoPendienteDeLinea(linea) {
  return datos().procesos.find((p) => p.linea === linea && !p.fechaInicio && !p.fechaFin) ?? null;
}

/**
 * OPSIS-008: estado de las líneas para un vaciado. Con REGN-007 aplicada por
 * fase todas admiten aceituna: si la molienda está ocupada, el proceso nuevo
 * empieza cuando quede libre.
 */
export function obtenerLineasMolturacionLibres() {
  return datos().lineas.map((linea) => {
    const moliendo = datos().procesos.find((p) => p.linea === linea.codigo && !p.fechaFin
      && getFase(p, 'molienda').fechaInicio && !getFase(p, 'molienda').fechaFin);
    return { linea, procesoPendiente: procesoPendienteDeLinea(linea.codigo), procesoEnMolienda: moliendo ?? null };
  });
}

function siguienteTurno(linea) {
  const turnos = datos().procesos.filter((p) => p.linea === linea).map((p) => p.turno);
  return turnos.length ? Math.max(...turnos) + 1 : 1;
}

function crearProceso(linea) {
  const d = datos();
  const proceso = {
    codigo: `PROC-${String(d.contadorProceso++).padStart(3, '0')}`,
    linea,
    turno: siguienteTurno(linea),
    fechaInicio: null,
    fechaFin: null,
    vaciados: [],
    fases: FASES_PROCESO.map((f) => ({ id: f.id, tipo: f.tipo, producto: f.producto, fechaInicio: null, fechaFin: null, parametros: [] })),
    alperujoOmitido: false,
    lotesAceite: [],
    lotesAlperujo: [],
  };
  d.procesos.unshift(proceso);
  return proceso;
}

/**
 * OPSIS-009: resumen de un vaciado para validarlo. No guarda nada.
 *
 * @param {string} nombreTolva tolva que se vacía
 * @param {{ linea: string, kg: number }[]} repartos kilos que van a cada línea
 * @returns {{ tolva, lote, total, repartos: { linea, kg, procesoExistente }[], primeraEnOrden }}
 */
export function prepararResumenVaciado(nombreTolva, repartos) {
  const tolva = exigirTolva(nombreTolva);
  if (tolva.kg <= 0) throw new ErrorNegocio('TOLVA_VACIA', `${tolva.nombre} está vacía`);
  if (!repartos?.length) throw new ErrorNegocio('DATO_NO_VALIDO', 'Seleccione la línea de destino');
  if (repartos.some((r) => !(Number.isInteger(r.kg) && r.kg > 0))) throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique los kg que van a cada línea');
  if (repartos.some((r) => !datos().lineas.some((l) => l.codigo === r.linea))) throw new ErrorNegocio('DATO_NO_VALIDO', 'Línea de molturación no válida');
  const total = repartos.reduce((suma, r) => suma + r.kg, 0);
  if (total > tolva.kg) throw new ErrorNegocio('KG_INSUFICIENTES', `${tolva.nombre} solo contiene ${kilos(tolva.kg)}`);
  const [primera] = obtenerTolvasConAceitunaPlanificada();
  return {
    tolva,
    lote: tolva.lote,
    total,
    repartos: repartos.map((r) => ({ ...r, procesoExistente: procesoPendienteDeLinea(r.linea)?.codigo ?? null })),
    primeraEnOrden: primera && primera.tolva !== tolva ? { tolva: primera.tolva.nombre, lote: primera.tolva.lote, desde: primera.desde } : null,
  };
}

/**
 * OPSIS-010: registra el vaciado de una tolva en una o dos líneas. Cada línea
 * recibe la aceituna en su proceso aún sin empezar o en uno nuevo (REGN-007
 * por fase). Respeta el orden de molienda (REGN-002): si hay otra tolva antes,
 * solo se vacía esta si se confirma saltar el orden, y queda anotado.
 *
 * @param {string} nombreTolva tolva que se vacía
 * @param {{ linea: string, kg: number }[]} repartos kilos que van a cada línea
 * @param {{ fechaInicio: string, fechaFin: string, saltarOrden?: boolean }} opciones
 * @returns {{ procesos: string[], total: number }}
 */
export function ejecutarVaciadoYCrearProceso(nombreTolva, repartos, { fechaInicio, fechaFin, saltarOrden = false }, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'gestionarTolvas');
  const resumen = prepararResumenVaciado(nombreTolva, repartos);
  const inicio = String(fechaInicio ?? '').replace('T', ' ');
  const fin = String(fechaFin ?? '').replace('T', ' ');
  if (!inicio || !fin) throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique el inicio y el fin del vaciado');
  if (fin < inicio) throw new ErrorNegocio('DATO_NO_VALIDO', 'La fecha de fin no puede ser anterior a la de inicio');
  if (resumen.primeraEnOrden && !saltarOrden) {
    const { tolva, lote, desde } = resumen.primeraEnOrden;
    throw new ErrorNegocio(
      'ORDEN_MOLIENDA',
      `Según el orden de molienda (REGN-002) va antes la ${tolva} (lote ${lote}), con aceituna desde el ${formatoFecha(desde)}`,
      { primeraEnOrden: resumen.primeraEnOrden },
    );
  }

  const tolva = resumen.tolva;
  const procesos = resumen.repartos.map(({ linea, kg }) => {
    const proceso = procesoPendienteDeLinea(linea) ?? crearProceso(linea);
    proceso.vaciados.push({
      tolva: tolva.nombre,
      lote: tolva.lote,
      kg,
      fechaInicio: inicio,
      fechaFin: fin,
      ...(resumen.primeraEnOrden ? { fueraDeOrden: true } : {}),
    });
    return proceso.codigo;
  });
  tolva.kg -= resumen.total;
  actualizarEstadoTolva(tolva);
  confirmarCambios();
  return { procesos, total: resumen.total };
}

// ===========================================================================
// IBodega (CU-004 y CU-005)
// ===========================================================================

function exigirDeposito(codigo) {
  const deposito = datos().depositos.find((d) => d.codigo === codigo);
  if (!deposito) throw new ErrorNegocio('DEPOSITO_DESCONOCIDO', `No existe el depósito ${codigo}`);
  return deposito;
}

/** Un depósito que se queda sin aceite pierde sus lotes y su mezcla. */
function vaciarSiNoQuedaAceite(deposito) {
  if (deposito.ocupacion === 0) {
    deposito.lotes = [];
    deposito.esMezcla = false;
    deposito.comentariosMezcla = '';
  }
}

/** OPSIS-011: depósitos con su capacidad, ocupación, tipo de aceite y producción. */
export function obtenerDepositos() {
  return datos().depositos;
}

/**
 * OPSIS-012: comprueba un trasvase (REGN-009, REST-011) sin guardar nada:
 * origen y destino distintos, aceite suficiente en el origen, sitio en el
 * destino y sin mezclar ecológico con API. Devuelve cómo quedarían los dos.
 */
export function validarTrasvase(codigoOrigen, codigoDestino, cantidad) {
  const origen = exigirDeposito(codigoOrigen);
  const destino = exigirDeposito(codigoDestino);
  if (origen === destino) throw new ErrorNegocio('MISMO_DEPOSITO', 'Seleccione un depósito destino diferente al origen');
  if (!(Number.isInteger(cantidad) && cantidad > 0)) throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique los litros que se trasvasan');
  if (cantidad > origen.ocupacion) {
    throw new ErrorNegocio('SALDO_INSUFICIENTE', `${origen.codigo} solo tiene ${litros(origen.ocupacion)}`, { maximo: origen.ocupacion });
  }
  if (destino.ocupacion + cantidad > destino.capacidad) {
    throw new ErrorNegocio('SIN_SITIO', `En ${destino.codigo} solo caben ${litros(destino.capacidad - destino.ocupacion)} más`, { libre: destino.capacidad - destino.ocupacion });
  }
  if (destino.ocupacion > 0 && destino.ecologico !== origen.ecologico) {
    throw new ErrorNegocio('MEZCLA_ECO_API', `No se puede: ${origen.codigo} es ${origen.ecologico ? 'ecológico' : 'API'} y ${destino.codigo} es ${destino.ecologico ? 'ecológico' : 'API'}`);
  }
  return {
    origen: { codigo: origen.codigo, antes: origen.ocupacion, despues: origen.ocupacion - cantidad, capacidad: origen.capacidad },
    destino: { codigo: destino.codigo, antes: destino.ocupacion, despues: destino.ocupacion + cantidad, capacidad: destino.capacidad },
  };
}

/**
 * OPSIS-013: registra un trasvase con la fecha y hora actuales, crea el lote
 * de aceite en el destino y actualiza la ocupación de los dos (RQF-002).
 *
 * @param {string|null} comentariosMezcla si se mezclan aceites distintos, su descripción
 */
export function ejecutarTrasvase(codigoOrigen, codigoDestino, cantidad, comentariosMezcla, nombreUsuario) {
  const usuario = exigirPermiso(nombreUsuario, 'gestionarBodega');
  validarTrasvase(codigoOrigen, codigoDestino, cantidad);
  const d = datos();
  const origen = exigirDeposito(codigoOrigen);
  const destino = exigirDeposito(codigoDestino);
  const comentario = String(comentariosMezcla ?? '').trim();
  const lote = `LA-2026-${String(d.contadorLoteAceite++).padStart(3, '0')}`;
  const fecha = ahora();

  if (destino.ocupacion === 0) destino.ecologico = origen.ecologico;
  origen.ocupacion -= cantidad;
  destino.ocupacion += cantidad;
  destino.lotes.push(`Lote ${lote} (trasvase desde ${origen.codigo})`);
  if (comentario) {
    destino.esMezcla = true;
    destino.comentariosMezcla = destino.comentariosMezcla ? `${destino.comentariosMezcla}; ${comentario}` : comentario;
  }
  vaciarSiNoQuedaAceite(origen);
  const trasvase = { fechaHora: fecha, cantidad, origen: origen.codigo, destino: destino.codigo, loteAceite: lote, usuario: usuario.nombreCompleto };
  d.trasvases.unshift(trasvase);
  destino.trasvasesRecibidos = destino.trasvasesRecibidos || [];
  destino.trasvasesRecibidos.push({ desde: origen.codigo, litros: cantidad, fecha, lote, comentario });
  confirmarCambios();
  return trasvase;
}

/** Consulta a la Intranet de Oleoestepa la caracterización de un depósito por su QR (RQF-014). */
export function consultarCaracterizacionDeposito(codigoDeposito) {
  const deposito = exigirDeposito(codigoDeposito);
  return obtenerCaracterizacionYAnaliticas(deposito.codigoQR);
}

export function obtenerExpedicion(codigo) {
  return datos().expediciones.find((e) => e.code === codigo) ?? null;
}

function exigirExpedicion(codigo) {
  const expedicion = obtenerExpedicion(codigo);
  if (!expedicion) throw new ErrorNegocio('EXPEDICION_DESCONOCIDA', `No existe la expedición ${codigo}`);
  return expedicion;
}

/** Código que tendrá la próxima expedición. */
export function siguienteCodigoExpedicion() {
  const max = Math.max(1, ...datos().expediciones.map((e) => parseInt(e.code.split('-')[2], 10) || 0));
  return `EXP-2026-${String(max + 1).padStart(2, '0')}`;
}

/** Litros totales de una expedición (atributo derivado de sus extracciones). */
export function cantidadTotalExpedicion(expedicion) {
  return expedicion.extracciones.reduce((suma, x) => suma + x.cantidad, 0);
}

/** REGN-006: ningún depósito puede dar más aceite del que tiene. */
function comprobarSaldo(extracciones, mensaje) {
  for (const x of extracciones) {
    const deposito = exigirDeposito(x.deposito);
    if (x.cantidad > deposito.ocupacion) {
      throw new ErrorNegocio('SALDO_INSUFICIENTE', mensaje(deposito, x), { deposito: deposito.codigo, maximo: deposito.ocupacion });
    }
  }
}

/**
 * OPSIS-014: comprueba los datos de una expedición y la registra en estado
 * pendiente de firma. Cada salida queda asociada a sus depósitos de origen y
 * a la cantidad de cada uno (REGN-005), sin superar el aceite disponible
 * (REGN-006). Si se indica el código de una expedición pendiente, la corrige.
 *
 * @param {{ transportista: string, dni: string, matricula: string }} datosTransporte
 * @param {{ deposito: string, cantidad: number }[]} extracciones
 * @param {{ codigo?: string }} [opciones]
 */
export function procesarDatosExpedicion(datosTransporte, extracciones, { codigo = null } = {}, nombreUsuario) {
  const usuario = exigirPermiso(nombreUsuario, 'gestionarBodega');
  const transportista = String(datosTransporte.transportista ?? '').trim();
  const dni = String(datosTransporte.dni ?? '').trim().toUpperCase();
  const matricula = String(datosTransporte.matricula ?? '').trim().toUpperCase();
  if (!transportista || !dni || !matricula) throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique el transportista, su DNI y la matrícula de la cisterna');
  if (!extracciones?.length) throw new ErrorNegocio('DATO_NO_VALIDO', 'La expedición debe salir de al menos un depósito');
  const vistos = new Set();
  for (const x of extracciones) {
    if (vistos.has(x.deposito)) throw new ErrorNegocio('DEPOSITO_REPETIDO', `${x.deposito} está repetido: ponga sus litros en una sola fila`);
    vistos.add(x.deposito);
    if (!(Number.isInteger(x.cantidad) && x.cantidad > 0)) throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique los litros que salen de cada depósito');
  }
  comprobarSaldo(extracciones, (dep) => `${dep.codigo} solo tiene ${litros(dep.ocupacion)}`);

  const datosExpedicion = { transportista, dni, matricula, extracciones: extracciones.map((x) => ({ deposito: x.deposito, cantidad: x.cantidad })) };
  const existente = codigo ? exigirExpedicion(codigo) : null;
  if (existente) {
    if (existente.estado !== 'Pendiente') throw new ErrorNegocio('EXPEDICION_NO_PENDIENTE', `${existente.code} ya está ${existente.estado.toLowerCase()}`);
    Object.assign(existente, datosExpedicion);
    confirmarCambios();
    return existente;
  }
  const expedicion = {
    code: siguienteCodigoExpedicion(),
    ...datosExpedicion,
    registradaPor: usuario.nombreCompleto,
    estado: 'Pendiente',
    fechaEnvio: null,
    firma: null,
    documento: null,
  };
  datos().expediciones.unshift(expedicion);
  confirmarCambios();
  return expedicion;
}

/**
 * OPSIS-015: registra la firma del transportista y genera el albarán digital.
 * En el prototipo validado el aceite se descuenta de los depósitos al
 * confirmar la salida (OPSIS-016), no al firmar.
 *
 * @param {string} firmaTactil imagen de la firma (data URL)
 */
export function firmarYGenerarAlbaran(codigo, firmaTactil, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'gestionarBodega');
  const expedicion = exigirExpedicion(codigo);
  if (expedicion.estado !== 'Pendiente') throw new ErrorNegocio('EXPEDICION_NO_PENDIENTE', `${expedicion.code} ya está ${expedicion.estado.toLowerCase()}`);
  if (!firmaTactil) throw new ErrorNegocio('FALTA_FIRMA', 'Falta la firma del transportista');
  expedicion.estado = 'Firmada';
  expedicion.firma = firmaTactil;
  expedicion.documento = { numero: expedicion.code.replace('EXP', 'DOC'), fechaGeneracion: ahora() };
  confirmarCambios();
  return expedicion;
}

/**
 * OPSIS-016: la cisterna sale de la almazara. Comprueba que los depósitos
 * siguen teniendo el aceite (REGN-006), lo descuenta de su ocupación
 * (RQF-002) y la expedición pasa a enviada con su fecha de envío.
 */
export function confirmarSalidaExpedicion(codigo, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'gestionarBodega');
  const expedicion = exigirExpedicion(codigo);
  if (expedicion.estado !== 'Firmada') throw new ErrorNegocio('EXPEDICION_SIN_FIRMAR', 'La expedición tiene que estar firmada antes de enviarla');
  comprobarSaldo(expedicion.extracciones, (dep, x) => `${dep.codigo} ya no tiene ${litros(x.cantidad)}`);
  for (const x of expedicion.extracciones) {
    const deposito = exigirDeposito(x.deposito);
    deposito.ocupacion -= x.cantidad;
    vaciarSiNoQuedaAceite(deposito);
  }
  expedicion.estado = 'Enviada';
  expedicion.fechaEnvio = ahora();
  confirmarCambios();
  return expedicion;
}
