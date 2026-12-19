/**
 * Consulta e informes de trazabilidad (DAS 2.2, subsistema 3). Interfaz
 * ITrazabilidad: validarCodigo, obtenerTrazabilidad y generarInforme
 * (OPSIS-021 a OPSIS-023). Solo consulta información: no la modifica, salvo
 * el registro de informes generados.
 *
 * Reúne, para un depósito o un lote, lo que viene del ERP (procedencia de la
 * aceituna y recepciones) y lo que registra el propio sistema (procesos con
 * sus parámetros, incidencias y trasvases). Si el ERP no responde, devuelve
 * solo los datos propios con un aviso (excepción 4 de CU-003).
 */
import { ETIQUETAS } from '../dominio/etiquetas.js';
import { ErrorIntegracion, ErrorNegocio } from '../errores.js';
import {
  consultarHistorico,
  consultarProcedencia,
  consultarRecepcionesDeLotes,
  nombreLinea,
} from '../integracion/pasarelaERP.js';
import { ahora, confirmarCambios, datos, formatoFecha } from './nucleo.js';
import {
  FASES_CON_PARAMETROS,
  LIMITE_TEMPERATURA_MASA,
  estadoFase,
  nombreFase,
} from './registroProduccion.js';
import { exigirPermiso } from './usuarios.js';

export const AVISO_ERP_NO_DISPONIBLE =
  'Los datos de procedencia de campo están temporalmente no disponibles por fallo de comunicación con el ERP';

// ---------------------------------------------------------------------------
// OPSIS-021 validarCodigo
// ---------------------------------------------------------------------------

/** true si el código corresponde a un depósito o a un lote (de aceite o de tolva) registrado. */
export function validarCodigo(codigo) {
  return consultarHistorico(codigo) !== null;
}

// ---------------------------------------------------------------------------
// OPSIS-022 obtenerTrazabilidad
// ---------------------------------------------------------------------------

/**
 * Reúne la trazabilidad de un depósito o de un lote.
 *
 * @returns {{ codigo, tipo, deposito, codigosDepositos, procesos, recepciones,
 *   agricultores, incidencias, trasvases, lotesSinTraza, avisos }}
 */
export function obtenerTrazabilidad(codigo) {
  const historico = consultarHistorico(codigo);
  if (!historico) {
    throw new ErrorNegocio('CODIGO_NO_VALIDO', 'El código introducido no corresponde a ningún lote o depósito registrado');
  }

  // Del ERP: recepciones y procedencia de la aceituna
  const avisos = [];
  let recepciones = [];
  let agricultores = [];
  try {
    recepciones = consultarRecepcionesDeLotes(historico.lotesTolva);
    agricultores = consultarProcedencia(recepciones);
  } catch (error) {
    if (!(error instanceof ErrorIntegracion)) throw error;
    recepciones = null;
    agricultores = null;
    avisos.push(AVISO_ERP_NO_DISPONIBLE);
  }

  // Del propio sistema: incidencias de esos procesos y de esos depósitos
  const codigosProcesos = new Set(historico.procesos.map((p) => p.codigo));
  const incidencias = datos().incidencias.filter(
    (i) => codigosProcesos.has(i.proceso) || (i.deposito && historico.codigosDepositos.includes(i.deposito)),
  );

  return { ...historico, recepciones, agricultores, incidencias, avisos };
}

// ---------------------------------------------------------------------------
// Informe: secciones con líneas de texto, iguales en pantalla y en el archivo
// ---------------------------------------------------------------------------

const litros = (n) => `${n.toLocaleString('es-ES')} L`;
const kilos = (n) => `${n.toLocaleString('es-ES')} kg`;
const etiqueta = (valor) => ETIQUETAS[valor] ?? valor;

function textoHorario(inicio, fin) {
  if (!inicio) return '';
  if (!fin) return `empezó el ${formatoFecha(inicio)}`;
  const mismoDia = inicio.split(' ')[0] === fin.split(' ')[0];
  return `${formatoFecha(inicio)} → ${mismoDia ? fin.split(' ')[1] : formatoFecha(fin)}`;
}

function describirParametro(par) {
  if (par.tipo === 'Talco') return `Talco: ${par.anyadeDosis ? kilos(par.cantidad) : 'sin dosis'}`;
  if (par.tipo === 'Temperatura') return `Temperatura de la masa: ${par.temperaturaMasa} ºC`;
  if (par.tipo === 'Centrifugado') return `Velocidad de centrifugado: ${par.velocidad} rpm`;
  if (par.tipo === 'Agua') return `Agua: ${par.cantidad} L a ${par.temperatura} ºC`;
  return par.tipo;
}

/** Líneas de un proceso: horarios, tolvas, cada fase con todos sus parámetros y los lotes. */
function lineasProceso(p) {
  const lineas = [
    `Inicio: ${formatoFecha(p.fechaInicio) || '—'} · Fin: ${formatoFecha(p.fechaFin) || 'en curso'}`,
    `Tolvas: ${p.vaciados.map((v) => `${v.tolva} (lote ${v.lote}, ${kilos(v.kg)})`).join(', ') || '—'}`,
  ];
  for (const fase of p.fases) {
    if (estadoFase(p, fase) === 'omitida') {
      lineas.push(`${nombreFase(fase)}: no se hace`);
      continue;
    }
    if (!fase.fechaInicio) continue;
    lineas.push(`${nombreFase(fase)}: ${textoHorario(fase.fechaInicio, fase.fechaFin)}`);
    if (!FASES_CON_PARAMETROS.includes(fase.id)) continue;
    for (const par of fase.parametros) {
      const excedida = par.tipo === 'Temperatura' && par.temperaturaMasa > LIMITE_TEMPERATURA_MASA;
      const texto = `· ${describirParametro(par)} — ${formatoFecha(par.fechaHora)}${par.usuario ? ` · ${par.usuario}` : ''}${excedida ? ` · supera ${LIMITE_TEMPERATURA_MASA} ºC` : ''}`;
      lineas.push({ texto, sub: true, alerta: excedida });
    }
  }
  lineas.push(`Aceite: ${p.lotesAceite.map((l) => `${l.codigo} (${litros(l.litros)} → ${l.deposito})`).join(', ') || '—'}`);
  if (p.lotesAlperujo.length) {
    lineas.push(`Alperujo: ${p.lotesAlperujo.map((l) => `${l.codigo} (${kilos(l.kg)} → ${l.deposito})`).join(', ')}`);
  }
  return lineas;
}

function recursoIncidencia(i) {
  if (i.proceso) return `Proceso: ${i.proceso} · ${nombreLinea(i.linea)}`;
  if (i.linea) return `Línea: ${nombreLinea(i.linea)}`;
  if (i.tolva) return `Tolva: ${i.tolva}`;
  if (i.deposito) return `Depósito: ${i.deposito}`;
  return null;
}

/**
 * Convierte la trazabilidad en un informe con cabecera y secciones. Cada línea
 * es un texto o un objeto { texto, alerta, sub }: alerta si hay que destacarla
 * (temperatura por encima del límite, incidencia abierta) y sub si es un
 * detalle de la línea anterior (los parámetros de una fase).
 */
export function construirInforme(traza) {
  const { deposito } = traza;
  let titulo;
  if (traza.tipo === 'deposito') titulo = `${deposito.nombre} (${deposito.codigo})`;
  else if (traza.tipo === 'loteAceite') titulo = `Lote de aceite ${traza.codigo}`;
  else titulo = `Lote de tolva ${traza.codigo}`;

  const cabecera = [];
  if (deposito) {
    cabecera.push(`${traza.tipo === 'deposito' ? '' : `En ${deposito.codigo} · `}${deposito.zona} · ${deposito.tipo} · Acidez ${deposito.acidez} · ${deposito.ecologico ? 'Ecológico' : 'API'}${deposito.esMezcla ? ` · Mezcla: ${deposito.comentariosMezcla}` : ''}`);
    cabecera.push(`${deposito.ocupacion.toLocaleString('es-ES')} / ${litros(deposito.capacidad)}`);
  }

  const sinERP = 'No disponible: el ERP no responde.';
  const secciones = [
    {
      titulo: '1. Agricultores',
      vacio: traza.agricultores ? 'No hay recepciones registradas en el sistema para este aceite.' : sinERP,
      items: (traza.agricultores ?? []).map((a) => ({
        titulo: a.agricultor,
        lineas: [
          `${kilos(a.kg)} de aceituna · Vales: ${a.vales.join(', ')}`,
          a.parcelas.join(' · '),
          `Variedades: ${a.variedades.map(etiqueta).join(', ')}`,
        ],
      })),
    },
    {
      titulo: '2. Recepciones de aceituna',
      vacio: traza.recepciones ? 'Sin recepciones asociadas.' : sinERP,
      items: (traza.recepciones ?? []).map((r) => ({
        titulo: `${r.numVale} · ${formatoFecha(r.fechaInicio)}`,
        lineas: [
          r.agricultor,
          `${etiqueta(r.variedad)} · ${etiqueta(r.calidad)}${r.tipoProduccion ? ` · ${etiqueta(r.tipoProduccion)}` : ''} · ${etiqueta(r.madurez)}`,
          `${kilos(r.kgAceituna)} · Transportista: ${r.transportista} (${r.dni})`,
          `Descargada en: ${r.asignaciones.map((a) => `${a.tolva} (lote ${a.lote}, ${kilos(a.kg)})`).join(', ')}`,
          r.analisis
            ? `Análisis: ${r.analisis.rendimiento != null ? `rendimiento ${r.analisis.rendimiento}%` : 'rendimiento pendiente'} · ${r.analisis.acidez != null ? `acidez ${r.analisis.acidez}º` : 'acidez pendiente'}`
            : 'Sin análisis de laboratorio',
        ],
      })),
    },
    {
      titulo: '3. Molturación',
      vacio: 'Ningún proceso de molturación registrado ha almacenado este aceite.',
      items: traza.procesos.map((p) => ({
        titulo: `${p.codigo} · ${nombreLinea(p.linea)} · Turno ${p.turno}`,
        lineas: lineasProceso(p),
      })),
    },
    {
      titulo: '4. Incidencias',
      vacio: 'Sin incidencias registradas en estos procesos y depósitos.',
      items: traza.incidencias.map((i) => {
        const estado = `${formatoFecha(i.fechaHoraIncidencia)} · Zona: ${i.zona} · ${i.origen} · ${i.fechaHoraResolucion ? `Resuelta el ${formatoFecha(i.fechaHoraResolucion)}` : 'Abierta'}`;
        return {
          titulo: `${i.id} · ${i.tipo}`,
          lineas: [i.fechaHoraResolucion ? estado : { texto: estado, alerta: true }, recursoIncidencia(i), i.descripcion],
        };
      }),
    },
    {
      titulo: '5. Trasvases recibidos',
      vacio: 'No ha recibido aceite de otros depósitos.',
      items: traza.trasvases.map((t) => ({
        titulo: `Desde ${t.desde}${t.lote ? ` · Lote ${t.lote}` : ''}`,
        lineas: [`${litros(t.litros)} · ${formatoFecha(t.fecha)}`, t.comentario ? `Mezcla: ${t.comentario}` : null],
      })),
    },
  ];
  if (traza.lotesSinTraza.length) {
    secciones.push({
      titulo: 'Lotes anteriores al sistema',
      vacio: '',
      texto: 'Estos lotes se registraron antes de usar la aplicación y no tienen trazabilidad detallada:',
      lista: traza.lotesSinTraza,
      items: [],
    });
  }
  for (const seccion of secciones) {
    for (const item of seccion.items) item.lineas = item.lineas.filter(Boolean);
  }

  return { codigo: traza.codigo, tipo: traza.tipo, titulo, qrDeposito: deposito?.codigoQR ?? null, cabecera, avisos: traza.avisos, secciones };
}

// ---------------------------------------------------------------------------
// OPSIS-023 generarInforme
// ---------------------------------------------------------------------------

/**
 * Genera el informe de trazabilidad de un depósito o un lote y, si se pide,
 * su código QR. Deja constancia de quién lo ha generado y cuándo.
 *
 * @returns {{ informe: object, qr: string|null, fechaGeneracion: string, usuario: string }}
 */
export function generarInforme(codigo, { incluirQR = false, nombreUsuario } = {}) {
  const usuario = exigirPermiso(nombreUsuario, 'consultarTrazabilidad');
  const informe = construirInforme(obtenerTrazabilidad(codigo));
  const fechaGeneracion = ahora();
  const qr = incluirQR ? `QR-TRAZ-${informe.codigo}-${fechaGeneracion.replace(/\D/g, '')}` : null;
  datos().informesTrazabilidad.unshift({
    fechaExportacion: fechaGeneracion,
    usuario: usuario.nombreCompleto,
    deposito: informe.codigo,
    ...(qr ? { qr } : {}),
  });
  confirmarCambios();
  return { informe, qr, fechaGeneracion, usuario: usuario.nombreCompleto };
}
