/**
 * Registro y seguimiento de la producción (DAS 2.2, subsistema 1).
 *
 * Interfaz IParametrosProceso (CU-001): validarLoteActivo, prevalidarParametros
 * y guardarParametros (OPSIS-001 a OPSIS-003), más las acciones del proceso de
 * molturación que hace el operario en la tablet: empezar y terminar fases,
 * almacenar el aceite y el alperujo y finalizar el proceso.
 *
 * Reglas: REGN-004 / REST-008 (temperatura de la masa ≤ 27 ºC), REGN-007
 * interpretada como «un proceso por fase» en cada línea (decisión del autor),
 * REGN-008 / REST-005 (lotes de aceite tras la decantación y de alperujo tras
 * su centrifugado) y RQF-002 (ocupación de los depósitos).
 */
import { ETIQUETAS } from '../dominio/etiquetas.js';
import { ErrorNegocio } from '../errores.js';
import { consultarProcesoActivo, nombreLinea } from '../integracion/pasarelaERP.js';
import { generarIncidenciaAutomatica } from './gestionIncidencias.js';
import { ahora, confirmarCambios, datos } from './nucleo.js';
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
