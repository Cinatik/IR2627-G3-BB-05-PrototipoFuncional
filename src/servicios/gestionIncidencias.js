/**
 * Gestión de incidencias (DAS 2.2, subsistema 2). Interfaz IIncidencias:
 * OPSIS-017 a OPSIS-020.
 *
 * Reglas:
 * - REGN-010 / REST-012: una incidencia está resuelta cuando tiene fecha y
 *   hora de resolución. La manual puede registrarse ya resuelta; la
 *   automática se registra siempre abierta. Un recurso (tolva, línea o
 *   depósito) solo puede tener una incidencia abierta a la vez.
 * - REGN-011 / REST-013: cada incidencia genera una alerta para cada usuario
 *   activo y, siempre, para el gerente.
 */
import { ErrorNegocio } from '../errores.js';
import { consultarProceso, consultarRecursosPlanta, nombreLinea } from '../integracion/pasarelaERP.js';
import { ahora, confirmarCambios, datos, formatoFecha } from './nucleo.js';
import { exigirPermiso } from './usuarios.js';

export const TIPOS_INCIDENCIA = Object.freeze(['Avería', 'Parada de motor', 'Derrame', 'Rotura', 'Limpieza de imanes', 'Otro']);
export const ZONAS = Object.freeze(['Recepción', 'Tolva', 'Molturación', 'Depósito', 'Expedición']);
export const GRAVEDADES = Object.freeze(['baja', 'media', 'critica']);

/** Clases de recurso que admite cada zona (como máximo un recurso, coherente con la zona). */
const RECURSOS_DE_ZONA = Object.freeze({
  Tolva: ['tolva'],
  'Molturación': ['proceso', 'linea'],
  'Depósito': ['deposito'],
});

const NOMBRE_CAMPO = { tipo: 'tipo de incidencia', zona: 'zona afectada', gravedad: 'gravedad', recurso: 'recurso afectado', descripcion: 'comentarios' };

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

/** Incidencia por su código, o null. */
export function obtenerIncidencia(id) {
  return datos().incidencias.find((i) => i.id === id) ?? null;
}

/**
 * Recurso al que afecta una incidencia, como clave comparable: la tolva, la
 * línea (también cuando se indica un proceso de esa línea) o el depósito.
 */
export function claveRecurso(incidencia) {
  if (incidencia.tolva) return `tolva:${incidencia.tolva}`;
  if (incidencia.linea) return `linea:${incidencia.linea}`;
  if (incidencia.deposito) return `deposito:${incidencia.deposito}`;
  return null;
}

/** Texto del recurso para los mensajes: «Tolva 2», «Línea 1», «DEP-01». */
export function textoRecurso(incidencia) {
  if (incidencia.tolva) return incidencia.tolva;
  if (incidencia.linea) return nombreLinea(incidencia.linea);
  if (incidencia.deposito) return incidencia.deposito;
  return incidencia.zona;
}

/** Incidencias abiertas de un recurso, de la más reciente a la más antigua. */
export function incidenciasAbiertasDelRecurso(clave) {
  if (!clave) return [];
  return datos().incidencias.filter((i) => !i.fechaHoraResolucion && claveRecurso(i) === clave);
}

/** Alertas de un usuario. */
export function alertasDeUsuario(nombreUsuario) {
  return datos().alertas.filter((a) => a.destinatario === nombreUsuario);
}

// ---------------------------------------------------------------------------
// OPSIS-017 obtenerDatosFormularioIncidencia
// ---------------------------------------------------------------------------

/** Tipos, zonas, gravedades y los recursos de la planta que se pueden elegir en cada zona. */
export function obtenerDatosFormularioIncidencia() {
  const { tolvas, lineas, depositos, procesosEnCurso } = consultarRecursosPlanta();
  return {
    tipos: [...TIPOS_INCIDENCIA],
    zonas: [...ZONAS],
    gravedades: [...GRAVEDADES],
    recursosPorZona: {
      'Recepción': [],
      Tolva: tolvas.map((t) => ({ valor: `tolva:${t.nombre}`, texto: t.nombre })),
      'Molturación': [
        ...procesosEnCurso.map((p) => ({ valor: `proceso:${p.codigo}`, texto: `${p.codigo} · ${nombreLinea(p.linea)} (en curso)` })),
        ...lineas.map((l) => ({ valor: `linea:${l.codigo}`, texto: `${l.nombre} (sin proceso concreto)` })),
      ],
      'Depósito': depositos.map((d) => ({ valor: `deposito:${d.codigo}`, texto: `${d.codigo} · ${d.zona}` })),
      'Expedición': [],
    },
  };
}

// ---------------------------------------------------------------------------
// Validación de los datos del formulario
// ---------------------------------------------------------------------------

/** Comprueba los datos de una incidencia manual y devuelve sus campos ya interpretados. */
function interpretarFormulario(formulario) {
  const tipo = String(formulario.tipo ?? '').trim();
  const zona = String(formulario.zona ?? '').trim();
  const gravedad = String(formulario.gravedad ?? '').trim();
  const descripcion = String(formulario.descripcion ?? '').trim();
  const recurso = String(formulario.recurso ?? '').trim();
  const clasesZona = RECURSOS_DE_ZONA[zona] ?? [];

  const faltan = [];
  if (!tipo) faltan.push('tipo');
  if (!zona) faltan.push('zona');
  if (!gravedad) faltan.push('gravedad');
  if (clasesZona.length && !recurso) faltan.push('recurso');
  if (!descripcion) faltan.push('descripcion');
  if (faltan.length) {
    throw new ErrorNegocio(
      'CAMPOS_OBLIGATORIOS',
      `Complete los campos obligatorios: ${faltan.map((c) => NOMBRE_CAMPO[c]).join(', ')}`,
      { campos: faltan },
    );
  }
  if (!TIPOS_INCIDENCIA.includes(tipo)) throw new ErrorNegocio('DATO_NO_VALIDO', `Tipo de incidencia no válido: ${tipo}`, { campos: ['tipo'] });
  if (!ZONAS.includes(zona)) throw new ErrorNegocio('DATO_NO_VALIDO', `Zona no válida: ${zona}`, { campos: ['zona'] });
  if (!GRAVEDADES.includes(gravedad)) throw new ErrorNegocio('DATO_NO_VALIDO', `Gravedad no válida: ${gravedad}`, { campos: ['gravedad'] });

  // Como máximo un recurso afectado, coherente con la zona (REST-012)
  const recursoIncidencia = {};
  if (clasesZona.length) {
    const separador = recurso.indexOf(':');
    const clase = recurso.slice(0, separador);
    const valor = recurso.slice(separador + 1);
    if (separador < 1 || !clasesZona.includes(clase) || !existeRecurso(clase, valor)) {
      throw new ErrorNegocio('DATO_NO_VALIDO', `El recurso elegido no corresponde a la zona ${zona}`, { campos: ['recurso'] });
    }
    recursoIncidencia[clase] = valor;
    if (clase === 'proceso') recursoIncidencia.linea = consultarProceso(valor).linea;
  }

  return { tipo, zona, gravedad, descripcion, resuelta: Boolean(formulario.resuelta), recursoIncidencia };
}

function existeRecurso(clase, valor) {
  const d = datos();
  if (clase === 'tolva') return d.tolvas.some((t) => t.nombre === valor);
  if (clase === 'linea') return d.lineas.some((l) => l.codigo === valor);
  if (clase === 'deposito') return d.depositos.some((dep) => dep.codigo === valor);
  if (clase === 'proceso') {
    const proceso = consultarProceso(valor);
    return Boolean(proceso && !proceso.fechaFin);
  }
  return false;
}

function siguienteIdIncidencia() {
  const max = Math.max(100, ...datos().incidencias.map((i) => parseInt(i.id.split('-')[1], 10) || 0));
  return `INC-${max + 1}`;
}

// ---------------------------------------------------------------------------
// OPSIS-018 prepararResumenIncidencia
// ---------------------------------------------------------------------------

/**
 * Prepara el resumen de una incidencia manual antes de registrarla: le pone la
 * fecha y hora actuales y comprueba si el recurso ya tiene alguna incidencia
 * abierta (REGN-010). No guarda nada.
 *
 * @returns {{ incidencia: object, incidenciasAbiertas: object[] }}
 */
export function prepararResumenIncidencia(formulario, nombreUsuario) {
  const usuario = exigirPermiso(nombreUsuario, 'registrarIncidencia');
  const campos = interpretarFormulario(formulario);
  const fecha = ahora();
  const incidencia = {
    tipo: campos.tipo,
    zona: campos.zona,
    origen: 'Manual',
    fechaHoraIncidencia: fecha,
    // La manual se puede registrar ya resuelta, salvo que dure varios días
    fechaHoraResolucion: campos.resuelta ? fecha : null,
    autor: usuario.nombreCompleto,
    autorUsuario: usuario.nombreUsuario,
    ...campos.recursoIncidencia,
    descripcion: campos.descripcion,
  };
  return {
    incidencia,
    gravedad: campos.gravedad,
    incidenciasAbiertas: incidenciasAbiertasDelRecurso(claveRecurso(incidencia)),
  };
}

// ---------------------------------------------------------------------------
// OPSIS-019 registrarIncidencia
// ---------------------------------------------------------------------------

/**
 * Registra una incidencia manual y genera sus alertas.
 *
 * Si el recurso ya tiene incidencias abiertas, no la registra (REGN-010),
 * salvo que se pida cerrarlas antes con cerrarAbiertas. Para añadir la
 * información a la incidencia abierta, usa actualizarIncidencia.
 *
 * @param {object} formulario tipo, zona, recurso, gravedad, descripcion y resuelta
 * @param {string|null} fechaHoraIncidencia momento de la incidencia (al sincronizar
 *   un registro hecho sin conexión, el de entonces); si es null, ahora
 * @param {string} nombreUsuario usuario que la registra
 */
export function registrarIncidencia(formulario, fechaHoraIncidencia, nombreUsuario, { cerrarAbiertas = false } = {}) {
  const { incidencia, gravedad, incidenciasAbiertas } = prepararResumenIncidencia(formulario, nombreUsuario);
  if (incidenciasAbiertas.length && !cerrarAbiertas) {
    const abierta = incidenciasAbiertas[0];
    throw new ErrorNegocio(
      'RECURSO_CON_INCIDENCIA_ABIERTA',
      `${textoRecurso(incidencia)} ya tiene abierta la incidencia ${abierta.id}: actualícela o ciérrela antes de registrar otra`,
      { incidenciasAbiertas },
    );
  }

  const cerradas = [];
  for (const abierta of incidenciasAbiertas) {
    abierta.fechaHoraResolucion = ahora();
    cerradas.push(abierta.id);
  }

  if (fechaHoraIncidencia) {
    incidencia.fechaHoraIncidencia = fechaHoraIncidencia;
    if (incidencia.fechaHoraResolucion) incidencia.fechaHoraResolucion = fechaHoraIncidencia;
  }
  incidencia.id = siguienteIdIncidencia();
  datos().incidencias.unshift(incidencia);
  const alertas = generarAlertas(incidencia, gravedad, `Incidencia: ${incidencia.tipo} en ${incidencia.zona}`, incidencia.descripcion);
  confirmarCambios();
  return { incidencia, alertas, cerradas };
}

/**
 * Añade los datos nuevos a una incidencia que sigue abierta, en lugar de abrir
 * otra para el mismo recurso (REGN-010), y avisa con nuevas alertas.
 */
export function actualizarIncidencia(id, formulario, nombreUsuario) {
  const usuario = exigirPermiso(nombreUsuario, 'registrarIncidencia');
  const incidencia = obtenerIncidencia(id);
  if (!incidencia) throw new ErrorNegocio('INCIDENCIA_DESCONOCIDA', `No existe la incidencia ${id}`);
  if (incidencia.fechaHoraResolucion) throw new ErrorNegocio('INCIDENCIA_RESUELTA', `La incidencia ${id} ya está resuelta`);
  const campos = interpretarFormulario(formulario);

  const fecha = ahora();
  const tipo = campos.tipo !== incidencia.tipo ? ` · ${campos.tipo}` : '';
  incidencia.descripcion = `${incidencia.descripcion} — Actualización ${formatoFecha(fecha)} (${usuario.nombreCompleto})${tipo}: ${campos.descripcion}`;
  if (campos.resuelta) incidencia.fechaHoraResolucion = fecha;

  const alertas = generarAlertas(incidencia, campos.gravedad, `Incidencia actualizada: ${incidencia.tipo} en ${incidencia.zona}`, campos.descripcion);
  confirmarCambios();
  return { incidencia, alertas };
}

/** Marca una incidencia como resuelta. Una incidencia resuelta no se vuelve a abrir. */
export function cerrarIncidencia(id, nombreUsuario) {
  exigirPermiso(nombreUsuario, 'registrarIncidencia');
  const incidencia = obtenerIncidencia(id);
  if (!incidencia) throw new ErrorNegocio('INCIDENCIA_DESCONOCIDA', `No existe la incidencia ${id}`);
  if (!incidencia.fechaHoraResolucion) {
    incidencia.fechaHoraResolucion = ahora();
    confirmarCambios();
  }
  return incidencia;
}

// ---------------------------------------------------------------------------
// OPSIS-020 generarIncidenciaAutomatica
// ---------------------------------------------------------------------------

/**
 * Registra una incidencia automática por una desviación crítica del proceso
 * (por ejemplo, temperatura de la masa > 27 ºC, REGN-004) y genera alertas
 * críticas. Se registra abierta, sin autor ni fecha de resolución (REGN-010).
 *
 * Si la misma desviación ya tiene una incidencia abierta en ese proceso, no
 * abre otra: le añade la nueva lectura y vuelve a avisar.
 *
 * @param {string} linea línea de molturación
 * @param {string} lote lote o lotes afectados
 * @param {string} motivo descripción breve, por ejemplo «Temperatura de la masa 28 ºC (> 27 ºC)»
 */
export function generarIncidenciaAutomatica(linea, lote, motivo, { proceso = null, tipo = 'Temperatura excedida', descripcion = null } = {}) {
  const fecha = ahora();
  const existente = datos().incidencias.find(
    (i) => !i.fechaHoraResolucion && i.origen === 'Automática' && i.tipo === tipo
      && i.linea === linea && (i.proceso ?? null) === proceso,
  );
  if (existente) {
    existente.descripcion = `${existente.descripcion} — Nueva lectura ${formatoFecha(fecha)}: ${motivo}`;
    generarAlertas(existente, 'critica', motivo, existente.descripcion, fecha);
    confirmarCambios();
    return existente;
  }

  const incidencia = {
    id: siguienteIdIncidencia(),
    tipo,
    zona: 'Molturación',
    origen: 'Automática',
    linea,
    ...(proceso ? { proceso } : {}),
    lote,
    fechaHoraIncidencia: fecha,
    fechaHoraResolucion: null,
    autor: null,
    descripcion: descripcion ?? motivo,
  };
  datos().incidencias.unshift(incidencia);
  generarAlertas(incidencia, 'critica', motivo, incidencia.descripcion, fecha);
  confirmarCambios();
  return incidencia;
}

// ---------------------------------------------------------------------------
// Alertas (REGN-011)
// ---------------------------------------------------------------------------

/** Usuarios que reciben las alertas: los activos y, siempre, el gerente. */
export function destinatariosAlertas() {
  return datos().staffUsers.filter((u) => u.activo || u.rol === 'gerente');
}

/** Crea una alerta de la incidencia para cada destinatario. Devuelve las alertas creadas. */
export function generarAlertas(incidencia, gravedad, titulo, detalle, fechaHora = ahora()) {
  const d = datos();
  return destinatariosAlertas().map((usuario) => {
    const alerta = {
      id: d.contadorAlerta++,
      incidencia: incidencia.id,
      destinatario: usuario.nombreUsuario,
      fechaHora,
      gravedad,
      title: titulo,
      detail: detalle,
    };
    d.alertas.unshift(alerta);
    return alerta;
  });
}

/** Elimina una alerta de un usuario (la incidencia se queda). */
export function eliminarAlerta(id, nombreUsuario) {
  const d = datos();
  const antes = d.alertas.length;
  d.alertas = d.alertas.filter((a) => !(a.id === id && a.destinatario === nombreUsuario));
  if (d.alertas.length !== antes) confirmarCambios();
  return d.alertas.length !== antes;
}
