/**
 * Pasarela de lectura del ERP (capa de datos e integración del DAS).
 *
 * En el sistema real consultaría Trazamolino y Cemawin, de Uniagro, siempre en
 * modo de solo lectura (RQF-010, RQF-011). En el prototipo no hay ERP: lee los
 * datos de demostración del almacén local. Es el único módulo que «conoce» al
 * ERP, así que cambiar de simulación a ERP real solo afectaría a este archivo
 * (RQNF-007).
 *
 * Las operaciones son las que enumera el apartado 6.3 del DAS.
 */
import { obtenerAlmacen } from '../datos/persistencia.js';
import { ErrorIntegracion } from '../errores.js';

let erpDisponible = true;

/** Simula una caída del ERP (o su recuperación) para probar las excepciones. */
export function simularDisponibilidadERP(disponible) {
  erpDisponible = Boolean(disponible);
}

function datosERP() {
  if (!erpDisponible) {
    throw new ErrorIntegracion('ERP', 'El ERP (Cemawin y Trazamolino) no responde');
  }
  return obtenerAlmacen().datos;
}

// ---------------------------------------------------------------------------
// Trazamolino (RQF-010)
// ---------------------------------------------------------------------------

/** Nombre de una línea de molturación a partir de su código. */
export function nombreLinea(codigo) {
  const linea = obtenerAlmacen().datos.lineas.find((l) => l.codigo === codigo);
  return linea ? linea.nombre : codigo;
}

/** Proceso de molturación por su código, o null. */
export function consultarProceso(codigo) {
  return datosERP().procesos.find((p) => p.codigo === codigo) ?? null;
}

/**
 * Proceso de molturación al que pertenece un lote (CU-001). Acepta el código
 * del proceso o el de un lote de tolva vaciado en él; si el lote está en
 * varios procesos, prefiere el que sigue activo.
 */
export function consultarProcesoActivo(codigoLote) {
  const codigo = String(codigoLote ?? '').trim().toUpperCase();
  if (!codigo) return null;
  const candidatos = datosERP().procesos.filter(
    (p) => p.codigo === codigo || p.vaciados.some((v) => v.lote === codigo),
  );
  return candidatos.find((p) => !p.fechaFin) ?? candidatos[0] ?? null;
}

/** Tolvas, líneas, depósitos y procesos en curso de la planta (CU-002). */
export function consultarRecursosPlanta() {
  const d = datosERP();
  return {
    tolvas: d.tolvas,
    lineas: d.lineas,
    depositos: d.depositos,
    procesosEnCurso: d.procesos.filter((p) => p.fechaInicio && !p.fechaFin),
  };
}

/** Depósito de aceite por su código, o null. */
export function consultarDeposito(codigo) {
  return datosERP().depositos.find((dep) => dep.codigo === codigo) ?? null;
}

/**
 * Histórico relacionado con un depósito o un lote (CU-003): lotes, procesos de
 * molturación, depósitos y trasvases. Devuelve null si el código no existe.
 *
 * - Depósito: su aceite y el de los depósitos de los que ha recibido trasvases.
 * - Lote de aceite (LA-...): el proceso que lo produjo.
 * - Lote de tolva (LT-...): los procesos en los que se vació.
 *
 * Los procesos, sus vaciados de tolva y los lotes los registra la propia
 * aplicación, así que se pueden consultar aunque el ERP no responda.
 */
export function consultarHistorico(codigo) {
  const d = obtenerAlmacen().datos;
  const buscado = String(codigo ?? '').trim().toUpperCase();
  let deposito = d.depositos.find((dep) => dep.codigo === buscado) ?? null;
  let tipo = null;
  let codigosDepositos = [];
  let procesos = [];

  if (deposito) {
    tipo = 'deposito';
    // El propio depósito y los depósitos de los que ha recibido aceite por trasvase
    const pendientes = [deposito.codigo];
    while (pendientes.length) {
      const actual = pendientes.shift();
      if (codigosDepositos.includes(actual)) continue;
      codigosDepositos.push(actual);
      const dep = d.depositos.find((x) => x.codigo === actual);
      (dep?.trasvasesRecibidos ?? []).forEach((t) => pendientes.push(t.desde));
    }
    procesos = d.procesos.filter((p) => p.lotesAceite.some((l) => codigosDepositos.includes(l.deposito)));
  } else if (d.procesos.some((p) => p.lotesAceite.some((l) => l.codigo === buscado))) {
    tipo = 'loteAceite';
    procesos = d.procesos.filter((p) => p.lotesAceite.some((l) => l.codigo === buscado));
    const lote = procesos[0].lotesAceite.find((l) => l.codigo === buscado);
    deposito = d.depositos.find((dep) => dep.codigo === lote.deposito) ?? null;
    codigosDepositos = deposito ? [deposito.codigo] : [];
  } else if (d.lotesTolva.some((l) => l.codigo === buscado)) {
    tipo = 'loteTolva';
    procesos = d.procesos.filter((p) => p.vaciados.some((v) => v.lote === buscado));
  } else {
    return null;
  }

  const lotesTolva = new Set(procesos.flatMap((p) => p.vaciados.map((v) => `${v.tolva}|${v.lote}`)));
  if (tipo === 'loteTolva') {
    d.lotesTolva.filter((l) => l.codigo === buscado).forEach((l) => lotesTolva.add(`${l.tolva}|${l.codigo}`));
  }

  return {
    codigo: buscado,
    tipo,
    deposito,
    codigosDepositos,
    procesos,
    lotesTolva: [...lotesTolva],
    trasvases: deposito?.trasvasesRecibidos ?? [],
    // Lotes del depósito registrados antes de usar la aplicación (sin código LA-)
    lotesSinTraza: deposito ? deposito.lotes.filter((l) => !/LA-\d{4}-\d+/.test(l)) : [],
  };
}

/**
 * Recepciones de aceituna descargadas en unos lotes de tolva, dados como
 * 'Tolva 1|LT-090'. Son datos de patio del ERP: fallan si no responde.
 */
export function consultarRecepcionesDeLotes(lotesTolva) {
  const claves = new Set(lotesTolva);
  return datosERP().recepciones.filter((r) => r.asignaciones.some((a) => claves.has(`${a.tolva}|${a.lote}`)));
}

// ---------------------------------------------------------------------------
// Cemawin (RQF-011)
// ---------------------------------------------------------------------------

/**
 * Procedencia de la aceituna de unas recepciones: agricultores (socios),
 * parcelas y variedades.
 */
export function consultarProcedencia(recepciones) {
  const d = datosERP();
  const porAgricultor = new Map();
  for (const r of recepciones) {
    const codigo = r.agricultor.split(' · ')[0];
    const socio = d.agricultores.find((a) => a.codigo === codigo);
    const entrada = porAgricultor.get(r.agricultor) ?? {
      agricultor: r.agricultor,
      codigo,
      nombre: socio?.nombre ?? r.agricultor,
      kg: 0,
      parcelas: new Set(),
      variedades: new Set(),
      vales: [],
    };
    entrada.kg += r.kgAceituna;
    entrada.parcelas.add(`Pol. ${r.poligono} · Parc. ${r.numeroParcela} (${r.municipio})`);
    entrada.variedades.add(r.variedad);
    entrada.vales.push(r.numVale);
    porAgricultor.set(r.agricultor, entrada);
  }
  return [...porAgricultor.values()].map((a) => ({
    ...a,
    parcelas: [...a.parcelas],
    variedades: [...a.variedades],
  }));
}
